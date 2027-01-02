/**
 * The files of a Prism app on disk. The app lives in one folder, `prism/`
 * beside the user's code (or the current folder when it already holds a
 * `prism.toml`), so an existing repository gains one directory and nothing
 * else.
 *
 *   prism/src/<App>.lex.tex   the LexLean model: the app's one source of truth
 *   prism/prism.toml          the app's manifest, granting nothing
 *   prism/session.json        what was checked, proved and built, and where
 *   prism/...                 the LexLean and PrismPM project files of the template
 *
 * A new app starts from the canonical template (template.mjs, `init`). The starter modules (test/fixtures/starters),
 * each file named by its SHA-256 in their index.json and copied only when its
 * bytes have that address. After that the model is the author's: Prism never
 * writes it again.
 */
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, isAbsolute, join, relative, resolve } from 'node:path';
import { PrismCodeError } from '../errors.mjs';
import { templateFiles } from '../init.mjs';
import { kappa } from '../blake3.mjs';

export const SESSION_SCHEMA = 'prism/session/2';
const TEMPLATE_MODULE = 'TextRequest';
const RENAMED = ['lexlean.toml', 'lakefile.toml', 'lake-manifest.json', 'prismpm.toml'];
const UNUSED = [`src/${TEMPLATE_MODULE}.lex.tex`, 'src/Foundation/Utf8.lex.tex'];
// Not shipped: the starters an app was made from before the canonical template, kept as fixtures for the tests and
// for the IDE's own rule tables.
const STARTERS = new URL('../../test/fixtures/starters/', import.meta.url);

export const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex');

/** The app folder for a working directory. */
export function appDir(cwd) {
  if (existsSync(join(cwd, 'prism.toml')) && !existsSync(join(cwd, 'prism', 'prism.toml'))) return cwd;
  return join(cwd, 'prism');
}

const write = (dir, path, content) => {
  mkdirSync(dirname(join(dir, path)), { recursive: true });
  writeFileSync(join(dir, path), content);
};

/** The model folder's record of what prism-code last did there: written by the build, no file of the project's own. */
export const SESSION_FILE = 'session.json';

/** `path`, a file under `dir`, as a record kept in `dir` names it: from `dir`, with `/`. Null for one outside it. */
export function pathInside(dir, path) {
  if (typeof path !== 'string' || path === '') return null;
  const from = relative(resolve(dir), resolve(dir, path));
  return from === '' || from === '..' || /^\.\.[\\/]/.test(from) || isAbsolute(from) ? null : from.replaceAll('\\', '/');
}

/** The session's status with every path it holds passed through `each`. The record names files of its own folder only. */
function withPaths(status, each) {
  const out = { ...status };
  if (out.holo) out.holo = each(out.holo);
  for (const name of ['built', 'ruleApp']) if (out[name]) out[name] = { ...out[name], path: each(out[name].path), site: each(out[name].site) };
  return out;
}

/**
 * The record, its paths absolute in `dir` as it is now. A project copied or moved is answered from its own files: a
 * path that leads out of `dir`, as an earlier prism-code wrote of the folder it was copied from, is read as none.
 */
export function readSession(dir) {
  const here = (path) => { const inside = pathInside(dir, path); return inside === null ? null : resolve(dir, inside); };
  try {
    const session = JSON.parse(readFileSync(join(dir, SESSION_FILE), 'utf8'));
    if (session.schema === SESSION_SCHEMA) return { ...session, status: withPaths(session.status ?? {}, here) };
  } catch {
    // No session yet, or one of an earlier prism-code: either way the record starts empty.
  }
  return { schema: SESSION_SCHEMA, starter: null, status: {} };
}

export function writeSession(dir, session) {
  write(dir, SESSION_FILE, `${JSON.stringify({ ...session, status: withPaths(session.status ?? {}, (path) => pathInside(dir, path)) }, null, 2)}\n`);
}

/** The starters this package carries: `{ name: { module, shape, files } }`. */
// starters() and startApp() read test/fixtures/starters, which the package does not carry: they serve the tests and
// the IDE's site builder from a checkout of this repository, never an installed package.
export function starters({ root = STARTERS } = {}) {
  return JSON.parse(readFileSync(new URL('index.json', root), 'utf8')).starters;
}

/** The files under `folder` of the app folder, relative to the app folder, sorted: on disk, or in `read`. */
function filesUnder(dir, folder, read = null) {
  if (read) return [...read.keys()].map((p) => p.slice(1)).filter((p) => p.startsWith(`${folder}/`)).sort();
  const visit = (at) => (existsSync(join(dir, at)) ? readdirSync(join(dir, at), { withFileTypes: true }) : [])
    .flatMap((e) => (e.isDirectory() ? visit(`${at}/${e.name}`) : e.isFile() ? [`${at}/${e.name}`] : []));
  return visit(folder).sort();
}

/** The model's source files, relative to the app folder, sorted. */
export const sourceFiles = (dir, read = null) => filesUnder(dir, 'src', read).filter((p) => p.endsWith('.lex.tex'));

/** κ over `files` and, when it is there, `last`, each framed by its path and length. */
function framed(dir, read, files, last) {
  const there = read ? read.has(`/${last}`) : existsSync(join(dir, last));
  return kappa(new Uint8Array(Buffer.concat([...files, ...(there ? [last] : [])].flatMap((path) => {
    const bytes = read ? read.get(`/${path}`) : readFileSync(join(dir, path));
    return [Buffer.from(`${path}\0${bytes.length}\0`), bytes];
  }))));
}

/**
 * The identity of the app's own page as it is on disk (app-view.mjs): the κ-label of every file under `view/`, and of
 * the theme the design system compiles in (`design/theme.json`, DK-54) when there is one, or null when the app has no
 * page. Apart from the model's identity, so a change to the page rebuilds the app and leaves every proof as it was.
 * `read`, the project's files as a build read them (`projectFiles`), names what that build was of, whatever is on disk now.
 */
export function pageDigest(dir, read = null) {
  const files = filesUnder(dir, 'view', read);
  return files.length ? framed(dir, read, files, 'design/theme.json') : null;
}

/**
 * The identity of the model as it is on disk, or in `read`: the UOR κ-label (`blake3:<hex>`) of every source file and
 * the project file. Every status, the audit and the build cache name the model by it, so an agent, prism_inspect and a
 * page in a browser all say which bytes were checked, proved and built.
 */
export const sourceDigest = (dir, read = null) => framed(dir, read, sourceFiles(dir, read), 'lexlean.toml');

/** Write the template's project files the folder lacks. Never overwrites. Returns the paths written. */
export function scaffold(dir) {
  const written = [];
  for (const [path, bytes] of templateFiles()) {
    // The app needs neither the template's model nor Foundation.Utf8: the guest uses the
    // UTF-8 primitives, and the exporter refuses Foundation.Utf8's decoder as too deeply nested.
    if (UNUSED.includes(path) || existsSync(join(dir, path))) continue;
    write(dir, path, bytes);
    written.push(path);
  }
  if (!existsSync(join(dir, '.gitattributes'))) {
    write(dir, '.gitattributes', '* text=auto eol=lf\n');
    written.push('.gitattributes');
  }
  if (!existsSync(join(dir, '.gitignore'))) {
    write(dir, '.gitignore', '.prism/\n.lexlean/\n.lake/\n.prism-last.log\n');
    written.push('.gitignore');
  }
  return written;
}

/**
 * Start an app from a starter: the template's project files, named for the
 * starter's module, and the starter's own files, each copied only when its
 * bytes have the address the index names. Refuses a folder that already holds
 * a model: Prism never writes over the author's LexLean. `root` is the
 * folder of starters, a URL ending in `/`. Returns `{ starter, module, written }`.
 */
export function startApp(dir, name, { root = STARTERS } = {}) {
  const all = starters({ root });
  const starter = all[name];
  if (!starter) throw new PrismCodeError('start.starter', `there is no starter ${JSON.stringify(name)}; the starters are ${Object.keys(all).join(', ')}`);
  if (sourceFiles(dir).length > 0) throw new PrismCodeError('start.exists', `${join(dir, 'src')} already holds a LexLean model; Prism does not write over it`);
  const files = new Map();
  for (const [path, want] of Object.entries(starter.files)) {
    const bytes = readFileSync(new URL(`${name}/${path}`, root));
    if (`sha256:${sha256(bytes)}` !== want) throw new PrismCodeError('start.starter', `the starter file ${name}/${path} is not the bytes its index names`);
    files.set(path, bytes);
  }
  const written = scaffold(dir);
  const originals = templateFiles();
  for (const file of RENAMED) {
    let text = new TextDecoder().decode(originals.get(file));
    text = text.split('prism-text-request').join(`prism-${name}`).split(`Prism${TEMPLATE_MODULE}`).join(`Prism${starter.module}`).split(`src/${TEMPLATE_MODULE}.lex.tex`).join(`src/${starter.module}.lex.tex`);
    if (file === 'prismpm.toml') text = text.replace(`project = "${TEMPLATE_MODULE}"`, `project = "${starter.module}"`);
    write(dir, file, text);
  }
  for (const [path, bytes] of files) {
    write(dir, path, bytes);
    written.push(path);
  }
  restampLock(dir);
  return { starter: name, module: starter.module, written };
}

/**
 * The lock as `lexlean lock` would write it after the project is renamed. It records the SHA-256 of lexlean.toml and
 * of each workspace file, and renaming changes those files, so the template's lock is stale for every new app; LexLean
 * as WebAssembly cannot rewrite it (it runs no command that changes a project). Only those hashes are restamped, from
 * the bytes on disk: nothing else in the lock depends on the name, and LexLean still checks the whole lock.
 */
export function restampLock(dir) {
  const path = join(dir, 'lexlean.lock');
  if (!existsSync(path)) return false;
  const digest = (file) => sha256(readFileSync(join(dir, file)));
  let text = readFileSync(path, 'utf8');
  text = text.replace(/^project_config_sha256 = "[0-9a-f]{64}"$/m, () => `project_config_sha256 = "${digest('lexlean.toml')}"`);
  text = text.replace(/(\[\[workspace_file\]\]\npath = "([^"\n]+)"\nsha256 = ")[0-9a-f]{64}"/g, (all, head, file) => (existsSync(join(dir, file)) ? `${head}${digest(file)}"` : all));
  writeFileSync(path, text);
  return true;
}

export const isBound = (dir) => existsSync(join(dir, 'prismpm.lock')) && existsSync(join(dir, 'standards.lock'));
