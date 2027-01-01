// Lean's kernel ships in the package under wasm/pinned, by the address of its bytes; prism-code never fetches it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { KERNEL_FILES, KernelMissing, ensureKernel, hasKernel, kernelFile, readKernelFile } from '../src/journey/kernel-store.mjs';
import { kappa } from '../src/blake3.mjs';
import { PINNED_OBJECTS_CID, ipfsUrls, pinnedObjectPath } from '../src/journey/ipfs.mjs';
import { gunzipSync } from 'node:zlib';

const real = (name) => readFileSync(new URL(`./fixtures/kernel/${name}`, import.meta.url));
// A machine that holds nothing: an empty store, and the package's own copies set aside.
const home = () => ({ PRISM_HOME: mkdtempSync(join(tmpdir(), 'prism-kernel-store-')), PRISM_CODE_BUNDLED: '0' });
/** Each kernel file's name, by the path its label has under the pinned objects on IPFS. */
const byPath = new Map(Object.entries(KERNEL_FILES).map(([name, f]) => [`/ipfs/${PINNED_OBJECTS_CID}/${pinnedObjectPath(f.kappa)}`, name]));
/** A stand-in for the network that keeps every URL it is asked for, and answers each pinned path with its file. */
function network(answer = (name) => ({ ok: true, status: 200, bytes: real(name) })) {
  const asked = [];
  const fetch = async (url, init) => {
    asked.push({ url, init });
    const reply = answer(byPath.get(new URL(url).pathname) ?? 'none');
    if (reply.error) throw Object.assign(new Error('fetch failed'), { cause: { code: reply.error } });
    return { ok: reply.ok, status: reply.status, arrayBuffer: async () => reply.bytes.buffer.slice(reply.bytes.byteOffset, reply.bytes.byteOffset + reply.bytes.byteLength) };
  };
  return { asked, fetch };
}

test('the fixtures beside the tests are the pinned bytes, and the package ships them only by label, under wasm/pinned', () => {
  // Each is named by the label of its decoded bytes, and kept as served.
  for (const [name, want] of Object.entries(KERNEL_FILES)) assert.deepEqual([real(name).length, kappa(want.encoding === 'gzip' ? gunzipSync(real(name)) : real(name))], [want.encodedBytes ?? want.bytes, want.kappa], name);
  // The manifest names the loader, the module and the library by the same labels, and so does its record that this
  // kernel judged this library whole: a reader admits the three by BLAKE3 with nothing else to trust.
  const manifest = JSON.parse(readFileSync(new URL('../src/journey/kernel/manifest.json', import.meta.url), 'utf8'));
  for (const [part, bound] of [['glue', 'loaderKappa'], ['wasm', 'kernelKappa'], ['library', 'libraryKappa']]) {
    const label = kappa(gunzipSync(real(manifest[part].file)));
    assert.deepEqual([manifest[part].kappa, manifest.binding[bound], KERNEL_FILES[manifest[part].file].kappa], [label, label, label], part);
  }
  assert.equal(hasKernel({ env: { PRISM_KERNEL_DIR: fileURLToPath(new URL('./fixtures/kernel/', import.meta.url)) } }), true);
  assert.deepEqual(readdirSync(new URL('../src/journey/kernel/', import.meta.url)).sort(), ['NOTICE.md', 'manifest.json']);
  const shipped = JSON.parse(readFileSync(new URL('./fixtures/package-files.json', import.meta.url), 'utf8'));
  assert.ok(!shipped.some((p) => /\.(gz|holo)$/.test(p) && p.includes('kernel')));
});

test('a missing kernel is refused, never fetched; files in the pinned store are admitted by their label', async () => {
  const env = home();
  const { asked, fetch } = network();
  assert.equal(hasKernel({ env }), false);
  assert.throws(() => readKernelFile('kernel.holo', { env }), KernelMissing);
  await assert.rejects(ensureKernel({ env, fetch }), (e) => e instanceof KernelMissing && e.code === 'kernel.unavailable');
  assert.equal(asked.length, 0, 'the network is never asked');
  // Kept in the pinned store by the BLAKE3 label of each file's bytes, they are admitted, still with no request.
  for (const [name, want] of Object.entries(KERNEL_FILES)) {
    const file = kernelFile(name, env);
    assert.equal(file, join(env.PRISM_HOME, 'kappa', 'pinned', want.kappa.slice(7, 9), want.kappa.slice(9)));
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, real(name));
  }
  assert.equal(hasKernel({ env }), true);
  assert.deepEqual(await ensureKernel({ env, fetch }), []);
  assert.equal(asked.length, 0);
});

test('planted defects S1 to S3: bytes that are not the pinned ones are never used, and never repaired from the network', async () => {
  // S1: a kept file is not the pinned bytes.
  const env = home();
  const { asked, fetch } = network();
  for (const name of Object.keys(KERNEL_FILES)) {
    const file = kernelFile(name, env);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, real(name === 'kernel.holo' ? 'lean-kernel.mjs.gz' : name));
  }
  assert.throws(() => readKernelFile('kernel.holo', { env }), /is not the pinned kernel\.holo/);
  assert.equal(hasKernel({ env }), false);
  // S2: a kept file altered on disk is refused, and ensureKernel refuses rather than fetching it again.
  writeFileSync(kernelFile('kernel.holo', env), real('kernel.holo'));
  const file = kernelFile('library.ndjson.gz', env);
  // A byte inside the compressed data: it no longer decodes, or decodes to other bytes.
  const altered = readFileSync(file);
  altered[Math.floor(altered.length / 2)] ^= 0xff;
  writeFileSync(file, altered);
  assert.throws(() => readKernelFile('library.ndjson.gz', { env }), /is not the pinned library\.ndjson\.gz/);
  await assert.rejects(ensureKernel({ env, fetch }), KernelMissing);
  assert.equal(asked.length, 0);
  // S3: a name that is not pinned is not read at all.
  assert.throws(() => readKernelFile('../config.json', { env }), /is not a pinned kernel file/);
});

test('the package ships every file it pins, so a machine that holds nothing fetches nothing', async () => {
  const env = { PRISM_HOME: mkdtempSync(join(tmpdir(), 'prism-kernel-bundled-')) };
  const { asked, fetch } = network();
  assert.equal(hasKernel({ env }), true);
  assert.deepEqual(await ensureKernel({ env, fetch }), []);
  assert.deepEqual(asked, []);
  // The store was not written: the bytes are read from the package, each admitted by its label.
  for (const name of Object.keys(KERNEL_FILES)) assert.equal(existsSync(kernelFile(name, env)), false, name);
  // With the package's copies set aside, the same machine has no kernel.
  assert.equal(hasKernel({ env: { ...env, PRISM_CODE_BUNDLED: '0' } }), false);
});
