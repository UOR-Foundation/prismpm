/**
 * Builds on a thread of their own, for `run`: the server answers from the last good build while the next is made, a
 * newer save stops an older build, and a minute after the last save the thread ends and its memory goes with it.
 *
 * A build is stopped only where nothing is being written (`stoppable`): while the model is checked, proved and its
 * examples run. What it writes, the lock, the holo and its page, it finishes writing, so a stopped build leaves the
 * files of the last good one whole. The holo takes the last one's place in one step; the folder it is published from
 * (.prism/site) and a copy asked for with --out are written file by file, and `run` serves neither. A thread that ends by itself, out of memory for one, is a build that did not run:
 * the server never goes with it.
 */
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { PrismCodeError, PrismError } from '../errors.mjs';
import { releaseHolds } from './store-gc.mjs';

/** What the build thread's shared word says of it. */
const BUSY = 0;
const STOPPABLE = 1;
const STOPPED = 2;
/** How long `close` waits for a build to finish what it is writing. A wait that ends judges nothing. */
export const CLOSE_WITHIN_MS = 5_000;
/** How long the thread is kept after the last save. */
export const REST_AFTER_MS = 60_000;

const shared = isMainThread ? null : workerData?.build?.control ?? null;
let depth = 0;
/** Wait here for the thread to be ended: a newer save took its place. */
const park = () => { parentPort.postMessage({ parked: true }); Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0); };

/** Do `work`, which writes nothing a stop could leave half done. Outside a build thread it is only done. */
export async function stoppable(work) {
  if (!shared) return work();
  if (depth === 0) {
    Atomics.store(shared, 0, STOPPABLE);
    if (Atomics.load(shared, 1) === 1) { Atomics.compareExchange(shared, 0, STOPPABLE, STOPPED); park(); }
  }
  depth += 1;
  try {
    return await work();
  } finally {
    depth -= 1;
    if (depth === 0 && Atomics.compareExchange(shared, 0, STOPPABLE, BUSY) === STOPPED) park();
  }
}

/** An error as it crosses from the thread, and back: a foreseen one keeps its code, any other its trace. */
const packed = (error) => ({ foreseen: error instanceof PrismError, message: String(error?.message ?? error), stack: error?.stack, code: error?.code, path: error?.path, syscall: error?.syscall });
const unpacked = ({ foreseen, message, stack, ...rest }) => (foreseen ? new PrismCodeError(rest.code, message) : Object.assign(new Error(message), { stack }, Object.fromEntries(Object.entries(rest).filter(([, v]) => v !== undefined))));

/**
 * A thread that builds. `build(path, options)` resolves what `modelBuild` does, or `{ stopped: true }` after `stop`;
 * it rejects with the build's own error, or `build.thread` when the thread ended before it answered. `stop()` asks
 * the build under way to end where it may; `end()` ends the thread and waits until it has let go. `builder` is the
 * module whose `modelBuild` it calls.
 */
export function buildThread({ builder = new URL('../model-cli.mjs', import.meta.url).href } = {}) {
  const control = new Int32Array(new SharedArrayBuffer(8));
  const worker = new Worker(new URL(import.meta.url), { workerData: { build: { control, builder } }, execArgv: [] });
  const id = worker.threadId;
  let asked = null;
  let ended = null;
  const end = () => (ended ??= worker.terminate().then(() => releaseHolds({ thread: id })));
  const settle = (how, value) => { const a = asked; asked = null; a?.[how](value); };
  const stopped = async () => { await end(); settle('resolve', { stopped: true }); };
  worker.on('message', (m) => {
    if (m.log !== undefined) asked?.log(m.log);
    else if (m.parked) stopped();
    else if (m.error) settle('reject', unpacked(m.error));
    else if (m.result) settle('resolve', JSON.parse(m.result));
  });
  const died = (why) => { if (!ended) { ended = Promise.resolve(releaseHolds({ thread: id })); settle('reject', new PrismCodeError('build.thread', `The build did not run to its end: ${why}. This says nothing about the app.`)); } };
  worker.on('error', (error) => died(error.code === 'ERR_WORKER_OUT_OF_MEMORY' ? 'it needed more memory than it was given' : error.message));
  worker.on('exit', () => died('its thread ended before it answered'));
  return {
    get ended() { return ended !== null; },
    build: (path, { log = () => {}, ...options } = {}) => new Promise((resolve, reject) => {
      if (ended) { reject(new PrismCodeError('build.thread', 'The build did not run: its thread had ended.')); return; }
      asked = { resolve, reject, log };
      Atomics.store(control, 1, 0);
      worker.ref();
      worker.postMessage({ path, options });
    }).finally(() => worker.unref()),
    stop: () => {
      if (!asked || ended) return;
      Atomics.store(control, 1, 1);
      if (Atomics.compareExchange(control, 0, STOPPABLE, STOPPED) === STOPPABLE) stopped();
    },
    end,
  };
}

/** Whether a build ended because the project was saved while it ran (one-text.mjs). */
const overtaken = (result) => result?.report?.diagnostics?.some((d) => d.code === 'build.changed') === true;

/**
 * The builds of a project being worked on, one at a time and the newest save first. `touched()` is told of a save at
 * once, `saved()` when it should be built, as after the last of several files.
 * `onBuilt(result, ms)` is given each build that ran to its end, `onFailed(error)` each that did not run, and
 * `onState` what the last good build is now: `building` (a newer save is being built), `failed` (the last save did
 * not build) or `current`. `build` is a first build on the same thread. With `following: false` a save is only remembered,
 * and built once `follow()` says the app is served. A build that found the project saved while it ran is no answer: the newer save
 * is. `close()` stops what is under way and waits, up to `closeMs`, until it has let go. `thread` and `clock` are
 * passed in by tests.
 */
export function builds({ path, options = {}, onBuilt, onFailed, onState = () => {}, following = true, thread = () => buildThread(), restMs = REST_AFTER_MS, closeMs = CLOSE_WITHIN_MS, clock = { set: (f, ms) => { const t = setTimeout(f, ms); t.unref(); return t; }, clear: clearTimeout, now: Date.now } }) {
  let held = null;
  let wanted = false;
  let pending = false;
  let running = null;
  let idle = null;
  let closed = false;
  const own = () => { if (!held || held.ended) held = thread(); return held; };
  const restLater = () => {
    clock.clear(idle);
    idle = clock.set(() => { if (!running) { held?.end(); held = null; } }, restMs);
  };
  const loop = async () => {
    while (wanted && !closed) {
      wanted = false;
      const started = clock.now();
      let good = false;
      try {
        const result = await own().build(path, options);
        if (result.stopped || closed || (overtaken(result) && (wanted || pending))) continue;
        good = (await onBuilt(result, clock.now() - started)) !== false;
      } catch (error) {
        if (closed) continue;
        await onFailed(error);
      }
      if (!wanted && !pending) onState(good ? 'current' : 'failed');
    }
  };
  const start = () => {
    clock.clear(idle);
    onState('building');
    if (running) held?.stop();
    else running = loop().finally(() => { running = null; if (!closed) restLater(); });
  };
  return {
    build: async (more = {}) => {
      try {
        let result;
        for (let again = 0; again < 3; again += 1) {
          wanted = false;
          result = await (running = own().build(path, { ...options, ...more }));
          if (!overtaken(result)) break;
        }
        return result;
      } finally { running = null; restLater(); }
    },
    /** The first build is served: from now on each save is built, one made during it first. */
    follow: () => { following = true; if (wanted) start(); else if (pending) onState('building'); },
    touched: () => { if (!closed) { pending = true; onState('building'); } },
    saved: () => {
      if (closed) return;
      wanted = true;
      pending = false;
      if (following) start();
    },
    /** Resolves when nothing is being built. */
    settled: async () => { while (running) await running; },
    close: async () => {
      closed = true;
      clock.clear(idle);
      held?.stop();
      let bound;
      await Promise.race([Promise.resolve(running).catch(() => {}), new Promise((done) => { bound = setTimeout(done, closeMs); })]);
      clearTimeout(bound);
      await held?.end();
    },
  };
}

if (shared) {
  const { builder } = workerData.build;
  parentPort.on('message', async ({ path, options }) => {
    try {
      const { modelBuild } = await import(builder);
      const result = await modelBuild(path, { ...options, log: (line) => parentPort.postMessage({ log: line }) });
      parentPort.postMessage({ result: JSON.stringify(result) });
    } catch (error) {
      parentPort.postMessage({ error: packed(error) });
    }
  });
}
