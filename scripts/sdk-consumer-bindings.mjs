// Offline consistency diagnostic. Does not authenticate a release or run the consumer.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {indexPlatforms, lockBindings, RENDERED_PATHS, validateInputs} from './mnist-example-qualify.mjs';

const digest = bytes => 'sha256:' + createHash('sha256').update(bytes).digest('hex');

export function checkBindings(files, sdkImage, sdkRevision, templateRevision) {
  const inputs = validateInputs({sdkImage, sdkRevision, mode: 'check'});
  assert.match(templateRevision, /^[0-9a-f]{40}$/, 'supply the reviewed template commit');
  const missing = RENDERED_PATHS.filter(path => files[path] === undefined);
  if (missing.length) throw new Error('missing consumer files: ' + missing.join(', '));
  const lock = JSON.parse(files['prismpm.lock']);
  assert.equal(lock.schema, 'prismpm/sdk-lock/2', 'expected a two-platform SDK lock');
  const expected = indexPlatforms(Buffer.from(lock.sdk_index), sdkImage);
  assert.ok(Array.isArray(lock.platforms) && lock.platforms.length === 2, 'expected two inventories');
  for (const {architecture, digest: manifest} of expected) {
    const name = 'linux/' + architecture;
    const platform = lock.platforms.find(row => row.platform === name);
    assert.ok(platform, 'missing ' + name);
    assert.equal(platform.manifest_digest, manifest, name + ' child manifest mismatch');
    assert.equal(digest(platform.inventory_document), platform.inventory_digest, name + ' inventory digest mismatch');
    assert.ok(Array.isArray(platform.inventory) && platform.inventory.length, name + ' inventory is empty');
    assert.deepEqual(JSON.parse(platform.inventory_document).artifacts, platform.inventory, name + ' inventory mismatch');
  }
  return lockBindings(files, {...inputs, templateRevision});
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  try {
    const [root, image, revision, template] = process.argv.slice(2);
    assert.equal(process.argv.length, 6, 'usage: node scripts/sdk-consumer-bindings.mjs PROJECT SDK_IMAGE SDK_REVISION TEMPLATE_REVISION');
    const files = Object.create(null);
    for (const path of RENDERED_PATHS) {
      try { files[path] = readFileSync(join(root, path)); }
      catch (error) { if (error.code !== 'ENOENT') throw error; }
    }
    const result = checkBindings(files, image, revision, template);
    console.log(JSON.stringify({scope: 'offline binding comparison only', ...result}));
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
