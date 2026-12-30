// DK-61: a page that names a script or a stylesheet that is not there is refused, by file and line, and a script nothing
// names is told of. A stand-in judges the model here, so no kernel is opened; the page is judged as check judges it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runInit } from '../src/init-cli.mjs';
import { EXIT, modelBuild, modelCheck, modelVerify } from '../src/model-cli.mjs';
import { pageLinks } from '../src/page-syntax.mjs';

const enc = new TextEncoder();
const links = (files) => pageLinks(new Map(Object.entries(files).map(([p, t]) => [`/view/${p}`, enc.encode(t)])));
const none = { missing: [], unnamed: [] };
const quiet = { write() {} };
const theorems = [{ theorem: 't', qualified: 'App.t', status: 'proved', axioms: [] }];
const engine = { check: async () => ({ ok: true }), examples: () => ({ ran: { total: 1, run: 1, passed: 1, failed: [], branches: [] }, stated: true, theorems: 1 }), prove: async () => ({ ok: true, theorems }), build: async () => { throw new Error('a page that is refused is not built'); } };

/** A new app with `change` made to its page; the exit code and what is said of the page. */
async function said(change, judge = modelCheck) {
  const root = mkdtempSync(join(tmpdir(), 'page-links-'));
  assert.equal(await runInit([root, '--no-skill'], { out: quiet, err: quiet, cwd: root }), 0);
  for (const name of ['model', 'features', 'template.lock', 'template-contract.json']) rmSync(join(root, name), { recursive: true, force: true });
  const index = join(root, 'app', 'view', 'index.html');
  change({ view: join(root, 'app', 'view'), edit: (from, to) => { const text = readFileSync(index, 'utf8'); assert.ok(text.includes(from), from); writeFileSync(index, text.replace(from, to)); }, line: (of) => readFileSync(index, 'utf8').split('\n').findIndex((l) => l.includes(of)) + 1 });
  const { code, report } = await judge(root, { engine });
  return { code, ok: report.ok, told: report.diagnostics.filter((d) => /^(page|design)\./.test(d.code)) };
}

test('the page init writes names only what is there: nothing is said and the check passes', async () => {
  assert.deepEqual(await said(() => {}), { code: EXIT.OK, ok: true, told: [] });
});

test('a misspelt script and a misspelt stylesheet are each refused, by file and line, with the name that was meant', async () => {
  let line;
  const script = await said(({ edit, line: at }) => { edit('src="app.js"', 'src="ap.js"'); line = at('src="ap.js"'); });
  assert.equal(script.code, EXIT.FAILED);
  const [missing] = script.told;
  assert.deepEqual([missing.code, missing.severity, missing.line], ['page.missing', 'error', line]);
  assert.match(missing.file, /app\/view\/index\.html$/);
  assert.match(missing.message, /names ap\.js, which is not here; app\.js is\./);
  assert.match(missing.remediation, /^Name app\.js, or add view\/ap\.js\.$/);
  const sheet = await said(({ edit, view }) => { writeFileSync(join(view, 'board.css'), '.a { color: var(--primary); }\n'); edit('<script src="prism-ui.js">', '<link rel="stylesheet" href="bord.css">\n  <script src="prism-ui.js">'); });
  assert.equal(sheet.code, EXIT.FAILED);
  assert.match(sheet.told[0].message, /names bord\.css, which is not here; board\.css is\./);
  // build, which run starts with, and verify refuse it for the same reason: nothing is written, and nothing is judged as built.
  for (const judge of [modelBuild, modelVerify]) {
    const { code, told } = await said(({ edit }) => edit('src="app.js"', 'src="ap.js"'), judge);
    assert.deepEqual([code, told.filter((d) => d.severity === 'error').map((d) => d.code)], [EXIT.FAILED, ['page.missing']], judge.name);
  }
});

test('a script tag taken out is told of as a warning, and the check still passes', async () => {
  const { code, ok, told } = await said(({ edit }) => edit('  <script type="module" src="app.js"></script>\n', ''));
  assert.deepEqual([code, ok], [EXIT.OK, true]);
  assert.deepEqual(told.map((d) => [d.code, d.severity]), [['page.unnamed', 'warning']]);
  assert.match(told[0].file, /app\/view\/app\.js$/);
  assert.match(told[0].remediation, /<script src="app\.js"><\/script>/);
});

test('a page with no design of ours is held to the same, and the design files count only beside their sheet', async () => {
  const own = await said(({ view }) => { writeFileSync(join(view, 'index.html'), '<!doctype html>\n<p>Mine</p>\n<script src="ap.js"></script>\n'); });
  assert.equal(own.code, EXIT.FAILED);
  assert.deepEqual(own.told.map((d) => [d.code, d.line]), [['page.missing', 3], ['page.unnamed', null]]);
  assert.deepEqual(links({ 'index.html': '<script src="prism-ui.js"></script>' }).missing.map((m) => m.name), ['prism-ui.js']);
  assert.deepEqual(links({ 'index.html': '<link rel="stylesheet" href="prism.css"><script src="prism-ui.js"></script><script src="prism.js"></script>' }), none);
});

test('a name is read as a browser reads it, and an address elsewhere is left alone', () => {
  for (const ref of ['app.js', './app.js', '/app.js', 'app.js?v=2', 'app.js#x', ' app.js ', 'a/../app.js']) assert.deepEqual(links({ 'index.html': `<script src="${ref}"></script>`, 'app.js': '' }), none, ref);
  for (const ref of ['https://cdn.example/x.js', '//cdn.example/x.js', 'data:text/javascript,1', 'blob:x']) assert.deepEqual(links({ 'index.html': `<script src="${ref}"></script>` }), none, ref);
  assert.deepEqual(links({ 'index.html': '<a href="sub/two.html">2</a>', 'sub/two.html': '<script src="../app.js"></script><script src="my%20app.js"></script>', 'app.js': '', 'sub/my app.js': '' }).missing, []);
  // What is written in a comment, or holds data, loads nothing; what another script loads is named.
  assert.deepEqual(links({ 'index.html': '<!-- <script src="gone.js"></script> --><script type="application/json" src="data.js"></script><link rel="icon" href="none.png">' }), none);
  assert.deepEqual(links({ 'index.html': '<script src="app.js"></script>', 'app.js': 'new Worker("solve.js");', 'solve.js': '', 'myapp.js': '// app.js\n' }).unnamed, ['view/myapp.js']);
  // A page that says where its addresses are counted from is passed over; another page beside it is not.
  assert.deepEqual(links({ 'index.html': '<base href="https://cdn.example/"><script src="gone.js"></script>', 'two.html': '<script src="lost.js"></script>' }).missing.map((m) => [m.file, m.name]), [['view/two.html', 'lost.js']]);
  // A folder is part of the name, and so is the case: a server and a holospace tell them apart.
  assert.deepEqual(links({ 'index.html': '<script src="js/App.js"></script>', 'js/app.js': '' }).missing.map((m) => [m.name, m.near]), [['js/App.js', 'js/app.js']]);
});
