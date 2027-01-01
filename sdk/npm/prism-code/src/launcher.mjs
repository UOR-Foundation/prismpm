/**
 * The program that started this one, when `npx` did: `npx prism-code run` is npm, then a shell, then this process.
 * Ctrl-C in a terminal reaches all three. A program that ends `npx` alone, as an editor or an assistant does, ends npm
 * or the shell and tells this process nothing, and the app would stay up and hold its port. On Windows node ends the
 * programs it started with itself, so there is nothing to watch. Imports only node: modules.
 */
import { execFile } from 'node:child_process';
import { readFile } from 'node:fs/promises';

/** Process `pid`'s parent and command line, or null where this machine does not say. Linux tells it without `ps`, which a small container lacks. */
async function processOf(pid) {
  if (process.platform === 'linux') {
    const read = (name) => readFile(`/proc/${pid}/${name}`, 'utf8');
    try {
      return { parent: Number(/^PPid:\s*(\d+)$/m.exec(await read('status'))[1]), command: (await read('cmdline')).split('\0').join(' ') };
    } catch {
      return null;
    }
  }
  return new Promise((done) => {
    execFile('ps', ['-o', 'ppid=,args=', '-p', String(pid)], { timeout: 5000 }, (error, stdout) => {
      const m = error ? null : /^\s*(\d+)\s+(.*)$/m.exec(stdout);
      done(m && { parent: Number(m[1]), command: m[2] });
    });
  });
}

/** Whether `command` is a shell given one command to run, as npm starts a package's program. */
const isShell = (command) => /^(\S*\/)?(ba|da|z|k|a)?sh -c /.test(command);

const alive = (pid) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return error.code !== 'ESRCH';
  }
};

/**
 * Call `gone` once when the npx that started this process, or the shell between them, has ended. Started any other
 * way, watch nothing. Returns a function that stops watching; the watch alone keeps no process running.
 */
export function onLauncherGone(gone, { env = process.env, every = 1000 } = {}) {
  if (env.npm_command !== 'exec' || process.platform === 'win32') return () => {};
  const parent = process.ppid;
  let npx = null;
  // Some shells start their last command in their own place, and then the parent is npx itself. Only past a shell is
  // the next one up npx; anything else there is the user's own terminal, which may close while npx goes on.
  processOf(parent).then((p) => { if (p && p.parent > 1 && isShell(p.command)) npx = p.parent; });
  const timer = setInterval(() => {
    if (process.ppid === parent && (npx === null || alive(npx))) return;
    clearInterval(timer);
    gone();
  }, every);
  timer.unref();
  return () => clearInterval(timer);
}
