import { readSemantic, writeSemantic } from './semantic-source.mjs';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, readFileSync, rmSync, symlinkSync, truncateSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { canonical, captureProjection, compare, kappa, preimages, prepare, publish, retarget, sha, sha256Base32, sourceManifest, validateCapture } from './bootstrap-evidence.mjs';
import { historicalInvocation, qemuArguments, RUNTIME, verifyRuntime } from '../sdk/bootstrap/runner.mjs';

const OLD = '4'.repeat(64);
const NEW = '5'.repeat(64);
const lock = compiler => `spec = "lexlean/lock/1"\nlanguage = "1.1"\ncompiler_semantics = "${compiler}"\n`;
const manifest = { files: [{ kind: 'file', path: 'source.lex.tex', sha256: '6'.repeat(64), size: 10 }], schema: 'prismpm/source-manifest/1' };
const base32Vectors = [
  ['zero', '00'.repeat(32), 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA===='],
  ['ff', 'ff'.repeat(32), '777777777777777777777777777777777777777777777777777Q===='],
  ['mixed', '000102030405060708090a0b0c0d0e0f101112131415161718191a1b1c1d1e1f', 'AAAQEAYEAUDAOCAJBIFQYDIOB4IBCEQTCQKRMFYYDENBWHA5DYPQ===='],
  ['regression', '08de670ba6fe6cf458c0f1b07ad948d9fa5030a1462b1e6a2c45572628689084', 'BDPGOC5G7ZWPIWGA6GYHVWKI3H5FAMFBIYVR42RMIVLSMKDISCCA====']
];

test('RFC4648 padded Base32 preserves all 32 SHA256 bytes and rejects malformed digests', () => {
  for (const [, value, expected] of base32Vectors) {
    assert.equal(sha256Base32(value), expected);
    assert.deepEqual(execFileSync('/usr/bin/base32', ['--decode'], { input: expected, timeout: 10000 }), Buffer.from(value, 'hex'));
  }
  for (const invalid of ['', '0'.repeat(63), '0'.repeat(65), 'FF'.repeat(32), 'g'.repeat(64), null, 0]) {
    assert.throws(() => sha256Base32(invalid), /invalid SHA256/);
  }
});

// LexLean's snapshot identity is in the representation the snapshot format names; PrismPM's own stay SHA-256.
function reseal(capture) {
  capture.check.snapshot_id = (capture.snapshot.spec === 'lexlean/semantic-snapshot/3' ? kappa : sha)(`${canonical(capture.snapshot)}\n`);
  capture.check.semantic_id = capture.snapshot.semantic_id;
  capture.build.source_id = capture.snapshot.source_id;
  capture.build.semantic_id = capture.snapshot.semantic_id;
  capture.model.provenance = {
    ...capture.model.provenance,
    compiler_semantics_id: capture.snapshot.compiler_semantics_id,
    semantic_id: capture.snapshot.semantic_id,
    snapshot_id: capture.check.snapshot_id,
    source_id: capture.snapshot.source_id
  };
  capture.check.model_id = sha(canonical(capture.model));
  capture.manifest.inputs = {
    emitter_semantics_id: capture.model.provenance.emitter_semantics_id,
    lexlean_semantic_id: capture.snapshot.semantic_id,
    lexlean_source_id: capture.snapshot.source_id,
    model_id: capture.check.model_id,
    schema: 'prismpm/build-inputs/1'
  };
  capture.build.build_id = sha(canonical(capture.manifest.inputs));
  const base = `.prism/build/${capture.build.build_id}`;
  capture.build.manifest_path = `${base}/manifest.json`;
  capture.build.model_path = `${base}/model.prism.json`;
  capture.manifest.files = [['lexlean/snapshot.json', capture.snapshot], ['model.prism.json', capture.model]]
    .map(([path, value]) => {
      const bytes = canonical(value) + (path === 'lexlean/snapshot.json' ? '\n' : '');
      return { byte_length: Buffer.byteLength(bytes), kind: 'artifact', path, sha256: sha(bytes) };
    });
  return capture;
}

function fixture(compiler = OLD) {
  const definition = (name, value) => ({ body: { kind: 'string', value }, kind: 'definition', name, parameters: [], result: { kind: 'string' } });
  return reseal({
    build: { build_id: '', manifest_path: '', model_path: '', schema: 'prismpm/build-result/1', semantic_id: '', source_id: '' },
    check: { entity_count: 1, model_id: '', schema: 'prismpm/check-result/1', semantic_id: '', snapshot_id: '' },
    lock: lock(compiler),
    manifest: { files: [], inputs: {}, schema: 'prismpm/build-manifest/1' },
    model: { architecture: { components: ['one'] }, provenance: { emitter_semantics_id: '7'.repeat(64), facet_packages: [{ package: 'fixture', content_id: '8'.repeat(64) }] }, schema: 'prismpm/model-document/1' },
    snapshot: {
      compiler_semantics_id: compiler, language: '1.1', lexicon_closure: { packages: ['one'] },
      modules: [{ name: 'Foundation.Core', imports: [], linked_ir: { term: 1, proof: ['refl'] },
        semantic: { declarations: [definition('sourceManifestSha256Base32', sha256Base32(sha(canonical(manifest)))), definition('sourceManifestFileCount', '1')] },
        source: { path: 'source.lex.tex', sha256: sha('source') } }],
      semantic_id: compiler === OLD ? 'a'.repeat(64) : 'b'.repeat(64),
      source_id: compiler === OLD ? 'c'.repeat(64) : 'd'.repeat(64), spec: 'lexlean/semantic-snapshot/1'
    }
  });
}

test('different reviewed compiler identities retain complete semantic and model equality', () => {
  const before = fixture();
  const after = fixture(NEW);
  const evidence = compare(before, after, manifest, lock(OLD), lock(NEW));
  assert.notEqual(evidence.prior.semantic_id, evidence.current.semantic_id);
  assert.notEqual(evidence.prior.snapshot_id, evidence.current.snapshot_id);
  assert.equal(evidence.shared_content_digest.length, 71);
  assert.equal(evidence.shared_model_digest.length, 71);
  assert.deepEqual(evidence.identity_bridge, { digest: `sha256:${sha('[]')}`, pairs: 0, rule: 'same-representation' });
});

test('owning comparison rejects resealed semantic, proof, closure, source, import and nested-field mutations', () => {
  for (const mutate of [
    capture => { capture.snapshot.modules[0].linked_ir.term = 2; },
    capture => { capture.snapshot.modules[0].linked_ir.proof = ['admit']; },
    capture => { capture.snapshot.lexicon_closure.packages.push('extra'); },
    capture => { capture.snapshot.modules[0].source.sha256 = '0'.repeat(64); },
    capture => { capture.snapshot.modules[0].imports.push('Hidden'); },
    capture => { capture.snapshot.modules[0].unrecognized = true; },
    capture => { capture.snapshot.modules.reverse(); capture.snapshot.modules.push(structuredClone(capture.snapshot.modules[0])); }
  ]) {
    const changed = fixture(NEW);
    mutate(changed);
    reseal(changed);
    assert.throws(() => compare(fixture(), changed, manifest, lock(OLD), lock(NEW)), /complete bootstrap semantic content differs/);
  }
});

test('owning comparison rejects projected domain and facet drift after all hashes are resealed', () => {
  for (const mutate of [
    capture => { capture.model.architecture.components = ['different']; },
    capture => { capture.model.provenance.facet_packages[0].content_id = '9'.repeat(64); },
    capture => { capture.model.extra = true; }
  ]) {
    const changed = fixture(NEW);
    mutate(changed);
    reseal(changed);
    assert.throws(() => compare(fixture(), changed, manifest, lock(OLD), lock(NEW)), /complete projected model content differs/);
  }
});

test('owning capture validator rejects stale and substituted provenance or unrecognized envelopes', () => {
  for (const mutate of [
    capture => { capture.check.snapshot_id = '0'.repeat(64); },
    capture => { capture.check.model_id = '0'.repeat(64); },
    capture => { capture.build.source_id = '0'.repeat(64); },
    capture => { capture.manifest.inputs.emitter_semantics_id = '0'.repeat(64); capture.build.build_id = sha(canonical(capture.manifest.inputs)); },
    capture => { capture.manifest.files[0].sha256 = '0'.repeat(64); },
    capture => { capture.manifest.files.push(capture.manifest.files[0]); },
    capture => { capture.check.extra = true; },
    capture => { capture.manifest.extra = true; },
    capture => { capture.check.semantic_id = [capture.check.semantic_id]; },
    capture => { capture.snapshot.extra = true; },
    capture => { capture.snapshot.compiler_semantics_id = '0'.repeat(64); },
    capture => { capture.model.schema = 'unknown'; reseal(capture); },
    capture => { capture.manifest.inputs.schema = 'unknown'; capture.build.build_id = sha(canonical(capture.manifest.inputs)); }
  ]) {
    const changed = fixture();
    mutate(changed);
    assert.throws(() => validateCapture(changed, OLD));
  }
});

test('exact accepted compiler and projection lock changes cannot be caller substitutions', () => {
  assert.throws(() => compare(fixture(), fixture(NEW), manifest, lock('0'.repeat(64)), lock(NEW)), /unexpected compiler/);
  assert.throws(() => compare(fixture(), fixture(NEW), manifest, lock(OLD), lock('0'.repeat(64))), /unexpected compiler/);
  const changed = fixture(NEW);
  changed.lock += 'extra = "changed"\n';
  assert.throws(() => compare(fixture(), changed, manifest, lock(OLD), lock(NEW)), /lock changed beyond compiler/);
  changed.lock = lock(NEW) + `compiler_semantics = "${NEW}"\n`;
  assert.throws(() => compare(fixture(), changed, manifest, lock(OLD), lock(NEW)), /ambiguous/);
});

// A lock as LexLean writes it for a project with a Lean workspace.
const toolchainLock = (compiler, toolchain, config, pin, manifestSha = '9'.repeat(64)) =>
  `spec = "lexlean/lock/1"\nlanguage = "1.1"\ncompiler_semantics = "${compiler}"\n`
  + `project_config_sha256 = "${config}"\nlean_toolchain = "leanprover/lean4:${toolchain}"\n\n`
  + `[[workspace_file]]\npath = "lake-manifest.json"\nsha256 = "${manifestSha}"\n\n`
  + `[[workspace_file]]\npath = "lean-toolchain"\nsha256 = "${pin}"\n`;

test('a Lean toolchain retarget may change only the toolchain, its two digests and the compiler', () => {
  const priorLock = toolchainLock(OLD, 'v4.32.1', 'a'.repeat(64), 'b'.repeat(64));
  const currentLock = toolchainLock(NEW, 'v4.32.2', 'c'.repeat(64), 'd'.repeat(64));
  const before = fixture();
  const after = fixture(NEW);
  before.lock = priorLock;
  after.lock = currentLock;
  compare(before, after, manifest, priorLock, currentLock);
  const drifted = toolchainLock(NEW, 'v4.32.2', 'c'.repeat(64), 'd'.repeat(64), 'e'.repeat(64));
  after.lock = drifted;
  assert.throws(() => compare(before, after, manifest, priorLock, drifted), /lock changed beyond compiler identity and Lean toolchain/);
  const language = currentLock.replace('language = "1.1"', 'language = "1.2"');
  after.lock = language;
  assert.throws(() => compare(before, after, manifest, priorLock, language), /lock changed beyond/);
});

test('retarget rewrites only the project schema name and the two Lean toolchain pins of the envelope to the root', () => {
  const work = mkdtempSync(join(tmpdir(), 'bootstrap-retarget-'));
  try {
    const root = join(work, 'root');
    const envelope = join(work, 'envelope');
    mkdirSync(root);
    mkdirSync(envelope);
    writeFileSync(join(root, 'lexlean.toml'), 'spec = "lexlean/project/2"\nname = "prismpm"\nlanguage = "1.2"\nlean_toolchain = "leanprover/lean4:v4.32.2"\n');
    writeFileSync(join(root, 'lean-toolchain'), 'leanprover/lean4:v4.32.2\n');
    const project = 'spec = "lexlean/project/1"\nname = "prismpm"\nlanguage = "1.1"\nlean_toolchain = "leanprover/lean4:v4.32.1"\nlockfile = "lexlean.lock"\n';
    writeFileSync(join(envelope, 'lexlean.toml'), project);
    writeFileSync(join(envelope, 'lean-toolchain'), 'leanprover/lean4:v4.32.1\n');
    retarget(root, envelope);
    assert.equal(readFileSync(join(envelope, 'lexlean.toml'), 'utf8'), project.replace('v4.32.1', 'v4.32.2').replace('lexlean/project/1', 'lexlean/project/2'));
    assert.equal(readFileSync(join(envelope, 'lean-toolchain'), 'utf8'), 'leanprover/lean4:v4.32.2\n');
    writeFileSync(join(envelope, 'lexlean.toml'), `${project}lean_toolchain = "leanprover/lean4:v4.32.1"\n`);
    assert.throws(() => retarget(root, envelope), /no single Lean toolchain/);
    // The schema name is one line of the root table; a missing or repeated one is not rewritten.
    writeFileSync(join(envelope, 'lexlean.toml'), `${project}spec = "lexlean/project/1"\n`);
    assert.throws(() => retarget(root, envelope), /envelope lexlean.toml names no single project schema/);
    writeFileSync(join(envelope, 'lexlean.toml'), project.replace('spec = "lexlean/project/1"\n', ''));
    assert.throws(() => retarget(root, envelope), /envelope lexlean.toml names no single project schema/);
    // The two project schemas differ in their digest members; a configuration that holds one is not translated.
    for (const member of ['[pdf]\nsha256 = "' + '0'.repeat(64) + '"\n', '[[artifact_source]]\nkappa = "blake3:' + '0'.repeat(64) + '"\n']) {
      writeFileSync(join(envelope, 'lexlean.toml'), project + member);
      assert.throws(() => retarget(root, envelope), /holds a digest that a schema retarget does not translate/);
      assert.equal(readFileSync(join(envelope, 'lexlean.toml'), 'utf8'), project + member);
    }
    writeFileSync(join(envelope, 'lexlean.toml'), project);
    writeFileSync(join(root, 'lexlean.toml'), 'name = "prismpm"\nlean_toolchain = "leanprover/lean4:v4.32.2"\n');
    assert.throws(() => retarget(root, envelope), /root lexlean.toml names no single project schema/);
    assert.equal(readFileSync(join(envelope, 'lexlean.toml'), 'utf8'), project);
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
});

test('modeled manifest digest and count must match the supplied exact source closure', () => {
  const changed = structuredClone(manifest);
  changed.files[0].sha256 = '9'.repeat(64);
  assert.throws(() => compare(fixture(), fixture(NEW), changed, lock(OLD), lock(NEW)), /sourceManifestSha256Base32/);
  const before = fixture();
  const after = fixture(NEW);
  for (const capture of [before, after]) {
    capture.snapshot.modules[0].semantic.declarations[1].body.value = '2';
    reseal(capture);
  }
  assert.throws(() => compare(before, after, manifest, lock(OLD), lock(NEW)), /sourceManifestFileCount/);
});

test('coherently resealed alternate digest encodings and names cannot replace canonical Base32 binding', () => {
  const value = sha256Base32(sha(canonical(manifest)));
  for (const mutate of [
    declaration => { declaration.name = 'sourceManifestDigest'; },
    declaration => { declaration.body.value = `sha256:${sha(canonical(manifest))}`; },
    declaration => { declaration.body.value = value.toLowerCase(); },
    declaration => { declaration.body.value = value.slice(0, -4); },
    declaration => { declaration.body.value = 'A'.repeat(52) + '===='; },
    declaration => { declaration.body.value = value.slice(0, -5) + 'B===='; }
  ]) {
    const before = fixture(), after = fixture(NEW);
    for (const capture of [before, after]) {
      mutate(capture.snapshot.modules[0].semantic.declarations[0]);
      reseal(capture);
    }
    assert.throws(() => compare(before, after, manifest, lock(OLD), lock(NEW)), /sourceManifestSha256Base32/);
  }
});

// Cross-representation fixtures. One set of preimages is the whole content of
// both records: `bridged('sha256', ...)` writes its identities as LexLean
// 0.4.3 and earlier did and `bridged('kappa', ...)` as LexLean 0.4.4 does,
// each computed here from the bytes and independently of the script's bridge.
const label = digit => `blake3:${digit.repeat(64)}`;
const KAPPA_OLD = label('4');
const KAPPA_NEW = label('5');
const SIGNATURE = '(pi ((implicit a (sort prop)) (explicit h (local a))) (let a (sort prop) (local h) (app (const fixture.pkg::keep) (local a) (local free))))';
// Binders are renamed in binding order: a binder is in scope after its own
// type, and a `let` name for its type, value and body.
const CANONICAL_SIGNATURE = '(pi ((implicit x0 (sort prop)) (explicit x1 (local x0))) (let x2 (sort prop) (local x1) (app (const fixture.pkg::keep) (local x2) (local free))))';
const treeCarrier = (recipe, rows) => Buffer.concat([Buffer.from(`${recipe}\0`), ...rows.flatMap(([path, bytes]) => {
  const name = Buffer.from(path), pathLength = Buffer.alloc(4), byteLength = Buffer.alloc(8);
  pathLength.writeUInt32BE(name.length);
  byteLength.writeBigUInt64BE(BigInt(bytes.length));
  return [pathLength, name, byteLength, bytes];
})]);

function world() {
  const source = Buffer.from('\\section{Core}\n');
  const lake = Buffer.from('{"packages":[]}\n');
  const rows = [
    ['entries/pair/intro.toml', Buffer.from(`spec = "lexlean/entry/1"\nid = "pair.intro"\ncategory = "proof-constant"\nsignature = "${SIGNATURE}"\n\n[denotation]\nkind = "lean"\n`)],
    ['entries/word.toml', Buffer.from('spec = "lexlean/entry/1"\nid = "word"\ncategory = "grammar"\n')],
    ['lexicon.toml', Buffer.from('spec = "lexlean/lexicon/1"\nid = "fixture.pkg"\nversion = "1.0.0"\n')]
  ];
  return { files: new Map([['source.lex.tex', source], ['lake-manifest.json', lake]]), lake, packages: new Map([['fixture.pkg@1.0.0', rows]]), rows, source };
}

function bridged(representation, compiler, state = world()) {
  const labelled = representation === 'kappa';
  const of = labelled ? kappa : sha;
  const member = stem => `${stem}${stem ? '_' : ''}${representation}`;
  const id = digit => (labelled ? label(digit) : digit.repeat(64));
  const tree = of(treeCarrier(labelled ? 'lexlean-tree-v2' : 'lexlean-tree-v1', state.rows));
  const packageManifest = of(state.rows.find(row => row[0] === 'lexicon.toml')[1]);
  const definition = (name, value) => ({ body: { kind: 'string', value }, kind: 'definition', name, parameters: [], result: { kind: 'string' } });
  return reseal({
    build: { build_id: '', manifest_path: '', model_path: '', schema: 'prismpm/build-result/1', semantic_id: '', source_id: '' },
    check: { entity_count: 1, model_id: '', schema: 'prismpm/check-result/1', semantic_id: '', snapshot_id: '' },
    lock: `spec = "lexlean/lock/${labelled ? 3 : 1}"\nlanguage = "1.1"\ncompiler_semantics = "${compiler}"\n`
      + `${member('project_config')} = "${id(labelled ? 'c' : 'a')}"\nlean_toolchain = "leanprover/lean4:${labelled ? 'v4.32.2' : 'v4.32.1'}"\n\n`
      + `[[workspace_file]]\npath = "lake-manifest.json"\n${member('')} = "${of(state.lake)}"\n\n`
      + `[[workspace_file]]\npath = "lean-toolchain"\n${member('')} = "${id(labelled ? 'd' : 'b')}"\n\n`
      + '[[package]]\nid = "fixture.pkg"\nversion = "1.0.0"\nkind = "path"\nsource = "language/fixture.pkg"\nrevision = "none"\n'
      + `${member('tree')} = "${tree}"\n${member('manifest')} = "${packageManifest}"\nimports = []\n`,
    manifest: { files: [], inputs: {}, schema: 'prismpm/build-manifest/1' },
    model: { architecture: { components: ['one'] }, provenance: { emitter_semantics_id: '7'.repeat(64), facet_packages: [{ content_id: tree, package: 'fixture.pkg', version: '1.0.0' }] }, schema: 'prismpm/model-document/1' },
    snapshot: {
      compiler_semantics_id: compiler, language: '1.1',
      lexicon_closure: { module: 'Lexicon', packages: [{
        entries: [{ category: 'proof-constant', id: 'pair.intro', [member('signature')]: of(CANONICAL_SIGNATURE) }, { category: 'grammar', id: 'word' }],
        id: 'fixture.pkg', [member('manifest')]: packageManifest, [member('tree')]: tree, version: '1.0.0'
      }], spec: `lexlean/lexicon-closure/${labelled ? 2 : 1}` },
      modules: [{ name: 'Foundation.Core', imports: [], linked_ir: { term: 1, proof: ['refl'] },
        semantic: { declarations: [definition('sourceManifestSha256Base32', sha256Base32(sha(canonical(manifest)))), definition('sourceManifestFileCount', '1')] },
        source: { path: 'source.lex.tex', [member('')]: of(state.source) } }],
      semantic_id: id(compiler === OLD || compiler === KAPPA_OLD ? 'a' : 'b'),
      source_id: id(compiler === OLD || compiler === KAPPA_OLD ? 'c' : 'd'), spec: `lexlean/semantic-snapshot/${labelled ? 3 : 1}`
    }
  });
}

test('a SHA-256 prior and a kappa current are equal only through one exhibited preimage per identity', () => {
  const state = world();
  const before = bridged('sha256', OLD), after = bridged('kappa', KAPPA_NEW);
  const evidence = compare(before, after, manifest, before.lock, after.lock, state);
  // One workspace file, one package manifest, one package tree, one entry signature, one module source.
  assert.equal(evidence.identity_bridge.rule, 'common-preimage');
  assert.equal(evidence.identity_bridge.pairs, 5);
  assert.match(evidence.identity_bridge.digest, /^sha256:[0-9a-f]{64}$/);
  for (const field of ['compiler_semantics_id', 'semantic_id', 'snapshot_id', 'source_id']) {
    assert.match(evidence.prior[field], /^[0-9a-f]{64}$/);
    assert.match(evidence.current[field], /^blake3:[0-9a-f]{64}$/);
  }
  for (const field of ['model_id', 'emitter_semantics_id']) {
    assert.match(evidence.prior[field], /^[0-9a-f]{64}$/);
    assert.match(evidence.current[field], /^[0-9a-f]{64}$/);
  }
  // The shared digests are of the content in the current representation.
  const same = compare(bridged('kappa', KAPPA_OLD), after, manifest, bridged('kappa', KAPPA_OLD).lock, after.lock);
  assert.deepEqual(same.identity_bridge, { digest: `sha256:${sha('[]')}`, pairs: 0, rule: 'same-representation' });
  assert.equal(same.shared_content_digest, evidence.shared_content_digest);
  assert.equal(same.shared_model_digest, evidence.shared_model_digest);
  assert.equal(compare(before, bridged('sha256', NEW), manifest, before.lock, bridged('sha256', NEW).lock).identity_bridge.rule, 'same-representation');
  // No identity of one representation is accepted against the other without its preimage.
  assert.throws(() => compare(before, after, manifest, before.lock, after.lock), /missing preimage/);
  assert.throws(() => compare(before, after, manifest, before.lock, after.lock, { files: state.files, packages: new Map() }), /missing preimage for lexicon package/);
  assert.throws(() => compare(before, after, manifest, before.lock, after.lock, { files: new Map(), packages: state.packages }), /missing preimage for workspace file/);
  // A kappa prior with a SHA-256 current is no supported succession.
  const backward = bridged('kappa', KAPPA_OLD);
  assert.throws(() => compare(backward, bridged('sha256', NEW), manifest, backward.lock, bridged('sha256', NEW).lock, state), /unsupported succession/);
});

test('a tampered identity on either side is refused after every dependent hash is resealed', () => {
  const zero = '0'.repeat(64);
  const closure = capture => capture.snapshot.lexicon_closure.packages[0];
  for (const [mutate, refusal] of [
    [(before, after) => { after.snapshot.modules[0].source.kappa = label('0'); }, /complete bootstrap semantic content differs/],
    [(before, after) => { closure(after).entries[0].signature_kappa = label('0'); }, /complete bootstrap semantic content differs/],
    [(before, after) => { closure(after).tree_kappa = label('0'); }, /complete bootstrap semantic content differs/],
    [(before, after) => { closure(after).manifest_kappa = label('0'); }, /complete bootstrap semantic content differs/],
    [(before, after) => { delete closure(after).entries[0].signature_kappa; }, /complete bootstrap semantic content differs/],
    [(before, after) => { closure(after).entries[1].signature_kappa = kappa(CANONICAL_SIGNATURE); }, /complete bootstrap semantic content differs/],
    [(before, after) => { after.lock = after.lock.replace(/^tree_kappa = .*$/m, `tree_kappa = "${label('0')}"`); }, /projection lock changed beyond/],
    [(before, after) => { after.lock = after.lock.replace(/^manifest_kappa = .*$/m, `manifest_kappa = "${label('0')}"`); }, /projection lock changed beyond/],
    [(before, after) => { after.lock = after.lock.replace(/^(path = "lake-manifest.json"\n)kappa = .*$/m, `$1kappa = "${label('0')}"`); }, /projection lock changed beyond/],
    [(before, after) => { after.model.provenance.facet_packages[0].content_id = label('0'); }, /complete projected model content differs/],
    [before => { before.snapshot.modules[0].source.sha256 = zero; }, /no common preimage for module source source\.lex\.tex/],
    [before => { closure(before).entries[0].signature_sha256 = zero; }, /no common preimage for entry signature fixture\.pkg@1\.0\.0::pair\.intro/],
    [before => { closure(before).tree_sha256 = zero; }, /lexicon package fixture\.pkg@1\.0\.0 has two prior identities/],
    [before => { closure(before).manifest_sha256 = zero; }, /lexicon package fixture\.pkg@1\.0\.0 has two prior identities/],
    [before => { before.lock = before.lock.replace(/^tree_sha256 = .*$/m, `tree_sha256 = "${zero}"`); }, /no common preimage for package tree fixture\.pkg@1\.0\.0/],
    [before => { before.lock = before.lock.replace(/^manifest_sha256 = .*$/m, `manifest_sha256 = "${zero}"`); }, /no common preimage for package manifest fixture\.pkg@1\.0\.0/],
    [before => { before.lock = before.lock.replace(/^(path = "lake-manifest.json"\n)sha256 = .*$/m, `$1sha256 = "${zero}"`); }, /no common preimage for workspace file lake-manifest\.json/],
    [before => { before.model.provenance.facet_packages[0].content_id = zero; }, /no common preimage for facet package fixture\.pkg@1\.0\.0/],
    [(before, after, state) => { state.files.set('source.lex.tex', Buffer.from('changed')); }, /no common preimage for module source/],
    [(before, after, state) => { state.files.set('lake-manifest.json', Buffer.from('changed')); }, /no common preimage for workspace file/],
    [(before, after, state) => { state.rows[1][1] = Buffer.from('changed'); }, /no common preimage for package tree/],
    [(before, after, state) => { state.rows.reverse(); }, /unordered or incomplete preimage/],
    [(before, after, state) => { state.rows.pop(); }, /unordered or incomplete preimage/],
    // An identity member the rule does not name is refused, even when both records agree on it.
    [(before, after) => { before.snapshot.modules[0].extra_sha256 = sha('extra'); after.snapshot.modules[0].extra_kappa = kappa('extra'); }, /mixed identity representations in translated snapshot: extra_sha256/],
    [(before, after) => { before.lock += `extra_sha256 = "${sha('extra')}"\n`; after.lock += `extra_kappa = "${kappa('extra')}"\n`; }, /no common-preimage rule for lock identity extra_sha256/]
  ]) {
    const state = world();
    const before = bridged('sha256', OLD), after = bridged('kappa', KAPPA_NEW);
    mutate(before, after, state);
    reseal(before);
    reseal(after);
    assert.throws(() => compare(before, after, manifest, before.lock, after.lock, state), refusal);
  }
});

test('an entry signature is bridged by its canonical alpha-renamed text and by nothing else', () => {
  const variant = (signature, canonicalText = CANONICAL_SIGNATURE) => {
    const state = world();
    state.rows[0][1] = Buffer.from(state.rows[0][1].toString('utf8').replace(SIGNATURE, signature));
    const before = bridged('sha256', OLD, state), after = bridged('kappa', KAPPA_NEW, state);
    for (const [capture, of, name] of [[before, sha, 'signature_sha256'], [after, kappa, 'signature_kappa']]) {
      capture.snapshot.lexicon_closure.packages[0].entries[0][name] = of(canonicalText);
      reseal(capture);
    }
    return () => compare(before, after, manifest, before.lock, after.lock, state);
  };
  // Renamed binders and other spacing are the same signature.
  variant(SIGNATURE.replaceAll('(local a)', '(local p)').replace('(implicit a ', '(implicit p ').replace('(let a ', '(let  p\t'))();
  // A nested binder is numbered where it is bound, and its scope ends with its body.
  variant('(pi ((explicit f (pi ((explicit y (sort prop))) (local y))) (explicit y (local f))) (lam ((explicit z (local y))) (local z)))',
    '(pi ((explicit x0 (pi ((explicit x1 (sort prop))) (local x1))) (explicit x2 (local x0))) (lam ((explicit x3 (local x2))) (local x3)))')();
  // The text as written, the text with another binding structure and an unbalanced text are not that preimage.
  assert.throws(variant(SIGNATURE, SIGNATURE), /no common preimage for entry signature/);
  assert.throws(variant(SIGNATURE.replace('(local h)', '(local a)')), /no common preimage for entry signature/);
  assert.throws(variant(SIGNATURE.slice(0, -1)), /malformed lexicon entry signature/);
  assert.throws(variant(`${SIGNATURE})`), /malformed lexicon entry signature/);
  // A second signature line, or one below a table header only, is no single signature.
  const line = `signature = "${SIGNATURE}"\n`;
  for (const change of [
    text => text.replace('\n[denotation]', `${line}\n[denotation]`),
    text => `${text.replace(line, '')}${line}`
  ]) {
    const changed = world();
    changed.rows[0][1] = Buffer.from(change(changed.rows[0][1].toString('utf8')));
    const before = bridged('sha256', OLD, changed), after = bridged('kappa', KAPPA_NEW, changed);
    assert.throws(() => compare(before, after, manifest, before.lock, after.lock, changed), /no single canonical signature/);
  }
});

test('one record holds one identity representation and a mixed tuple is refused', () => {
  const state = world();
  const refused = (representation, mutate, refusal) => {
    const capture = bridged(representation, representation === 'kappa' ? KAPPA_NEW : OLD);
    const resealed = mutate(capture);
    if (resealed !== false) reseal(capture);
    assert.throws(() => validateCapture(capture, capture.snapshot.compiler_semantics_id), refusal);
  };
  validateCapture(bridged('kappa', KAPPA_NEW), KAPPA_NEW);
  validateCapture(bridged('sha256', OLD), OLD);
  // The check result: both LexLean identities, or neither.
  refused('kappa', capture => { capture.check.semantic_id = 'b'.repeat(64); return false; }, /invalid or mixed semantic_id and snapshot_id/);
  refused('kappa', capture => { capture.check.snapshot_id = sha(`${canonical(capture.snapshot)}\n`); return false; }, /invalid or mixed semantic_id and snapshot_id/);
  refused('sha256', capture => { capture.check.snapshot_id = kappa(`${canonical(capture.snapshot)}\n`); return false; }, /invalid or mixed semantic_id and snapshot_id/);
  refused('kappa', capture => { capture.check.semantic_id = 'b'.repeat(64); capture.check.snapshot_id = sha(`${canonical(capture.snapshot)}\n`); return false; },
    /mixed identity representations between check result and snapshot/);
  // PrismPM's own identity stays SHA-256 in both.
  refused('kappa', capture => { capture.check.model_id = kappa(canonical(capture.model)); return false; }, /invalid model_id/);
  // The snapshot's own identities and every digest member below it.
  for (const field of ['source_id', 'semantic_id', 'compiler_semantics_id']) {
    // Resealing copies the snapshot's semantic identity to the check result, which is then the first to refuse it.
    const refusal = field === 'semantic_id' ? /invalid or mixed semantic_id and snapshot_id/ : new RegExp(`invalid snapshot ${field}`);
    refused('kappa', capture => { capture.snapshot[field] = '9'.repeat(64); }, refusal);
    refused('sha256', capture => { capture.snapshot[field] = label('9'); }, refusal);
  }
  refused('kappa', capture => { capture.snapshot.modules[0].source = { path: 'source.lex.tex', sha256: sha(state.source) }; },
    /mixed identity representations in snapshot modules: sha256/);
  refused('kappa', capture => { capture.snapshot.modules[0].source.sha256 = sha(state.source); }, /mixed identity representations in snapshot modules: sha256/);
  refused('sha256', capture => { capture.snapshot.modules[0].source.kappa = kappa(state.source); }, /mixed identity representations in snapshot modules: kappa/);
  refused('kappa', capture => { capture.snapshot.modules[0].source.kappa = sha(state.source); }, /invalid snapshot modules identity kappa/);
  refused('sha256', capture => { capture.snapshot.modules[0].source.sha256 = kappa(state.source); }, /invalid snapshot modules identity sha256/);
  refused('kappa', capture => { capture.snapshot.lexicon_closure.packages[0].tree_sha256 = '9'.repeat(64); }, /mixed identity representations in lexicon closure: tree_sha256/);
  refused('kappa', capture => { capture.snapshot.lexicon_closure.packages[0].entries[0].signature_kappa = '9'.repeat(64); }, /invalid lexicon closure identity signature_kappa/);
  refused('sha256', capture => { capture.snapshot.lexicon_closure.packages[0].entries[0].signature_kappa = label('9'); }, /mixed identity representations in lexicon closure: signature_kappa/);
  // The snapshot format names the representation; another format is no record of either.
  refused('kappa', capture => { capture.snapshot.spec = 'lexlean/semantic-snapshot/1'; }, /mixed|invalid/);
  refused('sha256', capture => { capture.snapshot.spec = 'lexlean/semantic-snapshot/3'; }, /mixed|invalid/);
  refused('kappa', capture => { capture.snapshot.spec = 'lexlean/semantic-snapshot/2'; }, /invalid snapshot/);
  // The lock.
  refused('kappa', capture => { capture.lock = bridged('sha256', OLD).lock; }, /mixed identity representations between lock and snapshot/);
  refused('sha256', capture => { capture.lock = bridged('kappa', KAPPA_NEW).lock; }, /mixed identity representations between lock and snapshot/);
  refused('kappa', capture => { capture.lock = capture.lock.replace('project_config_kappa', 'project_config_sha256'); }, /mixed identity representations in lock/);
  refused('sha256', capture => { capture.lock = capture.lock.replace('tree_sha256', 'tree_kappa'); }, /mixed identity representations in lock/);
  refused('kappa', capture => { capture.lock = capture.lock.replace(KAPPA_NEW, '5'.repeat(64)); }, /lock compiler identity is missing or ambiguous/);
  refused('kappa', capture => { capture.lock = capture.lock.replace('lexlean/lock/3', 'lexlean/lock/2'); }, /lock schema is missing, ambiguous or unsupported/);
  // The build manifest and the model provenance.
  refused('kappa', capture => { capture.manifest.inputs.lexlean_build_id = '9'.repeat(64); capture.build.build_id = sha(canonical(capture.manifest.inputs)); return false; },
    /mixed identity representations in build manifest inputs/);
  refused('sha256', capture => { capture.manifest.inputs.lexlean_build_id = label('9'); capture.build.build_id = sha(canonical(capture.manifest.inputs)); return false; },
    /mixed identity representations in build manifest inputs/);
  refused('kappa', capture => { capture.model.provenance.facet_packages[0].content_id = '9'.repeat(64); }, /mixed identity representations in model facet packages/);
  refused('sha256', capture => { capture.model.provenance.facet_packages[0].content_id = label('9'); }, /mixed identity representations in model facet packages/);
  refused('kappa', capture => { capture.model.provenance.semantic_id = 'b'.repeat(64); capture.check.model_id = sha(canonical(capture.model)); return false; });
  // A mixed record is refused as either side of a comparison, with its preimages exhibited.
  const mixed = bridged('kappa', KAPPA_NEW);
  mixed.snapshot.modules[0].source.sha256 = sha(state.source);
  reseal(mixed);
  const before = bridged('sha256', OLD);
  assert.throws(() => compare(before, mixed, manifest, before.lock, mixed.lock, state), /mixed identity representations in snapshot modules/);
});

test('preimages come from the envelope and the vendored language tree, and bridge what both compilers recorded', () => {
  // What the accepted 0.2.0 SDK (LexLean 0.4.3 line, SHA-256) and LexLean 0.4.4 (kappa) each recorded for
  // the embedded language-1.1 package `lexlean.core@1.1.0` and two of its entries.
  const recorded = {
    manifest: ['b40fae762f71fbe14c8f5012adde6ab3033bf17cdb6462ddfee26041e878d567', 'blake3:c78184d5a453da1a8e1388d46c327bd727176eaca86dc68615988754070432bc'],
    tree: ['c2a6e1ec065a2ce4e78db6bcb9ec3d511b5b4f4dc4c6db29f8c914da6d64d012', 'blake3:7ea1dd0a9c5a36e01d2f2962312376aa15066ce01faf174da892093defa6e857'],
    'and-intro': ['3ae5651d6fc8a15bcaba9d07d64ab88cbbabfd966e66953e27a652c892b5b490', 'blake3:66f174265a90264c85706c21249e1990d046b2d107578c4c60ec1f52904a8758'],
    'exists-intro': ['826877f0c5dacbef193c11d1e3e4338883dd1db68a5ec9d73640e4fa6ab856f9', 'blake3:c232b967fed2ac23d20dff7ca7f1fff98f27cbd043b3f906056b9c1f3503e3a4']
  };
  const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
  const envelope = mkdtempSync(join(tmpdir(), 'prismpm-bootstrap-preimage-test.'));
  try {
    const state = world();
    const withCore = (representation, compiler) => {
      const index = representation === 'kappa' ? 1 : 0;
      const capture = bridged(representation, compiler);
      capture.lock += '\n[[package]]\nid = "lexlean.core"\nversion = "1.1.0"\nkind = "builtin"\nsource = "embedded"\nrevision = "compiler-semantics"\n'
        + `tree_${representation} = "${recorded.tree[index]}"\nmanifest_${representation} = "${recorded.manifest[index]}"\nimports = []\n`;
      capture.snapshot.lexicon_closure.packages.push({
        entries: ['and-intro', 'exists-intro'].map(id => ({ category: 'proof-constant', id, [`signature_${representation}`]: recorded[id][index] })),
        id: 'lexlean.core', [`manifest_${representation}`]: recorded.manifest[index], [`tree_${representation}`]: recorded.tree[index], version: '1.1.0'
      });
      return reseal(capture);
    };
    const before = withCore('sha256', OLD), after = withCore('kappa', KAPPA_NEW);
    mkdirSync(join(envelope, 'language/fixture.pkg/entries/pair'), { recursive: true });
    writeFileSync(join(envelope, 'source.lex.tex'), state.source);
    writeFileSync(join(envelope, 'lake-manifest.json'), state.lake);
    writeFileSync(join(envelope, 'lean-toolchain'), 'leanprover/lean4:v4.32.2\n');
    for (const [path, bytes] of state.rows) writeFileSync(join(envelope, 'language/fixture.pkg', path), bytes);
    const run = () => compare(before, after, manifest, before.lock, after.lock, preimages(root, envelope, before));
    const evidence = run();
    assert.deepEqual([evidence.identity_bridge.rule, evidence.identity_bridge.pairs], ['common-preimage', 9]);
    // One changed byte of an envelope package, an added package file, and a changed source are each refused.
    writeFileSync(join(envelope, 'language/fixture.pkg/entries/word.toml'), Buffer.concat([state.rows[1][1], Buffer.from('\n')]));
    assert.throws(run, /no common preimage for package tree fixture\.pkg@1\.0\.0/);
    writeFileSync(join(envelope, 'language/fixture.pkg/entries/word.toml'), state.rows[1][1]);
    writeFileSync(join(envelope, 'language/fixture.pkg/entries/added.toml'), 'spec = "lexlean/entry/1"\n');
    assert.throws(run, /no common preimage for package tree fixture\.pkg@1\.0\.0/);
    rmSync(join(envelope, 'language/fixture.pkg/entries/added.toml'));
    writeFileSync(join(envelope, 'source.lex.tex'), 'changed');
    assert.throws(run, /no common preimage for module source/);
    writeFileSync(join(envelope, 'source.lex.tex'), state.source);
    run();
    // An embedded package the vendored language tree does not hold, and a package kind with no source, have no preimage.
    const unknown = withCore('sha256', OLD);
    unknown.lock = unknown.lock.replace('version = "1.1.0"\nkind = "builtin"', 'version = "9.9.9"\nkind = "builtin"');
    assert.throws(() => preimages(root, envelope, unknown), /no single embedded lexicon package lexlean\.core@9\.9\.9/);
    unknown.lock = before.lock.replace('kind = "builtin"', 'kind = "git"');
    assert.throws(() => preimages(root, envelope, unknown), /unsupported lexicon package kind for lexlean\.core/);
    unknown.lock = before.lock.replace('source = "language/fixture.pkg"', 'source = "../outside"');
    assert.throws(() => preimages(root, envelope, unknown), /noncanonical evidence path/);
  } finally { rmSync(envelope, { recursive: true, force: true }); }
});

for (const route of ['platform-runner', 'explicit-QEMU-diagnostic']) test(`actual pinned 0.2 SDK accepts Base32, rejects raw-08 hex and detects rebuilt tampering (${route})`, { timeout: 120000 }, () => {
  const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
  const work = mkdtempSync(join(tmpdir(), 'prismpm-bootstrap-legacy-test.'));
  const run = (command, args, options = {}) => execFileSync(command, args, { timeout: 30000, maxBuffer: 64 * 1024 * 1024, ...options });
  try {
    const archive = join(root, '.prism/cache/bootstrap/prismpm-0.2.0-x86_64-unknown-linux-gnu.tar.gz');
    assert.equal(sha(readFileSync(archive)), 'f3dd999f5618db154fa06222a06f9de95d86e1dbf683954426ea91c974cbe24c');
    run('tar', ['--extract', '--gzip', '--file', archive, '--directory', work, '--no-same-owner', '--no-same-permissions']);
    const prior = join(work, 'prismpm-0.2.0-x86_64-unknown-linux-gnu/prismpm');
    assert.equal(sha(readFileSync(prior)), 'fed990f31a1cdc5f819f5a99e79bc441c7db11f7c8ea45c748d9cec1097ee8e6');
    const runPrior = args => {
      const invocation = historicalInvocation(prior, args);
      if (route === 'explicit-QEMU-diagnostic') {
        verifyRuntime(RUNTIME, process.arch === 'arm64' ? 'arm64' : 'amd64');
        return run(join(RUNTIME, 'qemu-x86_64-static'), qemuArguments(prior, args), { env: invocation.environment });
      }
      return run(invocation.command, invocation.args, { env: invocation.environment });
    };
    const envelope = join(work, 'envelope');
    mkdirSync(envelope);
    run('git', ['-C', root, 'archive', '--output', join(work, 'source.tar'), 'f378fd3a8dc5711cb4b22cec9ee2f874353628c3']);
    run('tar', ['--extract', '--file', join(work, 'source.tar'), '--directory', envelope]);
    prepare(root, envelope);
    const core = join(envelope, 'stdlib/src/Foundation/Core.lex.tex');
    const coreText = readFileSync(core, 'utf8');
    const payload = readSemantic(coreText);
    for (const [name, value] of base32Vectors) payload.declarations.push({
      body: { kind: 'string', value: sha256Base32(value) }, kind: 'definition', name: `base32Probe_${name}`, parameters: [], result: { kind: 'string' }
    });
    const save = () => { writeFileSync(core, writeSemantic(coreText, payload)); };
    const capture = () => {
      writeFileSync(join(work, 'check.json'), runPrior(['--project', envelope, 'check', '--json']));
      writeFileSync(join(work, 'build.json'), runPrior(['--project', envelope, 'build', '--json']));
      captureProjection(envelope, join(work, 'check.json'), join(work, 'build.json'), join(work, 'capture.json'));
      return JSON.parse(readFileSync(join(work, 'capture.json'), 'utf8'));
    };
    save();
    const accepted = capture();
    const declarations = accepted.snapshot.modules.find(module => module.name === 'Foundation.Core').semantic.declarations;
    for (const [name, value, expected] of base32Vectors) {
      const actual = declarations.find(declaration => declaration.name === `base32Probe_${name}`).body.value;
      assert.equal(actual, expected);
      assert.deepEqual(run('/usr/bin/base32', ['--decode'], { input: actual }), Buffer.from(value, 'hex'));
    }
    const actualManifest = JSON.parse(readFileSync(join(envelope, 'source-manifest.json'), 'utf8'));
    assert.deepEqual(actualManifest, sourceManifest(root));
    const binding = declarations.find(declaration => declaration.name === 'sourceManifestSha256Base32').body.value;
    assert.equal(run('/usr/bin/base32', ['--decode'], { input: binding }).toString('hex'), sha(canonical(actualManifest)));
    compare(accepted, accepted, actualManifest, accepted.lock, accepted.lock);

    const modeledDigest = payload.declarations.find(declaration => declaration.name === 'sourceManifestSha256Base32');
    modeledDigest.body.value = base32Vectors[0][2];
    save();
    const tampered = capture();
    assert.throws(() => compare(tampered, tampered, actualManifest, tampered.lock, tampered.lock), /sourceManifestSha256Base32/);

    modeledDigest.name = 'sourceManifestDigest';
    modeledDigest.body.value = `sha256:${base32Vectors[3][1]}`;
    save();
    assert.throws(() => runPrior(['--project', envelope, 'check', '--json']), error => {
      const result = JSON.parse(error.stdout.toString('utf8'));
      return error.status === 1 && result.diagnostic.code === 'PP2001'
        && result.diagnostic.causes.some(cause => cause.code === 'LLL1003' && cause.message.includes('`08`'));
    });
  } finally { rmSync(work, { recursive: true, force: true }); }
});

for (const [representation, build, source] of [['SHA-256', () => fixture(), 'source'], ['kappa', () => bridged('kappa', KAPPA_NEW), world().source]]) test(`capture reads real artifact closure and rejects file tampering, extra files, and symlinks (${representation})`, () => {
  const root = mkdtempSync(join(tmpdir(), 'prismpm-bootstrap-capture-test.'));
  try {
    const capture = build();
    const base = join(root, `.prism/build/${capture.build.build_id}`);
    mkdirSync(join(base, 'lexlean'), { recursive: true });
    writeFileSync(join(root, 'source.lex.tex'), source);
    writeFileSync(join(root, 'lexlean.lock'), capture.lock);
    writeFileSync(join(root, 'check.json'), `${canonical(capture.check)}\n`);
    writeFileSync(join(root, 'build.json'), `${canonical(capture.build)}\n`);
    for (const [path, value] of [['manifest.json', capture.manifest], ['model.prism.json', capture.model], ['lexlean/snapshot.json', capture.snapshot]]) {
      writeFileSync(join(base, path), canonical(value) + (path === 'lexlean/snapshot.json' ? '\n' : ''));
    }
    const run = () => captureProjection(root, join(root, 'check.json'), join(root, 'build.json'), join(root, 'capture.json'));
    run();
    assert.equal(readFileSync(join(root, 'capture.json'), 'utf8'), canonical(capture));
    writeFileSync(join(root, 'check.json'), canonical(capture.check));
    assert.throws(run, /noncanonical evidence/);
    writeFileSync(join(root, 'check.json'), `${canonical(capture.check).slice(0, -1)},"entity_count":1}\n`);
    assert.throws(run, /noncanonical evidence/);
    writeFileSync(join(root, 'check.json'), `${canonical(capture.check)}\n`);
    writeFileSync(join(root, 'source.lex.tex'), 'tampered');
    assert.throws(run, /snapshot source digest/);
    writeFileSync(join(root, 'source.lex.tex'), source);
    writeFileSync(join(base, 'extra'), 'extra');
    assert.throws(run, /artifact closure/);
    rmSync(join(base, 'extra'));
    writeFileSync(join(base, 'model.prism.json'), '{}');
    assert.throws(run, /artifact bytes/);
    rmSync(join(base, 'model.prism.json'));
    assert.throws(run, /ENOENT/);
    symlinkSync(join(root, 'source.lex.tex'), join(base, 'model.prism.json'));
    assert.throws(run, /symlink/);
    rmSync(join(base, 'model.prism.json'));
    execFileSync('mkfifo', [join(base, 'model.prism.json')]);
    assert.throws(run, /not a bounded regular file/);
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test('preparation rejects untracked helpers and publication rejects changed tracked source without replacing evidence', () => {
  const root = mkdtempSync(join(tmpdir(), 'prismpm-bootstrap-publication-test.'));
  try {
    execFileSync('git', ['init', '--quiet', root]);
    writeFileSync(join(root, 'source'), 'one');
    execFileSync('git', ['-C', root, 'add', 'source']);
    const work = join(root, 'work');
    mkdirSync(join(work, 'envelope'), { recursive: true });
    assert.throws(() => prepare(root, join(work, 'envelope')), /helper is not tracked/);
    writeFileSync(join(work, 'envelope/source-manifest.json'), canonical(sourceManifest(root)));
    mkdirSync(join(root, 'target'));
    writeFileSync(join(root, 'target/bootstrap-evidence.json'), 'old-evidence');
    writeFileSync(join(root, 'source'), 'changed');
    assert.throws(() => publish(root, work), /tracked source changed before evidence publication/);
    assert.equal(readFileSync(join(root, 'target/bootstrap-evidence.json'), 'utf8'), 'old-evidence');
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test('tracked source manifest changes for changed bytes, added tracked paths and symlink targets', () => {
  const root = mkdtempSync(join(tmpdir(), 'prismpm-bootstrap-source-test.'));
  try {
    execFileSync('git', ['init', '--quiet', root]);
    writeFileSync(join(root, 'source'), 'one');
    execFileSync('git', ['-C', root, 'add', 'source']);
    const first = canonical(sourceManifest(root));
    writeFileSync(join(root, 'source'), 'two');
    assert.notEqual(canonical(sourceManifest(root)), first);
    symlinkSync('source', join(root, 'link'));
    execFileSync('git', ['-C', root, 'add', 'link']);
    const second = canonical(sourceManifest(root));
    rmSync(join(root, 'link'));
    symlinkSync('elsewhere', join(root, 'link'));
    assert.notEqual(canonical(sourceManifest(root)), second);
    truncateSync(join(root, 'source'), 0);
    assert.equal(sourceManifest(root).files.find(file => file.path === 'source').size, 0);
    truncateSync(join(root, 'source'), 64 * 1024 * 1024 + 1);
    assert.throws(() => sourceManifest(root), /not a bounded regular file/);
    assert.throws(() => canonical(JSON.parse('{"n":9007199254740993}')), /unsafe JSON integer/);
  } finally { rmSync(root, { recursive: true, force: true }); }
});

function bootstrapLockProbe(source, status = 0) {
  const block = source.match(/^if ! cargo run[^\n]*[\s\S]*?\$root\/vendor\/lexlean\/Cargo\.toml[\s\S]*?^fi$/m);
  assert(block, 'bootstrap must retain its owning LexLean lock command');
  const directory = mkdtempSync(join(tmpdir(), 'prismpm-bootstrap-lock-probe.'));
  try {
    const root = join(directory, 'source with spaces');
    const work = join(directory, 'private work with spaces');
    const bin = join(directory, 'bin');
    const capture = join(directory, 'argv.json');
    mkdirSync(join(root, 'vendor/lexlean'), { recursive: true });
    mkdirSync(join(work, 'envelope'), { recursive: true });
    mkdirSync(bin);
    // Invocation/fault-injection fixture only; it is not a compiler or
    // bootstrap acceptance oracle. Execute the actual unchanged shell block.
    writeFileSync(join(bin, 'cargo'), `#!${process.execPath}\nimport fs from 'node:fs';\nfs.writeFileSync(process.env.CAPTURE, JSON.stringify(process.argv.slice(2)));\nprocess.exit(Number(process.env.PROBE_STATUS));\n`, { mode: 0o755 });
    const script = join(directory, 'lock.sh');
    writeFileSync(script, `set -euo pipefail\nroot=$1\nwork=$2\nenvelope="$work/envelope"\n${block[0]}\n`);
    const result = spawnSync('/bin/bash', [script, root, work], {
      timeout: 10000, maxBuffer: 65536,
      env: { ...process.env, PATH: `${bin}:${process.env.PATH}`, CAPTURE: capture,
        PROBE_STATUS: String(status), CARGO_TARGET_DIR: join(root, 'vendor/lexlean/target') }
    });
    assert.equal(result.error, undefined);
    return { result, argv: JSON.parse(readFileSync(capture, 'utf8')), root, work };
  } finally { rmSync(directory, { recursive: true, force: true }); }
}

function validateBootstrapLockProbe({ result, argv, root, work }) {
  assert.equal(result.status, 0, result.stderr?.toString());
  assert.deepEqual(argv, ['run', '--locked', '--offline', '--quiet', '--manifest-path',
    join(root, 'vendor/lexlean/Cargo.toml'), '--target-dir', join(work, 'lexlean-target'),
    '--', '--project', join(work, 'envelope/lexlean.toml'), 'lock']);
}

test('bootstrap LexLean lock keeps all flags and isolates compilation from the sealed package', () => {
  const source = readFileSync(new URL('./bootstrap-verify.sh', import.meta.url), 'utf8');
  validateBootstrapLockProbe(bootstrapLockProbe(source));
});

test('bootstrap LexLean lock preserves its owning failure boundary', () => {
  const source = readFileSync(new URL('./bootstrap-verify.sh', import.meta.url), 'utf8');
  const { result, argv } = bootstrapLockProbe(source, 77);
  assert.equal(result.status, 1);
  assert.equal(argv.at(-1), 'lock');
});

test('bootstrap LexLean lock regression rejects real target and flag mutations', () => {
  const source = readFileSync(new URL('./bootstrap-verify.sh', import.meta.url), 'utf8');
  for (const [before, after] of [
    [' --locked', ''],
    [' --offline', ''],
    [' --target-dir "$work/lexlean-target"', ''],
    [' --target-dir "$work/lexlean-target"', ' --target-dir "$root/vendor/lexlean/target"']
  ]) {
    assert.equal(source.split(before).length, before.startsWith(' --target-dir') ? 2 : 6);
    const mutated = source.replace(before, after);
    assert.notEqual(mutated, source);
    assert.throws(() => validateBootstrapLockProbe(bootstrapLockProbe(mutated)), { code: 'ERR_ASSERTION' });
  }
});
