// What is said of a theorem is stated in LexLean and proved by Lean (model/verdict). This suite evaluates the model's
// own text beside the JavaScript that follows it (src/journey/verdict.mjs) on every combination of the facts, so a
// change to either that the other does not share is refused.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { CAUSE, SEARCH, VERDICT, WHEN, cause, counted, factsOf, searchResult, state, when } from '../src/journey/verdict.mjs';
import { explained } from '../src/journey/proof-hints.mjs';
import { definitions, evaluator } from './support/lexlean-eval.mjs';

const MODEL = readFileSync(new URL('../model/verdict/src/Verdict.lex.tex', import.meta.url), 'utf8');
const model = evaluator(definitions(MODEL));
const FIELDS = [.../name: Facts,[\s\S]*?fields: \[([^\]]*)\]/.exec(MODEL)[1].matchAll(/\{name: (\w+), type: Nat\}/g)].map((m) => m[1]);
const BREAKS = [...MODEL.matchAll(/statement: \(\((\w+) f\) = false\)/g)].map((m) => m[1]);

test("the JavaScript names the model's facts and numbers", () => {
  assert.deepEqual(Object.keys(factsOf({ status: 'proved' })), FIELDS);
  const named = (name) => model(name, []);
  assert.deepEqual([named('noState'), named('proved'), named('refuted'), named('undecided')].map((n) => VERDICT[n]), ['no verdict', 'proved', 'refuted', 'undecided']);
  assert.deepEqual(Object.values(CAUSE), ['noCause', 'noProofFound', 'formNotCovered', 'axiomsNotDeclared', 'limitReached'].map(named));
  assert.deepEqual(Object.values(SEARCH), ['noSearch', 'breakFoundNotProved', 'notTried', 'noBreak', 'cutShort'].map(named));
  assert.deepEqual(['noTime', 'judgedNow', 'keptFromBefore'].map((n) => WHEN[named(n)]), [null, 'judged now', 'kept from an earlier build']);
});

test("every answer is the model's on every combination of the facts, and no theorem's counterexample occurs", () => {
  assert.equal(BREAKS.length, 20);
  const seen = new Set();
  for (let bits = 0; bits < 2 ** FIELDS.length; bits += 1) {
    const f = Object.fromEntries(FIELDS.map((name, i) => [name, (bits >> i) & 1]));
    const said = JSON.stringify(f);
    assert.equal(state(f), model('state', [f]), said);
    assert.equal(cause(f), model('cause', [f]), said);
    assert.equal(searchResult(f), model('searchResult', [f]), said);
    assert.equal(when(f), model('when', [f]), said);
    for (const breaks of BREAKS) assert.equal(model(breaks, [f]), false, `${breaks} ${said}`);
    seen.add(state(f));
  }
  assert.deepEqual([...seen].sort(), [0, 1, 2, 3]);
  // The theorems hold the rule and not only what it says today: each wrong rule here breaks one of them.
  const wrong = {
    acceptedAndDeclaredIsProved: ['then (proved) else', 'then (undecided) else'],
    saidKeptOnlyOfKept: ['else (judgedNow)', 'else (keptFromBefore)'],
    keptIsSaidKept: ['then (keptFromBefore) else', 'then (noTime) else'],
    notKeptIsSaidJudgedNow: ['else (judgedNow)', 'else (noTime)'],
    axiomsCauseNeedsAnUndeclaredProof: ['then (noProofFound) else (limitReached)', 'then (axiomsNotDeclared) else (limitReached)'],
    formCauseNeedsAnUncoveredForm: ['then (noProofFound) else (limitReached)', 'then (formNotCovered) else (limitReached)'],
    limitCauseNeedsAnUnfinishedCheck: ['then (noProofFound) else (limitReached)', 'then (limitReached) else (limitReached)'],
  };
  for (const [name, change] of Object.entries(wrong)) {
    const [from, to] = change;
    assert.equal(MODEL.split(from).length, 2, name);
    const changed = evaluator(definitions(MODEL.replace(from, to)));
    const breaks = `breaks${name[0].toUpperCase()}${name.slice(1)}`;
    const facts = Array.from({ length: 2 ** FIELDS.length }, (_, bits) => Object.fromEntries(FIELDS.map((n, i) => [n, (bits >> i) & 1])));
    assert.ok(facts.some((f) => changed(breaks, [f]) === true), `${name} sees the wrong rule`);
  }
});

test("the prover's sentences give the facts they state", () => {
  const word = (status, search) => VERDICT[state(factsOf({ status, search }))];
  const why = (status) => cause(factsOf({ status }));
  assert.equal(word('proved'), 'proved');
  assert.equal(word('proved, on fewer axioms than declared'), 'proved');
  assert.equal(why('not proved: it rests on sorryAx, outside Lean\'s standard axioms'), CAUSE.AXIOMS_NOT_DECLARED);
  assert.equal(why('not proved: the proof kind induction is not covered here yet'), CAUSE.FORM_NOT_COVERED);
  assert.equal(why('not proved: no proof found (unsupported: this form of goal)'), CAUSE.FORM_NOT_COVERED);
  assert.equal(why('not proved: no proof found (no certificate found)'), CAUSE.NO_PROOF_FOUND);
  assert.equal(why('not proved: the proof search passed 10 ms (12 ms)'), CAUSE.LIMIT_REACHED);
  // A kernel that ran out of memory judged nothing: never undecided. A theorem with no status was never put to it.
  assert.equal(word("not proved: Lean's kernel stopped judging the proof found (trap: memory)"), 'no verdict');
  assert.equal(word(undefined), 'no verdict');
  // An input the kernel did not confirm refutes nothing.
  const found = { started: true, ended: true, tried: 3, inputs: [{ name: 'total', value: '50' }] };
  assert.equal(word('not proved: no proof found (x)', found), 'undecided');
  assert.equal(word('not proved: no proof found (x)', { ...found, opposite: true }), 'refuted');
  assert.deepEqual(counted([{ status: 'proved' }, { status: 'not proved: no proof found (x)' }, { status: null }]), { proved: 1, refuted: 0, undecided: 1, 'no verdict': 1 });
});

test('each answer explains itself, says what to do next, and never says more than was judged', () => {
  const search = { started: true, ended: true, tried: 3, inputs: [{ name: 'total', value: '50' }], answers: ['fee(50) = 5'], apart: { theorem: ['50'], rules: ['60'] }, opposite: true };
  const refuted = explained({ status: 'not proved: no proof found (no certificate found)', search });
  assert.equal(refuted.verdict, 'refuted');
  assert.match(refuted.reason.join(' '), /Broken by total: 50\. .*the model answers fee\(50\) = 5\. Numbers only in the theorem: 50\. Only in its rules: 60\./);
  assert.match(refuted.next, /Decide which one you meant/);
  assert.equal(refuted.counterexample.confirmed, true);
  const suspected = explained({ status: 'not proved: no proof found (no certificate found)', search: { ...search, opposite: false } });
  assert.equal(suspected.verdict, 'undecided');
  assert.match(suspected.reason.join(' '), /did not confirm/);
  assert.equal(suspected.counterexample.confirmed, false);
  const open = explained({ status: 'not proved: no proof found (no certificate found)', search: { started: true, ended: true, tried: 240, inputs: null } });
  assert.match(open.reason.join(' '), /may be true or false.*240 inputs tried and none broke it\. That is not a proof\./);
  assert.match(open.next, /never weaken the theorem/);
  // A proof accepted on Lean's own axioms, undeclared: name them and where they go, and do not doubt the statement.
  const short = explained({ status: 'not proved: it rests on Quot.sound, propext, which it does not declare', search: { started: true, ended: true, tried: 13, inputs: null } });
  assert.equal(short.verdict, 'undecided');
  assert.match(short.next, /^Add Quot\.sound, propext to the theorem's axioms list\./);
  assert.doesNotMatch(short.reason.join(' '), /may be true or false|inputs tried/);
  // An axiom that is not Lean's own proves nothing: still open, and never told to be declared.
  const foreign = explained({ status: "not proved: it rests on sorryAx, outside Lean's standard axioms" });
  assert.match(foreign.reason[0], /may be true or false/);
  assert.doesNotMatch(foreign.next, /^Add/);
  // A list cut short says how much is left.
  const long = explained({ status: 'not proved: no proof found (no certificate found)', search: { ...search, apart: { theorem: ['50'], rules: ['60', '20', '6', '5', '4', '3', '2', '0'] } } });
  assert.match(long.reason.join(' '), /Only in its rules: 60, 20, 6, 5, 4, 3 and 2 more\./);
  const proved = explained({ status: 'proved', axioms: ['propext'] });
  assert.deepEqual([proved.when, proved.next], ['judged now', null]);
  assert.equal(explained({ status: 'proved', axioms: [] }, { kept: true }).when, 'kept from an earlier build');
  assert.equal(explained({ status: 'proved', axioms: [], remembered: true }).when, 'kept from an earlier build');
  assert.match(explained({ status: null }).reason[0], /^Not judged/);
  // A kernel stopped by the author's own limit names the limit, and one stopped after an input was found says both.
  assert.match(explained({ status: "not proved: Lean's kernel stopped judging the proof found (trap: Lean's kernel passed 300 ms)" }).next, /--theorem-ms/);
  const stopped = explained({ status: "not proved: Lean's kernel stopped judging the proof found (trap: memory)", search: { ...search, opposite: false } });
  assert.equal(stopped.verdict, 'no verdict');
  assert.match(stopped.reason.join(' '), /neither proved nor refuted\. It seems to fail at total: 50/);
});
