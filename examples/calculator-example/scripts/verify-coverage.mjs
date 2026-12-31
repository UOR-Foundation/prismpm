#!/usr/bin/env node
import { readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { validateCoverage } from './coverage-contract.mjs';
import { checkedStandards, sha256 } from './coverage-profile.mjs';

const path = process.argv[2];
if (!path) throw new Error('usage: verify-coverage.mjs COVERAGE.json');
const [document, standards, lock, system] = await Promise.all([
  readFile(path, 'utf8').then(JSON.parse),
  readFile('standards.lock'),
  readFile('prismpm.lock', 'utf8').then(JSON.parse),
  readFile(join(dirname(path), '..', 'system.prism.json')),
]);
validateCoverage(document, checkedStandards(lock, standards), sha256(system));
