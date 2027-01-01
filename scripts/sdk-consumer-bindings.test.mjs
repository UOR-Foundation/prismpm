import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import {RENDERED_PATHS} from './mnist-example-qualify.mjs';
import {checkBindings} from './sdk-consumer-bindings.mjs';

const original = Object.fromEntries(RENDERED_PATHS.map(path =>
  [path, readFileSync(new URL('../examples/mnist/' + path, import.meta.url))]));
const image = JSON.parse(original['prismpm.lock']).sdk_image;
const template = JSON.parse(original['template.lock']).template_revision;
const revision = original['.github/workflows/prismpm.yml'].toString().match(/PrismPM\/action@([0-9a-f]{40})/)[1];
const check = changes => checkBindings({...original, ...changes}, image, revision, template);

test('committed example bindings are internally consistent', () => assert.ok(check({}).action_inputs > 0));
for (const path of RENDERED_PATHS) {
  test('reject missing ' + path, () => assert.throws(() => check({[path]: undefined}), /missing consumer files/));
}
for (const [name, mutate, reason] of [
  ['one-platform schema', x => { x.schema = 'prismpm/sdk-lock/1'; }, /two-platform SDK lock/],
  ['changed index', x => { x.sdk_index += ' '; }, /index bytes/],
  ['duplicate platform', x => { x.platforms[1] = x.platforms[0]; }, /missing linux/],
  ['swapped manifest', x => { x.platforms[0].manifest_digest = x.platforms[1].manifest_digest; }, /child manifest mismatch/],
  ['changed document', x => { x.platforms[0].inventory_document += ' '; }, /inventory digest mismatch/],
  ['incomplete inventory', x => { x.platforms[0].inventory.pop(); }, /inventory mismatch/],
]) {
  test('reject ' + name, () => {
    const lock = JSON.parse(original['prismpm.lock']);
    mutate(lock);
    assert.throws(() => check({'prismpm.lock': JSON.stringify(lock)}), reason);
  });
}
test('reject mismatched standards', () => assert.throws(() => check({'standards.lock': 'changed'}), /standards.lock bytes/));
