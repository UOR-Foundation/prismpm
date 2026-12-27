/**
 * One build, one text; and one check or verify, one text. Each reads the project more than once. Each reading inside `withOneText` goes through
 * `projectFiles` and is held, by κ, to the text the build began with: a file saved meanwhile, even one saved back as it
 * was, stops the work.
 *
 * The text is the files a build reads, by name: the model, its page and theme, the registers, the tests, and what a
 * register or a lock names. A log or an editor's own file is not of it.
 */
import { AsyncLocalStorage } from 'node:async_hooks';
import { readFileSync } from 'node:fs';
import { join, relative, resolve, sep } from 'node:path';
import { kappa } from '../blake3.mjs';
import { TEST_FILE } from '../contract-rules.mjs';
import { PrismCodeError } from '../errors.mjs';
import { buildKeys, inputFiles, isInput } from './build-cache.mjs';
import { withShippedLexicon } from './relock.mjs';
import { shippedLexicon } from './template.mjs';

const texts = new AsyncLocalStorage();

const READ = /^((model|features|language|view|design)\/.*|prism\.toml|lexlean\.(toml|lock)|template\.lock|lakefile\.toml|lean-toolchain|lake-manifest\.json|DESIGN\.md)$|\.lex\.tex$/;
const NAMING = /^(lexlean\.(toml|lock)|template\.lock|model\/[^/]+\.toml)$/;
const NAMED = /\b(?:path|source|lockfile|artifact|file)"?\s*[=:]\s*"([^"]+)"/g;

/** κ of the files of `paths` a build reads. `get` gives a path's bytes; `model` is the model's folder, `app/` say. */
function textKey(paths, get, model = '') {
  const at = (path) => (path.startsWith(model) ? [path, path.slice(model.length)] : [path]);
  const own = paths.filter((p) => isInput(p) && !/(^|\/)target\//.test(p));
  const named = new Set(own.filter((p) => at(p).some((q) => NAMING.test(q))).flatMap((p) => [...new TextDecoder().decode(get(p)).matchAll(NAMED)].map((m) => m[1])));
  const read = own.filter((p) => TEST_FILE.test(p) || at(p).some((q) => READ.test(q) || q.split('/').some((_, i, parts) => named.has(parts.slice(0, i + 1).join('/')))));
  return kappa(new TextEncoder().encode(JSON.stringify(read.sort().map((p) => [p, kappa(get(p))]))));
}

const keyOf = (files) => textKey([...files.keys()].map((p) => p.slice(1)), (p) => files.get(`/${p}`));

/**
 * What a build of the model at `dir`, in the project at `root`, begins with: its `keys` (build-cache.mjs), the model's
 * `files` as `projectFiles` gives them, and `isChanged()`, whether a reading since differed.
 */
export function beginText(root, dir, options) {
  const keys = buildKeys(root, dir, options);
  const model = relative(root, dir).split(sep).join('/').replace(/.$/, '$&/');
  const files = withShippedLexicon(new Map([...keys.read].filter(([p]) => p.startsWith(model)).map(([p, bytes]) => [`/${p.slice(model.length)}`, bytes])), shippedLexicon);
  const whole = textKey([...keys.read.keys()], (p) => keys.read.get(p), model);
  const text = { dir: resolve(dir), key: keyOf(files), changed: false, keys, files };
  text.isChanged = () => {
    try {
      return text.changed || textKey(inputFiles(root), (p) => new Uint8Array(readFileSync(join(root, p))), model) !== whole;
    } catch {
      return true;
    }
  };
  return text;
}

export const changedError = () => new PrismCodeError('build.changed', 'The project was saved while it was being built, so this build is of no one text. It is not recorded as the build of this project.');

/** The same for `check` and `verify`, which record nothing: a pass would be of no text the project ever had. */
export const uncheckedError = () => new PrismCodeError('check.changed', 'The project was saved while it was being checked, so there is no answer for it as it is now.');

/** What `work` gives, or null when the project under `root` was saved meanwhile: a file of it differed, was gone or was held. */
export async function unlessChanged(root, work) {
  try {
    return await work();
  } catch (error) {
    if (error.code === 'build.changed' || (/^(ENOENT|EBUSY|EPERM)$/.test(error.code) && `${error.path}`.startsWith(resolve(root) + sep))) return null;
    throw error;
  }
}

/** Do `work` with every reading held to `text`, when there is one. */
export const withOneText = (text, work) => (text ? texts.run(text, work) : work());

/** `files`, just read from `dir`, when they are the text held to; throws `build.changed` when they are not. */
export function heldToOneText(dir, files) {
  const text = texts.getStore();
  if (text && text.dir === resolve(dir) && keyOf(files) !== text.key) {
    text.changed = true;
    throw changedError();
  }
  return files;
}
