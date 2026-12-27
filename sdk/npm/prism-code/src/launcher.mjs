/**
 * The program that started this one, when `npx` did: `npx prism-code run` is npm, then a shell, then this process.
 * Ctrl-C in a terminal reaches all three. A program that ends `npx` alone, as an editor or an assistant does, ends npm
 * or the shell and tells this process nothing, and the app would stay up and hold its port. On Windows node ends the
 * programs it started with itself, so there is nothing to watch. Imports only node: modules.
 */
import { execFile } from 'node:child_process';

/** The parent of process `pid`, or null where this machine does not say. */
const parentOf = (pid) => new Promise((done) => {
  execFile('ps', ['-o', 'ppid=', '-p', String(pid)], { timeout: 5000 }, (error, stdout) => done(error ? null : Number(stdout) || null));
});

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
  const shell = process.ppid;
  let npx = null;
  // A parent of 1 or less is the system's own first process, which started no npx.
  parentOf(shell).then((pid) => { if (pid > 1) npx = pid; });
  const timer = setInterval(() => {
    if (process.ppid === shell && (npx === null || alive(npx))) return;
    clearInterval(timer);
    gone();
  }, every);
  timer.unref();
  return () => clearInterval(timer);
}
