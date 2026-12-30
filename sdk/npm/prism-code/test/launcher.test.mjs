// `npx prism-code run` ended from outside: the app stops with the npx that started it, and holds no port after it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { chmodSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const LAUNCHER = new URL('../src/launcher.mjs', import.meta.url).href;
const windows = process.platform === 'win32';
const skip = windows && 'on Windows node ends the programs it started with itself';
// The app says its parent once it is up, then `stopped` when its launcher is gone. Left alone it ends by itself, saying `alone`.
const APP = `import { onLauncherGone } from ${JSON.stringify(LAUNCHER)};
onLauncherGone(() => { console.log('stopped'); process.exit(0); }, { every: 50 });
setTimeout(() => console.log('up ' + process.ppid), 400); setTimeout(() => { console.log('alone'); process.exit(0); }, 4000);`;
// What stands for npx, or for a terminal: it says its process id, runs one command line with sh, and waits.
const STARTER = `import { spawn } from 'node:child_process';
console.log('pid ' + process.pid); spawn('sh', ['-c', process.argv[2]], { stdio: 'inherit' }); setInterval(() => {}, 1000);`;

/** Start `line` under a starter; once the app is up end `first` (the outermost starter) or `parent` (the app's own); resolve what the app says last. */
function ended(which, line, env = { npm_command: 'exec' }) {
  const dir = mkdtempSync(join(tmpdir(), 'prism-launcher-'));
  writeFileSync(join(dir, 'app.mjs'), APP);
  writeFileSync(join(dir, 'starter.mjs'), STARTER);
  const child = spawn(process.execPath, ['starter.mjs', line], { cwd: dir, env: { ...process.env, NODE: process.execPath, ...env }, stdio: ['ignore', 'pipe', 'inherit'] });
  return new Promise((done) => {
    let said = '';
    let sent = false;
    child.stdout.on('data', (d) => {
      said += d;
      const pids = [...said.matchAll(/^pid (\d+)$/gm)].map((m) => Number(m[1]));
      const up = /^up (\d+)$/m.exec(said);
      if (!sent && up) { sent = true; process.kill(which === 'first' ? pids[0] : Number(up[1]), 'SIGKILL'); }
      const last = /^(stopped|alone)$/m.exec(said);
      if (!last) return;
      for (const pid of pids) try { process.kill(pid, 'SIGKILL'); } catch { /* it has ended */ }
      rmSync(dir, { recursive: true, force: true });
      done(last[1]);
    });
  });
}
// A command after the app keeps the shell between npx and the app; `exec` puts the app in the shell's place.
const KEPT = '"$NODE" app.mjs; :';
const REPLACED = 'exec "$NODE" app.mjs';

test('an app npx started stops when the shell that npx started it with ends', { timeout: 30000, skip }, async () => {
  assert.equal(await ended('parent', KEPT), 'stopped');
});

test('an app npx started stops when npx itself ends, whether or not a shell stays between them', { timeout: 30000, skip }, async () => {
  assert.deepEqual(await Promise.all([ended('first', KEPT), ended('first', REPLACED)]), ['stopped', 'stopped']);
});

test('an app npx started outlives the terminal npx was started from', { timeout: 30000, skip }, async () => {
  assert.equal(await ended('first', `exec "$NODE" starter.mjs '${REPLACED}'`), 'alone');
});

test('an app started any other way outlives the program that started it', { timeout: 30000, skip }, async () => {
  assert.equal(await ended('parent', KEPT, { npm_command: '' }), 'alone');
});

test('a home that cannot be written is told with what to set', { timeout: 60000, skip: (windows || process.getuid?.() === 0) && 'every folder can be written here' }, () => {
  const where = mkdtempSync(join(tmpdir(), 'prism-ro-home-'));
  const home = join(where, 'home');
  const cli = fileURLToPath(new URL('../bin/prism-code.mjs', import.meta.url));
  const run = (args, cwd) => spawnSync(process.execPath, [cli, ...args], { cwd, encoding: 'utf8', env: { ...process.env, PRISM_HOME: home } });
  mkdirSync(home);
  assert.equal(run(['init', 'app'], where).status, 0);
  chmodSync(home, 0o555);
  try {
    const r = run(['check'], join(where, 'app'));
    assert.equal(r.status, 70, r.stderr);
    assert.match(r.stderr, /EACCES: .*no permission.* Set PRISM_HOME to a directory you can write/);
  } finally {
    chmodSync(home, 0o755);
    rmSync(where, { recursive: true, force: true });
  }
});
