#!/usr/bin/env node
/**
 * The canonical template, the app every Prism app starts from, is kept here, in templates/canonical: index.json names
 * each file by its path and the BLAKE3 label of its bytes, and objects/ holds each distinct file once, named by that
 * label. `init` writes a new app from exactly these bytes (src/journey/template.mjs) and reads nothing from the network.
 *
 *   node scripts/pin-template.mjs --check            exit 1 unless every file is the bytes of its label, and no other is kept
 *   node scripts/pin-template.mjs --unpack <folder>  write the template's files into a new folder, to change them there
 *   node scripts/pin-template.mjs <folder>           make that folder's files the template
 *
 * `began` records where the first files came from. It is history: nothing is read from there.
 */
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { kappa } from '../src/blake3.mjs';

const OUT = fileURLToPath(new URL('../templates/canonical/', import.meta.url));
const INDEX = join(OUT, 'index.json');
const [asked, folder] = process.argv.slice(2);
const held = JSON.parse(readFileSync(INDEX, 'utf8'));
const objectOf = (label) => join(OUT, 'objects', label.replace(/^blake3:/, ''));
// The template's own label: of its index of paths and labels, as canonical JSON.
const labelOf = (files) => kappa(new TextEncoder().encode(JSON.stringify(files)));
// What git and the tools write beside the files: never the template's.
const BUILT = /(^|\/)(\.git|\.prism|\.lexlean|\.lake|target|node_modules)\//;
const stop = (message, code = 1) => {
  console.error(message);
  process.exit(code);
};

const wrong = [...new Set(Object.values(held.files))].filter((l) => !existsSync(objectOf(l)) || kappa(new Uint8Array(readFileSync(objectOf(l)))) !== l);
const extra = readdirSync(join(OUT, 'objects')).filter((name) => !Object.values(held.files).includes(`blake3:${name}`));

if (asked === '--check') {
  if (labelOf(held.files) !== held.label) stop(`templates/canonical/index.json is not the index its label ${held.label} names`);
  if (wrong.length > 0) stop(`templates/canonical holds other bytes than these labels name: ${wrong.join(', ')}`);
  if (extra.length > 0) stop(`templates/canonical/objects holds files the index does not name: ${extra.join(', ')}`);
  console.log(`template ok: ${Object.keys(held.files).length} files, ${held.label}`);
} else if (asked === '--unpack' && folder) {
  if (existsSync(folder)) stop(`${folder} is already there; name a new folder`);
  if (wrong.length > 0) stop(`templates/canonical holds other bytes than these labels name: ${wrong.join(', ')}`);
  for (const [path, label] of Object.entries(held.files)) {
    mkdirSync(dirname(join(folder, path)), { recursive: true });
    writeFileSync(join(folder, path), readFileSync(objectOf(label)));
  }
  console.log(`${Object.keys(held.files).length} files written to ${folder}`);
} else if (asked && !asked.startsWith('--')) {
  const files = {};
  const objects = new Map();
  const paths = readdirSync(asked, { recursive: true, withFileTypes: true }).filter((e) => e.isFile())
    .map((e) => join(e.parentPath, e.name).slice(join(asked, '/').length).replaceAll('\\', '/')).filter((p) => !BUILT.test(p)).sort();
  if (!paths.includes('template.lock')) stop(`${asked} holds no template.lock, so it is not the template`);
  for (const path of paths) {
    const bytes = readFileSync(join(asked, path));
    files[path] = kappa(new Uint8Array(bytes));
    objects.set(files[path], bytes);
  }
  rmSync(join(OUT, 'objects'), { recursive: true, force: true });
  mkdirSync(join(OUT, 'objects'), { recursive: true });
  for (const [label, bytes] of objects) writeFileSync(objectOf(label), bytes);
  writeFileSync(INDEX, `${JSON.stringify({ ...held, label: labelOf(files), files }, null, 2)}\n`);
  console.log(`the template is now ${paths.length} files, ${labelOf(files)}`);
} else stop('usage: node scripts/pin-template.mjs --check | --unpack <new folder> | <folder>', 2);
