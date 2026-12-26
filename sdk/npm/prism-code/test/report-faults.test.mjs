// What a command says when it stops for a reason of its own, where a report says its time went, and proofs found once.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PolicyParseError, PrismCodeError, exitCodeFor } from '../src/errors.mjs';
import { thrownText } from '../src/thrown.mjs';
import { formatReport } from '../src/model-cli.mjs';
import { foundOnce } from '../src/journey/prove-core.mjs';

const cli = fileURLToPath(new URL('../bin/prism-code.mjs', import.meta.url));

test("a fault of prism-code is said to be its own, and a failure it foresees is not", () => {
  assert.equal(thrownText(new PrismCodeError('model.path', 'no model here')), 'model.path: no model here\n');
  assert.equal(thrownText(new PolicyParseError('line 3', { check: 'policy.parse' })), 'policy_parse_failed: line 3\ncheck: policy.parse\n');
  assert.equal(thrownText(Object.assign(new Error('no kernel'), { code: 'kernel.unavailable' })), 'kernel.unavailable: no kernel\n');
  const error = new TypeError('x is not a function');
  error.stack = 'TypeError: x is not a function\n    at C:\\Users\\someone\\app\\a.mjs:1\n    at file:///C:/Users/someone/b.mjs:2';
  const text = thrownText(error, { version: '1.2.3', runtime: 'Node v22', home: 'C:\\Users\\someone' });
  assert.match(text, /^prism-code failed: this is a fault in prism-code, not in your model\. Nothing is known of the model from this run\./);
  assert.match(text, /prism-code 1\.2\.3, Node v22\nTypeError: x is not a function/);
  assert.doesNotMatch(text, /someone/, "the user's own folder is not in what they are asked to send");
});

test('a fault of prism-code never ends as a passed or a refused model does', { timeout: 60000 }, async () => {
  assert.equal(exitCodeFor(new TypeError('x')), 70);
  assert.equal(exitCodeFor(new PrismCodeError('build.thread', 'died')), 70);
  for (const code of ['kernel.unavailable', 'lexlean.wasm-memory']) assert.equal(exitCodeFor(new PrismCodeError(code, 'it did not open')), 70, code);
  assert.equal(exitCodeFor(new PrismCodeError('model.path', 'none')), 2);
  // One nothing catches, thrown or rejected while a command runs.
  await Promise.all(['throw new Error("boom")', 'Promise.reject(new Error("boom"))'].map(async (fault) => {
    const cwd = mkdtempSync(join(tmpdir(), 'uncaught-'));
    const plant = `data:text/javascript,${encodeURIComponent(`const t = setInterval(() => { if (process.listenerCount('uncaughtException') > 0) { clearInterval(t); ${fault}; } }, 1);`)}`;
    const child = spawn(process.execPath, ['--import', plant, cli, 'init', 'app'], { cwd, env: { ...process.env, CI: '1' } });
    let err = '';
    child.stderr.on('data', (d) => { err += d; });
    child.stdout.resume();
    assert.equal(await new Promise((done) => child.on('close', done)), 70, err);
    assert.match(err, /^prism-code failed: this is a fault in prism-code[^]*boom/m);
  }));
});

test('a reader that stops reading ends nothing: init still writes the whole project, and prints no trace', { timeout: 60000 }, async () => {
  const cwd = mkdtempSync(join(tmpdir(), 'closed-pipe-'));
  const child = spawn(process.execPath, [cli, 'init', 'app'], { cwd, env: { ...process.env, CI: '1' } });
  child.stdout.destroy();
  let err = '';
  child.stderr.on('data', (d) => { err += d; });
  const code = await new Promise((done) => child.on('close', done));
  assert.equal(code, 0, err);
  assert.doesNotMatch(err, /EPIPE|fault in prism-code|\n\s+at /);
  assert.ok(existsSync(join(cwd, 'app', 'prism.toml')));
});

test('a report says where its time went, each step by name, and the rest', () => {
  const r = { ok: true, command: 'build', durationMs: 12000, diagnostics: [], summary: { times: { check: 1000, find: 7000, judge: 3000, examples: 20, write: 480 } } };
  assert.match(formatReport(r), /\n {2}time {7}check the model 1\.0 s, find proofs 7\.0 s, judge proofs 3\.0 s, write the app 0\.5 s, the rest 0\.5 s\n/);
  assert.doesNotMatch(formatReport({ ...r, durationMs: 30, summary: { times: { examples: 12 } } }), / time /);
  assert.doesNotMatch(formatReport({ ...r, summary: {} }), / time /);
});

/** An emitter that numbers what is written, as the real one does, so a line says all that came before it. */
const emitter = () => {
  let out = [];
  return { write: (t) => { out.push(`${out.length}:${t}`); }, checkpoint: () => out.length, since: (c) => out.slice(c), rollback: (c) => { out = out.slice(0, c); } };
};

test('a proof is found once, and what is written is always what finding the names in order writes', () => {
  const names = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i', 'j'];
  const fresh = (asked) => foundOnce(emitter(), (n) => n)(asked).proofs;
  const finds = [];
  const find = (n) => { finds.push(n); if (n === 'z') throw new Error('none'); return n; };
  // One theorem changed: it is found first, and the record's pass, which asks for all, finds only the others.
  const file = foundOnce(emitter(), find);
  file(['e']);
  file(names);
  file(names);
  assert.deepEqual([...finds].sort(), names);
  assert.deepEqual(file(names).proofs, fresh(['e', ...names.filter((n) => n !== 'e')]));
  // One false theorem among ten, in every position: set aside, with every proof before it kept.
  for (const [i, bad] of names.entries()) {
    finds.length = 0;
    const each = foundOnce(emitter(), find);
    assert.equal(each(names).proofs, fresh(names));
    const rest = names.filter((n) => n !== bad);
    assert.equal(each(rest).proofs, fresh(rest), `without ${bad}`);
    assert.equal(finds.length, 10 + (9 - i), 'only what came after it is found again');
  }
  // One that cannot be found leaves no line, is named, and is looked for each time it is asked.
  const none = foundOnce(emitter(), find)(['a', 'z', 'b']);
  assert.deepEqual([none.proofs, [...none.missed]], [fresh(['a', 'b']), [['z', 'not proved: no proof found (none)']]]);
});
