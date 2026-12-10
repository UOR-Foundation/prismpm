import { spawnSync } from 'node:child_process';
import { validateTemplatePaths } from '../src/journey/template-paths.mjs';
import { kappa } from '../src/blake3.mjs';

export const STARTER_PATH = 'sdk/npm/prism-code/starter';
export const STARTER_REPOSITORY = 'UOR-Foundation/PrismPM';
const policyPaths = ['AGENTS.md', 'VERIFICATION.md', 'template-contract.json'];
const requiredContent = ['README.md', 'LICENSE', 'LICENSE-APACHE', 'LICENSE-MIT', '.gitattributes', 'app/lexlean.toml', 'app/lakefile.toml', 'app/lake-manifest.json', 'app/prismpm.toml', 'app/src/App.lex.tex', 'app/lexlean.lock', 'app/lean-toolchain', 'model/ids.toml', 'model/authorities.toml', 'model/ledger.toml', 'features/suites/app.feature'];
const producerPath = /(?:^|\/)(?:\.qortara|\.github)(?:\/|$)|^(?:docs\/qortara(?:\/|$)|docs\/qortara-template-pin\.json$|GOVERNANCE\.md$|SECURITY\.md$|ARCHITECTURE_INDEX\.md$|MAINTAINERS\.md$|CLAUDE\.md$)/iu;
const decode = bytes => new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes);
const equalSet = (actual, expected) => Array.isArray(actual) && actual.length === expected.length && new Set(actual).size === actual.length && expected.every(p => actual.includes(p));

// Resolve HEAD once; read committed objects, never the checkout or a moving ref.
export function readCommittedStarter(checkout, revision = 'HEAD') {
  const git = (...args) => {
    const result = spawnSync('git', ['--no-replace-objects', '-C', checkout, ...args], { encoding: 'buffer', maxBuffer: 256 << 20 });
    if (result.error) throw result.error;
    if (result.status !== 0) throw new Error(`git ${args[0]} failed: ${result.stderr?.toString()}`);
    return result.stdout;
  };
  const commit = git('rev-parse', '--verify', '--end-of-options', `${revision}^{commit}`).toString().trim();
  if (!/^[0-9a-f]{40}$/u.test(commit)) throw new Error('invalid source commit');
  const tree = git('rev-parse', '--verify', `${commit}:${STARTER_PATH}`).toString().trim();
  if (!/^[0-9a-f]{40}$/u.test(tree) || git('cat-file', '-t', tree).toString().trim() !== 'tree') throw new Error('starter is not a tree');
  const entries = decode(git('ls-tree', '-r', '-z', tree)).split('\0');
  if (entries.pop() !== '' || !entries.length) throw new Error('empty or incomplete starter tree');
  const parsed = entries.map(entry => {
    const tab = entry.indexOf('\t');
    const meta = entry.slice(0, tab).match(/^100644 blob ([0-9a-f]{40})$/u);
    if (tab < 0 || !meta) throw new Error('non-regular starter entry');
    return { path: entry.slice(tab + 1), oid: meta[1] };
  });
  validateTemplatePaths(parsed.map(x => x.path));
  if (parsed.some(x => producerPath.test(x.path))) throw new Error('producer-only path in starter');
  parsed.sort((a, b) => a.path < b.path ? -1 : a.path > b.path ? 1 : 0);
  return { commit, tree, files: new Map(parsed.map(({ path, oid }) => [path, git('cat-file', 'blob', oid)])) };
}

// This validates bundle consistency, NOT source authority. The release gate
// must independently establish that the commit is admitted by its owner.
export function validateStarterPolicy(files) {
  const read = path => {
    if (!files.has(path)) throw new Error(`missing starter file: ${path}`);
    return files.get(path);
  };
  const contract = JSON.parse(decode(read('template-contract.json')));
  const lock = JSON.parse(decode(read('template.lock')));
  const universal = [...policyPaths, 'template.lock'];
  if (contract.schema !== 'uor/template-contract/2' || !equalSet(contract.universal_policy_paths, universal)
      || !equalSet(contract.project_content_paths, ['CONFORMANCE.md'])
      || !equalSet(contract.required_paths, [...universal, 'CONFORMANCE.md'])) throw new Error('unsupported starter contract or policy inventory');
  for (const path of [...contract.required_paths, ...requiredContent]) read(path);
  if (lock.schema !== 'uor/template-lock/2' || lock.template_repository !== STARTER_REPOSITORY
      || !Array.isArray(lock.policy_files) || !equalSet(lock.policy_files.map(x => x?.path), policyPaths)) throw new Error('invalid starter lock issuer or policy inventory');
  if (lock.contract !== kappa(read('template-contract.json'))) throw new Error('starter contract digest mismatch');
  for (const entry of lock.policy_files) {
    if (entry.blake3 !== kappa(read(entry.path))) throw new Error(`starter policy digest mismatch: ${entry.path}`);
  }
}

export function buildStarterBundle(source) {
  validateStarterPolicy(source.files);
  const files = Object.create(null);
  const objects = new Map();
  for (const [path, bytes] of source.files) {
    const label = kappa(bytes);
    files[path] = label;
    objects.set(label, bytes);
  }
  const label = kappa(new TextEncoder().encode(JSON.stringify(files)));
  // Preserve schema 1's existing fields; source_path and source_tree are
  // additional provenance, not an authority claim or a substitute for admission.
  const index = { schema: 'prism/template-bundle/1', repository: STARTER_REPOSITORY, commit: source.commit, source_path: STARTER_PATH, source_tree: source.tree, label, files };
  return { index, objects, text: `${JSON.stringify(index, null, 2)}\n` };
}
