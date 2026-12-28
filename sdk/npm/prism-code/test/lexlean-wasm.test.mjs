// LexLean's front end as WebAssembly (docs/proposals/canonical-serverless-build.md, Phase 3): pinned bytes only, the
// front end on every route, with no hosted verifier to fall back to, and, with the real module, a rule app
// checked, read from its semantic snapshot and proved by Lean's kernel on this machine with no Docker and no server.
// The module is the package's own pinned one (wasm/pinned, kept gzipped) and the rule app its rule-app starter:
// PRISM_LEXLEAN_WASM names another build of LexLean to try and PRISM_LEXLEAN_PROJECT another rule app. The
// end-to-end case always runs; a named module or project that is not there fails it.
// The package's own LexLean projects are held to the same module: the ones it must read, it reads; the others
// are older evidence that says which Lean proved it. A project moved to another LexLean without the pin fails here.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { kappa } from '../src/blake3.mjs';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gunzipSync } from 'node:zlib';
import { LEXLEAN_WASM, ensureLexleanWasm, hasLexleanWasm, lexleanWasmFile, projectFiles, runLexleanWasm, wasmCheck, wasmSnapshot } from '../src/journey/lexlean-wasm.mjs';
import { modelFiles } from '../src/journey/model-files.mjs';
import { startApp } from '../src/journey/project.mjs';
import { withShippedLexicon } from '../src/journey/relock.mjs';
import { shippedLexicon, writeTemplate } from '../src/journey/template.mjs';
import { lexiconEntries } from '../src/contract.mjs';
import { frontendWhere, proverWhere } from '../src/journey/frontend.mjs';
import { runWasi } from '../src/journey/wasi-memory.mjs';
import { ruleTable, tableWords } from '../src/journey/rule-table.mjs';
import { kernelProve } from '../src/journey/kernel-prove.mjs';

process.env.PRISM_KERNEL_DIR = fileURLToPath(new URL('./fixtures/kernel/', import.meta.url));
const scratch = () => mkdtempSync(join(tmpdir(), 'prism-lexlean-wasm-'));

test('the front end is LexLean as WebAssembly, always: PRISM_CODE_TIER=hosted is ignored, and with no LexLean here the step is refused', () => {
  const yes = () => true;
  const no = () => false;
  const offline = { PRISM_CODE_TIER: 'offline' };
  const hosted = { PRISM_CODE_TIER: 'hosted' };
  assert.equal(frontendWhere({ env: {}, hasWasm: yes }), 'wasm');
  assert.equal(frontendWhere({ env: offline, hasWasm: yes }), 'wasm');
  assert.equal(frontendWhere({ env: hosted, hasWasm: yes }), 'wasm');
  assert.throws(() => frontendWhere({ env: {}, hasWasm: no }), { code: 'build.frontend-unavailable' }, 'with no LexLean here, nothing is sent');
  assert.throws(() => frontendWhere({ env: offline, hasWasm: no }), { code: 'build.frontend-unavailable' });
  assert.throws(() => frontendWhere({ env: hosted, hasWasm: no }), { code: 'build.frontend-unavailable' });
  // An app's own theorems are proved by Lean's kernel in this process, whatever is set.
  assert.equal(proverWhere(), 'kernel');
  assert.equal(proverWhere({ env: offline }), 'kernel');
  assert.equal(proverWhere({ env: hosted }), 'kernel');
});

test('planted defect: a module whose bytes are not the pinned ones is refused, kept or named', async () => {
  const dir = scratch();
  const good = new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0]);
  const pin = { kappa: kappa(good), bytes: good.length, url: null };
  const file = join(dir, 'lexlean.wasm');
  writeFileSync(file, good);
  assert.equal(lexleanWasmFile({ env: { PRISM_LEXLEAN_WASM: file }, pin }), file);
  writeFileSync(file, new Uint8Array([...good, 0]));
  assert.throws(() => lexleanWasmFile({ env: { PRISM_LEXLEAN_WASM: file }, pin }), { code: 'lexlean.wasm-mismatch' });
  assert.equal(hasLexleanWasm({ env: { PRISM_LEXLEAN_WASM: file }, pin }), false);
  // Nothing on this machine, and nowhere pinned to fetch it from: refused by name, and nothing is asked of the network.
  let asked = 0;
  await assert.rejects(ensureLexleanWasm({ env: { PRISM_HOME: dir }, pin, fetch: async () => (asked++, new Response('')) }), { code: 'lexlean.wasm-unavailable' });
  assert.equal(asked, 0);
  // A fetched module is kept only when it has the pinned address.
  const { gzipSync } = await import('node:zlib');
  const served = { ...pin, url: 'https://raw.githubusercontent.com/someone/somewhere/0123456789abcdef0123456789abcdef01234567/lexlean.wasm.gz' };
  await assert.rejects(ensureLexleanWasm({ env: { PRISM_HOME: dir }, pin: served, fetch: async () => new Response(gzipSync(new Uint8Array([1, 2, 3]))) }), { code: 'lexlean.wasm-mismatch' });
  // Kept once per machine in the pinned store, by its BLAKE3 label.
  const kept = join(dir, 'kappa', 'pinned', pin.kappa.slice(7, 9), pin.kappa.slice(9));
  assert.equal(existsSync(kept), false);
  assert.equal(await ensureLexleanWasm({ env: { PRISM_HOME: dir }, pin: served, fetch: async () => new Response(gzipSync(good)) }), kept);
  // Kept as served, gzipped (4 MB in place of 19 for the real module), under the label of the decoded module.
  const gz = gzipSync(good);
  const zipped = { ...served, encoding: 'gzip', encodedBytes: gz.length };
  const zhome = scratch();
  const keptGz = await ensureLexleanWasm({ env: { PRISM_HOME: zhome }, pin: zipped, fetch: async () => new Response(gz) });
  assert.equal(keptGz, join(zhome, 'kappa', 'pinned', pin.kappa.slice(7, 9), pin.kappa.slice(9)));
  assert.deepEqual(new Uint8Array(readFileSync(keptGz)), new Uint8Array(gz));
  assert.equal(lexleanWasmFile({ env: { PRISM_HOME: zhome }, pin: zipped }), keptGz);
  // Planted defects: kept bytes that do not decode, or decode to other bytes, are a miss.
  writeFileSync(keptGz, gz.subarray(0, gz.length - 4));
  assert.throws(() => lexleanWasmFile({ env: { PRISM_HOME: zhome }, pin: zipped }), { code: 'lexlean.wasm-mismatch' });
  writeFileSync(keptGz, gzipSync(new Uint8Array([9, 9, 9])));
  assert.throws(() => lexleanWasmFile({ env: { PRISM_HOME: zhome }, pin: zipped }), { code: 'lexlean.wasm-mismatch' });
});

test('the project the instance sees holds its sources and none of its build outputs', () => {
  const dir = scratch();
  for (const path of ['lexlean.toml', 'src/App.lex.tex', '.lexlean/build/z', '.lake/q', '.prism/site/s']) {
    const file = join(dir, ...path.split('/'));
    mkdirSync(join(file, '..'), { recursive: true });
    writeFileSync(file, path);
  }
  assert.deepEqual([...projectFiles(dir).keys()].sort(), ['/lexlean.toml', '/src/App.lex.tex']);
});

/** The template's app twice, as written and without its folder of the shipped lexicon. */
const withAndWithout = () => {
  const [whole, without] = [scratch(), scratch()].map((dir) => (writeTemplate(dir), join(dir, 'app')));
  rmSync(join(without, 'language', 'prism.arch'), { recursive: true });
  return { whole, without };
};
const sorted = (files) => [...files].map(([path, bytes]) => [path, kappa(new Uint8Array(bytes))]).sort(([a], [b]) => (a < b ? -1 : 1));

test('a project whose lock pins the shipped lexicon and has no folder of it reads the same, file for file, as one with it', () => {
  const { whole, without } = withAndWithout();
  assert.deepEqual(sorted(projectFiles(without)), sorted(projectFiles(whole)));
  assert.deepEqual(sorted(modelFiles(without).files), sorted(modelFiles(whole).files), 'and it is published the same');
  assert.ok(lexiconEntries(whole) > 0);
  assert.equal(lexiconEntries(without), lexiconEntries(whole));
});

test('planted defects: a shipped copy the lock does not pin, a folder with a file missing and a lock that names no such lexicon are left as they are', () => {
  const { whole } = withAndWithout();
  const files = projectFiles(whole);
  const folder = '/language/prism.arch/';
  const bare = new Map([...files].filter(([path]) => !path.startsWith(folder)));
  const other = shippedLexicon();
  other.set('lexicon.toml', new Uint8Array([...other.get('lexicon.toml'), 10]));
  assert.equal(withShippedLexicon(bare, () => other), bare, 'one byte more is another lexicon');
  const partial = new Map(files);
  partial.delete(`${folder}lexicon.toml`);
  const never = () => assert.fail('the shipped copy is not asked for');
  assert.equal(withShippedLexicon(partial, never), partial);
  assert.equal(withShippedLexicon(files, never), files);
  const unnamed = new Map(bare);
  unnamed.set('/lexlean.lock', new TextEncoder().encode(new TextDecoder().decode(bare.get('/lexlean.lock')).replace('id = "prism.arch"', 'id = "other.arch"')));
  assert.equal(withShippedLexicon(unnamed, never), unnamed);
});

test('LexLean gives the same snapshot, byte for byte, with the folder of the shipped lexicon and without it', { skip: !hasLexleanWasm({}) && 'LexLean as WebAssembly is not on this machine', timeout: 300000 }, async () => {
  const { whole, without } = withAndWithout();
  // LexLean itself runs on both: wasmSnapshot would answer the second from the first, since their files are the same.
  const run = (dir) => runLexleanWasm(dir, ['snapshot', '--all']);
  const [a, b] = [await run(whole), await run(without)];
  assert.equal(a.exit, 0, a.stderr);
  assert.equal(b.exit, 0, b.stderr);
  assert.ok(JSON.parse(a.stdout.toString()).semantic_id);
  assert.ok(a.stdout.equals(b.stdout));
});

test('a snapshot asked again of the same files is the held one, and one changed byte asks LexLean again', { skip: !hasLexleanWasm({}) && 'LexLean as WebAssembly is not on this machine', timeout: 300000 }, async () => {
  const { whole } = withAndWithout();
  const readme = join(whole, 'held-test.txt');
  writeFileSync(readme, 'one');
  const first = await wasmSnapshot(whole);
  assert.equal(first.ok, true);
  assert.notEqual(first.held, true);
  // A caller that changes what it was given changes nobody else's.
  const expected = JSON.stringify(first.snapshot);
  first.snapshot.modules = [];
  first.bytes.fill(0);
  const again = await wasmSnapshot(whole);
  assert.equal(again.held, true);
  assert.equal(JSON.stringify(again.snapshot), expected);
  assert.equal(JSON.stringify(JSON.parse(again.bytes.toString())), expected);
  writeFileSync(readme, 'two');
  assert.notEqual((await wasmSnapshot(whole)).held, true);
});

/** The module to run, decoded: the build PRISM_LEXLEAN_WASM names, else the package's own pinned module. */
const realModule = () => {
  if (process.env.PRISM_LEXLEAN_WASM) return process.env.PRISM_LEXLEAN_WASM;
  const kept = lexleanWasmFile({ env: {} });
  assert.ok(kept, 'the pinned module ships in the package');
  const raw = readFileSync(kept);
  const file = join(scratch(), 'lexlean.wasm');
  writeFileSync(file, raw[0] === 0x1f && raw[1] === 0x8b ? gunzipSync(raw) : raw);
  assert.equal(kappa(new Uint8Array(readFileSync(file))), LEXLEAN_WASM.kappa, 'the module run is the pinned one');
  return file;
};

test('checking a model and then reading it for its proofs is one reading by LexLean', { skip: !hasLexleanWasm({}) && 'LexLean as WebAssembly is not on this machine' }, async () => {
  const dir = join(scratch(), 'app');
  writeTemplate(dir);
  const { check } = await import('../src/journey/engine.mjs');
  const app = existsSync(join(dir, 'lexlean.toml')) ? dir : join(dir, 'app');
  const checked = await check(app, { status: {} });
  assert.equal(checked.ok, true, checked.message);
  const taken = await wasmSnapshot(app);
  assert.deepEqual([taken.held, `sha256:${taken.snapshot.semantic_id}`], [true, checked.semanticId]);
  writeFileSync(join(app, 'src', 'App.lex.tex'), `${readFileSync(join(app, 'src', 'App.lex.tex'), 'utf8')}\n\\begin{`);
  const refused = await check(app, { status: {} });
  assert.equal(refused.ok, false);
  assert.ok(refused.diagnostics.length > 0, 'a refused model still has its diagnostics');
});

/** The rule app to check: the project PRISM_LEXLEAN_PROJECT names, else the package's rule-app starter, freshly written. */
const ruleApp = () => {
  if (process.env.PRISM_LEXLEAN_PROJECT) return process.env.PRISM_LEXLEAN_PROJECT;
  const dir = scratch();
  startApp(dir, 'rule-app');
  return dir;
};

test('with the real module: a rule app is checked, read from its snapshot and proved here, with no Docker and no server', { timeout: 300000 }, async () => {
  const [REAL, PROJECT] = [realModule(), ruleApp()];
  const bytes = readFileSync(REAL);
  const pin = { kappa: kappa(bytes), bytes: bytes.length, url: null };
  const env = { ...process.env, PRISM_LEXLEAN_WASM: REAL };
  const checked = await wasmCheck(PROJECT, { env, pin });
  assert.equal(checked.success, true, JSON.stringify(checked.diagnostics));
  const taken = await wasmSnapshot(PROJECT, { env, pin });
  assert.equal(taken.ok, true);
  assert.equal(taken.snapshot.semantic_id, checked.semantic_id, 'the snapshot is the model check named');
  assert.equal(taken.kappa, undefined, 'Prism derives no identity for a snapshot; LexLean names it');
  const table = ruleTable(taken.snapshot);
  const proved = await kernelProve(tableWords(table), { env: { ...env, PRISM_HOME: scratch() } });
  assert.deepEqual(proved.judged.map((j) => j.status), table.guarantees.map(() => 'proved'));
  // The host is read only: a command that writes is refused by LexLean on WASI, and nothing is written.
  const fmt = await runWasi(await WebAssembly.compile(bytes), { files: projectFiles(PROJECT), args: ['--diagnostic-format', 'json', 'fmt'] });
  assert.notEqual(fmt.exit, 0);
  assert.match(new TextDecoder().decode(fmt.stdout), /LLV7010/);
});

const PACKAGE = fileURLToPath(new URL('..', import.meta.url));
const NOT_PROJECTS = new Set(['.git', '.lake', '.lexlean', '.prism', 'node_modules', 'target', 'test', 'wasm']);

/** Every LexLean project the package ships, as paths from its root. */
const shippedProjects = () => {
  const found = [];
  const visit = (dir) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      if (entry.isDirectory()) { if (!NOT_PROJECTS.has(entry.name)) visit(join(dir, entry.name)); }
      else if (entry.name === 'lexlean.toml') found.push(relative(PACKAGE, dir).split('\\').join('/'));
    }
  };
  visit(PACKAGE);
  return found.sort();
};
const field = (text, name) => new RegExp(`^${name} = "([^"]*)"$`, 'm').exec(text)?.[1] ?? null;
const lockCheck = async (dir) => {
  const r = await runLexleanWasm(dir, ['lock', '--check'], { env: {} });
  return { exit: r.exit, said: `${r.stdout.toString()}${r.stderr}`.trim() };
};

test('every LexLean project the package ships is written for the LexLean it pins, or is older evidence that says which Lean proved it', { timeout: 300000 }, async () => {
  const version = (await runLexleanWasm(join(PACKAGE, 'templates', 'text-request'), ['--version'], { env: {} })).stdout.toString();
  const lexlean = /^lexlean (\S+)$/m.exec(version)?.[1];
  const toolchain = /^lean-toolchain (\S+)$/m.exec(version)?.[1];
  assert.ok(lexlean && toolchain, version);
  const projects = shippedProjects();
  // What the package compiles on a user's machine is never in the second class.
  for (const must of ['skill/gate', 'templates/text-request']) assert.ok(projects.includes(must), `${must} is a shipped project`);
  const read = [];
  for (const project of projects) {
    const dir = join(PACKAGE, ...project.split('/'));
    const own = field(readFileSync(join(dir, 'lexlean.toml'), 'utf8'), 'lean_toolchain');
    const { exit, said } = await lockCheck(dir);
    if (own === toolchain) {
      assert.equal(exit, 0, `${project} is not a project of the pinned LexLean ${lexlean}: ${said}`);
      read.push(project);
      continue;
    }
    // Proved once on another Lean and kept as that record: the module declines its toolchain and nothing else,
    // so its project and lock formats are still the pinned LexLean's.
    const record = join(dir, 'verification.json');
    assert.ok(existsSync(record), `${project} is on ${own}, not the pinned ${toolchain}, and holds no record of what proved it: ${said}`);
    const { schema, lean } = JSON.parse(readFileSync(record, 'utf8'));
    assert.equal(schema, 'prism/model-verification/1');
    // A draft record names no Lean yet; one that does names the project's.
    if (lean !== undefined) assert.equal(`leanprover/lean4:v${lean}`, own, `${project}'s record names the Lean its project names`);
    assert.notEqual(exit, 0);
    assert.match(said, /^error\[LLC0101\]: lean_toolchain must be exactly/, `${project} is not a project of the pinned LexLean ${lexlean}: ${said}`);
    assert.equal(said.split('\n').filter((line) => line.startsWith('error[')).length, 1, said);
  }
  for (const must of ['skill/gate', 'templates/text-request']) assert.ok(read.includes(must), `${must} is read by the pinned LexLean ${lexlean}`);
});

test('planted defect: a shipped project moved to another LexLean\'s project format is refused by the pinned module', { timeout: 300000 }, async () => {
  const dir = join(scratch(), 'moved');
  cpSync(join(PACKAGE, 'templates', 'text-request'), dir, { recursive: true });
  assert.equal((await lockCheck(dir)).exit, 0, 'the copy is read as it ships');
  const config = join(dir, 'lexlean.toml');
  const text = readFileSync(config, 'utf8');
  const spec = /^spec = "lexlean\/project\/(\d+)"$/m.exec(text);
  assert.ok(spec, 'the project names its format');
  writeFileSync(config, text.replace(spec[0], `spec = "lexlean/project/${Number(spec[1]) + 1}"`));
  const moved = await lockCheck(dir);
  assert.notEqual(moved.exit, 0);
  assert.match(moved.said, /lexlean\/project\//);
});
