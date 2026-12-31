#!/usr/bin/env node
import assert from 'node:assert/strict';
import { validateCoverage } from './coverage-contract.mjs';

import {fixture, standards} from './coverage-fixture.mjs';

const digest = 'sha256:' + 'a'.repeat(64);
const positive = fixture(digest);
assert.equal(positive.features.length, 285);
assert.equal(positive.diagnostics.length, 129);
validateCoverage(positive, standards, digest);
const reject = (name, mutate, pattern) => {
  const planted = structuredClone(positive);
  mutate(planted);
  assert.throws(() => validateCoverage(planted, standards, digest), pattern, `${name} was accepted`);
};
reject('missing-link', (value) => { delete value.features[0].model_source; }, /missing or unknown/);
reject('unknown-link-field', (value) => { value.features[0].other_source = 'wrong'; }, /missing or unknown/);
reject('wrong-visibility', (value) => { value.features[0].visibility = 'internal'; }, /not public/);
reject('wrong-model-row', (value) => { value.features[0].model_source = 'model/ids.toml#SY-01'; }, /exact registered/);
reject('wrong-generated-row', (value) => { value.features[0].generated_outputs = ['output.json']; }, /exact projection/);
reject('unknown-authority', (value) => { value.features[0].standard_authorities = {kind: 'present', ids: ['AUTH-TWO']}; }, /unknown authority/);
reject('open-authority', (value) => { value.features[0].standard_authorities.extra = true; }, /missing or unknown/);
reject('evasive-none', (value) => {
  value.diagnostics[0].standard_authorities.reason = 'Not applicable';
}, /evasive/);
reject('wrong-diagnostic-model-row', (value) => {
  value.diagnostics[0].model_source = 'model/errors.toml#PP9999';
}, /exact registered/);
reject('wrong-diagnostic-generated-row', (value) => {
  value.diagnostics[0].generated_outputs = ['output.json'];
}, /exact projection/);
reject('stale-model', value => { value.model_digest = 'sha256:' + 'b'.repeat(64); }, /exact model digest/);
reject('same-size-forgery', value => { value.features.at(-1).feature_id = 'ZZ-99'; }, /invalid feature ID/);
reject('forged-code', value => { value.diagnostics[0].code = 'PP0000'; }, /invalid diagnostic code/);
reject('changed-statement', value => { value.features[0].statement = 'Executed'; }, /registered feature/);
reject('replaced-scenario', value => { value.diagnostics[0].scenario = 'other'; }, /registered diagnostic/);
reject('command-suffix', value => { value.features[0].command += ' extra'; }, /registered feature/);
reject('exchanged-evidence', value => {
  value.features[0].negative_evidence = value.features[0].positive_evidence;
}, /executable evidence/);
reject('wrong-known-authority', value => {
  const row = value.features.find(r => r.standard_authorities.kind === 'none');
  row.standard_authorities = {kind: 'present', ids: [standards.authorities[0].id]};
}, /locked authority/);
reject('historical-count-only', value => { value.features.length = 147; }, /instead of 285/);
reject('missing-diagnostic', value => { value.diagnostics.pop(); }, /129 registered/);
reject('duplicate', value => { value.features[0] = value.features[1]; }, /unique array/);
process.stdout.write('coverage link positive and adversarial tests passed\n');
