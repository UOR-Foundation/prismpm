/**
 * What Node 19 and later have as globals, on Node 18.20 and early Node 20.
 * Imported first by every Node entry point; where the globals exist this does
 * nothing, and browsers never load it.
 *
 * `globalThis.crypto`: Web Crypto, global from Node 19. The WASI host, the Lean
 * kernel's glue and the hashing helpers call `crypto.getRandomValues` and
 * `crypto.subtle` on it.
 *
 * `process.getBuiltinModule`: from Node 20.16. src/canonical reaches
 * `node:crypto` through it, without an import, so the module also loads in a
 * browser. Here it is limited to Node's own modules, as the real one is.
 */
import { webcrypto } from 'node:crypto';
import { builtinModules, createRequire } from 'node:module';

if (globalThis.crypto === undefined) {
  Object.defineProperty(globalThis, 'crypto', { value: webcrypto, writable: true, configurable: true, enumerable: false });
}

if (typeof process.getBuiltinModule !== 'function') {
  const require = createRequire(import.meta.url);
  const builtins = new Set(builtinModules);
  process.getBuiltinModule = (id) => {
    const bare = id.startsWith('node:') ? id.slice(5) : id;
    return builtins.has(bare) ? require(`node:${bare}`) : undefined;
  };
}
