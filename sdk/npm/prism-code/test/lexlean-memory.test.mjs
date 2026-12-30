// A device that refuses LexLean the memory it asks for has no verdict on the model: the run ends with its own code,
// lexlean.wasm-memory, and is not tried again here, since the same worker would meet the same memory.
//
// The engine refuses at the start, where each browser throws its own thing, or in the middle, where LexLean itself
// ends: it traps after writing "memory allocation of N bytes failed", or it finishes with exit 4 and LLS8001
// "<file>: out of memory". The texts below are the ones measured: the starts in Chromium 141, Firefox 142 and
// WebKit 26.0, the ends with LexLean given a real maximum. The instance is a stand-in that writes them.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { lexleanCheck, lexleanDeclare, lexleanRun, lexleanSnapshot } from '../src/journey/lexlean-core.mjs';
import { buildFromFiles } from '../src/journey/build-core.mjs';
import { lexleanWasmFile } from '../src/journey/lexlean-wasm.mjs';
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';

const enc = new TextEncoder();
const EMPTY = await WebAssembly.compile(new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0]));
const FILE = 'src/App.lex.tex';
const result = (exit_code, diagnostics) => JSON.stringify({ artifacts: [], command: 'check', diagnostics, exit_code, modules: [], spec: 'lexlean/command-result/1', success: exit_code === 0 });
const diagnostic = (code, message) => ({ causes: [], code, help: [], labels: [], message, notes: [], severity: 'error', spec: 'lexlean/diagnostic/1' });

/**
 * Run `run` with every instance replaced by one that does `step`: `{ start }` is thrown in place of an instance;
 * else `out` and `err` are written through the host's own fd_write, then it traps (`trap`) or exits with `exit`.
 */
async function acted(steps, run) {
  const real = WebAssembly.instantiate;
  let made = 0;
  WebAssembly.instantiate = async (_module, { wasi_snapshot_preview1: wasi }) => {
    const step = steps[Math.min(made, steps.length - 1)];
    made += 1;
    if ('start' in step) throw step.start;
    const memory = new WebAssembly.Memory({ initial: 1 });
    const write = (fd, text) => {
      const bytes = enc.encode(text);
      new Uint8Array(memory.buffer).set(bytes, 64);
      const view = new DataView(memory.buffer);
      view.setUint32(0, 64, true);
      view.setUint32(4, bytes.length, true);
      assert.equal(wasi.fd_write(fd, 0, 1, 8), 0);
    };
    return { exports: { memory, _start() {
      if (step.out) write(1, step.out);
      if (step.err) write(2, step.err);
      if (step.trap) throw new WebAssembly.RuntimeError(step.trap);
      wasi.proc_exit(step.exit ?? 0);
    } } };
  };
  try {
    return { answer: await run(), made };
  } catch (error) {
    return { error, made };
  } finally {
    WebAssembly.instantiate = real;
  }
}
const refused = ({ error, made }) => {
  assert.equal(error?.code, 'lexlean.wasm-memory');
  assert.match(error.message, /no verdict on the model/);
  assert.equal(made, 1, 'not tried again');
};
const ALLOCATION = { err: 'memory allocation of 1048576 bytes failed\n', trap: 'unreachable' };
const FINISHED_JSON = { exit: 4, out: result(4, [diagnostic('LLS8001', `${FILE}: out of memory`)]) };

for (const [browser, start] of [
  ['Chromium', new RangeError('WebAssembly.instantiate(): Out of memory: Cannot allocate Wasm memory for new instance')],
  ['Firefox, which throws a text', 'out of memory'],
  ['WebKit', new RangeError('Out of memory')],
]) {
  test(`refused at the start, as in ${browser}`, async () => refused(await acted([{ start }], () => lexleanCheck(EMPTY, new Map()))));
}

test('any other failure at the start is thrown as it is', async () => {
  for (const start of [new RangeError('Maximum call stack size exceeded'), new WebAssembly.LinkError('import object field is not a Function')]) {
    const { error, made } = await acted([{ start }], () => lexleanCheck(EMPTY, new Map()));
    assert.equal(error, start);
    assert.equal(made, 1);
  }
});

test('refused in the middle: the trap after a failed allocation is not a fault of the engine, and is not tried again', async () => {
  refused(await acted([ALLOCATION], () => lexleanRun(EMPTY, new Map(), ['check'])));
});

test('a trap that says nothing of memory is still tried again and still lexlean.wasm-failed', async () => {
  const { error, made } = await acted([{ trap: 'unreachable' }], () => lexleanRun(EMPTY, new Map(), ['check']));
  assert.equal(error.code, 'lexlean.wasm-failed');
  assert.equal(made, 3);
});

// Every code LexLean 9ba600d0 gives a file it could not read. The system's reason comes last in the message.
const READS = [
  ['LLS8001', `${FILE}: out of memory`, 4],
  ['LLC0101', 'lexlean.toml: out of memory', 2],
  ['LLC0102', 'lexlean.lock: out of memory; run `lexlean lock`', 2],
  ['LLC0108', 'lexlean-workspace.toml: out of memory', 2],
  ['LLR3001', 'packages/nat/lexicon.toml: out of memory', 2],
  ['LLR3007', 'model artifact `data/a.bin` cannot be read: out of memory', 2],
];
for (const [code, message, exit] of READS) {
  test(`refused in the middle, where LexLean finishes with ${code}: every command says so, and none gives a result`, async () => {
    refused(await acted([{ exit, out: result(exit, [diagnostic('LLP2001', 'another problem'), diagnostic(code, message)]) }], () => lexleanCheck(EMPTY, new Map())));
    // A check after it could pass, since it needs less memory, and the model would then read as refused with no reason.
    const text = { exit, err: `error[${code}]: ${message}\n  --> lexlean.toml:1:1\n` };
    for (const command of [() => lexleanSnapshot(EMPTY, new Map()), () => lexleanDeclare(EMPTY, new Map(), '')]) refused(await acted([text, { exit: 0, out: result(0, []) }], command));
  });
}

test('a build in memory refused so gives the code and no diagnostic on the model', async () => {
  const { answer } = await acted([FINISHED_JSON], () => buildFromFiles({ files: new Map([['/lexlean.toml', enc.encode('')]]), lexlean: EMPTY, evaluator: null }));
  assert.equal(answer.ok, false);
  assert.equal(answer.code, 'lexlean.wasm-memory');
  assert.deepEqual(answer.diagnostics, []);
  assert.doesNotMatch(answer.message, /refused the model/);
});

test('what LexLean says of the model itself stays an answer, whatever words it holds', async () => {
  for (const [exit, code, message] of [
    [4, 'LLS8001', `${FILE}: permission denied`],
    [4, 'LLS8001', 'src/out of memory.lex.tex: permission denied'],
    [2, 'LLP2001', 'the theorem out_of_memory: out of memory'],
    [2, 'LLC0101', 'lexlean-toolchain pins `x: out of memory`, not the exact toolchain'],
  ]) {
    const { answer, made } = await acted([{ exit, out: result(exit, [diagnostic(code, message)]) }], () => lexleanCheck(EMPTY, new Map()));
    assert.equal(answer.success, false);
    assert.equal(answer.diagnostics[0].message, message);
    assert.equal(made, 1);
  }
});

test('LexLean text of one problem is never joined to the words of another', async () => {
  const err = `error[LLS8001]: ${FILE}: permission denied\nerror[LLP2001]: the theorem a: out of memory\n`;
  const { answer } = await acted([{ exit: 4, err }], () => lexleanRun(EMPTY, new Map(), ['snapshot', '--all']));
  assert.equal(answer.exit, 4);
});

test('a build whose prover is refused memory does not blame the kernel', async () => {
  const snapshot = { exit: 0, out: JSON.stringify({ semantic_id: '0'.repeat(64) }) };
  const { answer } = await acted([{ exit: 0, out: result(0, []) }, snapshot, ALLOCATION], () => buildFromFiles({
    files: new Map([['/lexlean.toml', enc.encode('')]]), lexlean: EMPTY, evaluator: null, prove: ({ files, lexlean }) => lexleanDeclare(lexlean, files, ''),
  }));
  assert.equal(answer.stage, 'prove');
  assert.equal(answer.code, 'lexlean.wasm-memory');
  assert.doesNotMatch(answer.message, /kernel could not run/);
  assert.deepEqual([answer.ok, answer.checked, answer.reason], [false, false, answer.message]);
});

test('the pinned LexLean starts with 256 MiB, so a check that needs less never grows its memory', async () => {
  const file = readFileSync(lexleanWasmFile({ env: {} }));
  const bytes = file[0] === 0x1f ? gunzipSync(file) : file;
  const instance = await WebAssembly.instantiate(await WebAssembly.compile(bytes), { wasi_snapshot_preview1: new Proxy({}, { get: () => () => 0 }) });
  assert.equal(instance.exports.memory.buffer.byteLength, 256 * 1024 * 1024);
});
