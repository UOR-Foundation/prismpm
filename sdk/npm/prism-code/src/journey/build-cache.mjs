/**
 * What a build reuses, named by κ (BLAKE3 over the bytes it read), so nothing unchanged is checked, proved or
 * written again.
 *
 * Two keys, each a κ-label over this prism-code's version and every file of the project but what a build writes:
 *
 *   the build key   every input. A build whose key a past build of this project had, and whose holo is still the bytes
 *                   that build named, is that build: its report is answered again and nothing runs.
 *   the model key   every input but the page (view/) and the theme (design/, DESIGN.md). A build whose model key a past
 *                   build had takes that build's semantic snapshot, proof record and theorems, writes the holo with the
 *                   new page, replays its vectors and runs the contract and design gates. Lean's kernel is not asked
 *                   again about a model it already judged with this same prism-code.
 *
 * Nothing kept here is trusted on its own: a kept holo is used only when its bytes are still its label, and the holo a
 * reused model is written into carries the same proof record, so `prism-code verify` proves it again from the holo
 * alone, as it would any other. The cache is the project's (`.prism/cache/`), never shared, and deleting it costs one
 * full build.
 */
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join, relative, resolve, sep } from 'node:path';
import { kappa } from '../blake3.mjs';
import { VERSION } from '../version.mjs';
import { isBlake3 } from './kappa-opfs.mjs';
import { reuseAdmits } from './kappa-rules.mjs';
import { writeAtomic } from './kappa-store.mjs';
import { MODEL_KERNEL_FILES } from './model-kernel-pins.mjs';
import { pathInside } from './project.mjs';

export const CACHE_FOLDER = join('.prism', 'cache');

// What a build or a tool writes, at any depth: never an input.
const WRITTEN = new Set(['.prism', '.lexlean', '.lake', 'node_modules', '.git', '.claude', '.agents', '.qortara']);
// Written from the inputs: CONFORMANCE.md and BRIEF.md from the registers, session.json by the journey (project.mjs).
const GENERATED = new Set(['CONFORMANCE.md', 'session.json', 'BRIEF.md']);

/** Whether `path`, forward slashes, is an input of a build and not something a build or a tool writes. */
export const isInput = (path) => {
  const parts = path.split('/');
  return !parts.some((p) => WRITTEN.has(p)) && !GENERATED.has(parts.at(-1));
};

/** Every input file under `root`, as forward-slash paths relative to it, in byte order. */
export function inputFiles(root) {
  const out = [];
  const walk = (at) => {
    let entries;
    try {
      entries = readdirSync(at, { withFileTypes: true });
    } catch {
      return;
    }
    for (const e of entries) {
      if (WRITTEN.has(e.name)) continue;
      const path = join(at, e.name);
      if (e.isDirectory()) walk(path);
      else if (e.isFile() && !GENERATED.has(e.name)) out.push(relative(root, path).split(sep).join('/'));
    }
  };
  walk(root);
  return out.sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
}

/** κ over this prism-code's version, `salt`, and each kept file framed by its path and length. */
function keyOf(read, files, salt) {
  const parts = [Buffer.from(`prism-code/build-cache/2\0${VERSION}\0${salt}\0`)];
  for (const file of files) {
    const bytes = read.get(file);
    parts.push(Buffer.from(`${file}\0${bytes.length}\0`), bytes);
  }
  return kappa(new Uint8Array(Buffer.concat(parts)));
}

/**
 * The two keys of the project at `root` whose model is in `dir`. `salt` names what else changes the result (for a
 * build, whether it carries the sources). The page and the theme are the model folder's `view/`, `design/` and
 * `DESIGN.md`. `read` is the files the keys name: a build takes its text from them. Given `read`, the keys are of
 * those files, and nothing is read again.
 */
export function buildKeys(root, dir, { salt = '', read = new Map(inputFiles(root).map((f) => [f, readFileSync(join(root, f))])) } = {}) {
  const files = [...read.keys()];
  const model = relative(root, dir).split(sep).join('/');
  const under = (p) => (model === '' ? p : `${model}/${p}`);
  const page = (f) => f.startsWith(under('view/')) || f.startsWith(under('design/')) || f === under('DESIGN.md');
  // The brief (model/brief.toml) is judged on every check, beside the kernel's verdicts, and changes none of them.
  // So is what was accepted (model/accepted.toml): it names a judged statement and changes no verdict.
  const brief = (f) => f === 'model/brief.toml' || f === 'model/accepted.toml';
  return { read, build: keyOf(read, files, salt), model: keyOf(read, files.filter((f) => !page(f) && !brief(f)), salt) };
}

const hex = (label) => label.slice('blake3:'.length);
const folder = (dir) => join(dir, CACHE_FOLDER);

const KERNEL = MODEL_KERNEL_FILES['lean-kernel.wasm.gz'].kappa;
const LIBRARY = MODEL_KERNEL_FILES['base.ndjson.gz'].kappa;
const objectFile = (dir, label) => join(folder(dir), 'objects', hex(label));
const derivedFile = (dir, kind, key) => join(folder(dir), `${kind}-${hex(key)}.json`);

/**
 * Keep `value` as one object, named by the κ of its bytes, and under `key` a record naming that object and the kernel
 * and library it was judged with. The object is written first, so a record never names bytes that were not written.
 */
function keepObject(dir, kind, key, value) {
  const bytes = new TextEncoder().encode(JSON.stringify(value));
  const object = kappa(bytes);
  writeAtomic(objectFile(dir, object), bytes);
  writeFileSync(derivedFile(dir, kind, key), JSON.stringify({ key, kernel: KERNEL, library: LIBRARY, object }));
}

/**
 * The object kept under `key`, or null. Whether it may stand in for the work is `reuseAdmits`, stated in LexLean and
 * proved by Lean (model/rule-app): the same key, kernel and library, and bytes that are still their label.
 */
function keptObject(dir, kind, key) {
  try {
    const kept = JSON.parse(readFileSync(derivedFile(dir, kind, key), 'utf8'));
    if (!isBlake3(kept.object)) return null;
    const bytes = new Uint8Array(readFileSync(objectFile(dir, kept.object)));
    const facts = { present: 1, storedKey: kept.key, computedKey: key, storedKernel: kept.kernel, kernelPinned: KERNEL, storedLibrary: kept.library, libraryPinned: LIBRARY, storedBytes: kept.object, derivedBytes: kappa(bytes) };
    return reuseAdmits(facts) ? JSON.parse(new TextDecoder().decode(bytes)) : null;
  } catch {
    return null;
  }
}

/** Whether the kernel's record calls every theorem proved. */
export const provedWhole = (proof) => Boolean(proof) && !proof.refusal && Array.isArray(proof.theorems) && proof.theorems.every((t) => t.status === 'proved');

/** Keep what a build of this model judged: its snapshot's exact text, its proof record and its theorems. */
export function keepModel(dir, key, { snapshotBytes, proof, theorems }) {
  if (!snapshotBytes || !provedWhole(proof)) return false;
  keepObject(dir, 'model', key, { snapshot: new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(snapshotBytes), proof, theorems: theorems ?? [] });
  return true;
}

/** What `keepModel` kept for `key`, with the snapshot read back from its text; null when nothing may be reused. */
export function keptModel(dir, key) {
  const kept = keptObject(dir, 'model', key);
  if (!kept) return null;
  return { snapshotBytes: new TextEncoder().encode(kept.snapshot), snapshot: JSON.parse(kept.snapshot), proof: kept.proof, theorems: kept.theorems };
}

/** Keep a passing build's report under its build key, with the holo it names and that holo's label. */
export function keepBuild(dir, key, { holo, address, summary, diagnostics }) {
  keepObject(dir, 'build', key, { holo: pathInside(dir, holo), address, summary, diagnostics });
}

/**
 * The kept report of a build with this key, when the holo it names, a file of this project, is still the bytes of its
 * label; else null. `holo` is returned as an absolute path.
 */
export function keptBuild(dir, key) {
  const kept = keptObject(dir, 'build', key);
  if (!kept) return null;
  try {
    const inside = pathInside(dir, kept.holo);
    if (inside === null) return null;
    const holo = resolve(dir, inside);
    if (!existsSync(holo) || kappa(new Uint8Array(readFileSync(holo))) !== kept.address) return null;
    return { ...kept, holo };
  } catch {
    return null;
  }
}
