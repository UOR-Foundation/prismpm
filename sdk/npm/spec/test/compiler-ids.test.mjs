import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { validate } from './json-schema.mjs';

const read = (path) => JSON.parse(readFileSync(new URL(path, import.meta.url), 'utf8'));
const schema = read('../schemas/documents/model-provenance-v3.schema.json');
const original = read('./fixtures/documents/model-provenance-v3/calculator.json');
// The standard library's semantic identity is LexLean's, so it is the tuple's fifth member.
const keys = ['compiler_semantics_id', 'semantic_id', 'snapshot_id', 'source_id', 'stdlib_semantics_id'];

test('v6 provenance accepts either complete LexLean identity tuple and keeps artifact SHA-256 fields bare', () => {
  const tagged = { ...original };
  for (const key of keys) tagged[key] = 'blake3:' + 'a'.repeat(64);
  for (const [valid, other] of [[original, tagged], [tagged, original]]) {
    assert.deepEqual(validate(schema, valid), []);
    for (const key of keys) assert.ok(validate(schema, { ...valid, [key]: other[key] }).length, key);
    assert.ok(validate(schema, { ...valid, cargo_crate_sha256: tagged.source_id }).length);
    assert.ok(validate(schema, { ...valid, prism_stdlib_crate_sha256: tagged.source_id }).length);
  }
  assert.ok(validate(schema, { ...tagged, semantic_id: 'blake3:' + 'A'.repeat(64) }).length);
});
