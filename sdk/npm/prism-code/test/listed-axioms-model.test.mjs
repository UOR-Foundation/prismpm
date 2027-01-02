// Which axioms a theorem may list is stated in LexLean and proved by Lean (model/listed-axioms). This suite evaluates
// the model's own text beside the JavaScript that follows it (`verdictOf`, src/journey/prove-core.mjs) on every
// combination of the axioms a proof uses and a theorem lists, so a change to either that the other does not share is refused.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync, mkdtempSync, copyFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { gunzipSync } from 'node:zlib';
import { openModelKernel } from '../src/journey/model-prove.mjs';
import { proveSnapshot, proveDeclared, kernelRecord } from '../src/journey/prove-core.mjs';
import { factsOf } from '../src/journey/verdict.mjs';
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


test('a pre-kernel refusal does not invent a kernel acceptance or judgement', () => {
  const status = verdictOf({ axioms: null, declared: ['App.trustMe'] });
  const th = reported({ name: 'App.rule', proof: 'decide', status, axioms: null });
  assert.equal(factsOf(th).accepted, 0);
  assert.equal(factsOf(th).judged, 0);
  assert.equal(explained(th).verdict, 'no verdict');
  assert.match(explained(th).reason[0], /lists App\.trustMe/);
  assert.equal(th.status, 'not proved');
});

const kernelPath = fileURLToPath(new URL('../../lean-prover/kernel-path/', import.meta.url));
const kernelFiles = ['kernel/lean-kernel.mjs', 'kernel/lean-kernel.wasm.gz', 'library/base.ndjson.gz'];
const noKernel = !kernelFiles.every(file => existsSync(join(kernelPath, file))) && 'no pinned kernel files beside the package';
const openedKernel = async () => {
  const dir = mkdtempSync(join(tmpdir(), 'listed-axioms-kernel-'));
  for (const file of kernelFiles) copyFileSync(join(kernelPath, file), join(dir, file.split('/').pop()));
  return openModelKernel({ env: { PRISM_MODEL_KERNEL_DIR: dir, PRISM_KAPPA_DIR: mkdtempSync(join(tmpdir(), 'listed-axioms-store-')) }, fetch: async url => { throw Error('unexpected fetch: ' + url); } });
};

test('a real pinned kernel proves the original snapshot, rejects a foreign listed axiom even with old cached evidence, and proves the restored snapshot', { skip: noKernel }, async () => {
  const k = await openedKernel(), known = new Map();
  const snapshot = JSON.parse(readFileSync(join(kernelPath, 'test/model/loan-snapshot.json'), 'utf8'));
  const valid = await proveSnapshot(snapshot, k, { known });
  assert.equal(valid.ok, true, valid.refusal);
  const bad = structuredClone(snapshot);
  // Keep the fixture's source and proof, changing only the declaration policy at the model reader boundary.
  const th = bad.modules.flatMap(m => m.semantic.declarations).find(d => d.kind === 'theorem');
  th.axioms = [...(th.axioms ?? []), 'App.trustMe'];
  const refused = await proveSnapshot(bad, k, { known });
  assert.equal(refused.ok, false, JSON.stringify(refused.theorems));
  const target = refused.theorems.find(t => t.name.endsWith('.' + th.name));
  assert.match(target.status, /^not proved: it lists App\.trustMe/);
  assert.equal(target.remembered, false);
  assert.equal(target.axioms, null);
  const record = await kernelRecord(bad, k);
  assert.equal(record.theorems.find(t => t.name === target.name).status, 'refused');
  assert.equal((await proveSnapshot(snapshot, k, { known })).ok, true);
});

const declFixture = join(kernelPath, 'test/fixtures/declarations/decide-over-variable-true');
test('LexLean declaration input also refuses a foreign listed axiom with the same unchanged proof', { skip: noKernel || !existsSync(declFixture) }, async () => {
  const k = await openedKernel();
  const doc = { ...JSON.parse(readFileSync(join(declFixture, 'declarations.json'), 'utf8')), suffix: gunzipSync(readFileSync(join(declFixture, 'declarations.ndjson.gz'))).toString('utf8') };
  const valid = await proveDeclared(doc, k);
  assert.equal(valid.ok, true, valid.refusal);
  const bad = structuredClone(doc);
  bad.theorems[0].axioms.push('App.trustMe');
  const refused = await proveDeclared(bad, k);
  assert.equal(refused.ok, false, JSON.stringify(refused.theorems));
  assert.match(refused.theorems.find(t => t.name === bad.theorems[0].theorem).status, /^not proved: it lists App\.trustMe/);
});
