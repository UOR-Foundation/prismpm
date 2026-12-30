// One build, one text (src/journey/one-text.mjs): nothing is proved, written or kept of a project saved while it was
// built. Stand-ins judge here; Lean's kernel is not opened.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { kappa } from '../src/blake3.mjs';
import { runInit } from '../src/init-cli.mjs';
import { EXIT, modelBuild, modelBuilt, modelCheck, modelVerify } from '../src/model-cli.mjs';
import { buildKeys, inputFiles, keepModel, keptBuild, keptModel } from '../src/journey/build-cache.mjs';
import { build } from '../src/journey/engine.mjs';
import { projectFiles } from '../src/journey/lexlean-wasm.mjs';
import { beginText, unlessChanged } from '../src/journey/one-text.mjs';
import { pageDigest, readSession, sourceDigest, writeSession } from '../src/journey/project.mjs';
import { VERSION } from '../src/version.mjs';

const quiet = { write() {} };
/** The starter's app alone, with no contract over it. */
async function project() {
  const root = mkdtempSync(join(tmpdir(), 'one-text-'));
  assert.equal(await runInit([root], { out: quiet, err: quiet, cwd: root }), 0);
  for (const name of ['model', 'features', 'template.lock', 'template-contract.json', 'prism.project']) rmSync(join(root, name), { recursive: true, force: true });
  return { root, dir: join(root, 'app'), file: join(root, 'app', 'src', 'App.lex.tex') };
}
const proved = { kernel: 'k', library: 'l', refusal: null, theorems: [{ name: 'App.t', status: 'proved', axioms: [] }] };
/** An engine that judges nothing, reads the project where a real one does, and does `during` between proving and writing. */
const standIn = (during = () => {}, proof = proved) => ({
  keeps: true,
  check: async (dir) => { projectFiles(dir); return { ok: true }; },
  prove: async (dir) => { projectFiles(dir); return { ok: true, theorems: [{ theorem: 't', status: 'proved' }] }; },
  build: async (dir) => {
    during();
    projectFiles(dir);
    const holo = join(dir, 'x.app');
    rmSync(holo, { force: true });
    writeFileSync(join(dir, '.prism-out'), '');
    rmSync(join(dir, '.prism-out'));
    const { mkdirSync } = await import('node:fs');
    mkdirSync(join(dir, '.prism', 'build'), { recursive: true });
    const app = join(dir, '.prism', 'build', 'x.app');
    writeFileSync(app, 'x');
    return { ok: true, app, address: kappa(new TextEncoder().encode('x')), vectors: { passed: 1, total: 1 }, kept: { snapshotBytes: new TextEncoder().encode('{}'), proof, theorems: [{ theorem: 't', status: 'proved' }] } };
  },
});
const keysOf = ({ root, dir }) => buildKeys(root, dir, { salt: 'sources=true' });

test('a build of a project no one saves is kept under the text it read', async () => {
  const p = await project();
  const built = await modelBuild(p.root, { engine: standIn() });
  assert.equal(built.code, EXIT.OK, JSON.stringify(built.report.diagnostics));
  assert.ok(keptModel(p.dir, keysOf(p).model) && keptBuild(p.dir, keysOf(p).build));
  assert.equal(readSession(p.dir).status.lastBuild.text, sourceDigest(p.dir));
});

test('a build is held to the text it began with: a project saved meanwhile gives no build, under either text', async () => {
  const later = (s) => `${s}\n% a later text\n`;
  const cases = {
    'saved before it is written': (p, before) => () => writeFileSync(p.file, later(before)),
    'saved beside the model': (p) => () => writeFileSync(join(p.root, 'prism.toml'), `${readFileSync(join(p.root, 'prism.toml'), 'utf8')}\n# later\n`),
  };
  for (const [name, during] of Object.entries(cases)) {
    const p = await project();
    const before = readFileSync(p.file, 'utf8');
    const toml = readFileSync(join(p.root, 'prism.toml'), 'utf8');
    const keys = keysOf(p);
    const built = await modelBuild(p.root, { engine: standIn(during(p, before)) });
    assert.deepEqual([built.code, built.report.diagnostics.map((d) => d.code)], [EXIT.REFUSED, ['build.changed']], name);
    assert.equal(readSession(p.dir).status.lastBuild, undefined, name);
    const now = keysOf(p);
    writeFileSync(p.file, before);
    writeFileSync(join(p.root, 'prism.toml'), toml);
    assert.deepEqual(keysOf(p), keys);
    for (const k of [keys, now]) assert.deepEqual([keptModel(p.dir, k.model), keptBuild(p.dir, k.build)], [null, null], name);
  }
  // Read while it held another text, and the same as at the start by the end: no comparison of the two ends sees it.
  const p = await project();
  const before = readFileSync(p.file, 'utf8');
  const engine = standIn();
  engine.build = async (dir) => { writeFileSync(p.file, later(before)); try { projectFiles(dir); } catch (error) { writeFileSync(p.file, before); return { ok: false, code: error.code, message: error.message }; } writeFileSync(p.file, before); return standIn().build(dir); };
  const built = await modelBuild(p.root, { engine });
  assert.deepEqual([built.code, built.report.diagnostics.map((d) => d.code), keptModel(p.dir, keysOf(p).model)], [EXIT.REFUSED, ['build.changed'], null]);
});

test('check and verify give no answer for a project saved while they ran, and the same answer as ever when it was not', async () => {
  for (const [verb, ask] of [['check', modelCheck], ['verify', modelVerify]]) {
    const p = await project();
    assert.equal((await modelBuild(p.root, { engine: standIn() })).code, EXIT.OK);
    const before = readFileSync(p.file, 'utf8'), page = join(p.dir, 'view', 'index.html');
    const { prove } = standIn();
    const during = (act) => ({ ...standIn(), prove: async (dir) => { const said = await prove(dir); act(dir); return said; } });
    const codes = (r) => r.report.diagnostics.filter((d) => d.severity === 'error').map((d) => d.code);
    const calm = await ask(p.root, { engine: standIn() });
    assert.ok(!codes(calm).includes('check.changed'), `${verb}: ${codes(calm)}`);
    const acts = {
      'the model saved': () => writeFileSync(p.file, `${before}\n% later\n`),
      'the page saved': () => writeFileSync(page, `${readFileSync(page, 'utf8')}<!-- later -->`),
      'a file of the model new': () => writeFileSync(join(p.dir, 'src', 'New.lex.tex'), 'new'),
      'the model read as another text, then saved back': (dir) => { writeFileSync(p.file, `${before}\n% later\n`); try { projectFiles(dir); } catch { /* held to one text */ } writeFileSync(p.file, before); },
    };
    for (const [name, act] of Object.entries(acts)) {
      const r = await ask(p.root, { engine: during(act) });
      assert.deepEqual([r.code, r.report.ok, codes(r)], [EXIT.REFUSED, false, ['check.changed']], `${verb}: ${name}`);
      assert.match(r.report.diagnostics.at(-1).remediation, /again/);
      writeFileSync(p.file, before);
    }
    const log = await ask(p.root, { engine: during(() => writeFileSync(join(p.root, 'notes.log'), 'x')) });
    assert.deepEqual([log.code, codes(log)], [calm.code, codes(calm)], `${verb}: a log is not of the text`);
  }
});

test('a model is kept only when the kernel record calls every theorem of it proved', async () => {
  const p = await project();
  const { model } = keysOf(p);
  const kept = (proof) => keepModel(p.dir, model, { snapshotBytes: new TextEncoder().encode('{}'), proof, theorems: [] });
  for (const proof of [null, { ...proved, refusal: 'x' }, { ...proved, theorems: [...proved.theorems, { name: 'App.u', status: 'refused', axioms: [] }] }, { ...proved, theorems: [{ name: 'App.t', status: 'unsupported' }] }, { refusal: null }]) {
    assert.equal(kept(proof), false, JSON.stringify(proof));
    assert.equal(keptModel(p.dir, model), null);
  }
  assert.equal(kept(proved), true);
  const whole = await project();
  const built = await modelBuild(whole.root, { engine: standIn(() => {}, { ...proved, theorems: [{ name: 'App.t', status: 'refused', axioms: [] }] }) });
  assert.deepEqual([built.code, keptModel(whole.dir, keysOf(whole).model)], [EXIT.OK, null], 'a build whose record misses a theorem keeps no model');
});

const loan = new URL('../../lean-prover/kernel-path/test/model/loan-snapshot.json', import.meta.url);
const text = existsSync(loan) ? readFileSync(loan, 'utf8') : null;
const reuse = text && { snapshot: JSON.parse(text), snapshotBytes: null, proof: null, theorems: [] };

test('the holo written is recorded under the text it was read from, though a save came while it was written', { skip: !text && 'no lean-prover package beside this one', timeout: 60000 }, async () => {
  const p = await project();
  const source = sourceDigest(p.dir), page = pageDigest(p.dir);
  assert.deepEqual([sourceDigest(p.dir, projectFiles(p.dir)), pageDigest(p.dir, projectFiles(p.dir))], [source, page], 'read once or read from disk, one name');
  const session = { status: {} };
  const log = (line) => { if (line.startsWith("Writing the app's holo")) writeFileSync(p.file, `${readFileSync(p.file, 'utf8')}\n% later\n`); };
  const built = await build(p.dir, session, { reuse, log, sources: false });
  assert.equal(built.ok, true, built.message);
  assert.notEqual(sourceDigest(p.dir), source);
  assert.deepEqual([session.status.built.text, session.status.built.page], [source, page]);
});

test('a log, or an editor\'s own file, written while a build runs changes nothing', async () => {
  const p = await project();
  const log = join(p.root, 'build.log'), swap = join(p.dir, 'src', '.App.lex.tex.swp');
  writeFileSync(log, 'started\n');
  const built = await modelBuild(p.root, { engine: standIn(() => { writeFileSync(log, 'and more\n'); writeFileSync(swap, 'x'); }) });
  assert.equal(built.code, EXIT.OK, JSON.stringify(built.report.diagnostics));
});

test('a file the model, the page, the contract or a register names is of the text', async () => {
  const p = await project();
  const put = (path, text) => { mkdirSync(dirname(join(p.root, path)), { recursive: true }); writeFileSync(join(p.root, path), text); };
  put('app/lexlean.toml', `${readFileSync(join(p.dir, 'lexlean.toml'), 'utf8')}\n[[lexicon_source]]\npackage = "own"\nkind = "path"\npath = "words/own"\n`);
  put('model/authorities.toml', '[[authority]]\nid = "A-1"\nartifact = "corpus/a.bin"\n');
  put('template.lock', '{"policy_files":[{"path":"AGENTS.md"}]}');
  for (const path of ['app/words/own/a.toml', 'corpus/a.bin', 'AGENTS.md', 'app/view/app.js', 'app/language/x/a.toml', 'model/ids.toml.txt', 'features/suites/a.feature', 'tests/a.rs', 'prism.toml', 'app/lexlean.lock', 'app/src/New.lex.tex']) {
    const text = beginText(p.root, p.dir, {});
    put('notes.log', path);
    assert.equal(text.isChanged(), false, 'a log is not');
    put(path, `${path} one`);
    assert.equal(text.isChanged(), true, path);
  }
});

test('a file gone or held for a moment is a project being saved, and one of another folder is not', async () => {
  const p = await project();
  const missing = (at) => () => { throw Object.assign(new Error('held'), { code: 'EBUSY', path: at }); };
  assert.equal(await unlessChanged(p.root, missing(p.file)), null);
  await assert.rejects(unlessChanged(p.root, missing(join(p.root, '..', 'elsewhere'))), /held/);
  const built = await modelBuild(p.root, { engine: { ...standIn(), prove: missing(p.file) } });
  assert.deepEqual([built.code, built.report.diagnostics.map((d) => d.code)], [EXIT.REFUSED, ['build.changed']]);
});

test('the cache and the record of the last build have a new format, so the first build after an update runs whole', async () => {
  const p = await project();
  // A key of format 1: "build-cache/1", the version, the salt, and each file framed by its path and length.
  const first = (files, version) => kappa(new Uint8Array(Buffer.concat([Buffer.from(`prism-code/build-cache/1\0${version}\0sources=true\0`), ...files.flatMap((f) => { const b = readFileSync(join(p.root, f)); return [Buffer.from(`${f}\0${b.length}\0`), b]; })])));
  const files = inputFiles(p.root), model = files.filter((f) => !/^app\/(view|design)\/|^app\/DESIGN\.md$/.test(f));
  for (const version of ['0.0.1', VERSION]) {
    const old = first(model, version);
    keepModel(p.dir, old, { snapshotBytes: new TextEncoder().encode('{}'), proof: proved, theorems: [] });
    assert.ok(keptModel(p.dir, old), 'it is there, under its own key');
    assert.equal(keptModel(p.dir, keysOf(p).model), null, version);
  }
  assert.equal((await modelBuild(p.root, { engine: standIn() })).report.summary.reused, undefined);
  // The record of the last build names its text `text`; `source` was format 1.
  const holo = join(p.dir, '.prism', 'build', 'x.holo');
  writeFileSync(holo, 'x');
  const session = readSession(p.dir), source = sourceDigest(p.dir), address = kappa(new TextEncoder().encode('x'));
  const record = (name) => { session.status = { built: { [name]: source, page: pageDigest(p.dir), path: holo, address }, lastBuild: { [name]: source, result: { ok: true, address } } }; writeSession(p.dir, session); return modelBuilt(p.root); };
  assert.equal(await record('source'), null);
  assert.ok(await record('text'));
});

test('verify takes a rule app for the build of the model only by the text its build recorded', async () => {
  const p = await project();
  const path = join(p.dir, '.prism', 'build', 'x.rule-app.json'), source = sourceDigest(p.dir), address = kappa(new TextEncoder().encode('x'));
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, 'x');
  const verified = async (status) => {
    writeSession(p.dir, { ...readSession(p.dir), status: { ruleApp: { path, address }, ...status } });
    return (await modelVerify(p.root, { engine: standIn() })).report.diagnostics.map((d) => d.code);
  };
  const ok = { result: { ok: true, address } };
  assert.ok((await verified({ kernelChecked: { source } })).includes('verify.stale'), 'proved is not built');
  assert.ok((await verified({ kernelChecked: { source }, lastBuild: { source, ...ok } })).includes('verify.stale'));
  assert.ok(!(await verified({ lastBuild: { text: source, ...ok } })).includes('verify.stale'));
});

test('two builds of one project at once each write a whole holo, and leave nothing beside it', { skip: !text && 'no lean-prover package beside this one', timeout: 60000 }, async () => {
  const p = await project();
  const both = await Promise.all([false, true].map((sources) => build(p.dir, { status: {} }, { reuse, sources })));
  assert.deepEqual(both.map((b) => b.ok), [true, true], both.map((b) => b.message).join('\n'));
  assert.notEqual(both[0].address, both[1].address, 'the two are not one holo');
  assert.ok(both.some((b) => b.address === kappa(new Uint8Array(readFileSync(b.holo)))));
  assert.deepEqual(readdirSync(join(p.dir, '.prism', 'build')).filter((n) => !n.endsWith('.holo')), []);
});
