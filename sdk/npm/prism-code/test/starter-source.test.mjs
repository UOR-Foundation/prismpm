import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync, rmSync, cpSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync, spawnSync } from 'node:child_process';
import { STARTER_PATH, STARTER_REPOSITORY, readCommittedStarter, buildStarterBundle } from '../scripts/starter-source.mjs';
import { kappa } from '../src/blake3.mjs';

const here = fileURLToPath(new URL('../', import.meta.url));
const universal = ['AGENTS.md', 'VERIFICATION.md', 'template-contract.json', 'template.lock'];
const content = ['README.md', 'LICENSE', 'LICENSE-APACHE', 'LICENSE-MIT', '.gitattributes', 'app/lexlean.toml', 'app/lakefile.toml', 'app/lake-manifest.json', 'app/prismpm.toml', 'app/src/App.lex.tex', 'app/lexlean.lock', 'app/lean-toolchain', 'model/ids.toml', 'model/authorities.toml', 'model/ledger.toml', 'features/suites/app.feature', 'CONFORMANCE.md'];
function fixture(fn) {
  const root = mkdtempSync(join(tmpdir(), 'prism-starter-test-'));
  const git = (args, input) => execFileSync('git', ['-C', root, ...args], { input, encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'] }).trim();
  const put = (path, bytes) => { const dest = join(root, path); mkdirSync(dirname(dest), { recursive: true }); writeFileSync(dest, bytes); };
  const starter = (path, bytes) => put(`${STARTER_PATH}/${path}`, bytes);
  const commit = () => { git(['add', '-A']); git(['commit', '-qm', 'fixture']); return git(['rev-parse', 'HEAD']); };
  const rawTree = entries => git(['hash-object', '-w', '--literally', '-t', 'tree', '--stdin'], Buffer.concat(entries.map(([mode, name, oid]) => Buffer.concat([Buffer.from(`${mode} ${name}\0`), Buffer.from(oid, 'hex')]))));
  const malicious = (name, mode = '100644', oid = git(['hash-object', '-w', '--stdin'], 'bad')) => {
    let tree = rawTree([[mode, name, oid]]);
    for (const part of STARTER_PATH.split('/').reverse()) tree = rawTree([['40000', part, tree]]);
    return git(['commit-tree', tree, '-m', 'raw fixture']);
  };
  const policy = () => {
    const manifest = { schema: 'uor/template-contract/2', universal_policy_paths: universal, project_content_paths: ['CONFORMANCE.md'], required_paths: [...universal, 'CONFORMANCE.md'], version: '2.0.0' };
    for (const path of [...content, 'AGENTS.md', 'VERIFICATION.md']) starter(path, `fixture ${path}\n`);
    starter('template-contract.json', JSON.stringify(manifest));
    const policy_files = universal.slice(0, 3).map(path => ({ path, blake3: kappa(readFileSync(join(root, STARTER_PATH, path))) }));
    starter('template.lock', JSON.stringify({ schema: 'uor/template-lock/2', template_repository: STARTER_REPOSITORY, contract: policy_files[2].blake3, policy_files }));
  };
  const mutateLock = fn => { const path = join(root, STARTER_PATH, 'template.lock'); const value = JSON.parse(readFileSync(path)); fn(value); writeFileSync(path, JSON.stringify(value)); };
  const bundle = () => buildStarterBundle(readCommittedStarter(root));
  try {
    git(['init', '-q']); git(['config', 'user.name', 'Fixture']); git(['config', 'user.email', 'fixture@example.invalid']); git(['config', 'core.autocrlf', 'false']);
    fn({ root, git, put, starter, commit, malicious, rawTree, policy, mutateLock, bundle });
  } finally { rmSync(root, { recursive: true, force: true }); }
}
test('committed subtree only, deterministic bytes and source identity', () => fixture(({ root, starter, put, commit, policy, bundle }) => {
  policy(); put('GOVERNANCE.md', 'producer'); const head = commit(); starter('README.md', 'dirty'); starter('untracked', 'extra');
  const source = readCommittedStarter(root); const result = bundle();
  assert.equal(source.commit, head); assert.equal(result.index.repository, STARTER_REPOSITORY); assert.equal(result.index.source_path, STARTER_PATH); assert.equal(result.index.source_tree, source.tree);
  assert.equal(source.files.get('README.md').toString(), 'fixture README.md\n'); assert.ok(!source.files.has('untracked')); assert.ok(!source.files.has('GOVERNANCE.md'));
  assert.equal(result.index.label, kappa(Buffer.from(JSON.stringify(result.index.files)))); assert.equal(bundle().text, result.text);
  for (const [path, label] of Object.entries(result.index.files)) assert.deepEqual(result.objects.get(label), source.files.get(path));
}));
test('explicit revision remains pinned and ignores Git replacement refs', () => fixture(({ root, git, starter, commit }) => {
  starter('a', 'old'); const old = commit(); starter('a', 'new'); const next = commit(); git(['replace', old, next]);
  assert.equal(readCommittedStarter(root, old).files.get('a').toString(), 'old'); assert.equal(readCommittedStarter(root).files.get('a').toString(), 'new');
}));
test('missing subtree refused', () => fixture(({ root, put, commit }) => { put('README.md', 'root'); commit(); assert.throws(() => readCommittedStarter(root)); }));
for (const [name, mode] of [['..', '100644'], ['.', '100644'], ['.git', '100644'], ['git~1', '100644'], ['NUL.txt', '100644'], ['escape\\path', '100644'], ['link', '120000'], ['executable', '100755']]) {
  test(`raw malformed tree refused: ${name} (${mode})`, () => fixture(({ root, malicious }) => { const ref = malicious(name, mode); assert.throws(() => readCommittedStarter(root, ref), /unsafe|non-regular/); }));
}
test('case-colliding raw tree refused', () => fixture(({ root, git, rawTree }) => {
  const oid = git(['hash-object', '-w', '--stdin'], 'x'); let tree = rawTree([['100644', 'A', oid], ['100644', 'a', oid]]);
  for (const part of STARTER_PATH.split('/').reverse()) tree = rawTree([['40000', part, tree]]);
  assert.throws(() => readCommittedStarter(root, git(['commit-tree', tree, '-m', 'collision'])), /colliding/);
}));
test('producer journals and workflows refused, even nested', () => fixture(({ root, starter, commit, git }) => {
  starter('app/.qortara/ledger.jsonl', 'not recipient evidence'); commit(); assert.throws(() => readCommittedStarter(root), /producer-only/);
  git(['rm', '-r', `${STARTER_PATH}/app/.qortara`]); starter('.github/workflows/check.yml', 'workflow'); commit(); assert.throws(() => readCommittedStarter(root), /producer-only/);
}));
test('missing named-app file refused', () => fixture(({ root, policy, commit, bundle }) => { policy(); rmSync(join(root, STARTER_PATH, 'app/src/App.lex.tex')); commit(); assert.throws(bundle, /missing starter file/); }));
test('old issuer refused for new packaging', () => fixture(({ policy, mutateLock, commit, bundle }) => { policy(); mutateLock(l => { l.template_repository = 'UOR-Foundation/template'; }); commit(); assert.throws(bundle, /issuer/); }));
test('missing policy entry refused even if all listed hashes match', () => fixture(({ policy, mutateLock, commit, bundle }) => { policy(); mutateLock(l => l.policy_files.pop()); commit(); assert.throws(bundle, /inventory/); }));
test('duplicate lock entry refused', () => fixture(({ policy, mutateLock, commit, bundle }) => { policy(); mutateLock(l => { l.policy_files[2] = l.policy_files[0]; }); commit(); assert.throws(bundle, /inventory/); }));
test('wrong contract digest refused', () => fixture(({ policy, mutateLock, commit, bundle }) => { policy(); mutateLock(l => { l.contract = l.policy_files[0].blake3; }); commit(); assert.throws(bundle, /contract digest/); }));
test('changed policy bytes refused', () => fixture(({ policy, starter, commit, bundle }) => { policy(); starter('AGENTS.md', 'modified'); commit(); assert.throws(bundle, /policy digest/); }));
test('contract inventory cannot omit a required obligation', () => fixture(({ root, policy, starter, mutateLock, commit, bundle }) => {
  policy(); const c = JSON.parse(readFileSync(join(root, STARTER_PATH, 'template-contract.json'))); c.required_paths.pop(); const bytes = JSON.stringify(c); starter('template-contract.json', bytes); mutateLock(l => { l.contract = kappa(Buffer.from(bytes)); l.policy_files[2].blake3 = l.contract; }); commit(); assert.throws(bundle, /contract or policy inventory/);
}));
test('prototype-named file is represented as an own JSON key', () => fixture(({ policy, starter, commit, bundle }) => { policy(); starter('__proto__', 'data'); commit(); assert.ok(Object.hasOwn(JSON.parse(bundle().text).files, '__proto__')); }));
test('actual packager preview, generation and check; invalid source leaves generated bundle intact', () => fixture(({ root, policy, starter, commit }) => {
  policy(); commit(); const runner = join(root, 'isolated-runner');
  cpSync(join(here, 'scripts'), join(runner, 'scripts'), { recursive: true });
  mkdirSync(join(runner, 'src/journey'), { recursive: true }); cpSync(join(here, 'src/blake3.mjs'), join(runner, 'src/blake3.mjs')); cpSync(join(here, 'src/journey/template-paths.mjs'), join(runner, 'src/journey/template-paths.mjs'));
  const run = (...args) => spawnSync(process.execPath, [join(runner, 'scripts/pin-template.mjs'), root, ...args], { encoding: 'utf8' });
  const out = join(runner, 'templates/canonical'); const preview = run('--preview'); assert.equal(preview.status, 0, preview.stderr); assert.ok(!existsSync(out)); assert.equal(run('--check').status, 1);
  const made = run(); assert.equal(made.status, 0, made.stderr); const index = join(out, 'index.json'); assert.equal(readFileSync(index, 'utf8'), preview.stdout); assert.equal(run('--check').status, 0);
  const object = join(out, 'objects', readdirSync(join(out, 'objects'))[0]); const original = readFileSync(object); writeFileSync(object, 'wrong'); assert.equal(run('--check').status, 1); writeFileSync(object, original);
  writeFileSync(join(out, 'objects', 'extra'), 'extra'); assert.equal(run('--check').status, 1); rmSync(join(out, 'objects', 'extra')); assert.equal(run('--check').status, 0);
  assert.equal(run('--unknown').status, 2); const before = readFileSync(index); starter('AGENTS.md', 'invalid'); commit(); assert.notEqual(run().status, 0); assert.deepEqual(readFileSync(index), before);
}));
