#!/usr/bin/env node
/**
 * Bundle the committed PrismPM-owned application starter, never the neutral
 * repository template or the producer's working tree. The package format and
 * offline initializer remain unchanged. Source eligibility is a separate
 * release admission obligation.
 *
 * node scripts/pin-template.mjs <PrismPM checkout> [--check | --preview]
 * --preview prints the prospective index without writing anything.
 */
import { existsSync, lstatSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readCommittedStarter, buildStarterBundle } from './starter-source.mjs';

const [checkout, flag, ...extra] = process.argv.slice(2);
if (!checkout || extra.length || (flag !== undefined && !['--check', '--preview'].includes(flag))) {
  console.error('usage: node scripts/pin-template.mjs <PrismPM checkout> [--check | --preview]');
  process.exit(2);
}
const OUT = fileURLToPath(new URL('../templates/canonical', import.meta.url));
const { index, objects, text } = buildStarterBundle(readCommittedStarter(checkout));
const objectName = label => label.slice('blake3:'.length);
const regular = path => existsSync(path) && lstatSync(path).isFile();
const directory = path => existsSync(path) && lstatSync(path).isDirectory();
if (flag === '--preview') {
  process.stdout.write(text);
} else if (flag === '--check') {
  const same = directory(OUT) && directory(join(OUT, 'objects'))
    && regular(join(OUT, 'index.json')) && readFileSync(join(OUT, 'index.json'), 'utf8') === text
    && readdirSync(join(OUT, 'objects')).length === objects.size
    && [...objects].every(([label, bytes]) => {
      const path = join(OUT, 'objects', objectName(label));
      return regular(path) && Buffer.compare(readFileSync(path), Buffer.from(bytes)) === 0;
    });
  console.log(same ? `starter bundle ok: ${Object.keys(index.files).length} files, ${index.label}, from ${index.commit}` : 'templates/canonical is not the bundle of that committed starter');
  process.exitCode = same ? 0 : 1;
} else {
  // All source paths, modes, policy inventory and labels were checked above.
  // This is producer-local generation, never a publish or release operation.
  rmSync(OUT, { recursive: true, force: true });
  mkdirSync(join(OUT, 'objects'), { recursive: true });
  for (const [label, bytes] of objects) writeFileSync(join(OUT, 'objects', objectName(label)), bytes);
  writeFileSync(join(OUT, 'index.json'), text);
  console.log(`bundled ${Object.keys(index.files).length} files (${objects.size} objects) of ${index.repository} at ${index.commit}: ${index.label}`);
}
