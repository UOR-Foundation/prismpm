// Which lock a project keeps is stated in LexLean (model/lock-rule). This suite evaluates the model's own text beside
// the JavaScript that follows it, on every combination of the facts, so a change to either alone is refused.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { LOCK, choice, writes } from '../src/journey/lock-rule.mjs';
import { definitions, evaluator } from './support/lexlean-eval.mjs';

const MODEL = readFileSync(new URL('../model/lock-rule/src/LockRule.lex.tex', import.meta.url), 'utf8');
const model = evaluator(definitions(MODEL));
const FIELDS = [...MODEL.matchAll(/\{name: (\w+), type: Nat\}/g)].map((m) => m[1]);
const BREAKS = [...MODEL.matchAll(/statement: \(\((\w+) f\) = false\)/g)].map((m) => m[1]);

test("the lock kept, and whether it is written, are the model's on every combination of the facts", () => {
  assert.deepEqual([FIELDS.length, BREAKS.length], [5, 7]);
  assert.deepEqual(Object.values(LOCK), ['refused', 'fromHeld', 'anew'].map((n) => model(n, [])));
  const seen = new Set();
  for (let bits = 0; bits < 2 ** FIELDS.length; bits += 1) {
    const f = Object.fromEntries(FIELDS.map((name, i) => [name, (bits >> i) & 1]));
    const said = JSON.stringify(f);
    assert.equal(choice(f), model('choice', [f]), said);
    assert.equal(writes(f), model('writes', [f]), said);
    for (const breaks of BREAKS) assert.equal(model(breaks, [f]), false, `${breaks} ${said}`);
    seen.add(choice(f));
  }
  assert.equal(seen.size, 3);
  // The theorems see a rule that keeps the lock LexLean refused.
  const from = 'then (anew) else';
  assert.equal(MODEL.split(from).length, 2);
  const changed = evaluator(definitions(MODEL.replace(from, 'then (fromHeld) else')));
  assert.equal(changed('breaksHeldChosenWasAccepted', [{ heldAccepted: 0, sameToolchain: 1, anewAccepted: 1, current: 0, checkOnly: 0 }]), true);
  // And one that keeps a lock proposed anew which LexLean refused too.
  const accepted = '&& ((project f anewAccepted) =? 1)) then (anew)';
  assert.equal(MODEL.split(accepted).length, 2);
  const blind = evaluator(definitions(MODEL.replace(accepted, '&& ((project f anewAccepted) <=? 1)) then (anew)')));
  assert.equal(blind('breaksAnewChosenWasAccepted', [{ heldAccepted: 0, sameToolchain: 1, anewAccepted: 0, current: 0, checkOnly: 0 }]), true);
});
