// `prism-code run <app> --mcp`: an agent lists the app as one tool and gets the model's own answers; a changed app is refused.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { fileURLToPath } from 'node:url';
import { fromFile } from '../src/node.mjs';
import { answerer, appTool, MCP_VERSIONS, serveMcp } from '../src/mcp.mjs';

const cli = fileURLToPath(new URL('../bin/prism-code.mjs', import.meta.url));
const HOLO = fileURLToPath(new URL('../fixtures/Calculator.holo', import.meta.url));
const text = (bytes) => new TextDecoder().decode(bytes);
const ask = (id, method, params) => ({ jsonrpc: '2.0', id, method, params });
const run = (args, messages = []) => {
  const r = spawnSync(process.execPath, [cli, 'run', ...args], { encoding: 'utf8', input: messages.map((m) => `${JSON.stringify(m)}\n`).join(''), timeout: 60000, env: { ...process.env, PRISM_HOME: mkdtempSync(join(tmpdir(), 'prism-mcp-')) } });
  return { code: r.status, err: r.stderr, out: r.stdout.split('\n').filter(Boolean).map((l) => JSON.parse(l)) };
};

test('every example of the model gets, through the tool, the answer the model states', async () => {
  const app = await fromFile(HOLO, { allowUnverified: true });
  const answer = answerer(app, { version: '1', checked: true });
  const { name } = appTool(app);
  assert.ok(app.vectors.length > 0);
  for (const [i, v] of app.vectors.entries()) {
    const { result } = await answer(ask(i, 'tools/call', { name, arguments: { request: text(v.request) } }));
    assert.deepEqual(result, { content: [{ type: 'text', text: text(v.response) }], isError: false });
  }
});

test('the command writes only protocol lines on standard output, in the order asked, and ends with its input', () => {
  const r = run([HOLO, '--mcp', '--allow-unverified'], [
    ask(1, 'initialize', { protocolVersion: '2025-06-18' }),
    { jsonrpc: '2.0', method: 'notifications/initialized' },
    ask(2, 'tools/list'),
    ask(3, 'ping'),
  ]);
  assert.equal(r.code, 0, r.err);
  assert.deepEqual(r.out.map((m) => m.id), [1, 2, 3]);
  assert.equal(r.out[0].result.protocolVersion, '2025-06-18');
  assert.equal(r.out[1].result.tools.length, 1);
  assert.match(r.out[1].result.tools[0].description, /runs unverified/);
});

test('an app changed by one byte is refused before it answers anything', () => {
  const bytes = readFileSync(HOLO);
  bytes[bytes.length >> 1] ^= 1;
  const path = join(mkdtempSync(join(tmpdir(), 'prism-mcp-')), 'changed.holo');
  writeFileSync(path, bytes);
  const r = run([path, '--mcp'], [ask(1, 'initialize', {}), ask(2, 'tools/list')]);
  assert.notEqual(r.code, 0);
  assert.deepEqual(r.out, []);
});

test('what an agent gets wrong is answered as its mistake, and never as an answer of the app', async () => {
  const app = { name: 'my app!', vectors: [], limits: {}, world: { pure: true }, dispatch: async () => undefined };
  const answer = answerer(app, { version: '1' });
  assert.equal(appTool(app).name, 'my-app');
  const call = (args, name = 'my-app') => answer(ask(1, 'tools/call', { name, arguments: args }));
  for (const args of [undefined, {}, { request: 1 }, { request: 'a', more: 'b' }]) assert.equal((await call(args)).result.isError, true);
  assert.equal((await call({ request: 'a' })).result.isError, true, 'no bytes back is not an empty answer');
  assert.equal((await call({ request: 'a' }, 'other')).error.code, -32602);
  assert.equal((await answer(ask(1, 'toString'))).error.code, -32601);
  assert.equal((await answer([])).error.code, -32600);
  assert.equal((await answer(ask(1, 'initialize', { protocolVersion: '1999-01-01' }))).result.protocolVersion, MCP_VERSIONS[0]);
  const failing = answerer({ ...app, dispatch: async () => { throw Object.assign(new Error('too long'), { code: 'request.limit' }); } }, { version: '1' });
  assert.deepEqual((await failing(ask(1, 'tools/call', { name: 'my-app', arguments: { request: 'a' } }))).result, { content: [{ type: 'text', text: 'request.limit: too long' }], isError: true });
});

test('a message split across chunks is one message, and a line that is not JSON does not end the server', async () => {
  const sent = [];
  const output = { write: (line, done) => { sent.push(JSON.parse(line)); done(); } };
  await serveMcp({ name: 'a', dispatch: async () => new Uint8Array() }, { input: Readable.from(['{"jsonrpc":"2.0",', '"id":1,"method":"ping"}\nno\n', '{"jsonrpc":"2.0","id":2,"method":"ping"}']), output, version: '1' });
  assert.deepEqual(sent.map((m) => [m.id, m.error?.code]), [[1, undefined], [null, -32700], [2, undefined]]);
});

test('--mcp goes with no input, port or watch', () => {
  for (const more of [['--input', 'a'], ['--port', '80'], ['--watch'], ['a']]) assert.equal(run([HOLO, ...more, '--mcp']).code, 64, more.join(' '));
});
