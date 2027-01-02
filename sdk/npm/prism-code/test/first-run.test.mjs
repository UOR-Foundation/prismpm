// What a first-time user meets when something is slightly off: a copied project, a lost lock, a mistyped flag, a long
// folder name, an example that is wrong. Each is answered from the project it is asked about, with a way forward.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { copyFileSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { kappa } from '../src/blake3.mjs';
import { keepBuild, keptBuild } from '../src/journey/build-cache.mjs';
import { nameFromDirectory } from '../src/init.mjs';
import { proofRemedy } from '../src/journey/proof-hints.mjs';
import { pathInside, readSession, writeSession } from '../src/journey/project.mjs';

const bin = fileURLToPath(new URL('../bin/prism-code.mjs', import.meta.url));
const scratch = () => mkdtempSync(join(tmpdir(), 'prism-first-run-'));
const run = (args, cwd, ms = 300000) => {
  const r = spawnSync(process.execPath, [bin, ...args], { cwd, encoding: 'utf8', timeout: ms, env: { ...process.env, CI: '1', PRISM_IPFS_GATEWAYS: 'http://127.0.0.1:9' } });
  return { code: r.status, out: r.stdout, err: r.stderr };
};
const json = (args, cwd) => {
  const r = run([...args, '--json'], cwd);
  assert.match(r.out, /^\s*\{/, r.err);
  return { code: r.code, report: JSON.parse(r.out) };
};

test('the build record names files from its own folder, and reads a path that leads out of it as none', () => {
  const [a, b] = [scratch(), scratch()];
  const holo = join(a, '.prism', 'build', 'x.holo');
  writeSession(a, { ...readSession(a), status: { holo, built: { path: holo, site: join(a, '.prism', 'site'), address: 'x' } } });
  const kept = readFileSync(join(a, 'session.json'), 'utf8');
  assert.equal(JSON.parse(kept).status.built.path, '.prism/build/x.holo');
  assert.equal(readSession(a).status.built.path, holo);
  copyFileSync(join(a, 'session.json'), join(b, 'session.json'));
  assert.equal(readSession(b).status.built.path, join(b, '.prism', 'build', 'x.holo'));
  assert.equal(readSession(b).status.holo, join(b, '.prism', 'build', 'x.holo'));
  // The record an earlier prism-code wrote in the first folder, copied into the second: an absolute path of the first.
  writeFileSync(join(b, 'session.json'), JSON.stringify({ schema: 'prism/session/2', starter: null, status: { holo, built: { path: holo, site: null, address: 'x' } } }));
  assert.deepEqual([readSession(b).status.holo, readSession(b).status.built.path], [null, null]);
  assert.deepEqual(['../x', '..', '.', '', null].map((p) => pathInside(a, p)), [null, null, null, null, null]);
  assert.equal(pathInside(a, '..x/y'), '..x/y');
});

test("a kept build answers from its own project's holo after a copy, and not at all once that holo changed", () => {
  const [a, b] = [scratch(), scratch()];
  const key = kappa(new Uint8Array([1]));
  const bytes = new Uint8Array([1, 2, 3]);
  mkdirSync(join(a, '.prism', 'build'), { recursive: true });
  writeFileSync(join(a, '.prism', 'build', 'x.holo'), bytes);
  keepBuild(a, key, { holo: join(a, '.prism', 'build', 'x.holo'), address: kappa(bytes), summary: {}, diagnostics: [] });
  cpSync(join(a, '.prism'), join(b, '.prism'), { recursive: true });
  assert.equal(keptBuild(b, key).holo, resolve(b, '.prism', 'build', 'x.holo'));
  writeFileSync(join(b, '.prism', 'build', 'x.holo'), new Uint8Array([1, 2, 4]));
  assert.equal(keptBuild(b, key), null);
  assert.equal(keptBuild(a, key).address, kappa(bytes));
});

test('run refuses an option it does not have, before it builds or serves anything', () => {
  const r = run(['run', '--bogus'], scratch(), 60000);
  assert.deepEqual([r.code, r.out], [64, '']);
  assert.match(r.err, /run has no option --bogus/);
});

test('--help after a top-level name of a group verb, or the verb itself, prints its usage and exits 0', () => {
  const at = scratch();
  for (const [args, usage] of [[['ps'], 'containers ps'], [['logs'], 'containers logs'], [['tag'], 'images tag'], [['rmi'], 'images rm'], [['login'], 'auth login'], [['logout'], 'auth logout'], [['containers', 'ps'], 'containers ps']]) {
    const r = run([...args, '--help'], at, 60000);
    assert.equal(r.code, 0, `${args}: ${r.err}`);
    assert.ok(r.out.includes(`prism-code ${usage}`), `${args}: ${r.out}`);
  }
});

test('init takes -- before a folder that starts with a dash, and a long name gives a model name LexLean takes', () => {
  assert.equal(`prism-${nameFromDirectory(`/x/${'a'.repeat(180)}`)}`.length, 63);
  assert.equal(nameFromDirectory(`/x/${'a'.repeat(56)}-${'b'.repeat(9)}`), 'a'.repeat(56));
  const at = scratch();
  const r = run(['init', '--no-skill', '--', '--demo'], at, 60000);
  assert.equal(r.code, 0, r.err);
  assert.ok(existsSync(join(at, '--demo', 'prism.toml')));
});

test('a form the search does not cover is said to be undecided, never that the theorem is false', () => {
  const said = proofRemedy('not proved: unsupported: this form of goal');
  assert.match(said, /^This is undecided/);
  assert.match(said, /may be true or false/);
  assert.match(said, /never weaken the theorem/);
});

test('a project on disk: its lost lock comes back, a wrong example says what differs, and a copy is judged by its own holo', { timeout: 600000 }, () => {
  const at = scratch();
  assert.equal(run(['init', '--no-skill', 'one'], at).code, 0);
  const one = join(at, 'one');
  const lock = join(one, 'app', 'lexlean.lock');
  const shipped = readFileSync(lock, 'utf8');
  rmSync(lock);
  assert.equal(json(['lock', '--check'], one).code, 1, 'a missing lock is not current');
  assert.ok(!existsSync(lock));
  assert.equal(json(['lock'], one).code, 0);
  assert.equal(readFileSync(lock, 'utf8'), shipped);

  // The example claims "wrong" for "ada": the refusal shows the request, the claim and the answer, and counts nothing it did not replay.
  const model = join(one, 'app', 'src', 'App.lex.tex');
  const source = readFileSync(model, 'utf8');
  const claim = '{request := (prim utf8_encode "ada" : Bytes), response := (prim utf8_encode "accepted" : Bytes)}';
  assert.ok(source.includes(claim));
  writeFileSync(model, source.replace(claim, claim.replace('accepted', 'wrong')));
  const wrong = json(['build'], one);
  assert.equal(wrong.code, 1);
  const said = wrong.report.diagnostics.find((d) => d.code === 'build.vectors');
  assert.match(said.message, /for the request "ada" vector 1 states "wrong", and the rules answer "accepted"/);
  assert.ok(!('vectorsTotal' in wrong.report.summary), JSON.stringify(wrong.report.summary));

  // The first mistake a newcomer makes, at each limit of the starter's rule: refuted, by the very length let through.
  for (const [right, slip, broken] of [['3 <=? size) && (size <=? 20))\n}', '2 <=? size) && (size <=? 20))\n}', 2], ['3 <=? size) && (size <=? 20))\n}', '3 <=? size) && (size <=? 21))\n}', 21]]) {
    assert.equal(source.split(right).length, 2, 'the rule is stated once');
    writeFileSync(model, source.replace(right, slip));
    const refused = json(['check'], one);
    assert.equal(refused.code, 1);
    assert.match(JSON.stringify(refused.report), new RegExp(`Broken by size: ${broken}\\.`));
  }

  // An answer that no longer follows the rule is caught too, though the rule itself is untouched.
  const answer = 'body: (if (accepts (prim length request : Nat)) then (accepted) else (refused))\n}';
  assert.equal(source.split(answer).length, 2, 'the answer is given once');
  writeFileSync(model, source.replace(answer, 'body: (accepted)\n}'));
  const strayed = json(['check'], one);
  assert.equal(strayed.code, 1);
  assert.match(JSON.stringify(strayed.report.diagnostics), /every_answer_follows_the_rule is (refuted|undecided)/);
  assert.doesNotMatch(JSON.stringify(strayed.report.diagnostics), /accepts_only_allowed_lengths is/);

  // A build writes a lost lock again by itself.
  writeFileSync(model, source);
  rmSync(lock);
  assert.equal(json(['build'], one).code, 0);
  assert.equal(readFileSync(lock, 'utf8'), shipped);

  // Served, it stops on one Ctrl+C, whatever is still under way: here a timer that never ends stands for a download.
  const held = join(at, 'held.mjs');
  writeFileSync(held, "if (process.argv.includes('run')) { setInterval(() => { if (process.listenerCount('SIGINT') > 0) process.emit('SIGINT'); }, 100); }\n");
  const served = spawnSync(process.execPath, ['--import', pathToFileURL(held).href, bin, 'run'], { cwd: one, encoding: 'utf8', timeout: 60000, env: { ...process.env, CI: '1', PRISM_IPFS_GATEWAYS: 'http://127.0.0.1:9' } });
  assert.deepEqual([served.status, served.signal], [0, null], served.stderr);
  assert.match(served.stdout, /watch: building/);

  // One byte of the copy's holo changed: the copy fails, and the project it was copied from still verifies.
  const two = join(at, 'two');
  cpSync(one, two, { recursive: true });
  const holo = join('app', '.prism', 'build', 'one.holo');
  const good = readFileSync(join(two, holo));
  const bad = Buffer.from(good);
  bad[Math.floor(bad.length / 2)] ^= 1;
  writeFileSync(join(two, holo), bad);
  const copied = json(['verify'], two);
  assert.notEqual(copied.code, 0);
  assert.ok(!String(copied.report.summary.artifact ?? '').includes('..'), copied.report.summary.artifact);
  assert.equal(json(['verify'], one).code, 0);

  // Moved whole, it verifies where it is now.
  writeFileSync(join(two, holo), good);
  const moved = join(at, 'moved');
  renameSync(two, moved);
  assert.equal(json(['verify'], moved).code, 0);

  // Another app's holo in its place verifies as that app, and is refused as this one.
  assert.equal(run(['init', '--no-skill', 'other'], at).code, 0);
  const other = json(['build'], join(at, 'other'));
  assert.equal(other.code, 0);
  copyFileSync(join(at, 'other', 'app', '.prism', 'build', 'other.holo'), join(moved, holo));
  const swapped = json(['verify'], moved);
  assert.deepEqual([swapped.code, swapped.report.diagnostics.at(-1).code], [1, 'verify.stale'], basename(holo));
});
