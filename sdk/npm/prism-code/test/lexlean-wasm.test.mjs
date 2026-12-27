// LexLean's front end as WebAssembly (docs/proposals/canonical-serverless-build.md, Phase 3): pinned bytes only, the
// front end on every route, with no hosted verifier to fall back to, and, with the real module, a rule app
// checked, read from its semantic snapshot and proved by Lean's kernel on this machine with no Docker and no server.
// The real module is 19 MB and is not in the repository: PRISM_LEXLEAN_WASM names it, and with no module the
// end-to-end case says it did not run.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { kappa } from '../src/blake3.mjs';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ensureLexleanWasm, hasLexleanWasm, lexleanWasmFile, projectFiles, runLexleanWasm, wasmCheck, wasmSnapshot } from '../src/journey/lexlean-wasm.mjs';
import { modelFiles } from '../src/journey/model-files.mjs';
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

const REAL = process.env.PRISM_LEXLEAN_WASM && existsSync(process.env.PRISM_LEXLEAN_WASM) ? process.env.PRISM_LEXLEAN_WASM : null;
const PROJECT = process.env.PRISM_LEXLEAN_PROJECT ?? null;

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

test('with the real module: a rule app is checked, read from its snapshot and proved here, with no Docker and no server', { skip: !(REAL && PROJECT) && 'PRISM_LEXLEAN_WASM and PRISM_LEXLEAN_PROJECT name no module and project; nothing was run', timeout: 300000 }, async () => {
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
