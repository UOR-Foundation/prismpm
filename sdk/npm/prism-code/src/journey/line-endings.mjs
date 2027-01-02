/**
 * A LexLean project's text as LexLean reads it: UTF-8, no byte-order mark, lines ended by LF. An editor on Windows may
 * save the same text with a mark and CRLF, which LexLean refuses (LLL1001, LLC0101). `build` and `lock` save such a file
 * again as LexLean takes it, so what is judged is what is on disk. No other byte changes: a file that is not UTF-8, or
 * holds a carriage return that ends no line, is left as it is for LexLean to refuse.
 */
import { existsSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const READ_AS_TEXT = /(\.tex|\.toml|\.lock|\.feature|(^|\/)lean-toolchain|(^|\/)lake-manifest\.json)$/;

/** The bytes with no mark and LF line ends, or null when they are so already or cannot be made so. */
export function asLexLeanReads(bytes) {
  const marked = bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf;
  if (!marked && !bytes.includes(13)) return null;
  let text;
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    return null;
  }
  const lines = text.replace(/\r\n/g, '\n');
  return lines.includes('\r') ? null : new TextEncoder().encode(lines);
}

/** The files beside the model that a build reads: the manifest, the registers and the scenarios, as `projectFiles` gives the model's. */
export function rootFiles(root) {
  const within = (folder) => (existsSync(join(root, folder)) ? readdirSync(join(root, folder), { withFileTypes: true }).filter((e) => e.isFile()).map((e) => `/${folder}/${e.name}`) : []);
  return ['/prism.toml', ...within('model'), ...within('features/suites')].filter((path) => READ_AS_TEXT.test(path) && existsSync(join(root, path)))
    .map((path) => [path, new Uint8Array(readFileSync(join(root, path)))]);
}

/** Write beside the file and move it into place. False when another program holds the file: it is then as it was, and nothing is left beside it. */
function replaced(file, bytes) {
  const partial = `${file}.${process.pid}.partial`;
  try {
    writeFileSync(partial, bytes);
    renameSync(partial, file);
    return true;
  } catch (error) {
    rmSync(partial, { force: true });
    if (['EPERM', 'EBUSY', 'EACCES', 'EISDIR', 'EEXIST', 'ENOTEMPTY'].includes(error.code)) return false;
    throw error;
  }
}

/** Save each of the project's files that needs it. `files` is `projectFiles(dir)`. Returns the paths that were saved again. */
export function saveAsLexLeanReads(dir, files) {
  const saved = [];
  for (const [path, bytes] of files) {
    if (!READ_AS_TEXT.test(path)) continue;
    const next = asLexLeanReads(bytes);
    if (next === null) continue;
    if (replaced(join(dir, path), next)) saved.push(path.replace(/^\//, ''));
  }
  return saved;
}
