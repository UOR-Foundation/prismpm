// run --watch: what the server tells open pages when it serves a new holo (src/node.mjs, serve with live).
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { request } from 'node:http';
import { connect } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { kappa } from '../src/blake3.mjs';
import { LIVE_EVENTS_PATH, LIVE_HEADER, LIVE_SCRIPT_PATH, serve } from '../src/node.mjs';

const enc = (s) => new TextEncoder().encode(s);
const appWith = (page) => ({ view: { files: new Map([['index.html', enc(`<html><body>${page}</body></html>`)]]), entry: 'index.html' }, dispatch: async () => new Uint8Array() });

/** The `holo` events a live server sends, read from its event stream as they arrive. */
async function listen(url) {
  const controller = new AbortController();
  const response = await fetch(new URL(LIVE_EVENTS_PATH, url), { signal: controller.signal });
  const reader = response.body.getReader();
  const said = [];
  let text = '';
  const pump = (async () => {
    try {
      for (;;) {
        const { value, done } = await reader.read();
        if (done) return;
        text += new TextDecoder().decode(value);
        let at;
        while ((at = text.indexOf('\n\n')) >= 0) {
          const block = text.slice(0, at);
          text = text.slice(at + 2);
          const data = /^data: (.*)$/m.exec(block);
          if (data) said.push(JSON.parse(data[1]));
        }
      }
    } catch {
      // aborted
    }
  })();
  const next = async (count) => {
    for (let i = 0; i < 100 && said.length < count; i++) await new Promise((done) => setTimeout(done, 10));
    return said.slice(0, count);
  };
  return { next, stop: async () => { controller.abort(); await pump; } };
}

test('a live server says whether the page changed, so a change to the model alone keeps open pages and their state', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'prism-live-'));
  const first = enc('holo one');
  const served = await serve(appWith('one'), { holo: first, shell: { base: 'http://127.0.0.1:9/', dir: join(dir, 'shell') }, live: true });
  const events = await listen(served.url);
  t.after(async () => { await events.stop(); await served.close(); rmSync(dir, { recursive: true, force: true }); });

  assert.deepEqual(await events.next(1), [{ label: kappa(first), page: false }], 'the first event names the holo already open');

  // The model changed, the page did not: pages keep their state.
  const second = enc('holo two');
  assert.deepEqual(served.swap(appWith('one'), second), { label: kappa(second), changed: true, page: false });
  // The page changed: pages reload.
  const third = enc('holo three');
  assert.deepEqual(served.swap(appWith('two'), third), { label: kappa(third), changed: true, page: true });
  // The same holo again: nothing is said.
  assert.deepEqual(served.swap(appWith('two'), third), { label: kappa(third), changed: false, page: false });

  assert.deepEqual(await events.next(3), [
    { label: kappa(first), page: false },
    { label: kappa(second), page: false },
    { label: kappa(third), page: true },
  ]);
  // Each holo is served at its own label, for the holospace's replace() to fetch.
  const fetched = new Uint8Array(await (await fetch(new URL(`/_hologram/blake3/${kappa(second).slice(7)}`, served.url))).arrayBuffer());
  assert.deepEqual(fetched, second);
  // The script pages run hands a model-only change to the holospace's replace() and reloads only for a page change.
  const script = await (await fetch(new URL(LIVE_SCRIPT_PATH, served.url))).text();
  assert.match(script, /said\.page/);
  assert.match(script, /holospace\.replace/);
});

test('close drops the connections pages hold open, so a run stops at once', { timeout: 10000 }, async () => {
  const served = await serve(appWith('one'), { live: true });
  // A request that never ends, which close alone would wait for.
  const socket = connect(Number(new URL(served.url).port), '127.0.0.1');
  socket.on('error', () => {});
  await new Promise((done) => socket.once('connect', done));
  const dropped = new Promise((done) => socket.once('close', done));
  socket.write('GET / HTTP/1.1\r\nHost: 127.0.0.1\r\n');
  await new Promise((done) => setTimeout(done, 100));
  await served.close();
  await dropped;
});

test('until a save is served every answer and page says it is from the version before, and says so no longer after', async (t) => {
  const app = (name) => ({ ...appWith('one'), dispatch: async () => enc(name) });
  const served = await serve(app('old'), { live: true });
  t.after(() => served.close());
  const ask = async () => {
    const r = await fetch(new URL('/_hologram/intent', served.url), { method: 'POST', body: JSON.stringify({ version: 1, name: 'application.invoke', payload: 'x' }) });
    return [r.headers.get(LIVE_HEADER), await r.text()];
  };
  assert.equal((await ask())[0], 'current');
  served.saving('building');
  const [header, body] = await ask();
  assert.equal(header, 'before-last-save; building');
  assert.equal((await fetch(served.url)).headers.get(LIVE_HEADER), 'before-last-save; building');
  // A page opened now is told at once, and again when the save turns out not to build.
  const events = await listen(served.url);
  served.saving('failed');
  assert.deepEqual((await events.next(3)).map((e) => e.state ?? 'holo'), ['holo', 'building', 'failed']);
  assert.equal((await ask())[0], 'before-last-save; failed');
  served.swap(app('new'));
  served.saving('current');
  const after = await ask();
  assert.equal(after[0], 'current');
  assert.notEqual(after[1], body);
  await events.stop();
  const plain = await serve(app('old'));
  t.after(() => plain.close());
  assert.equal((await fetch(plain.url)).headers.get(LIVE_HEADER), null, 'a server that watches nothing says nothing of saves');
});

test('what an answer says of its build is said of the build that gave it, however slowly the request came', async (t) => {
  const answers = (text) => ({ ...appWith(text), dispatch: async () => enc(text) });
  const dir = mkdtempSync(join(tmpdir(), 'prism-live-'));
  const served = await serve(answers('one'), { holo: enc('holo one'), shell: { base: 'http://127.0.0.1:9/', dir: join(dir, 'shell') }, live: true });
  t.after(async () => { await served.close(); rmSync(dir, { recursive: true, force: true }); });
  const at = new URL('/_hologram/intent', served.url);
  const body = JSON.stringify({ version: 1, name: 'application.invoke', payload: 'x' });
  /** Send the request's head, do `between`, then send its body. */
  const slowly = (between) => new Promise((done, failed) => {
    const asked = request(at, { method: 'POST', headers: { 'content-type': 'application/json', 'content-length': body.length } }, (answer) => {
      let text = '';
      answer.on('data', (d) => { text += d; });
      answer.on('end', () => done([answer.headers[LIVE_HEADER], JSON.parse(text).outputs[0]]));
    });
    asked.on('error', failed);
    asked.flushHeaders();
    setTimeout(() => { between(); asked.end(body); }, 60);
  });
  served.saving('building');
  assert.deepEqual(await slowly(() => { served.swap(answers('two'), enc('holo two')); served.saving('current'); }), ['current', 'two']);
  assert.deepEqual(await slowly(() => served.saving('building')), ['before-last-save; building', 'two']);
  // The holo itself, and a page the build served does not have, say it too.
  for (const path of ['/_hologram/app.holo', '/no-such-page.html']) assert.equal((await fetch(new URL(path, served.url))).headers.get(LIVE_HEADER), 'before-last-save; building', path);
});
