// What a build keeps is an object named by the κ of its bytes, and stands in for the work only as `reuseAdmits` allows.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { kappa } from '../src/blake3.mjs';
import { CACHE_FOLDER, keepModel, keptModel } from '../src/journey/build-cache.mjs';

const key = kappa(new Uint8Array([1]));
const other = kappa(new Uint8Array([2]));
const judged = { snapshotBytes: new TextEncoder().encode('{"a": "κ"}\n'), proof: { kernel: 'k', refusal: null, theorems: [{ name: 't', status: 'proved', axioms: [] }] }, theorems: [{ name: 't', status: 'proved' }] };
function kept() {
  const dir = mkdtempSync(join(tmpdir(), 'prism-kept-'));
  assert.equal(keepModel(dir, key, judged), true);
  const at = join(dir, CACHE_FOLDER);
  return { dir, record: join(at, `model-${key.slice(7)}.json`), object: join(at, 'objects', readdirSync(join(at, 'objects'))[0]) };
}

test('what was kept is given back exactly, under its own key and no other', () => {
  const { dir } = kept();
  const back = keptModel(dir, key);
  assert.deepEqual([...back.snapshotBytes], [...judged.snapshotBytes]);
  assert.deepEqual([back.snapshot, back.proof, back.theorems], [{ a: 'κ' }, judged.proof, judged.theorems]);
  assert.equal(keptModel(dir, other), null);
});

test('an object whose bytes changed is not reused, though it still reads, and keeping it again mends it', () => {
  const { dir, object } = kept();
  writeFileSync(object, readFileSync(object, 'utf8').replace('"name":"t"', '"name":"u"'));
  assert.equal(keptModel(dir, key), null);
  keepModel(dir, key, judged);
  assert.equal(keptModel(dir, key).theorems[0].name, 't');
});

test('a record of another key, kernel or library, or one that names a path, is not reused', () => {
  const { dir, record } = kept();
  const said = JSON.parse(readFileSync(record, 'utf8'));
  for (const change of [{ key: other }, { kernel: other }, { library: other }, { object: other }, { object: 'blake3:../../x' }, { object: null }]) {
    writeFileSync(record, JSON.stringify({ ...said, ...change }));
    assert.equal(keptModel(dir, key), null, JSON.stringify(change));
  }
  for (const text of ['', '{', 'null']) {
    writeFileSync(record, text);
    assert.equal(keptModel(dir, key), null);
  }
  writeFileSync(record, JSON.stringify(said));
  assert.ok(keptModel(dir, key));
});
