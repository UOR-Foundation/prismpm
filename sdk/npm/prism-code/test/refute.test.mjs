// The search for an input that breaks a theorem (src/journey/refute.mjs), and the kernel's word on it. The model is the
// loan app of the lean-prover package beside this one, with a rule changed or a statement replaced in a copy.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { modelProgram } from '../src/journey/model-eval.mjs';
import { MODEL_KERNEL_FILES } from '../src/journey/model-prove.mjs';
import { openKernelFrom, proveSnapshot } from '../src/journey/prove-core.mjs';
import { explained } from '../src/journey/proof-hints.mjs';
import { OPPOSITE_MS, TRIES, refutedFirst, searchBreak, searchOpposites } from '../src/journey/refute.mjs';
import { memoryStore } from '../src/journey/toolchain.mjs';

const kernelPath = fileURLToPath(new URL('../../lean-prover/kernel-path/', import.meta.url));
const noKernel = !existsSync(join(kernelPath, 'library', 'base.ndjson.gz')) && 'no lean-prover package beside this one';
const loan = () => JSON.parse(readFileSync(join(kernelPath, 'test', 'model', 'loan-snapshot.json'), 'utf8'));
const declared = (snapshot, name) => snapshot.modules.flatMap((m) => m.semantic.declarations).find((d) => d.name === name);
const PROOFS = 'LoanApprovalProofs';
const search = (snapshot, name = 'inv001Holds') => searchBreak(modelProgram(snapshot), { d: declared(snapshot, name), module: PROOFS });
/** The loan app whose first rule, that poor credit is declined, never applies. */
const changed = () => { const s = loan(); declared(s, 'rule1').body = { kind: 'bool', value: false }; return s; };
/** The loan app with one more theorem, of one number `n`. */
const stating = (statement, parameters = [{ name: 'n', type: { kind: 'nat' } }]) => {
  const s = loan();
  s.modules.find((m) => m.name === PROOFS).semantic.declarations.push({ kind: 'theorem', name: 'added', parameters, statement, proof: { kind: 'linear_arithmetic', definitions: [] }, axioms: ['Quot.sound', 'propext'] });
  return s;
};
const n = { kind: 'var', name: 'n' }, nat = (value) => ({ kind: 'nat', value: String(value) });

test('a changed rule is broken at an input the statement allows, and the rule\'s answer there is given', { skip: noKernel }, () => {
  const found = search(changed());
  assert.equal(found.started, true);
  assert.equal(found.inputs.length, 1);
  assert.match(found.inputs[0].value, /^credit = 0, income = \d+, amount = \d+$/, 'the smallest credit the rule is about');
  assert.ok(found.answers.some((a) => a.startsWith('judge(')), found.answers.join());
  assert.deepEqual(search(changed()), found, 'the same model gives the same input');
});

test('a true theorem is not broken, and the number of tries is bounded', { skip: noKernel }, () => {
  const found = search(loan());
  assert.equal(found.inputs, null);
  assert.ok(found.tried > 0 && found.tried <= TRIES);
});

test('a condition the input does not meet breaks nothing', { skip: noKernel }, () => {
  // n < 0 has no n, so the false conclusion under it is never reached.
  const impossible = stating({ kind: 'implies', premise: { kind: 'lt', left: n, right: nat(0) }, conclusion: { kind: 'eq', left: n, right: nat(7) } });
  assert.equal(search(impossible, 'added').inputs, null);
  const met = search(stating({ kind: 'implies', premise: { kind: 'lt', left: nat(3), right: n }, conclusion: { kind: 'le', left: nat(5), right: n } }), 'added');
  assert.deepEqual(met.inputs, [{ name: 'n', value: '4' }]);
});

test('an input or a statement of a form the search does not cover is not tried, and says so', { skip: noKernel }, () => {
  const lists = search(stating({ kind: 'eq', left: n, right: n }, [{ name: 'n', type: { kind: 'list', element: { kind: 'nat' } } }]), 'added');
  assert.deepEqual([lists.started, lists.inputs], [false, null]);
  assert.match(lists.why, /list/);
  assert.equal(search(stating({ kind: 'forall', body: n }), 'added').started, false);
});

// ---- With Lean's kernel. ----

const served = { loader: 'lean-kernel.mjs', kernel: 'lean-kernel.wasm.gz', library: 'base.ndjson.gz' };
const folder = (name) => (name === 'base.ndjson.gz' ? 'library' : 'kernel');
const pins = Object.fromEntries(Object.entries(served).map(([key, name]) => [key, { kappa: MODEL_KERNEL_FILES[name].kappa, url: `https://kernel.invalid/${name}`, encoding: MODEL_KERNEL_FILES[name].encoding }]));
const fetchFile = async (url) => { const name = url.split('/').pop(); return new Response(new Uint8Array(readFileSync(join(kernelPath, folder(name), name)))); };
const load = async (glue) => {
  const file = join(mkdtempSync(join(tmpdir(), 'refute-loader-')), 'lean-kernel.mjs');
  writeFileSync(file, glue);
  return (await import(pathToFileURL(file).href)).default;
};
let opened = null;
const kernel = () => (opened ??= openKernelFrom(pins, { store: memoryStore(), fetch: fetchFile, load }));
const judged = async (snapshot) => {
  const k = await kernel();
  const result = await searchOpposites(snapshot, k, await proveSnapshot(snapshot, k), proveSnapshot);
  return (name) => explained(result.theorems.find((t) => t.name.endsWith(`.${name}`)));
};

test('a changed rule is refuted by the kernel in every theorem it breaks', { skip: noKernel }, async () => {
  // All three are about poor credit: with rule 1 off it is approved at 0, 0, 0 and referred at 0, 0, 1.
  const answer = await judged(changed());
  for (const [name, amount] of [['inv001Holds', 0], ['inv002Holds', 1], ['inv003Holds', 0]]) {
    const broken = answer(name);
    assert.equal(broken.verdict, 'refuted', name);
    assert.equal(broken.counterexample.confirmed, true, name);
    assert.deepEqual(broken.counterexample.inputs, [{ name: 'request', value: `credit = 0, income = 0, amount = ${amount}` }], name);
  }
});

test("a definition of the model's own named as the opposite would be hides no refutation", { skip: noKernel }, async () => {
  const s = changed();
  const own = s.modules.find((m) => m.name === PROOFS).semantic.declarations;
  own.unshift(...['opposite', 'opposite1'].map((name) => ({ ...declared(s, 'creditPoor'), name })));
  assert.equal((await judged(s))('inv001Holds').verdict, 'refuted');
});

test('a statement with a condition is refuted only where the condition is met', { skip: noKernel }, async () => {
  const answer = await judged(stating({ kind: 'implies', premise: { kind: 'lt', left: nat(3), right: n }, conclusion: { kind: 'le', left: nat(5), right: n } }));
  assert.equal(answer('added').verdict, 'refuted');
  assert.deepEqual(answer('added').counterexample.inputs, [{ name: 'n', value: '4' }]);
  assert.equal(answer('inv001Holds').verdict, 'proved');
});

test('an input that does not break the theorem is never confirmed, whatever the search says', { skip: noKernel }, async () => {
  // Planted: the search reads the changed rule, and the kernel is given the model as it is. What the search found is
  // then false of what the kernel judges, as it would be with a fault in the evaluator.
  const k = await kernel();
  const missed = { theorems: [{ name: 'PrismLoanApproval.LoanApprovalProofs.inv001Holds', status: 'not proved: no proof found (planted)' }] };
  const asIs = async (opposites, on, options) => {
    const rule = declared(loan(), 'rule1');
    const real = structuredClone(opposites);
    declared(real, 'rule1').body = rule.body;
    return proveSnapshot(real, on, options);
  };
  const [t] = (await searchOpposites(changed(), k, missed, asIs)).theorems;
  assert.ok(t.search.inputs, 'the search found an input');
  assert.notEqual(t.search.opposite, true);
  assert.equal(explained(t).verdict, 'undecided');
  assert.equal(explained(t).counterexample.confirmed, false);
});

test('when every theorem is proved nothing is searched', { skip: noKernel }, async () => {
  const result = { theorems: [{ name: 'a', status: 'proved' }] };
  assert.equal(await searchOpposites(null, null, result, () => assert.fail('the kernel was asked')), result);
  assert.equal(result.theorems[0].search, undefined);
});

/** The seat app whose cancel rule takes two seats away and not one: a rule that subtracts, so it holds a type node. */
const seat = () => JSON.parse(readFileSync(join(kernelPath, 'test', 'model', 'seat-snapshot.json'), 'utf8'));
test('a rule that subtracts is searched too: a type is no number the model names', { skip: noKernel }, () => {
  const s = seat();
  const program = modelProgram(s);
  const theorems = s.modules.flatMap((m) => m.semantic.declarations.filter((d) => d.kind === 'theorem').map((d) => ({ d, module: m.name })));
  assert.equal(theorems.length, 8);
  for (const at of theorems) {
    const found = searchBreak(program, at);
    assert.equal(found.started, true, `${at.d.name}: ${found.why}`);
    assert.equal(found.inputs, null, at.d.name);
  }
});

test('confirming a refutation always has a bound, and past it the theorem is undecided because the time ran out', { skip: noKernel }, async () => {
  // A kernel that is still at it when its time is up, as kernel-thread.mjs answers then; the planner and the prover are the real ones.
  const { library } = await kernel();
  const asked = [];
  const slow = { library, restart: async () => {}, check: (text, ms) => { asked.push(ms); return { exit: 3, axioms: {}, output: `trap: Lean's kernel passed ${ms} ms`, timedOut: true }; } };
  const missed = () => ({ theorems: [{ name: 'PrismLoanApproval.LoanApprovalProofs.inv001Holds', status: 'not proved: no proof found (planted)' }] });
  for (const [options, ms] of [[{}, OPPOSITE_MS], [{ theoremMs: 300 }, 300]]) {
    const { verdict, reason, counterexample, next } = explained((await searchOpposites(changed(), slow, missed(), proveSnapshot, options)).theorems[0]);
    assert.deepEqual([verdict, counterexample.confirmed, asked.pop()], ['undecided', false, ms]);
    assert.ok(reason.some((line) => line.includes(`within ${ms} ms: the time ran out`)), reason.join());
    assert.match(next, /^Give --theorem-ms a larger number, or work the theorem out by hand/);
  }
  const help = readFileSync(new URL('../bin/prism-code.mjs', import.meta.url), 'utf8');
  assert.ok(help.includes(`of a refutation always has one, ${OPPOSITE_MS} ms without it`), 'the help states the bound');
});

test("the opposites are judged within the caller's bound", { skip: noKernel }, async () => {
  let given = null;
  const missed = { theorems: [{ name: 'PrismLoanApproval.LoanApprovalProofs.inv001Holds', status: 'not proved: no proof found (planted)' }] };
  await searchOpposites(changed(), {}, missed, async (s, k, options) => { given = options; return { theorems: [] }; }, { theoremMs: 300 });
  assert.equal(given.theoremMs, 300);
});

test('a broken theorem is refuted before any proof is searched for, with the answer the search after it gives', { skip: noKernel }, async () => {
  const k = await kernel(), s = changed();
  const after = await searchOpposites(s, k, await proveSnapshot(s, k), proveSnapshot);
  const lines = [], first = await proveSnapshot(s, k, { theoremMs: 60_000, log: (l) => lines.push(l), broken: (names) => refutedFirst(s, k, names, proveSnapshot) });
  const said = (r) => r.theorems.map((t) => { const { verdict, counterexample } = explained(t); return [t.name, verdict, counterexample ?? null]; });
  assert.deepEqual(said(await searchOpposites(s, k, first, proveSnapshot)), said(after));
  const refuted = first.theorems.filter((t) => t.search?.opposite).map((t) => t.name);
  assert.ok(refuted.length > 0);
  for (const name of refuted) assert.ok(!lines.includes(`finding the proof of ${name}`), name);
  const stopped = await proveSnapshot(s, k, { stopAtBroken: true, broken: (names) => refutedFirst(s, k, names, proveSnapshot) });
  assert.deepEqual(stopped.theorems.filter((t) => !t.skipped).map((t) => t.name), refuted);
  assert.ok(stopped.theorems.every((t) => !t.status.startsWith('proved')), 'nothing is called proved that was not judged');
  assert.equal(stopped.ok, false);
});

test('a proof search that passes the time it is allowed is stopped, and the theorem is undecided', { skip: noKernel }, async () => {
  const k = await kernel();
  const r = await proveSnapshot(loan(), k, { theoremMs: 1 });
  const cut = r.theorems.filter((t) => /the proof search passed 1 ms/.test(t.status));
  assert.ok(cut.length > 0);
  for (const t of cut) assert.equal(explained(t).verdict, 'undecided');
  assert.equal((await proveSnapshot(loan(), k)).ok, true, 'a search cut short leaves nothing behind');
});
