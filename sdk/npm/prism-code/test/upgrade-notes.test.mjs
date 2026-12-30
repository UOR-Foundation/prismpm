// No release without its upgrade notes: `prism-code guide upgrade` has a section for the version this package is.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { readGuide } from '../src/skills.mjs';
import { compareVersions } from '../src/version-pin.mjs';

const { version } = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
const told = [...readGuide('upgrade').matchAll(/^## (\d+\.\d+\.\d+)$/gm)].map((m) => m[1]);

test('the upgrade notes are newest first, and reach the feature release this package is', () => {
  assert.deepEqual(told, [...told].sort(compareVersions).reverse());
  const feature = `${version.split('.').slice(0, 2).join('.')}.0`;
  assert.ok(compareVersions(told[0], feature) >= 0, `skill/references/upgrade.md says nothing of ${feature}: write what changes for a user, or that nothing does`);
});
