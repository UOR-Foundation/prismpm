// prism-code init (issue #281): a scaffolded project, the SDK binding commands, and the CLI.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative, sep } from 'node:path';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { TEMPLATES, DEFAULT_TEMPLATE, templateFiles, manifestText, nameFromDirectory, nextSteps, planInit } from '../src/init.mjs';
import { parseManifest } from '../src/manifest.mjs';
import { parseToml } from '../src/toml.mjs';
import { readManifest } from '../src/node.mjs';
import { canonicalTemplate } from '../src/journey/template.mjs';
import { kappa } from '../src/blake3.mjs';
import { guides } from '../src/skills.mjs';

const bin = fileURLToPath(new URL('../bin/prism-code.mjs', import.meta.url));
const createBin = fileURLToPath(new URL('../../create-prism-code/bin/create-prism-code.mjs', import.meta.url));
const REPO = fileURLToPath(new URL('../../../../', import.meta.url));

const scratch = () => mkdtempSync(join(tmpdir(), 'prism-init-'));
const run = (file, args, options = {}) => {
  const r = spawnSync(process.execPath, [file, ...args], { encoding: 'utf8', ...options });
  return { code: r.status, out: r.stdout, err: r.stderr };
};
const walk = (root, dir = root, out = []) => {
  for (const e of readdirSync(dir).sort()) {
    const f = join(dir, e);
    if (statSync(f).isDirectory()) walk(root, f, out);
    else out.push(relative(root, f).split(sep).join('/'));
  }
  return out;
};
const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex');

test('each template is its fixture, byte for byte but for the LexLean formats it is written in, so the gate that checks the fixture vouches for the template', () => {
  const spec = /^spec = "lexlean\/project\/\d+"$/m;
  for (const [name, template] of Object.entries(TEMPLATES)) {
    const origin = join(REPO, template.origin);
    const files = templateFiles(name);
    assert.deepEqual([...files.keys()].sort(), walk(origin).sort(), name);
    for (const [path, bytes] of files) {
      // The lock is in the format of the LexLean this package pins; test/lexlean-wasm.test.mjs has that LexLean read it.
      if (path === template.ownFormat.lock) continue;
      let [own, reviewed] = [Buffer.from(bytes).toString('utf8'), readFileSync(join(origin, path), 'utf8').replaceAll('\r\n', '\n')];
      if (path === template.ownFormat.settings) {
        assert.match(own, spec);
        assert.match(reviewed, spec);
        [own, reviewed] = [own.replace(spec, ''), reviewed.replace(spec, '')];
      }
      assert.equal(own, reviewed, `${name}/${path}`);
    }
  }
  const sync = run(fileURLToPath(new URL('../scripts/sync-templates.mjs', import.meta.url)), ['--check']);
  assert.equal(sync.code, 0, sync.err);
});

test('the template lexlean.lock binds the template bytes it ships with', () => {
  const files = templateFiles(DEFAULT_TEMPLATE);
  // The lock has arrays of tables, which the manifest's strict TOML reader refuses by design; its head is plain keys.
  const text = Buffer.from(files.get('lexlean.lock')).toString('utf8');
  const lock = parseToml(text.slice(0, text.indexOf('[[')));
  assert.equal(lock.spec, 'lexlean/lock/2');
  assert.equal(lock.language, '1.2');
  const pins = [...text.matchAll(/\[\[workspace_file\]\]\npath = "([^"]+)"\nsha256 = "([0-9a-f]{64})"/g)];
  assert.ok(pins.length >= 3);
  for (const [, path, digest] of pins) assert.equal(sha256(files.get(path)), digest, path);
  assert.equal(sha256(files.get('lexlean.toml')), lock.project_config_sha256);
});

test('the generated prism.toml is a valid manifest that grants nothing', () => {
  const text = manifestText('calculator');
  const { manifest, warnings } = parseManifest(text);
  assert.deepEqual(warnings, []);
  assert.equal(manifest.application.name, 'calculator');
  assert.equal(manifest.application.version, '0.1.0');
  assert.equal(manifest.model.source, 'src');
  assert.deepEqual(manifest.capabilities, {});
  assert.throws(() => manifestText('Calculator'), (e) => e.code === 'manifest.invalid');
});

test('a project name comes from the directory', () => {
  assert.equal(nameFromDirectory('/home/me/My Calculator'), 'my-calculator');
  assert.equal(nameFromDirectory('C:\\work\\2026_app\\'), 'app');
  assert.equal(nameFromDirectory('/'), 'app');
  assert.equal(nameFromDirectory('/x/' + 'a'.repeat(80)), 'a'.repeat(57));
});

test('planInit is the template plus prism.toml and an LF-only .gitattributes; an unknown template is refused', () => {
  const files = planInit({ name: 'calc' });
  assert.ok(files.has('prism.toml') && files.has('lexlean.lock') && files.has('prismpm.toml') && files.has('src/TextRequest.lex.tex'));
  assert.equal(files.size, templateFiles().size + 2);
  assert.equal(Buffer.from(files.get('.gitattributes')).toString('utf8'), '* text=auto eol=lf\n', 'LexLean refuses CRLF, so a new project never gets it');
  // The scaffold names the gates that follow, each run in this process.
  const steps = nextSteps('calc').split('\n');
  // One command starts everything: it is the first one named, before the gates it runs.
  assert.equal(steps[0], 'Next:');
  assert.match(steps[2], /prism-code@\d+\.\d+\.\d+ run +checks, proves and builds/);
  assert.ok(steps.some((s) => /every step in this process/.test(s)));
  // Each names the version that wrote the project, so a stale copy npx kept is never the one that runs.
  assert.ok(steps.some((s) => /prism-code@\d+\.\d+\.\d+ check --json/.test(s)) && steps.some((s) => /prism-code@\d+\.\d+\.\d+ verify --json/.test(s)) && steps.some((s) => /prism-code@\d+\.\d+\.\d+ run /.test(s)));
  assert.ok(steps.includes('  cd calc'));
  assert.throws(() => planInit({ name: 'calc', template: 'nope' }), (e) => e.code === 'init.template' && /text-request/.test(e.message));
});

test('prism-code init scaffolds a project that prism-code manifest reads', async () => {
  const dir = join(scratch(), 'my-calc');
  const r = run(bin, ['init', dir]);
  assert.equal(r.code, 0, r.err);
  assert.match(r.out, /^Creating my-calc in /);
  assert.match(r.out, /the canonical template/);
  assert.doesNotMatch(r.out, /SDK|setup/);
  const { files } = canonicalTemplate();
  assert.notEqual(kappa(new Uint8Array(readFileSync(join(dir, 'app', 'lexlean.lock')))), files['app/lexlean.lock'], 'the lock records the app\'s renamed files');
  assert.equal(kappa(new Uint8Array(readFileSync(join(dir, 'AGENTS.md')))), files['AGENTS.md'], 'the universal policy is the template\'s, byte for byte');
  assert.ok(!existsSync(join(dir, 'prismpm.lock')), 'init binds no SDK image');
  const { manifest, grant } = await readManifest(dir);
  assert.equal(manifest.application.name, 'my-calc');
  assert.deepEqual(grant.capabilities.sets.default, {});
  assert.equal(run(bin, ['manifest', dir]).code, 0);
});

/** Every file under `dir` with its bytes, to compare a folder before and after. */
const bytesOf = (dir) => Object.fromEntries(walk(dir).map((f) => [f, readFileSync(join(dir, f)).toString('hex')]));

test('init in a new GitHub repository keeps the README, LICENSE and .gitignore that are there, and says so', () => {
  const dir = scratch();
  const own = { 'README.md': '# mine\n', LICENSE: 'All rights reserved.\n', '.gitignore': 'dist/\n**/.lake/\n' };
  for (const [file, text] of Object.entries(own)) writeFileSync(join(dir, file), text);
  const r = run(bin, ['init', dir]);
  assert.equal(r.code, 0, r.err);
  for (const [file, text] of Object.entries(own)) assert.equal(readFileSync(join(dir, file), 'utf8'), text, file);
  assert.match(r.out, /README\.md, LICENSE, \.gitignore +yours, kept as they are/);
  // Our license texts beside a license of the person's own would misstate it.
  for (const file of ['LICENSE-APACHE', 'LICENSE-MIT']) assert.ok(!existsSync(join(dir, file)), file);
  // The lines theirs lacks, and only those.
  assert.match(r.out, /add to your \.gitignore: \*\*\/\.prism\/ {2}\*\*\/\.lexlean\/ {2}\*\*\/session\.json\n/);
  assert.ok(existsSync(join(dir, 'AGENTS.md')) && existsSync(join(dir, 'app', 'src', 'App.lex.tex')));
  // A license by another usual name is a license too; a folder without one gets ours.
  const other = scratch();
  writeFileSync(join(other, 'LICENSE.md'), 'mine\n');
  assert.equal(run(bin, ['init', other]).code, 0);
  assert.deepEqual(readdirSync(other).filter((f) => /^LICENSE/.test(f)), ['LICENSE.md']);
  const none = scratch();
  assert.equal(run(bin, ['init', none]).code, 0);
  assert.deepEqual(readdirSync(none).filter((f) => /^LICENSE/.test(f)), ['LICENSE', 'LICENSE-APACHE', 'LICENSE-MIT']);
});

test('any other file of yours in the way stops init before it writes, and the command it prints then works', () => {
  for (const [file, code] of [['AGENTS.md', 'template.exists'], ['prism.toml', 'init.exists'], ['app/lexlean.toml', 'template.exists']]) {
    const dir = scratch();
    mkdirSync(join(dir, 'app'));
    mkdirSync(join(dir, 'my-app'));
    writeFileSync(join(dir, 'README.md'), '# mine\n');
    writeFileSync(join(dir, file), 'keep\n');
    const before = bytesOf(dir);
    const r = run(bin, ['init'], { cwd: dir });
    assert.equal(r.code, 2, file);
    assert.ok(r.err.startsWith(`${code}: `) && r.err.includes(file) && !/--force/.test(r.err), r.err);
    assert.deepEqual(bytesOf(dir), before, `${file}: nothing was written`);
    // A new folder beside the files, under a name that is free; run with this prism-code, not the one on npm.
    const printed = /npx prism-code@latest (init my-app-2)\b/.exec(r.err);
    assert.ok(printed, r.err);
    assert.equal(run(bin, printed[1].split(' '), { cwd: dir }).code, 0);
    assert.ok(existsSync(join(dir, 'my-app-2', 'prism.toml')));
    for (const [path, bytes] of Object.entries(before)) assert.equal(readFileSync(join(dir, path)).toString('hex'), bytes, path);
  }
  const forced = run(bin, ['init', scratch(), '--force']);
  assert.equal(forced.code, 64);
  assert.match(forced.err, /^init no longer takes --force: it never writes over a file of yours/);
});

test('init: --name, a name in words, an unknown template, usage errors', () => {
  const dir = scratch();
  assert.equal(run(bin, ['init', join(dir, 'a'), '--name', 'calculator']).code, 0);
  assert.match(readFileSync(join(dir, 'a', 'prism.toml'), 'utf8'), /name = "calculator"/);
  // A name given in words is made the name a manifest takes, as a folder's name is: it just works.
  assert.equal(run(bin, ['init', join(dir, 'b'), '--name', 'My First App']).code, 0);
  assert.match(readFileSync(join(dir, 'b', 'prism.toml'), 'utf8'), /name = "my-first-app"/);
  const choice = run(bin, ['init', join(dir, 'c'), '--template', 'rule-app']);
  assert.equal(choice.code, 64, 'there is no choice of template');
  assert.match(choice.err, /^init no longer takes --template: every app starts from the one canonical template/);
  const gone = run(bin, ['init', join(dir, 'd'), '--sdk-image', 'x']);
  assert.equal(gone.code, 64);
  assert.match(gone.err, /^init no longer takes --sdk-image/);
  assert.equal(run(bin, ['init', 'a', 'b']).code, 64);
  assert.equal(run(bin, ['init', '--frobnicate']).code, 64);
  assert.ok(run(bin, ['init', '--help']).out.includes('Writes the canonical template, which this package'));
});

test('one entry point: every page a user starts from names npx prism-code@latest init, and none starts an app another way', () => {
  // A checkout on Windows can give a page CRLF line ends.
  const at = (path) => readFileSync(new URL(path, import.meta.url), 'utf8').replaceAll('\r\n', '\n');
  const pages = { README: at('../README.md'), guide: at('../docs/guide.md'), skill: at('../skill/SKILL.md'), create: at('../../create-prism-code/README.md') };
  for (const [name, text] of Object.entries(pages)) {
    assert.match(text, /npx prism-code@latest init/, `${name} names the entry point`);
    // A bare `npx prism-code init` runs whichever version npx last kept; no page shows it as the way to start.
    assert.doesNotMatch(text, /npx prism-code init\b/, `${name} shows the entry point without @latest`);
    assert.doesNotMatch(text, /--template [a-z]/, `${name} offers a choice of template`);
  }
  // It is the first command a new user meets on the package's page, in the guide and on the repository's front page.
  for (const [name, text] of Object.entries({ README: pages.README, guide: pages.guide, front: at('../../../../README.md') })) {
    assert.match(/^```\w*\n(.*)$/m.exec(text)[1], /^npx prism-code@latest init my-app$/, `${name} opens with the entry point`);
  }
  // One command starts an app: what we ship names that one, and create-prism-code, the same command, is named on its own page.
  const shipped = JSON.parse(at('./fixtures/package-files.json')).filter((f) => /\.(md|mjs|json|html|toml)$/.test(f));
  assert.ok(shipped.length > 100, 'the shipped files are read');
  assert.deepEqual(shipped.filter((f) => /npm (create|init) prism-code/.test(at(`../${f}`))), []);
  assert.match(pages.create, /runs `prism-code init` and nothing else/);
  // The command's own help and the steps it prints say the same.
  assert.match(run(bin, ['init', '--help']).out, /the one command it begins with: npx prism-code@latest init/);
  assert.match(JSON.parse(run(bin, ['check', '--json'], { cwd: scratch() }).out).diagnostics[0].remediation, /npx prism-code@latest init/);
});

test('npm create prism-code is prism-code init', () => {
  const root = scratch();
  const viaCreate = run(createBin, ['proj', '--name', 'same'], { cwd: root });
  assert.equal(viaCreate.code, 0, viaCreate.err);
  mkdirSync(join(root, 'other'));
  assert.equal(run(bin, ['init', 'proj2', '--name', 'same'], { cwd: root }).code, 0);
  const a = walk(join(root, 'proj'));
  assert.deepEqual(a, walk(join(root, 'proj2')));
  // Every file is the same bytes, but the one that is each project's own: its ID, which init makes from random bytes.
  for (const path of a.filter((p) => p !== 'prism.project')) assert.ok(readFileSync(join(root, 'proj', path)).equals(readFileSync(join(root, 'proj2', path))), path);
  const ids = ['proj', 'proj2'].map((p) => /^id = "([0-9a-f]{64})"$/m.exec(readFileSync(join(root, p, 'prism.project'), 'utf8'))?.[1]);
  assert.ok(ids[0] && ids[1] && ids[0] !== ids[1], 'each project has an ID of its own');
});


test('guide lists the guides, prints each as the package ships it, and names them all when asked for one that is not there', () => {
  const list = run(bin, ['guide']);
  assert.equal(list.code, 0, list.err);
  const shipped = readdirSync(new URL('../skill/references/', import.meta.url), { recursive: true }).map((f) => `references/${String(f).replaceAll('\\', '/')}`).filter((f) => f.endsWith('.md'));
  assert.deepEqual(guides().map((g) => g.file).sort(), shipped.sort(), 'every reference has a topic');
  for (const { topic, file } of guides()) {
    assert.match(list.out, new RegExp(`^  ${topic} `, 'm'));
    const r = run(bin, ['guide', topic]);
    assert.deepEqual([r.code, r.err], [0, ''], topic);
    assert.equal(r.out, readFileSync(new URL(`../skill/${file}`, import.meta.url), 'utf8'), topic);
  }
  const none = run(bin, ['guide', 'nothing']);
  assert.deepEqual([none.code, none.out], [64, '']);
  assert.match(none.err, /there is no guide "nothing"[\s\S]*lexlean/);
  assert.equal(run(bin, ['guide', 'page', 'design']).code, 64);
});

test('init is the one command an app starts with: the canonical template, named for the folder, and the skill beside it', () => {
  const dir = join(scratch(), 'fee-tier');
  const r = run(bin, ['init', dir]);
  assert.equal(r.code, 0, r.err);
  assert.match(r.out, /the canonical template \d+ files, each checked by its label, blake3:[0-9a-f]{64}/);
  assert.match(readFileSync(join(dir, 'prism.toml'), 'utf8'), /^name = "fee-tier"$/m);
  assert.ok(existsSync(join(dir, 'app', 'src', 'App.lex.tex')));
  assert.match(readFileSync(join(dir, 'app', 'lexlean.toml'), 'utf8'), /^module_prefix = "PrismFeeTier"$/m, 'the template\'s app is named for the folder');
  assert.ok(readFileSync(join(dir, '.agents/skills/prism/SKILL.md')).equals(readFileSync(new URL('../skill/SKILL.md', import.meta.url))));
  // The long guides stay in the package. What a new project gives a person or an agent to read is under 40 KB.
  assert.equal(existsSync(join(dir, '.agents/skills/prism/references')), false);
  const text = readdirSync(dir, { recursive: true, withFileTypes: true }).filter((e) => e.isFile() && e.name.endsWith('.md')).map((e) => readFileSync(join(e.parentPath ?? e.path, e.name)).length);
  assert.ok(text.reduce((sum, n) => sum + n, 0) < 40960, `${text.reduce((sum, n) => sum + n, 0)} bytes`);
  assert.match(readFileSync(join(dir, '.agents/skills/prism/SKILL.md'), 'utf8'), /prism-code@<version> guide lexlean/);
  // Nothing is written outside the folder, and nothing of the machine is configured.
  assert.doesNotMatch(r.out + r.err, /setup|server|registered/i);

  // Run again, the model is the author's: it is left as it is, and only the skill is written.
  const model = join(dir, 'app', 'src', 'App.lex.tex');
  writeFileSync(model, `${readFileSync(model, 'utf8')}\n`);
  const edited = readFileSync(model);
  const again = run(bin, ['init', dir]);
  assert.equal(again.code, 0, again.err);
  assert.match(again.out, /a LexLean model is here already; left as it is/);
  assert.ok(readFileSync(model).equals(edited));

  const bare = join(scratch(), 'bare');
  assert.equal(run(bin, ['init', bare, '--no-skill']).code, 0);
  assert.equal(existsSync(join(bare, '.claude')), false);
  assert.equal(run(bin, ['setup']).code, 2, 'setup is not a verb: init is the one command');
});

// A stress test (2026-11-25) ran a home-level prism-code 0.10.1 through a bare `npx prism-code`: init names that install.
test('init says when an older prism-code above the folder would answer a bare npx prism-code', async () => {
  const { shadowingInstall, nextSteps } = await import('../src/init.mjs');
  const { mkdtempSync: temp, mkdirSync: mk, writeFileSync: put } = await import('node:fs');
  const { tmpdir: os } = await import('node:os');
  const { join: at } = await import('node:path');
  const { readFileSync: read } = await import('node:fs');
  // Only this test's folders are read: the machine running it may hold an install of its own above the temp folder.
  const within = (path) => { if (!path.startsWith(home)) throw new Error('outside'); return read(path, 'utf8'); };
  const home = temp(at(os(), 'prism-shadow-'));
  const project = at(home, 'work', 'app');
  mk(project, { recursive: true });
  assert.equal(shadowingInstall(project, { version: '9.9.9', readText: within }), null, 'nothing above, nothing to say');
  mk(at(home, 'node_modules', 'prism-code'), { recursive: true });
  put(at(home, 'node_modules', 'prism-code', 'package.json'), '{"name":"prism-code","version":"0.10.1"}');
  assert.deepEqual(shadowingInstall(project, { version: '9.9.9', readText: within }), { version: '0.10.1', folder: at(home, 'node_modules') });
  assert.equal(shadowingInstall(project, { version: '0.10.1', readText: within }), null, 'the same version is no shadow');
  const steps = nextSteps('app', { shadow: { version: '0.10.1', folder: at(home, 'node_modules') } });
  assert.match(steps, /prism-code 0\.10\.1 is installed in .*a bare `npx prism-code` here runs it/);
  assert.doesNotMatch(nextSteps('app'), /Note:/);
});

test('next steps run prism-code again from where npx fetched it, when that was not the npm registry', async () => {
  const { installedFrom, nextSteps } = await import('../src/init.mjs');
  const url = 'http://127.0.0.1:8080/ipfs/bafybeibnuijnquh62jtpfmquqmzpkglswt7s53nw7bz37z65gq2vz2bzxu/prism-code.tgz';
  const lock = (resolved) => () => JSON.stringify({ packages: { 'node_modules/prism-code': { resolved } } });
  assert.equal(installedFrom({ packageDir: '/x/node_modules/prism-code', readText: lock(url) }), url);
  assert.equal(installedFrom({ packageDir: '/x/node_modules/prism-code', readText: lock('https://registry.npmjs.org/prism-code/-/prism-code-0.11.8.tgz') }), null);
  // A mirror of the registry is a registry too: npx asks it by name and version.
  assert.equal(installedFrom({ packageDir: '/x/node_modules/prism-code', readText: lock('http://127.0.0.1:4873/prism-code/-/prism-code-0.11.9.tgz') }), null);
  assert.equal(installedFrom({ packageDir: '/x', readText: () => { throw new Error('no file'); } }), null);
  assert.equal(installedFrom({ packageDir: '/x/node_modules/prism-code', readText: lock('http://h/a b;rm') }), null);
  assert.match(nextSteps('app', { from: url }), new RegExp(`npx ${url.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&')} check --json`));
  assert.match(nextSteps('app', { from: null }), /npx prism-code@\d+\.\d+\.\d+ check --json/);
});
