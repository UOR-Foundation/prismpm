// Where a run meets the machine it is on: a port someone else holds, a damaged lock, files a Windows editor saved, a
// full disk, a request over the limit. Each is put right, or answered in one line with a way forward and no trace.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { hasLexleanWasm } from '../src/journey/lexlean-wasm.mjs';
import { asLexLeanReads, saveAsLexLeanReads } from '../src/journey/line-endings.mjs';
import { fromFile, serve } from '../src/node.mjs';

const bin = fileURLToPath(new URL('../bin/prism-code.mjs', import.meta.url));
const fixture = fileURLToPath(new URL('../fixtures/Calculator.holo', import.meta.url));
const scratch = () => mkdtempSync(join(tmpdir(), 'prism-hard-edges-'));
const run = (args, cwd, { ms = 300000, node = [] } = {}) => {
  const r = spawnSync(process.execPath, [...node, bin, ...args], { cwd, encoding: 'utf8', timeout: ms, env: { ...process.env, CI: '1', PRISM_IPFS_GATEWAYS: 'http://127.0.0.1:9' } });
  return { code: r.status, out: r.stdout, err: r.stderr };
};
const TRACE = /\n\s+at .*:\d+/;
const bytes = (text) => new TextEncoder().encode(text);

test('text saved by a Windows editor becomes the text LexLean reads, and nothing else is touched', () => {
  const said = (b) => (b === null ? null : new TextDecoder('utf-8', { ignoreBOM: true }).decode(b));
  assert.equal(said(asLexLeanReads(bytes('a\r\nb\r\n'))), 'a\nb\n');
  assert.equal(said(asLexLeanReads(bytes('\ufeffa\n'))), 'a\n');
  assert.equal(said(asLexLeanReads(bytes('\ufeffa é\r\n'))), 'a é\n');
  assert.equal(asLexLeanReads(bytes('a\nb\n')), null);
  assert.equal(asLexLeanReads(bytes('a\rb\r\n')), null, 'a carriage return that ends no line');
  assert.equal(asLexLeanReads(new Uint8Array([0xff, 13, 10])), null, 'not UTF-8');
});

test('a file that cannot be replaced is not said to be saved, and nothing is left beside it', () => {
  const at = scratch();
  // A folder of that name stands for a file another program holds: the move into place is refused either way.
  mkdirSync(join(at, 'held.toml', 'in'), { recursive: true });
  writeFileSync(join(at, 'free.toml'), 'a = 1\r\n');
  const crlf = new TextEncoder().encode('a = 1\r\n');
  assert.deepEqual(saveAsLexLeanReads(at, [['/held.toml', crlf], ['/free.toml', crlf]]), ['free.toml']);
  assert.equal(readFileSync(join(at, 'free.toml'), 'utf8'), 'a = 1\n');
  assert.deepEqual(readdirSync(at).sort(), ['free.toml', 'held.toml']);
});

test('a port in use is one line that names the way forward, and run ends', { timeout: 120000 }, async () => {
  const holder = createServer();
  await new Promise((done) => holder.listen(0, '127.0.0.1', done));
  const { port } = holder.address();
  try {
    const app = await fromFile(fixture);
    await assert.rejects(serve(app, { port }), (error) => error.code === 'edit.port' && error.message.includes(String(port)));
    const r = run(['run', fixture, '--allow-unverified', '--no-open', '--port', String(port)], scratch(), { ms: 60000 });
    assert.notEqual(r.code, null, 'run ended by itself');
    assert.notEqual(r.code, 0);
    assert.match(r.err, /edit\.port: port \d+ is in use; name another with --port/);
    assert.equal(`${r.out}${r.err}`.trim().split('\n').length, 1, 'one line, before anything is built');
  } finally {
    holder.close();
  }
});

test('a request over the limit is answered 413, and the server goes on', async () => {
  const { url, close } = await serve(await fromFile(fixture), { port: 0 });
  const ask = (body) => fetch(new URL('_hologram/intent', url), { method: 'POST', body });
  try {
    const over = await ask('x'.repeat(200000));
    assert.equal(over.status, 413);
    assert.match((await over.json()).error, /over the \d+ bytes/);
    const next = await ask(JSON.stringify({ version: 1, name: 'application.invoke', payload: '1\tmultiply\t-6\t7' }));
    assert.deepEqual([next.status, (await next.json()).outputs], [200, ['1\tok\t-42']]);
  } finally {
    await close();
  }
});

test('a full disk is one line, with no trace', () => {
  const at = scratch();
  // The write fails as Node reports a full disk on an open file: a code, and no path.
  const full = join(at, 'full.mjs');
  writeFileSync(full, "import fs from 'node:fs';\nimport { syncBuiltinESMExports } from 'node:module';\nfs.writeFileSync = () => { throw Object.assign(new Error('ENOSPC: no space left on device, write'), { code: 'ENOSPC', syscall: 'write' }); };\nsyncBuiltinESMExports();\n");
  const r = run(['init', join(at, 'app')], at, { node: ['--import', pathToFileURL(full).href] });
  assert.equal(r.code, 70);
  assert.match(r.err, /ENOSPC: the disk is full\. Free some space/);
  assert.doesNotMatch(r.err, TRACE);
});

const skip = !hasLexleanWasm({}) && 'LexLean as WebAssembly is not on this machine';

test('a damaged lock is written again, to the bytes it had, whatever the damage', { skip, timeout: 300000 }, () => {
  const at = scratch();
  assert.equal(run(['init', at], at).code, 0);
  const file = join(at, 'app', 'lexlean.lock');
  const whole = readFileSync(file, 'utf8');
  const builtin = /id = "lexlean\.core"[\s\S]*?tree_sha256 = "([0-9a-f])/;
  const damages = {
    empty: '',
    half: whole.slice(0, whole.length / 2),
    'not a lock': '\u0000\u0001',
    'one character of a hash LexLean alone writes': whole.replace(builtin, (m, c) => `${m.slice(0, -1)}${c === '0' ? '1' : '0'}`),
  };
  for (const [name, text] of Object.entries(damages)) {
    assert.notEqual(text, whole, name);
    writeFileSync(file, text);
    assert.notEqual(run(['lock', '--check', '--json'], at).code, 0, name);
    assert.equal(readFileSync(file, 'utf8'), text, `--check wrote nothing: ${name}`);
    const r = run(['lock', '--json'], at);
    assert.equal(r.code, 0, `${name}: ${r.out}${r.err}`);
    assert.equal(readFileSync(file, 'utf8'), whole, name);
  }
  // build mends the last kind too, which only LexLean sees, and goes on.
  writeFileSync(file, damages['one character of a hash LexLean alone writes']);
  const built = run(['build', '--json'], at);
  assert.equal(built.code, 0, `${built.out}${built.err}`);
  const { lockfile, written } = JSON.parse(built.out).summary;
  assert.deepEqual([lockfile, written], ['app/lexlean.lock', true], 'the report says the lock was written again');
  assert.equal(readFileSync(file, 'utf8'), whole);
  assert.equal(JSON.parse(run(['build', '--json'], at).out).summary.written, undefined, 'a build that writes no lock says none was written');
});

test('a project saved with CRLF and a byte-order mark builds to the same address, and is the same project byte for byte', { skip, timeout: 300000 }, () => {
  const at = scratch();
  assert.equal(run(['init', at], at).code, 0);
  const model = ['lexlean.toml', 'lexlean.lock', 'lean-toolchain', 'src/App.lex.tex'].map((f) => join(at, 'app', f));
  const files = [...model, ...['prism.toml', 'model/ids.toml', 'features/suites/app.feature'].map((f) => join(at, f))];
  const address = () => JSON.parse(run(['build', '--json'], at).out).summary.address;
  const built = address();
  assert.match(built, /^blake3:/);
  const before = files.map((f) => readFileSync(f, 'utf8'));
  files.forEach((f, i) => writeFileSync(f, `\ufeff${before[i].replace(/\n/g, '\r\n')}`));
  assert.equal(address(), built);
  assert.deepEqual(files.map((f) => readFileSync(f, 'utf8')), before);
  // lock saves the model's own files so.
  model.forEach((f, i) => writeFileSync(f, `\ufeff${before[i].replace(/\n/g, '\r\n')}`));
  const r = run(['lock', '--json'], at);
  assert.equal(r.code, 0, `${r.out}${r.err}`);
  assert.deepEqual(files.map((f) => readFileSync(f, 'utf8')), before);
  assert.equal(JSON.parse(r.out).summary.lineEndings.length, model.length);
});
