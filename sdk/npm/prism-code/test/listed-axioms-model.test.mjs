// Which axioms a theorem may list is stated in LexLean and proved by Lean (model/listed-axioms). This suite evaluates
// the model's own text beside the JavaScript that follows it (`verdictOf`, src/journey/prove-core.mjs) on every
// combination of the axioms a proof uses and a theorem lists, so a change to either that the other does not share is refused.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { STANDARD_AXIOMS, reported, verdictOf } from '../src/journey/prove-core.mjs';
import { explained } from '../src/journey/proof-hints.mjs';
import { definitions, evaluator } from './support/lexlean-eval.mjs';

const MODEL = readFileSync(new URL('../model/listed-axioms/src/ListedAxioms.lex.tex', import.meta.url), 'utf8');
const model = evaluator(definitions(MODEL));
const NAMES = { Propext: 'propext', Choice: 'Classical.choice', Quot: 'Quot.sound', Other: 'App.trustMe' };
const KEYS = Object.keys(NAMES);
const SAID = [
  ['proved', /^proved$/],
  ['provedOnFewer', /^proved, on fewer axioms than declared$/],
  ['nothingReported', /^not proved: the kernel reported nothing for it$/],
  ['listsWhatDoesNotExist', /^not proved: it lists App\.trustMe, outside Lean's standard axioms$/],
  ['restsOutside', /^not proved: it rests on App\.trustMe, outside Lean's standard axioms$/],
  ['restsOnUnlisted', /^not proved: it rests on .+, which it does not declare$/],
].map(([name, said]) => [model(name, []), said]);

/** Every case: whether the kernel answered, the axioms it observed, and those the theorem lists. */
const cases = Array.from({ length: 2 ** 9 }, (_, bits) => {
  const on = (i) => (bits >> i) & 1;
  const facts = { answered: on(0), ...Object.fromEntries(KEYS.flatMap((k, i) => [[`uses${k}`, on(1 + i)], [`lists${k}`, on(5 + i)]])) };
  const named = (word) => KEYS.filter((k) => facts[`${word}${k}`]).map((k) => NAMES[k]).sort();
  return { facts, axioms: facts.answered ? named('uses') : null, declared: named('lists') };
});

test("the axioms the model calls standard are Lean's three, and no others", () => {
  assert.deepEqual([...STANDARD_AXIOMS].sort(), KEYS.filter((k) => k !== 'Other').map((k) => NAMES[k]).sort());
});

test("each answer is the model's, on every combination of the axioms used and listed", () => {
  const seen = new Set();
  for (const { facts, axioms, declared } of cases) {
    const said = verdictOf({ axioms, declared }), of = JSON.stringify(facts);
    const answers = SAID.filter(([, words]) => words.test(said)).map(([number]) => number);
    assert.deepEqual(answers, [model('verdict', [facts])], `${said} ${of}`);
    assert.equal(said.startsWith('proved'), model('holds', [facts]), of);
    seen.add(answers[0]);
  }
  assert.equal(seen.size, SAID.length, 'every answer occurs');
});

test('planted: a made-up axiom that is listed is refused, used or not, and never called undecided for want of a proof', () => {
  for (const axioms of [[], ['propext'], ['App.trustMe'], null]) {
    const status = verdictOf({ axioms, declared: ['App.trustMe', 'propext'] });
    const th = reported({ name: 'App.rule', proof: 'decide', status, axioms, remembered: false });
    assert.equal(th.status, 'not proved', status);
    const said = explained(th);
    assert.notEqual(said.verdict, 'proved');
    assert.match(said.reason[0], /lists App\.trustMe/);
    assert.match(said.next, /Take App\.trustMe out/);
  }
  // A verdict kept from an earlier check is judged by the same rule: only the axioms observed are kept, never the answer.
  assert.match(verdictOf({ axioms: ['propext'], declared: ['App.trustMe', 'propext'], remembered: true }), /^not proved/);
});

test('a list of standard axioms is judged as before: more than the proof uses is still proved, and said', () => {
  assert.equal(verdictOf({ axioms: [], declared: [...STANDARD_AXIOMS] }), 'proved, on fewer axioms than declared');
  assert.equal(verdictOf({ axioms: [...STANDARD_AXIOMS], declared: [...STANDARD_AXIOMS] }), 'proved');
});
