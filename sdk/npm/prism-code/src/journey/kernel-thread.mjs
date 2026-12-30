/**
 * Lean's kernel on a thread of its own, with a stack large enough for what it evaluates. The kernel is WebAssembly,
 * and its recursion runs on the stack of the thread that calls it: a `decide` over a few hundred bytes of a
 * structurally recursive definition (CRC-32 over 256 bytes) needs more than Node's main thread has, and traps with
 * "Maximum call stack size exceeded". On a worker thread the stack is what `stackSizeMb` asks for.
 *
 * The caller's side is synchronous, as `openKernel`'s `check` is: the request is posted to the thread, and the
 * caller waits on a shared word until the answer is written beside it. Node only: a page's workers have the
 * browser's stack.
 */
import { MessageChannel, Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { loadLibrary } from '../vendor/kernel-path/emit.mjs';

/** The stack the kernel's thread runs on, in MiB: CRC-32 over 400 bytes needs about 4. */
export const KERNEL_STACK_MB = 256;
/** The most bytes one answer of the kernel may take: its axioms by theorem and the last of its output. */
const ANSWER_BYTES = 64 * 1024 * 1024;
/** What the shared word says: 0 while the kernel is asked, 1 when it answered, this when its thread ended. */
const ENDED = 2;

/**
 * Open the kernel on its own thread. `loader` is the path of the kernel's admitted loader module, `wasm` and
 * `baseText` its bytes and library, `image` and `keepImage` as `openKernel` takes them. Resolves what `openKernel`
 * does, without `reset` and `memory`: `{ library, baseText, check, restart, resettable: false, resumed, labels?, setAside?, close }`.
 * `check(text, ms)` stops the thread when the kernel passes `ms` and answers a trap with `timedOut`; `restart` opens it again.
 * A thread that ends by itself, out of memory for one, is answered as a trap with `ended`: the caller hears no event while
 * it waits, so a small second thread holds the other end of a channel to the first, and wakes the caller when it closes.
 */
export async function openKernelThread({ loader, wasm, baseText, image = null, keepImage = null, labels = null, stackSizeMb = KERNEL_STACK_MB }) {
  const answer = new Uint8Array(new SharedArrayBuffer(ANSWER_BYTES));
  const start = async (keep) => {
    // A word for each thread, so the end of one stopped earlier is never taken for the end of this one.
    const control = new Int32Array(new SharedArrayBuffer(8));
    const { port1: watched, port2: held } = new MessageChannel();
    const w = new Worker(new URL(import.meta.url), {
      workerData: { loader, wasm, baseText, image, labels, control, answer, keep: !!keep, held },
      transferList: [held],
      resourceLimits: { stackSizeMb },
      // The thread runs this module, never the parent's entry flags (`--input-type` with `-e` refuses a module file).
      execArgv: [],
    });
    const ready = await new Promise((resolve, reject) => {
      w.on('message', (m) => {
        if (m.image && keep) keep(m.image);
        else if (m.ready) resolve(m);
        else if (m.error) reject(new Error(m.error));
      });
      w.once('error', reject);
    });
    w.unref();
    new Worker(new URL(import.meta.url), { workerData: { watched, control }, transferList: [watched], execArgv: [] }).unref();
    return { w, ready, control };
  };
  const starting = start(keepImage);
  starting.catch(() => {});
  const library = loadLibrary(baseText);
  let { w: worker, ready: opened, control } = await starting;
  // `ms` bounds the wait: past it the thread is stopped, its answer is a trap naming the bound, and `restart` opens
  // the kernel again before the next check (--theorem-ms).
  const check = (text, ms = Infinity) => {
    if (!worker) return { exit: 3, axioms: {}, output: 'trap: the kernel\'s thread was stopped' };
    Atomics.compareExchange(control, 0, 1, 0); // never over ENDED
    worker.postMessage({ text });
    if (Atomics.wait(control, 0, 0, ms) === 'timed-out') {
      worker.terminate();
      worker = null;
      return { exit: 3, axioms: {}, output: `trap: Lean's kernel passed ${ms} ms`, timedOut: true };
    }
    if (Atomics.load(control, 0) === ENDED) {
      worker = null;
      return { exit: 3, axioms: {}, output: 'trap: the kernel\'s thread ended before it answered', ended: true };
    }
    const length = control[1];
    if (length < 0) return { exit: 3, axioms: {}, output: 'the kernel\'s answer does not fit the thread\'s answer buffer' };
    return JSON.parse(new TextDecoder().decode(answer.slice(0, length)));
  };
  const restart = async () => { if (!worker) ({ w: worker, control } = await start(null)); };
  return {
    library, baseText, check, restart, resettable: false, resumed: opened.resumed,
    ...(labels ? { labels } : {}), ...(opened.setAside ? { setAside: opened.setAside } : {}),
    close: () => worker?.terminate(),
  };
}

if (!isMainThread && workerData?.watched) {
  const { watched, control } = workerData;
  watched.on('message', () => {}); // a port listened to keeps this thread, until the other end closes
  watched.on('close', () => { Atomics.store(control, 0, ENDED); Atomics.notify(control, 0); });
} else if (!isMainThread && workerData?.control) {
  const { loader, wasm, baseText, image, labels, control, answer, keep } = workerData;
  const enc = new TextEncoder();
  try {
    const { openKernel } = await import('./prove-core.mjs');
    const { pathToFileURL } = await import('node:url');
    const factory = (await import(pathToFileURL(loader).href)).default;
    let k = await openKernel({ factory, wasm, baseText, image, labels, keepImage: keep ? (bytes) => parentPort.postMessage({ image: bytes }) : null });
    // The kernel over its library, as it stood before any check: a check that traps leaves the instance where the
    // trap stopped it (its stack pointer among it), and a check the kernel refuses leaves it unfit to judge again
    // (every later check is refused with "'unreachable' code was reached", #964), so after either the next check
    // runs on a kernel opened again from this.
    const held = k.memory();
    let opening = null;
    parentPort.on('message', async ({ text }) => {
      if (opening) await opening;
      let r;
      try { r = k.check(text); } catch (error) { r = { exit: 3, axioms: {}, output: `trap: ${error?.message ?? error}` }; }
      if (r.exit !== 0 || /^trap: |INTERNAL PANIC/m.test(r.output)) {
        opening = openKernel({ factory, wasm, baseText, image: held, labels }).then((fresh) => { k = fresh; opening = null; });
        await opening;
      }
      const bytes = enc.encode(JSON.stringify(r));
      if (bytes.length <= answer.length) { answer.set(bytes); control[1] = bytes.length; } else control[1] = -1;
      Atomics.store(control, 0, 1);
      Atomics.notify(control, 0);
    });
    parentPort.postMessage({ ready: true, resumed: k.resumed, setAside: k.setAside ?? null });
  } catch (error) {
    parentPort.postMessage({ error: String(error?.message ?? error) });
  }
}
