// Builds on a thread of their own (src/journey/build-thread.mjs): a newer save stops an older build, never in the
// middle of a write, and a thread that dies is a build that did not run. A stand-in builds here; no model is proved.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { buildThread, builds } from '../src/journey/build-thread.mjs';
import { holdStore, releaseHolds } from '../src/journey/store-gc.mjs';

const here = new URL('../src/journey/build-thread.mjs', import.meta.url).href;
const pause = (ms) => new Promise((done) => setTimeout(done, ms));
const until = async (what, ms = 10000) => { for (const end = Date.now() + ms; !what(); ) { assert.ok(Date.now() < end, 'it did not happen in time'); await pause(5); } };
/** A module whose `modelBuild(path, options)` is `body`. */
const builder = (body) => {
  const file = join(mkdtempSync(join(tmpdir(), 'build-thread-')), 'builder.mjs');
  writeFileSync(file, `import { appendFileSync, writeFileSync } from 'node:fs';\nimport { Worker, isMainThread } from 'node:worker_threads';\nimport { stoppable } from ${JSON.stringify(here)};\nconst wait = (ms) => new Promise((done) => setTimeout(done, ms));\nexport async function modelBuild(path, options) {\n${body}\n}\n`);
  return pathToFileURL(file).href;
};
const file = () => join(mkdtempSync(join(tmpdir(), 'build-thread-out-')), 'out.txt');

test('a build answers from its thread, says its log, and its errors keep what they are', { timeout: 60000 }, async () => {
  const t = buildThread({ builder: builder(`
    if (path === 'refused') throw Object.assign(new (await import(${JSON.stringify(new URL('../src/errors.mjs', import.meta.url).href)})).PrismCodeError('model.path', 'no model'));
    if (path === 'fault') return null.x;
    options.log('reading'); return { code: 0, report: { summary: { artifact: path } } };`) });
  const said = [];
  assert.deepEqual(await t.build('a', { log: (line) => said.push(line) }), { code: 0, report: { summary: { artifact: 'a' } } });
  assert.deepEqual(said, ['reading']);
  await assert.rejects(t.build('refused'), (e) => e.name === 'PrismCodeError' && e.code === 'model.path');
  await assert.rejects(t.build('fault'), (e) => e.name === 'Error' && /builder\.mjs/.test(e.stack));
  await t.end();
  await assert.rejects(t.build('a'), { code: 'build.thread' });
});

test('a build is stopped while it proves, with the threads it opened, and never while it writes', { timeout: 60000 }, async () => {
  const out = file();
  const proving = builder(`
    new Worker("const f = require('fs'); setInterval(() => f.appendFileSync(" + JSON.stringify(path) + ", 'x'), 5)", { eval: true });
    await stoppable(async () => { await wait(100); Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0); });`);
  const t = buildThread({ builder: proving });
  const build = t.build(out);
  await until(() => existsSync(out) && readFileSync(out, 'utf8').length > 3);
  await pause(150); // it now waits as a caller of Lean's kernel does
  t.stop();
  assert.deepEqual(await build, { stopped: true });
  const length = readFileSync(out, 'utf8').length;
  await pause(60);
  assert.equal(readFileSync(out, 'utf8').length, length, 'the thread it opened ended with it');

  const written = file();
  const w = buildThread({ builder: builder(`
    writeFileSync(path, 'half');
    const end = Date.now() + 300; while (Date.now() < end);
    writeFileSync(path, 'whole');
    await stoppable(async () => { writeFileSync(path, 'proving again'); });
    return { code: 0 };`) });
  const writing = w.build(written);
  await until(() => existsSync(written));
  w.stop();
  assert.deepEqual(await writing, { stopped: true });
  assert.equal(readFileSync(written, 'utf8'), 'whole', 'what it was writing it finished, and it began nothing after');
});

test('a thread that ends by itself is a build that did not run, and the caller goes on', { timeout: 60000 }, async () => {
  const t = buildThread({ builder: builder('process.exit(3);') });
  await assert.rejects(t.build('a'), (e) => e.code === 'build.thread' && /says nothing about the app/.test(e.message));
  assert.equal(t.ended, true);
});

test('what a stopped thread held of the store is let go, and nothing else', () => {
  const env = { PRISM_KAPPA_DIR: mkdtempSync(join(tmpdir(), 'holds-')) };
  const release = holdStore({ env });
  const dir = join(env.PRISM_KAPPA_DIR, 'holds');
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, `${process.pid}-7-1-x`), '');
  writeFileSync(join(dir, `${process.pid}-77-1-x`), '');
  releaseHolds({ thread: 7, env });
  assert.deepEqual(readdirSync(dir).filter((n) => /-7+-1-x$/.test(n)), [`${process.pid}-77-1-x`]);
  assert.equal(readdirSync(dir).length, 2, 'this thread holds what it held');
  release();
});

/** A thread that builds when told to, and a clock that moves when told to. */
const stage = () => {
  const s = { threads: [], states: [], built: [], failed: [], timers: new Set(), now: 0 };
  s.thread = () => {
    const t = { ended: false, asked: null, stops: 0, build: () => new Promise((resolve, reject) => { t.asked = { resolve, reject }; }), stop: () => { t.stops += 1; if (t.stoppable !== false) { t.ended = true; t.asked.resolve({ stopped: true }); } }, end: async () => { t.ended = true; } };
    s.threads.push(t);
    return t;
  };
  s.clock = { now: () => s.now, set: (f, ms) => { const timer = { f, at: s.now + ms }; s.timers.add(timer); return timer; }, clear: (timer) => s.timers.delete(timer) };
  s.pass = (ms) => { s.now += ms; for (const timer of [...s.timers]) if (timer.at <= s.now) { s.timers.delete(timer); timer.f(); } };
  s.make = (more = {}) => builds({ ...more, path: 'p', thread: s.thread, clock: s.clock, restMs: 60000, onState: (x) => { if (s.states.at(-1) !== x) s.states.push(x); }, onBuilt: (r) => { s.built.push(r.n); return r.code === 0; }, onFailed: (e) => { s.failed.push(e.message); } });
  return s;
};
const turn = () => new Promise((done) => setImmediate(done));

test('five saves in a row, the last one false: only the last is answered, and the last good build is said to be older', async () => {
  const s = stage(), b = s.make();
  for (let i = 0; i < 5; i += 1) { b.touched(); b.saved(); await turn(); await turn(); }
  assert.equal(s.threads.length, 5);
  assert.deepEqual(s.threads.map((t) => t.stops), [1, 1, 1, 1, 0]);
  s.threads[4].asked.resolve({ code: 1, n: 5 });
  await b.settled();
  assert.deepEqual([s.built, s.states], [[5], ['building', 'failed']]);
  b.touched(); b.saved(); await turn();
  s.threads[4].asked.resolve({ code: 0, n: 6 });
  await b.settled();
  assert.deepEqual([s.built, s.states], [[5, 6], ['building', 'failed', 'building', 'current']]);
});

test('a save while a build is writing waits for it, and that build is not said to be current', async () => {
  const s = stage(), b = s.make();
  b.saved(); await turn();
  s.threads[0].stoppable = false;
  b.touched(); b.saved();
  s.threads[0].asked.resolve({ code: 0, n: 1 });
  await turn();
  assert.deepEqual([s.built, s.states], [[1], ['building']]);
  s.threads[0].asked.resolve({ code: 0, n: 2 });
  await b.settled();
  assert.deepEqual([s.built, s.states, s.threads.length], [[1, 2], ['building', 'current'], 1]);
  // A file written and not yet asked to be built: what is served is older than it.
  b.saved(); await turn(); b.touched();
  s.threads[0].asked.resolve({ code: 0, n: 3 });
  await b.settled();
  assert.equal(s.states.at(-1), 'building');
});

test('a minute after the last save the thread ends, a save within it keeps it, and a dead one is replaced', async () => {
  const s = stage(), b = s.make();
  const done = async (n) => { b.saved(); await turn(); s.threads.at(-1).asked.resolve({ code: 0, n }); await b.settled(); await turn(); };
  await done(1);
  s.pass(59000);
  await done(2);
  s.pass(59000);
  assert.equal(s.threads[0].ended, false);
  s.pass(1000);
  assert.equal(s.threads[0].ended, true);
  await done(3);
  assert.equal(s.threads.length, 2);
  b.saved(); await turn();
  s.threads[1].ended = true;
  s.threads[1].asked.reject(new Error('out of memory'));
  await b.settled();
  assert.deepEqual([s.failed, s.states.at(-1)], [['out of memory'], 'failed']);
  await done(4);
  assert.equal(s.threads.length, 3);
  await b.close();
  assert.equal(s.threads[2].ended, true);
  assert.equal(s.timers.size, 0, 'nothing is left waiting');
});

const changed = { code: 2, n: 0, report: { diagnostics: [{ code: 'build.changed' }] } };

test('a save before the app is served is not lost: it is built once the app is', async () => {
  const s = stage(), b = s.make({ following: false });
  const first = b.build();
  await turn();
  b.touched(); b.saved();
  assert.equal(s.threads[0].stops, 0, 'the first build is not stopped');
  s.threads[0].asked.resolve(changed);
  await turn();
  s.threads[0].asked.resolve({ code: 0, n: 1 });
  assert.equal((await first).n, 1, 'the first build is done again when the project was saved while it ran');
  b.touched(); b.saved(); await turn();
  assert.deepEqual([s.built, s.states], [[], ['building']], 'nothing is built that no one would be given');
  b.follow(); await turn();
  s.threads[0].asked.resolve({ code: 0, n: 2 });
  await b.settled();
  assert.deepEqual([s.built, s.states.at(-1)], [[2], 'current']);
});

test('a build that a newer save overtook is not said to have failed', async () => {
  const s = stage(), b = s.make();
  b.saved(); await turn();
  s.threads[0].stoppable = false;
  b.touched(); b.saved();
  s.threads[0].asked.resolve(changed);
  await turn();
  s.threads[0].asked.resolve({ code: 0, n: 2 });
  await b.settled();
  assert.deepEqual([s.built, s.states], [[2], ['building', 'current']]);
});

test('a build that never ends does not hold the exit', { timeout: 5000 }, async () => {
  const s = stage(), b = s.make({ closeMs: 50 });
  b.saved(); await turn();
  s.threads[0].stoppable = false;
  await b.close();
  assert.equal(s.threads[0].ended, true);
});
