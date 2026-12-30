// `demo tamper` shows a refusal that is real: for the byte changed, in a copy, with the file untouched.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { copyFileSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { demoTamper } from '../src/tamper-demo.mjs';

const BIN = fileURLToPath(new URL('../bin/prism-code.mjs', import.meta.url));
const HOLO = fileURLToPath(new URL('../fixtures/Calculator.holo', import.meta.url));
const run = (args, cwd) => { const r = spawnSync(process.execPath, [BIN, ...args], { cwd, encoding: 'utf8' }); return { code: r.status, out: r.stdout, err: r.stderr }; };
const scratch = () => mkdtempSync(join(tmpdir(), 'prism-tamper-'));

test('demo tamper shows the copy refused for its integrity, and leaves the file and the folder as they were', () => {
  const dir = scratch();
  copyFileSync(HOLO, join(dir, 'app.holo'));
  const r = run(['demo', 'tamper', 'app.holo'], dir);
  assert.equal(r.code, 0, r.err);
  assert.match(r.out, /REFUSED: .*altered/);
  assert.equal(new Set(r.out.match(/blake3:[0-9a-f]{64}/g).slice(0, 2)).size, 2, 'the two files have two labels');
  assert.ok(readFileSync(join(dir, 'app.holo')).equals(readFileSync(HOLO)));
  assert.deepEqual(readdirSync(dir), ['app.holo']);
});

test('the refusal is claimed only for the byte changed: a judge that misses it is told as a fault', async () => {
  const bytes = new Uint8Array(readFileSync(HOLO));
  const shown = await demoTamper(bytes);
  assert.equal(shown.refused, true);
  assert.equal(shown.from ^ shown.to, 1);
  // Refused for its level alone is not refused for the change.
  const blind = await demoTamper(bytes, { judge: async () => ({ reasons: [{ check: 'policy.level', message: 'The level is P0.' }] }) });
  assert.deepEqual([blind.refused, blind.reason], [false, null]);
});

test('demo tamper refuses a holo altered already, a file that is no holo, a folder with nothing built, and other words', () => {
  const dir = scratch();
  const altered = readFileSync(HOLO);
  altered[altered.length >> 1] ^= 4;
  writeFileSync(join(dir, 'altered.holo'), altered);
  writeFileSync(join(dir, 'text.holo'), 'not a holo');
  const first = run(['demo', 'tamper', 'altered.holo'], dir);
  assert.deepEqual([first.code, first.out], [2, '']);
  assert.match(first.err, /demo\.altered: This holo is altered already/);
  assert.equal(run(['demo', 'tamper', 'text.holo'], dir).code, 2);
  const none = run(['demo', 'tamper'], dir);
  assert.equal(none.code, 2, none.err);
  assert.match(none.err, /build first/);
  assert.equal(run(['demo'], dir).code, 64);
  assert.equal(run(['demo', 'other'], dir).code, 64);
});
