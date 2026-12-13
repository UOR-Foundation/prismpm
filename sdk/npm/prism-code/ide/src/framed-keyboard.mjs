// Framed, as a holospace opens it, Chromium refuses keyboard lock outside a primary top-level context. The workbench
// locks keys when it thinks the window went fullscreen and leaves the refusal unhandled, so the host's page reports an
// error. A refused lock changes nothing for the editor, so its refusal is taken; unframed, lock is left as it is.
export function takeFramedLockRefusal(win, nav) {
  if (win.top === win || typeof nav.keyboard?.lock !== 'function') return false;
  const lock = nav.keyboard.lock.bind(nav.keyboard);
  nav.keyboard.lock = (codes) => Promise.resolve().then(() => lock(codes)).catch(() => undefined);
  return true;
}
