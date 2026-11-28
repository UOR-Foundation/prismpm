#!/usr/bin/env node
/**
 * Pin one release of the holospace page for `prism-code run`: writes src/holospace-release.json, naming the release's
 * IPFS directory and every file in it by size and BLAKE3 κ-label. `run` keeps that release from IPFS and serves a file
 * only when its bytes have the label pinned here.
 *
 *   node scripts/pin-holospace-release.mjs <release-dir> --cid <CIDv1> --commit <holospace-shell commit>
 *
 * <release-dir> is the site the holospace-shell pages workflow assembles: precache.json and every file it lists, and
 * ide.json. <CIDv1> is that folder added to IPFS as is:
 *   ipfs add -r -Q --cid-version 1 --raw-leaves <release-dir>
 * This script reads files and writes one; it fetches nothing and publishes nothing.
 */
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { kappa } from '../src/blake3.mjs';
import { CID } from '../src/journey/ipfs.mjs';

const args = process.argv.slice(2);
const value = (name) => {
  const at = args.indexOf(`--${name}`);
  return at >= 0 ? args[at + 1] : undefined;
};
const dir = args.find((a, i) => !a.startsWith('--') && !args[i - 1]?.startsWith('--'));
const cid = value('cid');
const commit = value('commit');
if (!dir || !cid || !CID.test(cid) || !/^[0-9a-f]{7,40}$/.test(commit ?? '')) {
  process.stderr.write('usage: pin-holospace-release.mjs <release-dir> --cid <CIDv1 base32> --commit <hex>\n');
  process.exit(64);
}
const walk = (at, out = []) => {
  for (const entry of readdirSync(at, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
    const full = join(at, entry.name);
    if (entry.isDirectory()) walk(full, out);
    else if (entry.isFile()) out.push(relative(dir, full).split(sep).join('/'));
  }
  return out;
};
const precache = JSON.parse(readFileSync(join(dir, 'precache.json'), 'utf8'));
const files = walk(dir).sort().map((path) => {
  const bytes = readFileSync(join(dir, ...path.split('/')));
  return { path, bytes: bytes.length, blake3: kappa(new Uint8Array(bytes)) };
});
const pin = {
  schema: 'prism-code/holospace-release-pin/1',
  repository: 'Hologram-Technologies/holospace-shell',
  commit,
  version: precache.version,
  cid,
  files,
};
const out = fileURLToPath(new URL('../src/holospace-release.json', import.meta.url));
writeFileSync(out, `${JSON.stringify(pin, null, 1)}\n`);
process.stdout.write(`${out}: release ${pin.version}, ${files.length} files, ${cid}\n`);
