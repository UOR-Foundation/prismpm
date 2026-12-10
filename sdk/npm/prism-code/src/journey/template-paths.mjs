// Shared portable path validation for starter packaging and writing.
// No dependency beyond Node's standard library. Portable policy is deliberate.
import * as nativePath from 'node:path';

const forbidden = /[<>:"\\|?*\u0000-\u001f\u007f]/u;
const device = /^(?:CON|PRN|AUX|NUL|CONIN\$|CONOUT\$|COM[1-9¹²³]|LPT[1-9¹²³])(?:\.|$)/iu;
const keyOf = (s) => s.normalize('NFC').toLowerCase().normalize('NFC');

export function validateTemplatePaths(paths) {
  const nodes = new Map();
  for (const path of paths) {
    if (typeof path !== 'string') throw new Error('invalid template path type');
    const parts = path.split('/');
    for (const part of parts) {
      if (!part || part === '.' || part === '..' || ['.git', 'git~1'].includes(keyOf(part)) ||
          forbidden.test(part) || /[ .]$/u.test(part) || device.test(part)) {
        throw new Error(`unsafe template path: ${JSON.stringify(path)}`);
      }
    }
    // Check each prefix, not just leaf names: case-colliding directories and
    // a file sharing the same path as a directory both need refusal.
    for (let i = 1; i <= parts.length; i++) {
      const spelling = parts.slice(0, i).join('/');
      const key = parts.slice(0, i).map(keyOf).join('/');
      const leaf = i === parts.length;
      const previous = nodes.get(key);
      if (previous && (previous.spelling !== spelling || previous.leaf || leaf)) {
        throw new Error(`colliding template path: ${JSON.stringify(path)}`);
      }
      if (!previous) nodes.set(key, { spelling, leaf });
    }
  }
}

export function templateDestinations(root, paths, pathApi = nativePath) {
  // Materialize once: callers may pass a one-shot iterator such as Map.keys().
  const names = [...paths];
  validateTemplatePaths(names);
  const base = pathApi.resolve(root);
  const result = new Map();
  for (const name of names) {
    const dest = pathApi.resolve(base, ...name.split('/'));
    const relative = pathApi.relative(base, dest);
    if (!relative || relative === '..' || relative.startsWith(`..${pathApi.sep}`) || pathApi.isAbsolute(relative)) {
      throw new Error(`template path escapes destination: ${JSON.stringify(name)}`);
    }
    result.set(name, dest);
  }
  return result;
}
