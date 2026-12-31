import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { linkProblems } from '../lib/site.mjs';

const read = path => readFileSync(new URL('../../../' + path, import.meta.url), 'utf8');
const page = path => read('docs/site/' + path + '.md');
const intro = 'get-started/introduction';

test('authoring guides route readers to a versioned workflow before setup', () => {
  const pages = new Set([...read('sdk/docs/pages.json').matchAll(/"path"\s*:\s*"([^"]+)"/g)].map(m => m[1]));
  const matrix = page(intro);
  const version = matrix.match(/\[prism-code (\d+\.\d+\.\d+)\]\([^)]*\/tree\/prism-code-v\1\/sdk\/npm\/prism-code\)/);
  assert.ok(version, 'link the CLI version to its matching source tag');
  assert.match(matrix, /prismpm template check.*prismpm lock check.*just vv/);
  for (const path of [intro, 'get-started/quickstart', 'guides/write-the-model', 'guides/agents']) {
    const text = page(path);
    assert.ok(pages.has(path), path);
    assert.deepEqual(linkProblems(text, pages), [], path);
    if (path === intro) continue;
    const start = text.split('## ')[0];
    assert.ok(start.includes('/docs/' + intro + ')'), path);
    assert.ok(start.includes('prism-code ' + version[1]), path);
  }
});
