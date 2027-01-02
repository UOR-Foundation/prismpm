// `lexlean serve`, kept (lexlean-core.mjs lexleanServe, wasi-memory.mjs openWasi): one instance answers request after
// request. The instance is planted here, as lexlean-retry.test.mjs plants its traps: a minimal WASI module gives the
// memory, and its exports are stood in for by functions that read the request through the host's own fd_read and
// write an answer through its fd_write, so what is tested is the host. With PRISM_LEXLEAN_SERVE_WASM,
// PRISM_LEXLEAN_SERVE_PROJECT and PRISM_LEXLEAN_SERVE_REQUEST set, the real module projects a real project too.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { COMMAND_RESULT, PRODUCTION_PROJECTION, lexleanProject, lexleanServe, serveFacet } from '../src/journey/lexlean-core.mjs';
import { openWasi, runWasi } from '../src/journey/wasi-memory.mjs';
import { kappa } from '../src/blake3.mjs';

const enc = new TextEncoder();
const dec = new TextDecoder();
const exportsSection = [0x07, 0x13, 0x02, 0x06, ...Buffer.from('memory'), 0x02, 0x00, 0x06, ...Buffer.from('_start'), 0x00, 0x00];
const head = [0x00, 0x61, 0x73, 0x6d, 0x01, 0x00, 0x00, 0x00, 0x01, 0x04, 0x01, 0x60, 0x00, 0x00, 0x03, 0x02, 0x01, 0x00, 0x05, 0x03, 0x01, 0x00, 0x01, ...exportsSection];
const QUIET = new Uint8Array([...head, 0x0a, 0x04, 0x01, 0x02, 0x00, 0x0b]);

/**
 * Instances of a stand-in `serve`: each call reads stdin to its end through the host's fd_read, and writes one answer
 * line through fd_write: the request's id and files, which entry it came in by, and how many calls this instance has
 * answered. `traps` lists the instance numbers (from 1) whose first call traps, as WebKit's do at times.
 */
async function planted(run, { traps = [], reads = [] } = {}) {
  const real = WebAssembly.instantiate;
  let made = 0;
  WebAssembly.instantiate = async (module, imports) => {
    const instance = await real(module, imports);
    const number = ++made;
    const wasi = imports.wasi_snapshot_preview1;
    const memory = instance.exports.memory;
    let answered = 0;
    const serve = (entry) => {
      if (traps.includes(number) && answered === 0) throw new WebAssembly.RuntimeError('Out of bounds memory access');
      const view = () => new DataView(memory.buffer);
      // Read: one iovec at 0 (pointer 64, length 4096), the count read at 16.
      let input = '';
      for (;;) {
        view().setUint32(0, 64, true);
        view().setUint32(4, 4096, true);
        wasi.fd_read(0, 0, 1, 16);
        const n = view().getUint32(16, true);
        if (n === 0) break;
        input += dec.decode(new Uint8Array(memory.buffer, 64, n));
      }
      const request = JSON.parse(input);
      answered += 1;
      // What the instance reads of the project through the host, now: each file of `reads`, opened under the preopened
      // root (descriptor 3) and read to its end.
      const read = {};
      for (const path of reads) {
        const name = enc.encode(path.replace(/^\/+/, ''));
        new Uint8Array(memory.buffer, 16384, name.length).set(name);
        assert.equal(wasi.path_open(3, 0, 16384, name.length, 0, 0n, 0n, 0, 24), 0, `the host opens ${path}`);
        const fd = view().getUint32(24, true);
        let text = '';
        for (;;) {
          view().setUint32(0, 20480, true);
          view().setUint32(4, 4096, true);
          wasi.fd_read(fd, 0, 1, 16);
          const n = view().getUint32(16, true);
          if (n === 0) break;
          text += dec.decode(new Uint8Array(memory.buffer, 20480, n));
        }
        wasi.fd_close(fd);
        read[path] = text;
      }
      const facets = request.media_types.map((media_type) => ({ media_type, spec: 'stand-in/1', body: JSON.stringify({ media_type, files: request.files, params: request.params }), kappa: 'blake3:' + '0'.repeat(64) }));
      const line = enc.encode(JSON.stringify({ id: request.id, entry, answered, instance: number, elaborations: 1, facets, read }) + '\n');
      new Uint8Array(memory.buffer, 8192, line.length).set(line);
      view().setUint32(0, 8192, true);
      view().setUint32(4, line.length, true);
      wasi.fd_write(1, 0, 1, 16);
      return 0;
    };
    return { exports: { memory, _start: () => serve('_start'), __main_void: () => serve('__main_void') } };
  };
  try {
    return { result: await run(), made };
  } finally {
    WebAssembly.instantiate = real;
  }
}

const module = await WebAssembly.compile(QUIET);
const project = new Map([['/lexlean.toml', enc.encode('[package]\n')], ['/src/Main.lex.tex', enc.encode('% a model\n')]]);

test('runWasi is still one run: a module that answers once is entered by _start and exits 0', async () => {
  const r = await runWasi(module, { files: project });
  assert.deepEqual([r.exit, r.stdout.length, r.stderr.length], [0, 0, 0]);
});

test('a kept instance is entered by _start once and by __main_void after, and each call reads only its own input', async () => {
  const { result } = await planted(async () => {
    const kept = await openWasi(module, { files: project, args: ['serve'] });
    const answers = [];
    for (const id of ['a', 'b', 'c']) answers.push(JSON.parse(dec.decode(kept.call(enc.encode(JSON.stringify({ id, files: {}, media_types: [], params: {} }) + '\n')).stdout)));
    return answers;
  });
  assert.deepEqual(result.map((a) => [a.id, a.entry, a.answered, a.instance]), [['a', '_start', 1, 1], ['b', '__main_void', 2, 1], ['c', '__main_void', 3, 1]]);
});

test('lexleanServe names every file by its BLAKE3 label, follows setFiles, and asks one instance', async () => {
  const { result, made } = await planted(async () => {
    const server = await lexleanServe(module, project);
    const first = await server.ask({ media_types: [COMMAND_RESULT] });
    const edited = new Map(project);
    edited.set('/src/Main.lex.tex', enc.encode('% a model, edited\n'));
    server.setFiles(edited);
    const second = await server.ask({ media_types: [COMMAND_RESULT, PRODUCTION_PROJECTION], params: { request: { spec: 'lexlean/production-request/2', roots: [] } } });
    return { first, second };
  });
  assert.equal(made, 1, 'one instance answers both');
  const files = serveFacet(result.first, COMMAND_RESULT).body.files;
  assert.deepEqual(files, { 'lexlean.toml': kappa(enc.encode('[package]\n')), 'src/Main.lex.tex': kappa(enc.encode('% a model\n')) });
  assert.equal(serveFacet(result.second, COMMAND_RESULT).body.files['src/Main.lex.tex'], kappa(enc.encode('% a model, edited\n')));
  assert.deepEqual(serveFacet(result.second, PRODUCTION_PROJECTION).body.params, { request: { spec: 'lexlean/production-request/2', roots: [] } });
  assert.deepEqual([result.first.entry, result.second.entry, result.second.retried], ['_start', '__main_void', 0]);
});

test('setFiles while the instance is still opening: each request reads the bytes its labels name', async () => {
  const { result, made } = await planted(async () => {
    const server = await lexleanServe(module, project);
    // The first ask starts opening the instance; the files change before it is open; then a second ask.
    const first = server.ask({ media_types: [COMMAND_RESULT] });
    const edited = new Map(project);
    edited.set('/src/Main.lex.tex', enc.encode('% a model, edited\n'));
    server.setFiles(edited);
    const second = server.ask({ media_types: [COMMAND_RESULT] });
    return { first: await first, second: await second };
  }, { reads: ['/src/Main.lex.tex'] });
  assert.equal(made, 1);
  for (const [answer, source] of [[result.first, '% a model\n'], [result.second, '% a model, edited\n']]) {
    assert.equal(serveFacet(answer, COMMAND_RESULT).body.files['src/Main.lex.tex'], kappa(enc.encode(source)), 'the label the request names');
    assert.equal(answer.read['/src/Main.lex.tex'], source, 'the bytes the instance read through the host');
  }
});

test('initial file snapshot owns the caller map and byte buffers', async () => {
  const path = '/src/Main.lex.tex';
  const backup = '/lexlean.toml';
  const bytes = enc.encode('original');
  const map = new Map([[path, bytes], [backup, enc.encode('[package]')]]);
  const { result } = await planted(async () => {
    const server = await lexleanServe(module, map);
    const first = server.ask({ media_types: [COMMAND_RESULT] });
    bytes.fill(120);
    map.set(backup, enc.encode('modified'));
    return first;
  }, { reads: [path, backup] });
  assert.equal(result.read[path], 'original');
  assert.equal(result.read[backup], '[package]');
  const names = serveFacet(result, COMMAND_RESULT).body.files;
  assert.equal(names['src/Main.lex.tex'], kappa(enc.encode(result.read[path])));
  assert.equal(names['lexlean.toml'], kappa(enc.encode(result.read[backup])));
});

// A real minimal WASI command (no replacement exports): open src/Main.lex.tex, read through the host's
// fd_read, then write those bytes to stdout as the JSON answer. This exercises actual WASM imports,
// not compiler semantics. All immediates/lengths below are small except the read capacity (64).
function fileEchoModule() {
  const v = (xs) => [xs.length, ...xs.flat()];
  const str = (s) => [enc.encode(s).length, ...enc.encode(s)];
  const section = (n, bytes) => [n, bytes.length, ...bytes];
  const i32 = 0x7f, i64 = 0x7e;
  const type = (args, returns) => [0x60, ...v(args), ...v(returns)];
  const imp = (s, t) => [...str('wasi_snapshot_preview1'), ...str(s), 0, t];
  const ex = (s, kind, index) => [...str(s), kind, index];
  const code = [
    0, // no locals
    // path_open(3, 0, 0, 16, 0, 0n, 0n, 0, 24)
    0x41, 3, 0x41, 0, 0x41, 0, 0x41, 16, 0x41, 0, 0x42, 0, 0x42, 0, 0x41, 0, 0x41, 24, 0x10, 0, 0x1a,
    // iovec: pointer 48, capacity 64
    0x41, 32, 0x41, 48, 0x36, 2, 0, 0x41, 36, 0x41, 0xc0, 0, 0x36, 2, 0,
    // fd_read(*(24), 32, 1, 40)
    0x41, 24, 0x28, 2, 0, 0x41, 32, 0x41, 1, 0x41, 40, 0x10, 1, 0x1a,
    // iovec length = nread; fd_write(1,32,1,40)
    0x41, 36, 0x41, 40, 0x28, 2, 0, 0x36, 2, 0,
    0x41, 1, 0x41, 32, 0x41, 1, 0x41, 40, 0x10, 2, 0x1a, 0x0b,
  ];
  const filename = enc.encode('src/Main.lex.tex');
  return WebAssembly.compile(Uint8Array.from([
    0, 97, 115, 109, 1, 0, 0, 0,
    ...section(1, v([type([i32,i32,i32,i32,i32,i64,i64,i32,i32], [i32]), type([i32,i32,i32,i32], [i32]), type([], [])])),
    ...section(2, v([imp('path_open',0), imp('fd_read',1), imp('fd_write',1)])),
    ...section(3, v([2])),
    ...section(5, v([[0,1]])),
    ...section(7, v([ex('memory',2,0), ex('_start',0,3)])),
    ...section(10, v([[code.length,...code]])),
    ...section(11, v([[0,0x41,0,0x0b,filename.length,...filename]])),
  ]));
}

test('real WASM command sees the snapshotted bytes despite queued caller mutation', async () => {
  const guest = await fileEchoModule();
  const initial = Buffer.from('{"marker":"original"}');
  const replacement = Buffer.from('{"marker":"modified"}');
  const map = new Map([['/src/Main.lex.tex', initial]]);
  const server = await lexleanServe(guest, map);
  const pending = server.ask({ media_types: [COMMAND_RESULT] });
  replacement.copy(initial);
  map.set('/src/Main.lex.tex', replacement);
  assert.equal((await pending).marker, 'original');
});

test('setFiles snapshots reused maps and buffers without altering earlier queued turns', async () => {
  const path = '/src/Main.lex.tex';
  const shared = Buffer.from('one');
  const map = new Map([[path, shared]]);
  const { result, made } = await planted(async () => {
    const server = await lexleanServe(module, map);
    const first = server.ask({ media_types: [COMMAND_RESULT] });
    shared.write('two');
    server.setFiles(map);
    const second = server.ask({ media_types: [COMMAND_RESULT] });
    shared.write('bad');
    map.set(path, Buffer.from('bad'));
    return Promise.all([first, second]);
  }, { reads: [path] });
  assert.equal(made, 1);
  for (const [answer, text] of [[result[0], 'one'], [result[1], 'two']]) {
    assert.equal(answer.read[path], text);
    assert.equal(serveFacet(answer, COMMAND_RESULT).body.files['src/Main.lex.tex'], kappa(enc.encode(text)));
  }
});

test('queued ask binds nested request parameters and media types at invocation', async () => {
  const { result } = await planted(async () => {
    const server = await lexleanServe(module, project);
    const params = { request: { roots: ['original'] } };
    const media_types = [COMMAND_RESULT];
    const first = server.ask({ media_types, params });
    params.request.roots[0] = 'changed';
    media_types.push(PRODUCTION_PROJECTION);
    const second = server.ask({ media_types, params });
    return Promise.all([first, second]);
  });
  assert.equal(result[0].facets.length, 1);
  assert.deepEqual(serveFacet(result[0], COMMAND_RESULT).body.params, { request: { roots: ['original'] } });
  assert.equal(result[1].facets.length, 2);
  assert.deepEqual(serveFacet(result[1], PRODUCTION_PROJECTION).body.params, { request: { roots: ['changed'] } });
});

test('invalid request serialization rejects without poisoning subsequent queued asks', async () => {
  const { result } = await planted(async () => {
    const server = await lexleanServe(module, project);
    const cycle = {};
    cycle.self = cycle;
    const first = server.ask({ media_types: [COMMAND_RESULT], params: cycle });
    const second = server.ask({ media_types: [COMMAND_RESULT] });
    await assert.rejects(first, TypeError);
    return second;
  });
  assert.equal(result.facets.length, 1);
});

test('two asks at once open one instance and are answered in order', async () => {
  const { result, made } = await planted(async () => {
    const server = await lexleanServe(module, project);
    return Promise.all([server.ask({ media_types: [COMMAND_RESULT] }), server.ask({ media_types: [COMMAND_RESULT] }), server.ask({ media_types: [COMMAND_RESULT] })]);
  });
  assert.equal(made, 1, 'one instance, not one per pending ask');
  assert.deepEqual(result.map((r) => [r.id, r.entry, r.answered, r.instance]), [['1', '_start', 1, 1], ['2', '__main_void', 2, 1], ['3', '__main_void', 3, 1]]);
});

test('a request that fails does not stop the ones after it', async () => {
  const { result } = await planted(async () => {
    const server = await lexleanServe(module, project);
    const failed = server.ask({ media_types: null }).then(() => 'answered', () => 'refused');
    const after = server.ask({ media_types: [COMMAND_RESULT] });
    return { failed: await failed, after: await after };
  });
  assert.equal(result.failed, 'refused');
  assert.equal(result.after.instance, 1);
});

test('a trap is not an answer: the request is asked of a new instance, and the next request goes to that one', async () => {
  const { result, made } = await planted(async () => {
    const server = await lexleanServe(module, project);
    const first = await server.ask({ media_types: [COMMAND_RESULT] });
    const second = await server.ask({ media_types: [COMMAND_RESULT] });
    return { first, second };
  }, { traps: [1, 2] });
  assert.equal(made, 3);
  assert.deepEqual([result.first.retried, result.first.instance, result.first.entry], [2, 3, '_start']);
  assert.deepEqual([result.second.retried, result.second.instance, result.second.entry], [0, 3, '__main_void']);
});

test('a request that traps on every instance is refused as lexlean.wasm-failed, not answered', async () => {
  await assert.rejects(planted(async () => (await lexleanServe(module, project)).ask({ media_types: [COMMAND_RESULT] }), { traps: [1, 2, 3, 4, 5, 6, 7] }), { code: 'lexlean.wasm-failed' });
});

test('serveFacet: a missing facet throws, a refused one is said', () => {
  assert.deepEqual(serveFacet({ facets: [{ media_type: COMMAND_RESULT, refused: { code: 'LLC0202' } }] }, COMMAND_RESULT), { refused: { code: 'LLC0202' } });
  assert.throws(() => serveFacet({ refused: { code: 'LLC0001' } }, COMMAND_RESULT), { code: 'lexlean.wasm-failed' });
});

const realWasm = process.env.PRISM_LEXLEAN_SERVE_WASM;
const realProject = process.env.PRISM_LEXLEAN_SERVE_PROJECT;
const realRequest = process.env.PRISM_LEXLEAN_SERVE_REQUEST;
test('with the real module: a project is checked and projected in one elaboration, the same bytes twice, and an edit changes them', { skip: !(realWasm && realProject && realRequest) && 'PRISM_LEXLEAN_SERVE_WASM, _PROJECT and _REQUEST name a serve build of LexLean, a project and its production request' }, async () => {
  const files = new Map();
  const walk = (rel) => { for (const e of readdirSync(join(realProject, rel), { withFileTypes: true })) { const r = rel ? `${rel}/${e.name}` : e.name; if (e.isDirectory()) walk(r); else files.set(`/${r}`, new Uint8Array(readFileSync(join(realProject, r)))); } };
  walk('');
  const request = JSON.parse(readFileSync(realRequest, 'utf8'));
  const server = await lexleanServe(await WebAssembly.compile(readFileSync(realWasm)), files);
  const a = await lexleanProject(server, request);
  const b = await lexleanProject(server, request);
  assert.equal(a.elaborations, 1);
  assert.equal(a.check.body.exit_code, 0);
  assert.equal(a.projection.body.certified, false);
  assert.ok(a.projection.body.files.length > 0);
  assert.equal(b.projection.kappa, a.projection.kappa, 'the same model gives the same projection');
  // An edit of the model's meaning, given as PRISM_LEXLEAN_SERVE_EDIT=["<module path>", "<find>", "<replace>"]: the
  // projected code changes, and only by being projected again.
  const edit = process.env.PRISM_LEXLEAN_SERVE_EDIT ? JSON.parse(process.env.PRISM_LEXLEAN_SERVE_EDIT) : null;
  if (edit) {
    const [path, find, replace] = edit;
    const source = dec.decode(files.get(path));
    assert.ok(source.includes(find), `${path} holds ${find}`);
    const edited = new Map(files);
    edited.set(path, enc.encode(source.replace(find, replace)));
    server.setFiles(edited);
    const c = await lexleanProject(server, request);
    assert.equal(c.check.body.exit_code, 0, JSON.stringify(c.check.body.diagnostics ?? []).slice(0, 400));
    assert.notEqual(c.projection.kappa, a.projection.kappa, 'the model changed, and so did its projection');
  }
  server.setFiles(files);
  assert.equal((await lexleanProject(server, request)).projection.kappa, a.projection.kappa, 'the model restored gives the first projection back');
});
