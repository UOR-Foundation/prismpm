import { readSemantic, writeSemantic } from './semantic-source.mjs';
import { kappa as blake3Label } from '../sdk/npm/prism-code/src/blake3.mjs';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { closeSync, constants, fstatSync, lstatSync, mkdirSync, openSync, readSync, readdirSync, readlinkSync, renameSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const LIMIT = 64 * 1024 * 1024;
const hex = { test: value => typeof value === 'string' && /^[0-9a-f]{64}$/.test(value) };
const label = { test: value => typeof value === 'string' && /^blake3:[0-9a-f]{64}$/.test(value) };
const requireThat = (condition, message) => { if (!condition) throw new Error(message); };
export const sha = bytes => createHash('sha256').update(bytes).digest('hex');
export const kappa = bytes => blake3Label(typeof bytes === 'string' ? Buffer.from(bytes) : bytes);
const digest = bytes => `sha256:${sha(bytes)}`;
const order = (a, b) => Buffer.compare(Buffer.from(a), Buffer.from(b));

// LexLean writes its identities in one of two representations, and one record
// holds one of them throughout:
//   sha256  bare 64 lowercase hex, LexLean 0.4.3 and earlier: `lexlean/lock/1`,
//           `lexlean/semantic-snapshot/1`, `lexlean/lexicon-closure/1`, digest
//           members named `sha256` or `*_sha256`, tree recipe `lexlean-tree-v1`.
//   kappa   `blake3:` and 64 lowercase hex, LexLean 0.4.4: `lexlean/lock/3`,
//           `lexlean/semantic-snapshot/3`, `lexlean/lexicon-closure/2`, digest
//           members named `kappa` or `*_kappa`, tree recipe `lexlean-tree-v2`.
// PrismPM's own identities (`model_id`, `build_id`, `emitter_semantics_id`,
// build-manifest rows and inputs named `*_sha256`) are bare SHA-256 in both.
const REPRESENTATIONS = Object.freeze({
  sha256: Object.freeze({ member: 'sha256', other: 'kappa', test: hex.test, of: sha,
    lock: 'lexlean/lock/1', snapshot: 'lexlean/semantic-snapshot/1', closure: 'lexlean/lexicon-closure/1', tree: 'lexlean-tree-v1' }),
  kappa: Object.freeze({ member: 'kappa', other: 'sha256', test: label.test, of: kappa,
    lock: 'lexlean/lock/3', snapshot: 'lexlean/semantic-snapshot/3', closure: 'lexlean/lexicon-closure/2', tree: 'lexlean-tree-v2' })
});
const escaped = text => text.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&');
const valueSource = representation => representation === REPRESENTATIONS.sha256 ? '[0-9a-f]{64}' : 'blake3:[0-9a-f]{64}';

function representationOf(snapshot) {
  const found = Object.values(REPRESENTATIONS).filter(representation => representation.snapshot === snapshot?.spec);
  requireThat(found.length === 1, 'invalid snapshot');
  return found[0];
}

// Every digest member of a LexLean document is named for its representation.
// A member of the other representation anywhere in the document, or a value
// that is not one complete identity of this one, is a mixed record.
function uniform(value, representation, where) {
  const named = (key, name) => key === name || key.endsWith(`_${name}`);
  const walk = item => {
    if (Array.isArray(item)) item.forEach(walk);
    else if (item !== null && typeof item === 'object') {
      for (const [key, member] of Object.entries(item)) {
        requireThat(!named(key, representation.other), `mixed identity representations in ${where}: ${key}`);
        if (named(key, representation.member)) requireThat(representation.test(member), `invalid ${where} identity ${key}`);
        else walk(member);
      }
    }
  };
  walk(value);
}

export function sha256Base32(value) {
  requireThat(hex.test(value), 'invalid SHA256 for bootstrap projection');
  // The accepted 0.2 lexer scans decimal runs even inside semantic strings.
  // RFC4648 §6 preserves all digest bits without the problematic 0/1 digits.
  const encoded = execFileSync('/usr/bin/base32', ['--wrap=0'], {
    input: Buffer.from(value, 'hex'), encoding: 'utf8', maxBuffer: 128, timeout: 10000
  });
  requireThat(/^[A-Z2-7]{51}[AQ]====$/.test(encoded), 'noncanonical SHA256 Base32 encoding');
  return encoded;
}

export function canonical(value) {
  if (typeof value === 'number') requireThat(Number.isSafeInteger(value), 'unsafe JSON integer');
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  if (value !== null && typeof value === 'object') {
    return `{${Object.keys(value).sort(order).map(key => `${JSON.stringify(key)}:${canonical(value[key])}`).join(',')}}`;
  }
  return JSON.stringify(value);
}

function keys(value, expected, label) {
  requireThat(value !== null && typeof value === 'object' && !Array.isArray(value)
    && canonical(Object.keys(value).sort()) === canonical([...expected].sort()), `${label} fields differ`);
}

function regular(path) {
  const descriptor = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try {
    const metadata = fstatSync(descriptor, { bigint: true });
    requireThat(metadata.isFile() && metadata.size <= BigInt(LIMIT), `not a bounded regular file: ${path}`);
    const bytes = Buffer.alloc(Number(metadata.size) + 1);
    let length = 0;
    while (length < bytes.length) {
      const count = readSync(descriptor, bytes, length, bytes.length - length);
      if (count === 0) break;
      length += count;
    }
    const after = fstatSync(descriptor, { bigint: true });
    requireThat(BigInt(length) === metadata.size && after.size === metadata.size
      && after.mtimeNs === metadata.mtimeNs && after.ctimeNs === metadata.ctimeNs,
    `file changed while reading: ${path}`);
    return bytes.subarray(0, length);
  } finally { closeSync(descriptor); }
}

function confined(root, relative) {
  requireThat(typeof relative === 'string' && relative.length > 0
    && !relative.includes('\\') && relative.split('/').every(part => part !== '' && part !== '.' && part !== '..'),
  'noncanonical evidence path');
  let path = root;
  for (const part of relative.split('/')) {
    path = join(path, part);
    requireThat(!lstatSync(path).isSymbolicLink(), 'symlink in evidence path');
  }
  return path;
}

function document(path, framed = false) {
  const bytes = regular(path);
  const value = JSON.parse(bytes.toString('utf8'));
  requireThat(bytes.equals(Buffer.from(canonical(value) + (framed ? '\n' : ''))),
    `noncanonical evidence: ${path}`);
  return value;
}

export function sourceManifest(root) {
  const paths = execFileSync('git', ['-C', root, 'ls-files', '-z'], { maxBuffer: LIMIT })
    .toString('utf8').split('\0').filter(Boolean).sort(order);
  requireThat(new Set(paths).size === paths.length && paths.length > 0, 'invalid tracked source closure');
  const files = paths.map(path => {
    const absolute = join(root, path);
    const metadata = lstatSync(absolute);
    const kind = metadata.isFile() ? 'file' : metadata.isSymbolicLink() ? 'symlink' : null;
    requireThat(kind !== null, `unsupported tracked source kind: ${path}`);
    const bytes = kind === 'file' ? regular(absolute) : Buffer.from(readlinkSync(absolute));
    return { kind, path, sha256: sha(bytes), size: bytes.length };
  });
  return { files, schema: 'prismpm/source-manifest/1' };
}

function manifestDefinition(name, value) {
  return { body: { kind: 'string', value }, kind: 'definition', name, parameters: [], result: { kind: 'string' } };
}

export function prepare(root, envelope) {
  const manifest = sourceManifest(root);
  for (const path of ['scripts/bootstrap-evidence.mjs', 'scripts/bootstrap-evidence.test.mjs', 'sdk/bootstrap/runner.mjs', 'sdk/bootstrap/runtime.lock.json', 'sdk/npm/prism-code/src/blake3.mjs']) {
    requireThat(manifest.files.some(file => file.path === path), `bootstrap helper is not tracked: ${path}`);
  }
  writeFileSync(join(envelope, 'source-manifest.json'), canonical(manifest));
  const path = join(envelope, 'stdlib/src/Foundation/Core.lex.tex');
  const text = regular(path).toString('utf8');
  const payload = readSemantic(text);
  requireThat(Array.isArray(payload.declarations), 'missing canonical bootstrap semantic data');
  payload.declarations.push(
    manifestDefinition('sourceManifestSha256Base32', sha256Base32(sha(canonical(manifest)))),
    manifestDefinition('sourceManifestFileCount', String(manifest.files.length))
  );
  writeFileSync(path, writeSemantic(text, payload));
}

const TOOLCHAIN = /^lean_toolchain = "(leanprover\/lean4:v[0-9]+\.[0-9]+\.[0-9]+)"$/m;
const PROJECT_SCHEMA = /^spec = "(lexlean\/project\/[1-9][0-9]*)"$/m;

// The prior SDK projects the source as it was committed, Lean toolchain and
// project schema name included. The current LexLean locks only for the
// toolchain it pins and reads only the project schema it writes (LLC0103
// otherwise), so the envelope is retargeted to the root's after the prior
// capture and before the current lock. Three pins change and nothing else: the
// project's `spec` and `lean_toolchain`, and the Lean workspace's
// `lean-toolchain`. `lexlean/project/1` and `/2` differ beyond the name only in
// the digest members of `[pdf]` and `[[artifact_source]]`; a project
// configuration that holds any digest is refused here instead of translated.
export function retarget(root, envelope) {
  const rootText = regular(join(root, 'lexlean.toml')).toString('utf8');
  const target = rootText.match(TOOLCHAIN);
  requireThat(target, 'root lexlean.toml pins no Lean toolchain');
  const schema = rootText.match(PROJECT_SCHEMA);
  requireThat(schema && rootText.match(new RegExp(PROJECT_SCHEMA.source, 'gm')).length === 1, 'root lexlean.toml names no single project schema');
  const project = join(envelope, 'lexlean.toml');
  const text = regular(project).toString('utf8');
  requireThat(text.match(new RegExp(TOOLCHAIN.source, 'gm'))?.length === 1, 'envelope lexlean.toml pins no single Lean toolchain');
  requireThat(text.match(new RegExp(PROJECT_SCHEMA.source, 'gm'))?.length === 1, 'envelope lexlean.toml names no single project schema');
  requireThat(!/sha256|kappa/.test(text), 'envelope lexlean.toml holds a digest that a schema retarget does not translate');
  writeFileSync(project, text.replace(PROJECT_SCHEMA, `spec = "${schema[1]}"`).replace(TOOLCHAIN, `lean_toolchain = "${target[1]}"`));
  writeFileSync(join(envelope, 'lean-toolchain'), regular(join(root, 'lean-toolchain')));
}

function lockRepresentation(lock) {
  requireThat(typeof lock === 'string', 'lock must be text');
  const found = Object.values(REPRESENTATIONS).filter(representation =>
    lock.match(new RegExp(`^spec = "${escaped(representation.lock)}"$`, 'gm'))?.length === 1);
  requireThat(found.length === 1 && lock.match(/^spec = /gm).length === 1, 'lock schema is missing, ambiguous or unsupported');
  requireThat(!new RegExp(`^[A-Za-z0-9_-]*${found[0].other}[A-Za-z0-9_-]* *=`, 'm').test(lock), 'mixed identity representations in lock');
  return found[0];
}

// A lock less what a retarget may change: the compiler identity, the
// toolchain, the project configuration digest, and the digest of the Lean
// workspace's lean-toolchain file. Everything else must agree: byte for byte
// between two locks of one representation, and after the bridge's translation
// between a SHA-256 lock and a kappa lock.
function projectionLock(lock) {
  const representation = lockRepresentation(lock);
  const value = valueSource(representation);
  return lock
    .replace(new RegExp(`^compiler_semantics = "${value}"$`, 'm'), '')
    .replace(TOOLCHAIN, '')
    .replace(new RegExp(`^project_config_${representation.member} = "${value}"$`, 'm'), '')
    .replace(new RegExp(`^(path = "lean-toolchain"\\n)${representation.member} = "${value}"$`, 'm'), '$1');
}

function compiler(lock) {
  const representation = lockRepresentation(lock);
  const values = [...lock.matchAll(new RegExp(`^compiler_semantics = "(${valueSource(representation)})"$`, 'gm'))];
  requireThat(values.length === 1 && lock.match(/^compiler_semantics = /gm).length === 1, 'lock compiler identity is missing or ambiguous');
  return values[0][1];
}

// `model_id` is PrismPM's SHA-256 identity. `semantic_id` and `snapshot_id` are
// LexLean's and share one representation; a mixed pair is refused.
function check(value) {
  keys(value, ['entity_count', 'model_id', 'schema', 'semantic_id', 'snapshot_id'], 'check result');
  requireThat(value.schema === 'prismpm/check-result/1' && Number.isSafeInteger(value.entity_count)
    && value.entity_count > 0, 'invalid check result');
  requireThat(hex.test(value.model_id), 'invalid model_id');
  const found = Object.values(REPRESENTATIONS).filter(representation =>
    representation.test(value.semantic_id) && representation.test(value.snapshot_id));
  requireThat(found.length === 1, 'invalid or mixed semantic_id and snapshot_id');
  return found[0];
}

export function validateCapture(capture, expectedCompiler) {
  keys(capture, ['build', 'check', 'lock', 'manifest', 'model', 'snapshot'], 'capture');
  keys(capture.build, ['build_id', 'manifest_path', 'model_path', 'schema', 'semantic_id', 'source_id'], 'build result');
  const snapshot = capture.snapshot;
  keys(capture.manifest, ['files', 'inputs', 'schema'], 'build manifest');
  keys(snapshot, ['compiler_semantics_id', 'language', 'lexicon_closure', 'modules', 'semantic_id', 'source_id', 'spec'], 'snapshot');
  // One representation for the whole record: the snapshot names it, and the
  // check result, the lock, every snapshot digest member and every LexLean
  // identity of the build manifest and the model provenance must share it.
  const representation = representationOf(snapshot);
  requireThat(check(capture.check) === representation, 'mixed identity representations between check result and snapshot');
  requireThat(lockRepresentation(capture.lock) === representation, 'mixed identity representations between lock and snapshot');
  for (const field of ['source_id', 'semantic_id', 'compiler_semantics_id']) requireThat(representation.test(snapshot[field]), `invalid snapshot ${field}`);
  uniform(snapshot.modules, representation, 'snapshot modules');
  uniform(snapshot.lexicon_closure, representation, 'lexicon closure');
  requireThat(snapshot.language === '1.1' && Array.isArray(snapshot.modules) && snapshot.modules.length > 0, 'invalid snapshot');
  requireThat(snapshot.compiler_semantics_id === expectedCompiler && compiler(capture.lock) === expectedCompiler,
    'unexpected compiler identity');
  requireThat(representation.of(`${canonical(snapshot)}\n`) === capture.check.snapshot_id, 'snapshot digest differs from check');
  requireThat(snapshot.semantic_id === capture.check.semantic_id && snapshot.semantic_id === capture.build.semantic_id
    && snapshot.source_id === capture.build.source_id, 'snapshot identity differs from check/build');
  requireThat(capture.build.schema === 'prismpm/build-result/1'
    && sha(canonical(capture.manifest.inputs)) === capture.build.build_id, 'build identity differs from manifest');
  requireThat(capture.manifest.schema === 'prismpm/build-manifest/1'
    && capture.manifest.inputs.schema === 'prismpm/build-inputs/1'
    && capture.manifest.inputs.lexlean_semantic_id === snapshot.semantic_id
    && capture.manifest.inputs.lexlean_source_id === snapshot.source_id, 'build manifest snapshot identity differs');
  requireThat(!Object.hasOwn(capture.manifest.inputs, 'lexlean_build_id')
    || representation.test(capture.manifest.inputs.lexlean_build_id), 'mixed identity representations in build manifest inputs');
  requireThat(capture.model.schema === 'prismpm/model-document/1'
    && sha(canonical(capture.model)) === capture.check.model_id
    && capture.manifest.inputs.model_id === capture.check.model_id, 'model digest differs from check/build');
  keys(capture.model.provenance, ['compiler_semantics_id', 'emitter_semantics_id', 'facet_packages', 'semantic_id', 'snapshot_id', 'source_id'], 'model provenance');
  for (const field of ['compiler_semantics_id', 'semantic_id', 'source_id']) {
    requireThat(capture.model.provenance[field] === snapshot[field], `model provenance ${field} differs`);
  }
  requireThat(capture.model.provenance.snapshot_id === capture.check.snapshot_id
    && hex.test(capture.model.provenance.emitter_semantics_id)
    && capture.model.provenance.emitter_semantics_id === capture.manifest.inputs.emitter_semantics_id,
  'model provenance snapshot/emitter differs');
  // A facet package's content identity is LexLean's tree identity of that package.
  requireThat(Array.isArray(capture.model.provenance.facet_packages)
    && capture.model.provenance.facet_packages.every(row => representation.test(row?.content_id)),
  'mixed identity representations in model facet packages');
  const rows = capture.manifest.files;
  requireThat(Array.isArray(rows) && new Set(rows.map(row => row.path)).size === rows.length,
    'duplicate or missing build manifest rows');
  for (const [path, value] of [['lexlean/snapshot.json', snapshot], ['model.prism.json', capture.model]]) {
    const row = rows.find(row => row.path === path);
    const bytes = canonical(value) + (path === 'lexlean/snapshot.json' ? '\n' : '');
    requireThat(row && row.sha256 === sha(bytes) && row.byte_length === Buffer.byteLength(bytes),
      `${path} differs from build manifest`);
  }
  return snapshot;
}

export function captureProjection(envelope, checkPath, buildPath, outputPath) {
  const result = document(buildPath, true);
  requireThat(hex.test(result.build_id), 'invalid build path identity');
  const base = `.prism/build/${result.build_id}`;
  requireThat(result.manifest_path === `${base}/manifest.json` && result.model_path === `${base}/model.prism.json`,
    'unexpected bootstrap artifact location');
  const manifest = document(confined(envelope, result.manifest_path));
  requireThat(Array.isArray(manifest.files) && manifest.files.length <= 4096, 'invalid manifest file closure');
  const names = new Set();
  for (const row of manifest.files) {
    keys(row, ['byte_length', 'kind', 'path', 'sha256'], 'manifest row');
    requireThat(hex.test(row.sha256) && Number.isSafeInteger(row.byte_length) && row.byte_length >= 0,
      'invalid manifest artifact identity');
    requireThat(!names.has(row.path), 'duplicate manifest artifact');
    names.add(row.path);
    const bytes = regular(confined(envelope, `${base}/${row.path}`));
    requireThat(bytes.length === row.byte_length && sha(bytes) === row.sha256, 'manifest artifact bytes differ');
  }
  names.add('manifest.json');
  const actual = [];
  function walk(path, prefix = '') {
    for (const entry of readdirSync(path, { withFileTypes: true })) {
      const relative = `${prefix}${entry.name}`;
      if (entry.isDirectory()) walk(join(path, entry.name), `${relative}/`);
      else {
        requireThat(entry.isFile() && !entry.isSymbolicLink(), 'unsupported artifact kind');
        actual.push(relative);
      }
    }
  }
  walk(confined(envelope, base));
  requireThat(canonical(actual.sort(order)) === canonical([...names].sort(order)), 'artifact closure differs from manifest');
  const capture = {
    build: result,
    check: document(checkPath, true),
    lock: regular(join(envelope, 'lexlean.lock')).toString('utf8'),
    manifest,
    model: document(confined(envelope, result.model_path)),
    snapshot: document(confined(envelope, `${base}/lexlean/snapshot.json`), true)
  };
  validateCapture(capture, compiler(capture.lock));
  const representation = representationOf(capture.snapshot);
  for (const module of capture.snapshot.modules) {
    requireThat(representation.of(regular(confined(envelope, module.source.path))) === module.source[representation.member],
      'snapshot source digest differs from projection file');
  }
  writeFileSync(outputPath, canonical(capture));
}

// The cross-representation rule of `prismpm/bootstrap-evidence/3`.
//
// The prior SDK writes LexLean's identities as SHA-256 and the current SDK
// writes them as kappa. Two identities of different representations are never
// compared as text and are never excused. They name the same content only
// where one preimage is exhibited for both: the bytes are read once, their
// SHA-256 must equal the prior record's identity, and their kappa must equal
// the current record's. Where LexLean changed the recipe with the hash, the
// preimage is the input of both recipes:
//   module source     the source file's bytes
//   workspace file    the workspace file's bytes
//   package manifest  the package's `lexicon.toml`
//   package tree      the package's `lexicon.toml` and `entries/` files, framed
//                     as `lexlean-tree-v1` for SHA-256 and `lexlean-tree-v2` for
//                     kappa: the recipe name and a zero byte, then for each file
//                     in path byte order a 4-byte big-endian path length, the
//                     path, an 8-byte big-endian byte length and the bytes
//   entry signature   the canonical alpha-renamed text of the entry's
//                     `signature`
// A facet package's content identity is that package's tree identity. The
// format names `lexlean/lock/1` and `/3`, `lexlean/semantic-snapshot/1` and
// `/3`, `lexlean/lexicon-closure/1` and `/2` map one to one. The prior record
// is translated by this rule and must then equal the current record exactly,
// so every member compared between two records of one representation is still
// compared. An identity member with no rule here, a missing preimage and a
// preimage whose SHA-256 is not the prior identity are refused. What may
// differ is unchanged: the compiler identity, the Lean toolchain, the project
// configuration digest, the `lean-toolchain` digest, and the bound source,
// semantic, snapshot and emitter identities.
function treeCarrier(recipe, rows) {
  const parts = [Buffer.from(`${recipe}\0`)];
  for (const [path, bytes] of rows) {
    const name = Buffer.from(path);
    const frame = Buffer.alloc(12 + name.length);
    frame.writeUInt32BE(name.length, 0);
    name.copy(frame, 4);
    frame.writeBigUInt64BE(BigInt(bytes.length), 4 + name.length);
    parts.push(frame, bytes);
  }
  return Buffer.concat(parts);
}

// LexLean hashes a signature as its canonical text with binders renamed `x0`,
// `x1`, ... in binding order: a binder is in scope after its own type, a `let`
// name for its type, value and body. A text this printer does not write as
// the compilers do has no common preimage and is refused by the comparison.
function canonicalSignature(text) {
  const tokens = text.match(/[()]|[^\s()]+/g) ?? [];
  let next = 0;
  const read = depth => {
    requireThat(depth <= 1024 && next < tokens.length && tokens[next] !== ')', 'malformed lexicon entry signature');
    const token = tokens[next++];
    if (token !== '(') return token;
    const list = [];
    while (tokens[next] !== ')') list.push(read(depth + 1));
    next += 1;
    return list;
  };
  const tree = read(0);
  requireThat(next === tokens.length, 'malformed lexicon entry signature');
  let counter = 0;
  const scope = [];
  const show = node => {
    if (!Array.isArray(node)) return node;
    const [head] = node;
    if ((head === 'pi' || head === 'lam') && node.length === 3 && Array.isArray(node[1])) {
      const depth = scope.length;
      const binders = node[1].map(binder => {
        requireThat(Array.isArray(binder) && binder.length === 3 && typeof binder[0] === 'string' && typeof binder[1] === 'string',
          'malformed lexicon entry signature');
        const shown = `x${counter++}`;
        const type = show(binder[2]);
        scope.push([binder[1], shown]);
        return `(${binder[0]} ${shown} ${type})`;
      });
      const body = show(node[2]);
      scope.length = depth;
      return `(${head} (${binders.join(' ')}) ${body})`;
    }
    if (head === 'let' && node.length === 5 && typeof node[1] === 'string') {
      const depth = scope.length;
      const shown = `x${counter++}`;
      scope.push([node[1], shown]);
      const out = `(let ${shown} ${show(node[2])} ${show(node[3])} ${show(node[4])})`;
      scope.length = depth;
      return out;
    }
    if (head === 'local' && node.length === 2 && typeof node[1] === 'string') {
      const found = scope.findLast(([name]) => name === node[1]);
      return `(local ${found ? found[1] : node[1]})`;
    }
    return `(${node.map(show).join(' ')})`;
  };
  return show(tree);
}

function packageRows(preimages, id, version) {
  const rows = preimages?.packages instanceof Map ? preimages.packages.get(`${id}@${version}`) : undefined;
  requireThat(Array.isArray(rows) && rows.length > 0 && rows.every(row => Array.isArray(row) && row.length === 2
    && typeof row[0] === 'string' && Buffer.isBuffer(row[1]) && (row[0] === 'lexicon.toml' || row[0].startsWith('entries/'))),
  `missing preimage for lexicon package ${id}@${version}`);
  requireThat(rows.every((row, index) => index === 0 || order(rows[index - 1][0], row[0]) < 0)
    && rows.some(row => row[0] === 'lexicon.toml'), `unordered or incomplete preimage for lexicon package ${id}@${version}`);
  return rows;
}

// Translates the identities of a SHA-256 record to kappa through exhibited
// preimages, and records each pair it bound.
function bridge(preimages) {
  const from = REPRESENTATIONS.sha256, to = REPRESENTATIONS.kappa;
  const pairs = [];
  const packages = new Map();
  const bind = (kind, name, prior, priorBytes, currentBytes = priorBytes) => {
    requireThat(from.test(prior) && sha(priorBytes) === prior, `no common preimage for ${kind} ${name}`);
    const current = kappa(currentBytes);
    pairs.push({ current, kind, name, prior });
    return current;
  };
  const file = (kind, path, prior) => {
    const bytes = preimages?.files instanceof Map ? preimages.files.get(path) : undefined;
    requireThat(Buffer.isBuffer(bytes), `missing preimage for ${kind} ${path}`);
    return bind(kind, path, prior, bytes);
  };
  const lexiconPackage = (id, version, manifest, tree) => {
    const name = `${id}@${version}`;
    if (!packages.has(name)) {
      const rows = packageRows(preimages, id, version);
      packages.set(name, {
        manifest: [manifest, bind('package manifest', name, manifest, rows.find(row => row[0] === 'lexicon.toml')[1])],
        rows,
        tree: [tree, bind('package tree', name, tree, treeCarrier(from.tree, rows), treeCarrier(to.tree, rows))]
      });
    }
    const bound = packages.get(name);
    requireThat(bound.manifest[0] === manifest && bound.tree[0] === tree, `lexicon package ${name} has two prior identities`);
    return bound;
  };
  const signature = (bound, name, id, prior) => {
    const path = `entries/${id.replaceAll('.', '/')}.toml`;
    const entry = bound.rows.find(row => row[0] === path);
    requireThat(entry, `missing preimage for entry signature ${name}::${id}`);
    // The signature is a member of the entry's root table, written before its first table header.
    const lines = entry[1].toString('utf8').split('\n');
    const header = lines.findIndex(line => line.startsWith('['));
    const top = lines.slice(0, header < 0 ? lines.length : header).filter(line => /^signature\s*=/.test(line));
    requireThat(top.length === 1 && /^signature = "(?:[^"\\]|\\["\\])*"$/.test(top[0]), `no single canonical signature for ${name}::${id}`);
    return bind('entry signature', `${name}::${id}`, prior, Buffer.from(canonicalSignature(top[0].slice('signature = "'.length, -1).replace(/\\(["\\])/g, '$1'))));
  };
  const lock = projected => {
    const lines = projected.split('\n'), out = [];
    let table = '', row = {};
    for (let index = 0; index < lines.length; index += 1) {
      const line = lines[index];
      const member = line.match(/^([A-Za-z0-9_-]+) = "((?:[^"\\]|\\.)*)"$/);
      if (line === `spec = "${from.lock}"`) out.push(`spec = "${to.lock}"`);
      else if (line.startsWith('[')) { table = line; row = {}; out.push(line); }
      else if (!member || !member[1].includes('sha256')) { if (member) row[member[1]] = member[2]; out.push(line); }
      else if (table === '[[workspace_file]]' && member[1] === 'sha256' && typeof row.path === 'string') {
        out.push(`kappa = "${file('workspace file', row.path, member[2])}"`);
      } else {
        // A package row holds its tree identity and then its manifest identity.
        const manifest = lines[index + 1]?.match(/^manifest_sha256 = "([0-9a-f]{64})"$/);
        requireThat(table === '[[package]]' && member[1] === 'tree_sha256' && manifest
          && typeof row.id === 'string' && typeof row.version === 'string', `no common-preimage rule for lock identity ${member[1]}`);
        const bound = lexiconPackage(row.id, row.version, manifest[1], member[2]);
        out.push(`tree_kappa = "${bound.tree[1]}"`, `manifest_kappa = "${bound.manifest[1]}"`);
        index += 1;
      }
    }
    const translated = out.join('\n');
    requireThat(!translated.includes('sha256'), 'lock identity without a common-preimage rule');
    return translated;
  };
  const snapshot = value => {
    const { source_id, semantic_id, compiler_semantics_id, ...content } = structuredClone(value);
    requireThat(content.spec === from.snapshot && content.lexicon_closure !== null && typeof content.lexicon_closure === 'object'
      && content.lexicon_closure.spec === from.closure && Array.isArray(content.lexicon_closure.packages), 'invalid lexicon closure');
    content.spec = to.snapshot;
    content.lexicon_closure.spec = to.closure;
    for (const row of content.lexicon_closure.packages) {
      requireThat(row !== null && typeof row === 'object' && typeof row.id === 'string' && typeof row.version === 'string'
        && Array.isArray(row.entries), 'invalid lexicon closure package');
      const bound = lexiconPackage(row.id, row.version, row.manifest_sha256, row.tree_sha256);
      delete row.manifest_sha256;
      delete row.tree_sha256;
      row.manifest_kappa = bound.manifest[1];
      row.tree_kappa = bound.tree[1];
      for (const entry of row.entries) {
        if (entry === null || typeof entry !== 'object' || !Object.hasOwn(entry, 'signature_sha256')) continue;
        requireThat(typeof entry.id === 'string', 'invalid lexicon closure entry');
        entry.signature_kappa = signature(bound, `${row.id}@${row.version}`, entry.id, entry.signature_sha256);
        delete entry.signature_sha256;
      }
    }
    for (const module of content.modules) {
      requireThat(module !== null && typeof module === 'object' && module.source !== null && typeof module.source === 'object'
        && typeof module.source.path === 'string', 'invalid snapshot module source');
      module.source.kappa = file('module source', module.source.path, module.source.sha256);
      delete module.source.sha256;
    }
    // Any identity member left in the prior representation has no rule above.
    uniform(content, to, 'translated snapshot');
    return content;
  };
  const facet = row => {
    requireThat(row !== null && typeof row === 'object' && typeof row.package === 'string' && typeof row.version === 'string',
      'invalid model facet package');
    const bound = packages.get(`${row.package}@${row.version}`);
    requireThat(bound && bound.tree[0] === row.content_id, `no common preimage for facet package ${row.package}@${row.version}`);
    return { ...row, content_id: bound.tree[1] };
  };
  return { facet, lock, pairs, snapshot };
}

// The preimages of one prior capture, read from the projection envelope and,
// for the packages LexLean embeds, from the vendored LexLean language tree the
// tracked source manifest binds. Nothing read here is trusted: each is used
// only if its SHA-256 is the identity the prior SDK recorded.
export function preimages(root, envelope, prior) {
  const files = new Map(), packages = new Map();
  const rows = (kind, text) => [...text.matchAll(new RegExp(`^\\[\\[${kind}\\]\\]\\n((?:[^\\n\\[][^\\n]*\\n?)*)`, 'gm'))]
    .map(match => Object.fromEntries([...match[1].matchAll(/^([A-Za-z0-9_-]+) = "((?:[^"\\]|\\.)*)"$/gm)].map(member => [member[1], member[2]])));
  for (const module of prior.snapshot.modules) files.set(module.source.path, regular(confined(envelope, module.source.path)));
  for (const row of rows('workspace_file', prior.lock)) files.set(row.path, regular(confined(envelope, row.path)));
  const language = prior.lock.match(/^language = "([0-9]+\.[0-9]+)"$/m);
  requireThat(language, 'prior lock names no language');
  let builtins;
  for (const row of rows('package', prior.lock)) {
    let directory;
    if (row.kind === 'path') directory = [envelope, row.source];
    else {
      requireThat(row.kind === 'builtin' && row.source === 'embedded', `unsupported lexicon package kind for ${row.id}`);
      builtins ??= rows('builtin_package', regular(confined(root, `vendor/lexlean/language/bootstrap-${language[1]}.toml`)).toString('utf8'));
      const found = builtins.filter(builtin => builtin.id === row.id && builtin.version === row.version);
      requireThat(found.length === 1, `no single embedded lexicon package ${row.id}@${row.version}`);
      directory = [root, `vendor/lexlean/language/${found[0].path}`];
    }
    const list = [['lexicon.toml', regular(confined(directory[0], `${directory[1]}/lexicon.toml`))]];
    const walk = relative => {
      for (const entry of readdirSync(confined(directory[0], `${directory[1]}/${relative}`), { withFileTypes: true })) {
        const name = `${relative}/${entry.name}`;
        if (entry.isDirectory()) walk(name);
        else {
          requireThat(entry.isFile() && !entry.isSymbolicLink(), 'unsupported lexicon package file kind');
          list.push([name, regular(confined(directory[0], `${directory[1]}/${name}`))]);
        }
      }
    };
    walk('entries');
    packages.set(`${row.id}@${row.version}`, list.sort((a, b) => order(a[0], b[0])));
  }
  return { files, packages };
}

export function compare(prior, current, manifest, priorLock, currentLock, exhibited) {
  const before = validateCapture(prior, compiler(priorLock));
  const after = validateCapture(current, compiler(currentLock));
  requireThat(prior.lock === priorLock, 'prior lock differs from accepted source');
  const priorRepresentation = representationOf(before), currentRepresentation = representationOf(after);
  // Two records of one representation are compared member for member. A
  // SHA-256 prior and a kappa current are compared through the bridge. A
  // kappa prior with a SHA-256 current is no supported succession.
  const crossed = priorRepresentation !== currentRepresentation;
  requireThat(!crossed || (priorRepresentation === REPRESENTATIONS.sha256 && currentRepresentation === REPRESENTATIONS.kappa),
    'unsupported succession of identity representations');
  const translate = crossed ? bridge(exhibited) : null;
  const priorProjection = projectionLock(prior.lock);
  requireThat((crossed ? translate.lock(priorProjection) : priorProjection) === projectionLock(current.lock),
    'projection lock changed beyond compiler identity and Lean toolchain');
  const content = snapshot => {
    const { source_id, semantic_id, compiler_semantics_id, ...payload } = snapshot;
    return canonical(payload);
  };
  requireThat((crossed ? canonical(translate.snapshot(before)) : content(before)) === content(after),
    'complete bootstrap semantic content differs');
  const modelContent = (model, facet) => {
    const { source_id, semantic_id, compiler_semantics_id, snapshot_id, emitter_semantics_id, ...provenance } = model.provenance;
    if (facet) provenance.facet_packages = provenance.facet_packages.map(facet);
    return canonical({ ...model, provenance });
  };
  requireThat(modelContent(prior.model, crossed ? translate.facet : null) === modelContent(current.model),
    'complete projected model content differs');
  requireThat(prior.check.entity_count === current.check.entity_count, 'projection entity counts differ');
  const core = before.modules.filter(module => module.name === 'Foundation.Core');
  requireThat(core.length === 1 && Array.isArray(core[0].semantic?.declarations), 'missing manifest semantic module');
  for (const [name, value] of [['sourceManifestSha256Base32', sha256Base32(sha(canonical(manifest)))], ['sourceManifestFileCount', String(manifest.files.length)]]) {
    const declarations = core[0].semantic.declarations.filter(declaration => declaration.name === name);
    requireThat(declarations.length === 1 && canonical(declarations[0]) === canonical(manifestDefinition(name, value)),
      `modeled ${name} differs from complete tracked source manifest`);
  }
  const identity = capture => ({
    capture_digest: digest(canonical(capture)),
    compiler_semantics_id: capture.snapshot.compiler_semantics_id,
    emitter_semantics_id: capture.model.provenance.emitter_semantics_id,
    entity_count: capture.check.entity_count,
    lock_digest: digest(capture.lock),
    model_id: capture.check.model_id,
    result_digest: digest(`${canonical(capture.check)}\n`),
    semantic_id: capture.check.semantic_id,
    snapshot_id: capture.check.snapshot_id,
    source_id: capture.snapshot.source_id
  });
  // The shared digests are of the content both records hold, written in the
  // current record's representation. `identity_bridge` states how the two
  // records were compared and binds every identity pair the bridge exhibited.
  const pairs = crossed ? translate.pairs : [];
  return {
    current: identity(current),
    identity_bridge: { digest: digest(canonical(pairs)), pairs: pairs.length, rule: crossed ? 'common-preimage' : 'same-representation' },
    prior: identity(prior),
    shared_content_digest: digest(content(after)),
    shared_model_digest: digest(modelContent(current.model))
  };
}

function emit(root, work, archiveSha, binarySha, sourceCommit) {
  const envelope = join(work, 'envelope');
  const manifest = document(join(envelope, 'source-manifest.json'));
  requireThat(canonical(manifest) === canonical(sourceManifest(root)), 'tracked source changed during bootstrap');
  const priorLock = execFileSync('git', ['-C', root, 'show', `${sourceCommit}:lexlean.lock`], { maxBuffer: LIMIT }).toString('utf8');
  const prior = document(join(work, 'prior-capture.json'));
  const current = document(join(work, 'current-capture.json'));
  const production = document(join(work, 'production.json'), true);
  // The current SDK checks the projection and the production model with one
  // compiler, so both results hold LexLean's identities in one representation.
  requireThat(check(production) === representationOf(current.snapshot),
    'mixed identity representations between production model and current projection');
  const evidence = {
    bootstrap: { archive_digest: `sha256:${archiveSha}`, binary_digest: `sha256:${binarySha}`, source_commit: sourceCommit, version: '0.2.0' },
    compatibility_projection: compare(prior, current, manifest, priorLock, current.lock, preimages(root, envelope, prior)),
    production_model: { ...production, result_digest: digest(`${canonical(production)}\n`) },
    schema: 'prismpm/bootstrap-evidence/3',
    source_manifest: { digest: digest(canonical(manifest)), file_count: manifest.files.length },
    status: 'passed'
  };
  writeFileSync(join(work, 'evidence.json'), canonical(evidence));
}

export function publish(root, work) {
  const target = join(root, 'target');
  mkdirSync(target, { recursive: true });
  const manifest = document(join(work, 'envelope/source-manifest.json'));
  requireThat(canonical(manifest) === canonical(sourceManifest(root)), 'tracked source changed before evidence publication');
  // Evidence is published last; its digests never authenticate partial inputs.
  for (const [source, name] of [
    ['prior-capture.json', 'bootstrap-prior-capture.json'],
    ['current-capture.json', 'bootstrap-current-capture.json'],
    ['envelope/source-manifest.json', 'bootstrap-source-manifest.json'],
    ['evidence.json', 'bootstrap-evidence.json']
  ]) {
    const destination = join(target, name);
    const temporary = `${destination}.${process.pid}.tmp`;
    writeFileSync(temporary, regular(join(work, source)), { flag: 'wx' });
    renameSync(temporary, destination);
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [command, ...args] = process.argv.slice(2);
  const commands = { prepare: [2, prepare], retarget: [2, retarget], capture: [4, captureProjection], emit: [5, emit], publish: [2, publish] };
  requireThat(commands[command] && args.length === commands[command][0], 'invalid bootstrap evidence arguments');
  commands[command][1](...args);
}
