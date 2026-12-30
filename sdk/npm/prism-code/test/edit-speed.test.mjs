// What a save is told first: a wrong example and a broken theorem before any proof is searched for, a search that stops
// at the time it is allowed, and a page script no browser could read. Stand-ins judge here; Lean's kernel is not opened.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runInit } from '../src/init-cli.mjs';
import { EXIT, formatReport, modelBuild, modelCheck } from '../src/model-cli.mjs';
import { notRecorded, unprovedRecord } from '../src/journey/engine.mjs';
import { foundOnce, keptLimit, refusedKept, stoppableLibrary } from '../src/journey/prove-core.mjs';
import { FIRST_STEPS, refutedFirst, searchBreak } from '../src/journey/refute.mjs';
import { emitter, E, L, loadLibrary } from '../src/vendor/kernel-path/emit.mjs';
import { readTerm, termBytes, termKey, termsOf } from '../src/journey/proof-term.mjs';
import { modelProgram } from '../src/journey/model-eval.mjs';
import { unreadableScripts } from '../src/page-syntax.mjs';

const quiet = { write() {} };
async function project({ contract = false } = {}) {
  const root = mkdtempSync(join(tmpdir(), 'edit-speed-'));
  assert.equal(await runInit([root], { out: quiet, err: quiet, cwd: root }), 0);
  if (!contract) for (const name of ['model', 'features', 'template.lock', 'template-contract.json', 'prism.project']) rmSync(join(root, name), { recursive: true, force: true });
  return root;
}
const wrong = { index: 0, request: '"ada"', stated: '"wrong"', answered: '"accepted"', fault: null };
/** An engine that tells `did` each step it is asked for, with examples of which `failed` are answered otherwise. */
const engineOf = (did, failed, proved = { ok: true, theorems: [{ theorem: 't', qualified: 'App.t', status: 'proved', axioms: [] }] }) => ({
  check: async () => { did.push('check'); return { ok: true }; },
  examples: () => { did.push('examples'); return { ran: { total: 3, run: 3, passed: 3 - failed.length, failed, branches: [] }, stated: true, theorems: 2 }; },
  prove: async (_, __, { stopAtBroken }) => { did.push(stopAtBroken ? 'prove, stopping' : 'prove'); return proved; },
  build: async () => { did.push('build'); return { ok: false, code: 'build.failed', message: 'a stand-in writes nothing' }; },
});

test('a build stops at a wrong example before any proof is asked for, and says how many theorems it did not judge', async () => {
  const root = await project({ contract: true }), did = [];
  const { code, report } = await modelBuild(root, { engine: engineOf(did, [wrong, { ...wrong, index: 1 }]) });
  assert.equal(code, EXIT.FAILED);
  assert.deepEqual(did, ['check', 'examples']);
  const said = report.diagnostics.find((d) => d.code === 'build.vectors');
  assert.match(said.message, /for the request "ada" vector 1 states "wrong", and the rules answer "accepted"\. 1 more example differs\. The build stopped here, so 2 theorems were not judged\./);
  assert.match(said.remediation, /the rule or the example/);
  assert.deepEqual([report.summary.theoremsDeclared, report.summary.theoremsVerified, report.summary.theoremsNotJudged], [2, null, 2]);
  assert.match(formatReport(report), /2 of 2 theorems not judged/);
  assert.ok(!report.diagnostics.some((d) => /not proved|no theorem/i.test(d.message)), 'no row of the contract is said to lack a proof that was not looked for');
});

test('a check says the wrong example at once and goes on to every theorem', async () => {
  const did = [], root = await project();
  const { report } = await modelCheck(root, { engine: engineOf(did, [wrong]), log: (line) => did.push(line) });
  assert.deepEqual([did[0], did[1], did[3]], ['check', 'examples', 'prove']);
  assert.match(did[2], /^An example and the model's rules disagree: for the request "ada"/);
  assert.deepEqual([report.summary.theoremsVerified, report.summary.theoremsNotJudged], [1, undefined]);
});

test('an example the evaluator could not answer stops nothing: it shows no mistake', async () => {
  const did = [];
  await modelBuild(await project(), { engine: engineOf(did, [{ ...wrong, answered: null, fault: 'too much recursion' }]) });
  assert.deepEqual(did, ['check', 'examples', 'prove, stopping', 'build']);
});

test('a build that stops at a broken theorem says so, and calls the others neither proved nor refuted', async () => {
  const search = { started: true, ended: true, tried: 3, inputs: [{ name: 'size', value: '2' }], answers: [], opposite: true };
  const proved = { ok: false, theorems: [{ theorem: 'a', qualified: 'App.a', status: 'not proved: an input breaks it', search }, ...['b', 'c'].map((n) => ({ theorem: n, qualified: `App.${n}`, status: "not proved: Lean's kernel reported nothing for it", skipped: true }))] };
  const { code, report } = await modelBuild(await project({ contract: true }), { engine: engineOf([], [], proved) });
  assert.equal(code, EXIT.FAILED);
  const said = report.diagnostics.filter((d) => d.code === 'proof.rejected');
  assert.equal(said.length, 1);
  assert.match(said[0].message, /^a is refuted\.\nBroken by size: 2\.[^]*so 2 other theorems were not judged\.$/);
  assert.deepEqual([report.summary.theoremsVerified, report.summary.theoremsNotJudged, report.summary.theorems.length], [null, 2, 1]);
  assert.deepEqual(report.diagnostics.filter((d) => /^contract\./.test(d.code)), [], 'no row is said to lack a proof that was not looked for');
  assert.deepEqual(report.summary.verdicts, { proved: 0, refuted: 1, undecided: 0, 'no verdict': 2 });
});

test('a proof search stops at the time it is allowed, on whatever way it tries next, and runs again when allowed', () => {
  let now = 0;
  const { library, allow } = stoppableLibrary({ decls: new Map([['Nat', 1]]), groups: 'kept' }, () => now);
  const look = (n) => { let threw = 0; for (let i = 0; i < n; i += 1) { try { library.decls.get('Nat'); } catch (e) { assert.match(e.message, /the proof search passed 50 ms/); threw += 1; } } return threw; };
  assert.equal(library.groups, 'kept');
  now = 1e9;
  assert.equal(look(1000), 0, 'no limit unless one is given');
  allow(50);
  now += 49;
  assert.equal(look(1000), 0);
  now += 2;
  assert.ok(look(1000) > 900, 'every look after the time throws');
  allow(null);
  assert.equal(look(1000), 0);
});

const loanFile = new URL('../../lean-prover/kernel-path/test/model/loan-snapshot.json', import.meta.url);
const noLoan = !existsSync(loanFile) && 'no lean-prover package beside this one';
test('an input that breaks a theorem is looked for within a bound, and only what the kernel confirms is refuted', { skip: noLoan }, async () => {
  const s = JSON.parse(readFileSync(loanFile, 'utf8'));
  const all = s.modules.flatMap((m) => m.semantic.declarations.map((d) => ({ d, module: m.name, lean: m.lean_module })));
  const at = all.find((x) => x.d.name === 'inv001Holds'), name = `${at.lean}.inv001Holds`;
  const asked = [], prove = (status) => async (opposite) => { asked.push(opposite); return { theorems: [{ status }] }; };
  assert.equal((await refutedFirst(s, {}, [name], prove('proved'))).size, 0);
  assert.equal(asked.length, 0, 'the kernel is not asked about a rule that holds');
  const whole = searchBreak(modelProgram(s), at), short = searchBreak(modelProgram(s), at, { within: 1 });
  assert.deepEqual([short.inputs, short.ended, short.tried < whole.tried], [null, false, true]);
  all.find((x) => x.d.name === 'rule1').d.body = { kind: 'bool', value: false };
  const found = await refutedFirst(s, {}, [name], prove('proved'));
  assert.equal(found.get(name).opposite, true);
  assert.equal((await refutedFirst(s, {}, [name], prove('not proved: no proof found'))).size, 0, 'what the kernel did not confirm is left to the proof search');
  assert.deepEqual((({ statement, ...x }) => x)(searchBreak(modelProgram(s), at, { within: FIRST_STEPS })), (({ statement, ...x }) => x)(searchBreak(modelProgram(s), at)), 'the bound changes no answer it reaches');
});

test('a page script no browser could read is named by file and line; data and readable scripts are not', async () => {
  const files = (o) => new Map(Object.entries(o).map(([k, v]) => [k, new TextEncoder().encode(v)]));
  assert.deepEqual(unreadableScripts(files({ '/view/index.html': '<script>let a = 1;</script><script type="application/json">{ no</script><script type="module" src="./m.js"></script>', '/view/m.js': 'import x from "./y.js";\nexport const a = await x;', '/src/a.js': 'let = ;' })), []);
  assert.deepEqual(unreadableScripts(files({ '/view/index.html': '<script type="module" src="app.js?v=2"></script>', '/view/app.js': 'import { b } from "./board.js";\nb();', '/view/board.js': 'export const b = () => 1;' })), [], 'a module the page names with a query, and one only another imports');
  assert.deepEqual(unreadableScripts(files({ '/view/board.js': 'export const b = ;' })).map((f) => f.file), ['view/board.js']);
  assert.deepEqual(unreadableScripts(files({ '/view/index.html': '<p>\n<script>\nlet a = 1;\nlet b = ;\n</script>', '/view/b.mjs': 'import x from "y";\nconst = 3;' })).map((f) => [f.file, f.line]), [['view/index.html', 4], ['view/b.mjs', null]]);
  assert.deepEqual(unreadableScripts(files({ '/view/app.js': 'let a = 1;\nlet b = ;' })).map((f) => f.line), [2], 'a script in a file of its own keeps its line');
  const root = await project(), page = join(root, 'app', 'view', 'index.html');
  writeFileSync(join(root, 'app', 'view', 'extra.mjs'), 'import x from "y";\nconst = 3;');
  const unlined = (await modelCheck(root, { engine: engineOf([], []) })).report.diagnostics.find((d) => d.code === 'page.syntax');
  assert.doesNotMatch(unlined.remediation, /at the line named/, 'no line is named, so none is pointed to');
  rmSync(join(root, 'app', 'view', 'extra.mjs'));
  writeFileSync(page, readFileSync(page, 'utf8').replace('</body>', '<script>\nfunction (\n</script></body>'));
  const { code, report } = await modelCheck(root, { engine: engineOf([], []) });
  assert.equal(code, EXIT.FAILED);
  assert.match(report.diagnostics.find((d) => d.code === 'page.syntax').message, /none of it runs/);
});

test("a theorem's proof kept is the very proof found, and is taken only for its own statement and key", () => {
  const base = loadLibrary('{"in":1,"str":{"pre":0,"str":"Nat"}}\n{"in":2,"num":{"pre":1,"i":7}}\n{"ie":0,"const":{"name":1,"us":[]}}\n');
  const nat = E.const('Nat', []), one = L.succ(L.zero);
  const statement = E.pi('x', nat, E.sort(L.max(one, L.imax(L.param('u'), L.zero))));
  const value = E.lam('x', nat, E.let('y', nat, E.app(E.const('App.t.case1', []), E.nat(12)), E.app(E.proj('App.P', 1, E.bvar(0)), E.str('é "q"'))), 'implicit');
  const theorems = [{ name: 'App.t.case1', type: nat, value: E.const('Nat.7', [one]) }, { name: 'App.t', type: statement, value }];
  const lines = (list) => { const em = emitter(base); em.write({ name: 'App.before', type: nat, value: nat }); for (const x of list) em.write(x); return em.lines(); };
  const found = termsOf(base, lines(theorems), ['App.before', 'App.t']).get('App.t');
  assert.deepEqual(found.map((x) => x.name), ['App.t.case1', 'App.t']);
  assert.ok(found[1].value === value && found[0].value === theorems[0].value, 'the same terms');
  const label = (c) => `blake3:${c.repeat(64)}`, of = { name: 'App.t', theorem: label('a'), kernel: label('b'), library: label('c'), lowering: label('d') };
  const key = termKey(of), bytes = termBytes(key, found);
  assert.equal(lines(readTerm(bytes, { key, name: 'App.t', statement })), lines(theorems), 'written again, line for line');
  for (const part of ['theorem', 'kernel', 'library', 'lowering']) assert.notEqual(termKey({ ...of, [part]: label('e') }), key, part);
  assert.notEqual(termKey({ ...of, name: 'App.u' }), key);
  assert.equal(termKey({ ...of, kernel: null }), null);
  assert.equal(readTerm(bytes, { key, name: 'App.t', statement: nat }), null, 'another statement');
  assert.equal(readTerm(bytes, { key: label('f'), name: 'App.t', statement }), null, 'another key');
  assert.equal(readTerm(bytes, { key, name: 'App.u', statement }), null, 'another name');
  assert.equal(readTerm(termBytes(key, [found[1]]), { key, name: 'App.u', statement }), null, 'another name, and no part to give it away');
  assert.equal(readTerm(bytes.slice(0, -9), { key, name: 'App.t', statement }), null, 'cut short');
  assert.equal(readTerm(termBytes(key, [{ ...found[0], name: 'App.other' }, found[1]]), { key, name: 'App.t', statement }), null, 'a part under a name that is not its own');
});

test('only the kept proof the kernel is against is let go', () => {
  const group = ['A.a', 'A.b', 'A.bc'], kept = ['A.b', 'A.bc'], none = () => [];
  const no = (output, g = group, k = kept) => refusedKept({ exit: 1, axioms: {}, output }, g, k, none);
  assert.deepEqual(no("(kernel) declaration 'A.b' is wrong"), ['A.b']);
  assert.deepEqual(no("(kernel) declaration 'A.bc.case1' is wrong"), ['A.bc'], 'a part is its theorem');
  assert.deepEqual(no("(kernel) declaration 'A.a' is wrong"), [], 'one just found is not a kept one');
  assert.deepEqual(no('a line it cannot read'), kept, 'a refusal that names nothing is against them all');
  assert.deepEqual(no('trap: out of memory'), [], 'running out of memory over many is against none');
  assert.deepEqual(no('trap: out of memory', ['A.b'], ['A.b']), ['A.b']);
  const yes = (axioms) => refusedKept({ exit: 0, axioms, output: '' }, group, kept, none);
  assert.deepEqual(yes({ 'A.a': [], 'A.b': [], 'A.bc': [] }), []);
  assert.deepEqual(yes({ 'A.a': [], 'A.b': ['sorryAx'], 'A.bc': [] }), ['A.b'], 'one that rests on more than its theorem declares');
  assert.deepEqual(yes({ 'A.a': [], 'A.b': [] }), ['A.bc'], 'one the kernel said nothing of');
});

test('a report says how many proofs were kept, refused and searched for', () => {
  const r = { ok: true, command: 'build', durationMs: 10, diagnostics: [], summary: { times: {}, proofs: { kept: 9, refused: 1, searched: 2 } } };
  assert.match(formatReport(r), /proofs {5}9 kept from before and judged again, 2 searched for, 1 kept and not accepted/);
  assert.doesNotMatch(formatReport({ ...r, summary: { times: {}, proofs: { kept: 0, refused: 0, searched: 2 } } }), /proofs/);
});

test('a theorem kept after one kept before holds its own parts only', () => {
  const base = loadLibrary('{"in":1,"str":{"pre":0,"str":"Nat"}}\n{"ie":0,"const":{"name":1,"us":[]}}\n'), nat = E.const('Nat', []), em = emitter(base);
  for (const name of ['App.t', 'App.a.case1', 'App.a']) em.write({ name, type: nat, value: E.const(`${name}.v`, []) });
  const kept = termsOf(base, em.lines(), ['App.a']).get('App.a');
  assert.deepEqual(kept.map((x) => x.name), ['App.a.case1', 'App.a']);
  const key = `blake3:${'a'.repeat(64)}`;
  assert.ok(readTerm(termBytes(key, kept), { key, name: 'App.a', statement: nat }), 'so a second edit after a first finds it');
});

test('a proof kept that cannot be written is let go and its proof found', () => {
  const lines = [], tried = [];
  const em = { checkpoint: () => lines.length, since: (c) => lines.slice(c), rollback: (c) => { lines.length = c; }, write: (t) => { lines.push('part'); if (t === 'bad') throw new Error('cannot write'); } };
  const kept = new Set(['a']), of = foundOnce(em, (n) => { tried.push(n); return kept.has(n) ? 'bad' : 'good'; }, (n) => kept.delete(n));
  const { missed } = of(['a']);
  assert.deepEqual([missed.size, tried, lines], [0, ['a', 'a'], ['part']]);
  const never = foundOnce(em, () => 'bad', (n) => n === 'b' && !kept.has('gone') && !!kept.add('gone'));
  assert.match(never(['b']).missed.get('b'), /no proof found \(cannot write\)/, 'and when none is found either, it is said');
});

test('a limit in time ends the search for a breaking input too', { skip: noLoan }, () => {
  const s = JSON.parse(readFileSync(loanFile, 'utf8')), at = s.modules.flatMap((m) => m.semantic.declarations.map((d) => ({ d, module: m.name }))).find((x) => x.d.name === 'inv001Holds');
  const real = performance.now;
  let now = 0;
  performance.now = () => (now += 10);
  try { assert.deepEqual((({ ended, tried }) => [ended, tried])(searchBreak(modelProgram(s), at, { ms: 35 })), [false, 3]); } finally { performance.now = real; }
});

test('a build whose proof record was refused is stopped, and says why', () => {
  const r = notRecorded({ refusal: 'a type it does not cover' });
  assert.deepEqual([r.ok, r.code], [false, 'proof.not-judged']);
  assert.match(r.message, /a type it does not cover\. Nothing is written/);
});

test('a build stopped by its record says why each theorem has no proof, a limit in time by its name', () => {
  const record = { theorems: ['A.a', 'A.b', 'A.c'].map((name) => ({ name })) };
  const { code, message } = unprovedRecord(record, record.theorems.slice(0, 2), new Map([['A.a', 'the proof search passed 5 ms (7 ms)']]));
  assert.equal(code, 'proof.rejected');
  assert.match(message, /2 of 3 theorems are not proved: A\.a \(the proof search passed 5 ms \(7 ms\)\); A\.b \(no reason was given\)\. Nothing is written\./);
});

test('a proof found stands when one more is asked for with it, and what is written can be asked', () => {
  const lines = [], found = [];
  const em = { checkpoint: () => lines.length, since: (c) => lines.slice(c), rollback: (c) => { lines.length = c; }, write: (t) => { lines.push(t); } };
  const of = foundOnce(em, (n) => { found.push(n); return n; });
  of(['a', 'c']);
  assert.deepEqual(['a', 'b', 'c'].map(of.has), [true, false, true]);
  of([...['a', 'b', 'c'].filter(of.has), 'b']);
  assert.deepEqual(found, ['a', 'c', 'b'], 'c is not found twice');
});

test('the halves of a group share the time their whole was given', () => {
  assert.deepEqual([keptLimit(8, 8), keptLimit(4, 8), keptLimit(1, 8)], [300_000, 150_000, 37_500]);
  assert.equal(keptLimit(1, 1000), 10_000, 'and never less than this');
  assert.equal(keptLimit(100, 100), 1_000_000, 'for each theorem, so a large model is not halved for its size');
});

test('a build whose record had every theorem judged again does not say some were remembered', async () => {
  const theorems = ['a', 'b'].map((n, i) => ({ theorem: n, qualified: `App.${n}`, status: 'proved', axioms: [], remembered: i === 0 }));
  const said = async (judgedNow) => {
    const root = await project(), app = join(root, 'stand-in');
    writeFileSync(app, 'x');
    const { code, report } = await modelBuild(root, { engine: { ...engineOf([], [], { ok: true, theorems }), build: async () => ({ ok: true, judgedNow, app, address: `blake3:${'a'.repeat(64)}`, theorems }) } });
    assert.equal(code, EXIT.OK);
    return [report.summary.theoremsRemembered, report.summary.theorems.map((t) => t.when), formatReport(report)];
  };
  const [none, when, text] = await said(true);
  assert.deepEqual([none, when], [undefined, ['judged now', 'judged now']]);
  assert.match(text, /2 of 2 theorems proved by Lean's kernel in this process/);
  assert.deepEqual((await said(false)).slice(0, 2), [1, ['kept from an earlier build', 'judged now']]);
});

test('a theorem only remembered is not said to be proved in this process', async () => {
  const said = async (remembered) => formatReport((await modelCheck(await project(), { engine: engineOf([], [], { ok: true, theorems: ['a', 'b'].map((n, i) => ({ theorem: n, qualified: `App.${n}`, status: 'proved', axioms: [], remembered: i < remembered })) }) })).report);
  assert.match(await said(0), /2 of 2 theorems proved by Lean's kernel in this process/);
  assert.match(await said(1), /2 of 2 theorems proved by Lean's kernel, 1 of them remembered from an earlier run/);
  const all = await said(2);
  assert.match(all, /, all remembered from an earlier run/);
  assert.doesNotMatch(all, /in this process/);
});
