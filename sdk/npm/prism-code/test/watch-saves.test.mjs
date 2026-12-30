// The saves `run` is told of (src/journey/watch-saves.mjs).
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { watchSaves } from '../src/journey/watch-saves.mjs';

const pause = (ms) => new Promise((done) => setTimeout(done, ms));
const told = () => { const t = { touched: 0, saved: 0 }; return { t, making: { touched: () => { t.touched += 1; }, saved: () => { t.saved += 1; } } }; };

test('an event that names no file is an edit when an input changed, and is not when a build wrote its output', async () => {
  const { t, making } = told();
  let say, key = 'a', stopped = false;
  const stop = watchSaves('p', making, { quietMs: 5, key: () => key, watching: (root, options, f) => { say = f; return { close: () => { stopped = true; } }; } });
  say('change', null); await pause(20);
  assert.deepEqual(t, { touched: 0, saved: 0 }, 'nothing changed');
  key = 'b';
  say('change', null); say('change', null); await pause(20);
  assert.deepEqual(t, { touched: 1, saved: 1 });
  say('change', 'app/.prism/build/app.holo'); say('change', 'CONFORMANCE.md'); await pause(20);
  assert.deepEqual(t, { touched: 1, saved: 1 }, 'what a build writes is no edit');
  say('change', 'app/src/App.lex.tex'); say('change', 'app/view/app.js'); await pause(20);
  assert.deepEqual(t, { touched: 3, saved: 2 }, 'each file is told at once, and built once');
  say('change', 'README.md'); stop(); await pause(20);
  assert.deepEqual([t.saved, stopped], [2, true]);
});

test('a file saved in a real folder is told', async () => {
  const root = mkdtempSync(join(tmpdir(), 'watch-saves-'));
  mkdirSync(join(root, 'src'));
  writeFileSync(join(root, 'src', 'a.txt'), 'one');
  const { t, making } = told();
  const stop = watchSaves(root, making);
  writeFileSync(join(root, 'src', 'a.txt'), 'two');
  for (let i = 0; i < 100 && t.saved === 0; i += 1) await pause(20);
  stop();
  assert.ok(t.touched >= 1 && t.saved >= 1, JSON.stringify(t));
});
