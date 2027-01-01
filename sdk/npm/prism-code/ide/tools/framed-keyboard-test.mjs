// A framed workbench takes Chromium's keyboard-lock refusal; an unframed one keeps lock as it is.
import assert from 'node:assert/strict';
import { takeFramedLockRefusal } from '../src/framed-keyboard.mjs';

const refusing = () => ({ keyboard: { lock: () => Promise.reject(new DOMException('lock() must be called from a primary top-level browsing context.', 'InvalidStateError')) } });

// Framed: the refusal is taken, so nothing is left unhandled.
const framed = { top: {} };
const nav = refusing();
assert.equal(takeFramedLockRefusal(framed, nav), true);
assert.equal(await nav.keyboard.lock(['Escape']), undefined);

// A lock that throws before it returns a promise is taken too.
const throwing = { keyboard: { lock: () => { throw new DOMException('refused', 'InvalidStateError'); } } };
takeFramedLockRefusal(framed, throwing);
assert.equal(await throwing.keyboard.lock(), undefined);

// A lock that is granted still locks, with the codes asked for.
let asked = null;
const granting = { keyboard: { lock: (codes) => { asked = codes; return Promise.resolve(); } } };
takeFramedLockRefusal(framed, granting);
await granting.keyboard.lock(['Escape']);
assert.deepEqual(asked, ['Escape']);

// Top level: lock is left as it is, and its refusal is the browser's to report.
const top = {}; top.top = top;
const own = refusing(); const before = own.keyboard.lock;
assert.equal(takeFramedLockRefusal(top, own), false);
assert.equal(own.keyboard.lock, before);

// No keyboard API (Firefox, WebKit): nothing to do.
assert.equal(takeFramedLockRefusal(framed, {}), false);
console.log('framed-keyboard: ok');
