/**
 * The saves of a project `run` keeps running. Each is told at once (`touched`), and to be built (`saved`) once no other
 * came for a moment, as after the last of several files.
 */
import { watch } from 'node:fs';
import { buildKeys } from './build-cache.mjs';

// What a save writes that is not an edit: build output, tools' state, and the files a build writes itself.
const NOT_AN_EDIT = /(^|[\\/])(\.prism|\.lexlean|\.lake|node_modules|\.git|\.claude|\.agents|\.qortara)([\\/]|$)|(^|[\\/])(session\.json|CONFORMANCE\.md)$|\.partial$/;

/**
 * Watch `root` and tell `making` of each edit. An event that names no file, as when many come at once, may be an edit
 * and may be a build's own output: it is an edit when an input is not the one last seen. Returns what stops it.
 */
export function watchSaves(root, making, { quietMs = 60, watching = watch, key = () => buildKeys(root, root).build } = {}) {
  let timer = null;
  let seen = key();
  const watcher = watching(root, { recursive: true }, (event, file) => {
    if (file && NOT_AN_EDIT.test(String(file))) return;
    if (!file) {
      let now;
      try { now = key(); } catch { now = null; } // a file went while it was read: something changed
      if (now === seen) return;
      seen = now;
    }
    making.touched();
    clearTimeout(timer);
    timer = setTimeout(making.saved, quietMs);
  });
  watcher.unref?.();
  return () => { clearTimeout(timer); watcher.close(); };
}
