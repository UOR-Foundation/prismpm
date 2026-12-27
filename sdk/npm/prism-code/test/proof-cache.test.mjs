// A model's proofs kept and shared by κ (src/journey/proof-cache.mjs): a bundle found once is judged by Lean's kernel
// in place of finding the proofs again, and a bundle that is not the model's proofs is set aside, never believed.
import test from 'node:test';
import assert from 'node:assert/strict';
import { copyFileSync, existsSync, mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { bindLines, inadmissible, numbering, proofsBundle, proofsKey, readBundle } from '../src/journey/proof-cache.mjs';
import { LOWERING_LABEL, forgetPlan, kernelRecord, proveSnapshot } from '../src/journey/prove-core.mjs';
import { openModelKernel, proofsHere } from '../src/journey/model-prove.mjs';

const kernelPath = fileURLToPath(new URL('../../lean-prover/kernel-path/', import.meta.url));
const here = existsSync(join(kernelPath, 'library', 'base.ndjson.gz'));
const skip = !here && 'no lean-prover package beside this one';
const snapshot = (name) => JSON.parse(readFileSync(join(kernelPath, 'test', 'model', `${name}-snapshot.json`), 'utf8'));
const enc = new TextEncoder();
const dec = new TextDecoder();
const A = `blake3:${'a'.repeat(64)}`;
const B = `blake3:${'b'.repeat(64)}`;
const C = `blake3:${'c'.repeat(64)}`;

let opened = null;
const kernel = () => {
  opened ??= (() => {
    const dir = mkdtempSync(join(tmpdir(), 'model-kernel-'));
    copyFileSync(join(kernelPath, 'kernel', 'lean-kernel.mjs'), join(dir, 'lean-kernel.mjs'));
    copyFileSync(join(kernelPath, 'kernel', 'lean-kernel.wasm.gz'), join(dir, 'lean-kernel.wasm.gz'));
    copyFileSync(join(kernelPath, 'library', 'base.ndjson.gz'), join(dir, 'base.ndjson.gz'));
    return openModelKernel({ env: { PRISM_MODEL_KERNEL_DIR: dir, PRISM_KAPPA_DIR: mkdtempSync(join(tmpdir(), 'kappa-')) } });
  })();
  return opened;
};
/** Proofs kept in memory, as a store keeps them by key. */
const memory = () => {
  const kept = new Map();
  return { kept, get: (key) => kept.get(key) ?? null, put: (key, bytes) => { kept.set(key, bytes); } };
};
/** One bundle, its lines changed by `edit`. */
const altered = (bytes, edit) => {
  const bundle = JSON.parse(dec.decode(bytes));
  bundle.lines = edit(bundle.lines);
  return enc.encode(JSON.stringify(bundle));
};

test("a model's proofs are kept under one key: its semantic_id, the kernel, its library and the lowering", () => {
  const key = proofsKey({ semanticId: 'f'.repeat(64), kernel: A, library: B, lowering: C });
  assert.match(key, /^blake3:[0-9a-f]{64}$/);
  assert.equal(proofsKey({ semanticId: 'f'.repeat(64), kernel: A, library: B, lowering: C }), key);
  assert.notEqual(proofsKey({ semanticId: 'e'.repeat(64), kernel: A, library: B, lowering: C }), key);
  assert.notEqual(proofsKey({ semanticId: 'f'.repeat(64), kernel: B, library: A, lowering: C }), key);
  assert.equal(proofsKey({ semanticId: 'not an id', kernel: A, library: B, lowering: C }), null);
  const bytes = proofsBundle({ key, semanticId: 'f'.repeat(64), kernel: A, library: B, lowering: C, theorems: ['M.b', 'M.a'], lines: '' });
  assert.deepEqual(readBundle(bytes, key), { theorems: ['M.a', 'M.b'], lines: '' });
  assert.equal(readBundle(bytes, proofsKey({ semanticId: 'e'.repeat(64), kernel: A, library: B, lowering: C })), null, 'a bundle of another key is none');
  assert.equal(readBundle(enc.encode('not json'), key), null);
});

test('a proof may add names, levels, expressions and theorems after the declarations, and nothing else', () => {
  const top = { in: 10, il: 2, ie: 20 };
  assert.equal(inadmissible('{"in":11,"str":{"pre":0,"str":"x"}}\n{"ie":21,"bvar":0}\n{"thm":{"all":[11],"levelParams":[],"name":11,"type":21,"value":21}}\n', top), null);
  assert.match(inadmissible('{"def":{"all":[1],"hints":"abbrev","levelParams":[],"name":1,"safety":"safe","type":1,"value":1}}', top), /declares def/);
  assert.match(inadmissible('{"axiom":{"levelParams":[],"name":1,"type":1,"isUnsafe":false}}', top), /declares axiom/);
  assert.match(inadmissible('{"ie":20,"bvar":0}', top), /not new/, 'an index the declarations hold is not taken again');
  assert.match(inadmissible('{"ie":22,"bvar":0}\n{"ie":21,"bvar":1}', top), /not new/, 'indices only rise');
  assert.match(inadmissible('{"thm":{"all":[1],"levelParams":[2],"name":1,"type":1,"value":1}}', top), /not one the emitter writes/);
  assert.match(inadmissible('[1]', top), /not an object/);
});

test('each theorem given is bound to the statement the lowering declared for it', () => {
  const library = { names: ['', 'M', 'M.t', 'LexStmt', 'LexStmt.M', 'LexStmt.M.t'], maxIn: 5, maxIl: 0, maxIe: 9 };
  const text = bindLines(['M.t'], numbering(library, ''));
  const lines = text.trim().split('\n').map((line) => JSON.parse(line));
  const thm = lines.at(-1).thm;
  const names = numbering(library, text).names;
  assert.equal(names.get(thm.name), 'LexBind.M.t');
  const expr = (ix) => lines.find((line) => line.ie === ix).const;
  assert.equal(names.get(expr(thm.type).name), 'LexStmt.M.t');
  assert.equal(names.get(expr(thm.value).name), 'M.t');
});

test("proofs found once are kept by the model's key, then judged by the kernel instead of found again", { skip }, async () => {
  const k = await kernel();
  for (const name of ['loan', 'seat', 'template-contract']) {
    const s = snapshot(name);
    const proofs = memory();
    const found = await proveSnapshot(s, k, { proofs });
    assert.equal(found.ok, true, name);
    assert.equal(found.given, 0);
    assert.equal(proofs.kept.size, 1, 'one bundle for the model');
    const [key] = proofs.kept.keys();
    assert.equal(key, proofsKey({ semanticId: s.semantic_id, kernel: k.labels.kernel, library: k.labels.library, lowering: LOWERING_LABEL }));
    const given = await proveSnapshot(s, k, { proofs });
    assert.equal(given.ok, true);
    assert.equal(given.given, found.theorems.length, `${name}: every theorem proved by the proofs kept`);
    assert.deepEqual(given.theorems.map((t) => [t.name, t.status, t.axioms]), found.theorems.map((t) => [t.name, t.status, t.axioms]), 'the same verdicts');
    // The record a holo carries is the same bytes either way: a bundle holds only proofs this prover finds.
    assert.deepEqual(await kernelRecord(s, k, { proofs }), await kernelRecord(s, k));
  }
});

test('a bundle that is not the model\'s proofs is set aside and the proofs are found again', { skip }, async () => {
  const k = await kernel();
  const s = snapshot('seat');
  const proofs = memory();
  await proveSnapshot(s, k, { proofs });
  const [[, bytes]] = proofs.kept;
  const given = (b) => ({ get: () => b });
  const lines = JSON.parse(dec.decode(bytes)).lines.trim().split('\n');
  const entries = lines.filter((line) => !line.includes('"thm"'));
  const thms = lines.filter((line) => line.includes('"thm"')).map((line) => JSON.parse(line));
  // The theorems, moved after every entry so each still names what is declared, with two statements and proofs swapped:
  // each is a true theorem, of another statement than the one its name stands for.
  const swapped = altered(bytes, () => {
    const t = thms.map((x) => structuredClone(x));
    const last = t.length - 1;
    [t[0].thm.type, t[last].thm.type, t[0].thm.value, t[last].thm.value] = [t[last].thm.type, t[0].thm.type, t[last].thm.value, t[0].thm.value];
    return `${[...entries, ...t.map((x) => JSON.stringify(x))].join('\n')}\n`;
  });
  const moved = altered(bytes, () => `${[...entries, ...thms.map((x) => JSON.stringify(x))].join('\n')}\n`);
  const cases = [
    ['an axiom', altered(bytes, (l) => l.replace('"thm"', '"axiom"')), /may not/],
    ['another statement under its name', swapped, /refused/],
    ['a theorem left out', altered(bytes, (l) => l.split('\n').filter((line, i, all) => line !== all.filter((x) => x.includes('"thm"')).at(-1)).join('\n')), /refused|reported nothing/],
    ['not a bundle', enc.encode('{}'), /not a bundle/],
  ];
  for (const [what, b, why] of cases) {
    const r = await proveSnapshot(s, k, { proofs: given(b) });
    assert.equal(r.ok, true, `${what}: found again, and proved`);
    assert.equal(r.given, 0, what);
    assert.match(r.setAside, why, what);
  }
  // The same theorems, only moved: still each its own statement, and taken.
  const r = await proveSnapshot(s, k, { proofs: given(moved) });
  assert.equal(r.given, r.theorems.length);
  assert.equal(r.setAside, undefined);
});

test("this machine keeps a model's proofs as a Prism store lays them out, and re-derives every read", { skip }, async () => {
  const k = await kernel();
  const env = { PRISM_KAPPA_DIR: mkdtempSync(join(tmpdir(), 'kappa-')), PRISM_HOME: mkdtempSync(join(tmpdir(), 'home-')) };
  const noFetch = async (url) => { throw new Error(`a request was made: ${url}`); };
  const proofs = proofsHere({ env, fetch: noFetch });
  assert.deepEqual(proofs.stores, [], 'no store is known, so nothing is asked');
  const s = snapshot('loan');
  await proveSnapshot(s, k, { proofs });
  const key = proofsKey({ semanticId: s.semantic_id, kernel: k.labels.kernel, library: k.labels.library, lowering: LOWERING_LABEL });
  const kept = proofs.kept(key);
  assert.ok(kept);
  assert.equal(readFileSync(join(env.PRISM_KAPPA_DIR, 'proofs', 'derived', key.slice(7)), 'utf8'), kept.label);
  const again = await proveSnapshot(s, k, { proofs: proofsHere({ env, fetch: noFetch }) });
  assert.equal(again.given, again.theorems.length);
  assert.equal(proofs.asked, 0);
});

/** A place that keeps each theorem's proof by its own key, and no bundle. The plan held gave its proofs to another place once: it is let go. */
const termsOnly = (kept = new Map()) => {
  forgetPlan();
  return { kept, get: () => null, term: (key) => kept.get(key) ?? null, keepTerm: (key, bytes) => { kept.set(key, bytes); } };
};

test("after an edit only the theorems it reaches are searched for, and the kernel judges every one", { skip }, async () => {
  const k = await kernel();
  for (const name of ['loan', 'seat', 'template-contract']) {
    const s = snapshot(name), proofs = termsOnly(), plain = await kernelRecord(s, k);
    const found = await proveSnapshot(s, k, { proofs });
    assert.equal(found.ok, true, name);
    assert.equal(proofs.kept.size, found.theorems.length, 'one proof for each theorem');
    // The plan of a model is held while it is the last: another is asked in between, so nothing but what is kept helps.
    forgetPlan();
    const lines = [], watched = Object.create(k, { check: { value: (text) => { lines.push(text); return k.check(text); } } });
    const given = await proveSnapshot(s, watched, { proofs });
    assert.deepEqual(given.theorems.map((t) => [t.name, t.status, t.axioms]), found.theorems.map((t) => [t.name, t.status, t.axioms]));
    assert.equal(given.given, found.theorems.length);
    assert.equal(lines.length, 1, 'the kernel judged them, together');
    forgetPlan();
    assert.deepEqual(await kernelRecord(s, k, { proofs }), plain, 'the same record');
  }
});

test('a proof kept that the kernel does not accept is let go, and its theorem is proved as ever', { skip }, async () => {
  const k = await kernel(), s = snapshot('loan'), proofs = termsOnly();
  const found = await proveSnapshot(s, k, { proofs });
  const [key, good] = [...proofs.kept][0];
  const doc = JSON.parse(dec.decode(good));
  doc.nodes.push(['const', 'Nat.zero', []]);
  doc.theorems.at(-1)[2] = doc.nodes.length - 1; // the right statement, and a proof of something else
  proofs.kept.set(key, enc.encode(JSON.stringify(doc)));
  forgetPlan();
  const times = {}, again = await proveSnapshot(s, k, { proofs, times });
  assert.deepEqual(again.theorems.map((t) => [t.name, t.status]), found.theorems.map((t) => [t.name, t.status]));
  assert.equal(again.given, found.theorems.length - 1, 'the others are not searched for');
  assert.deepEqual([times.proofs.refused.size, times.proofs.searched.size, times.proofs.kept.size], [1, 1, found.theorems.length - 1]);
  assert.deepEqual(proofs.kept.get(key), good, 'the proof found is kept in its place');
});

test('proofs kept that the kernel cannot judge in time are searched for again, each by its name', { skip }, async () => {
  const k = await kernel(), s = snapshot('loan'), proofs = termsOnly(), lines = [];
  const found = await proveSnapshot(s, k, { proofs });
  forgetPlan();
  const slow = Object.create(k, { restart: { value: async () => {} }, check: { value: (text, ms) => (ms === undefined ? k.check(text) : { exit: 3, axioms: {}, output: `trap: Lean's kernel passed ${ms} ms`, timedOut: true }) } });
  const again = await proveSnapshot(s, slow, { proofs, log: (l) => lines.push(l) });
  assert.deepEqual([again.ok, again.given], [true, 0]);
  for (const { name } of found.theorems) assert.equal(lines.filter((l) => l.includes(`on the proof kept for ${name}:`)).length, 1, name);
});

test('with a limit for each theorem, the second pass of a build searches for nothing the first found', { skip }, async () => {
  const k = await kernel(), s = snapshot('loan'), lines = [], log = (l) => { if (l.startsWith('finding the proof of ')) lines.push(l); };
  forgetPlan();
  const n = (await proveSnapshot(s, k, { theoremMs: 60_000, log })).theorems.length;
  assert.equal(lines.length, n);
  const record = await kernelRecord(s, k, { theoremMs: 60_000, log });
  assert.equal(lines.length, n, 'none is searched for again');
  assert.ok(record.theorems.every((t) => t.status === 'proved'));
  forgetPlan();
  const why = new Map(), late = (await kernelRecord(s, k, { theoremMs: 1, why })).theorems.filter((t) => t.status !== 'proved');
  assert.ok(late.length > 0);
  for (const t of late) assert.match(why.get(t.name), /passed 1 ms/, 'the limit is named');
  forgetPlan();
});

test('one theorem edited is one proof searched for, and all of them judged', { skip }, async () => {
  const k = await kernel(), proofs = termsOnly(), s = snapshot('seat');
  const all = (await proveSnapshot(s, k, { proofs })).theorems.length;
  const edited = snapshot('seat');
  const th = edited.modules.flatMap((m) => m.semantic.declarations).find((d) => d.kind === 'theorem' && d.name === 'inv002Holds');
  th.statement = { kind: 'eq', left: { kind: 'bool', value: false }, right: { kind: 'bool', value: false } };
  th.proof = { kind: 'reflexivity' };
  th.axioms = [];
  const after = await proveSnapshot(edited, k, { proofs });
  assert.deepEqual([after.ok, after.judged, after.given, proofs.kept.size], [true, all, all - 1, all + 1]);
  assert.equal(after.theorems.find((t) => !t.given).name.endsWith('.inv002Holds'), true);
});

const theoremsIn = (s) => s.modules.flatMap((m) => m.semantic.declarations).filter((d) => d.kind === 'theorem');
const told = (times) => ['kept', 'refused', 'searched'].map((how) => times.proofs?.[how].size ?? 0);

test('an edit above that moves every number, and a second edit after it, leave the other proofs found', { skip }, async () => {
  const k = await kernel(), proofs = termsOnly(), s = snapshot('seat');
  const n = (await proveSnapshot(s, k, { proofs })).theorems.length;
  const plain = (name, value) => ({ ...structuredClone(theoremsIn(s)[0]), name, parameters: [], statement: { kind: 'eq', left: { kind: 'bool', value }, right: { kind: 'bool', value } }, proof: { kind: 'reflexivity' }, axioms: [] });
  const home = (x) => x.modules.find((m) => m.semantic.declarations.some((d) => d.kind === 'theorem')).semantic.declarations;
  home(s).unshift(plain('aaFirst', true));
  let times = {}, r = await proveSnapshot(s, k, { proofs, times });
  assert.deepEqual([r.ok, told(times)], [true, [n, 0, 1]]);
  home(s).unshift(plain('aaSecond', false));
  times = {};
  r = await proveSnapshot(s, k, { proofs, times });
  assert.deepEqual([r.ok, told(times)], [true, [n + 1, 0, 1]]);
});

test('a definition changed under a statement that reads the same: its kept proof is not found, and nothing false is proved', { skip }, async () => {
  const k = await kernel(), proofs = termsOnly(), s = snapshot('loan');
  const before = new Map((await proveSnapshot(s, k, { proofs })).theorems.map((t) => [t.name, t.key]));
  s.modules.flatMap((m) => m.semantic.declarations).find((d) => d.name === 'rule1').body = { kind: 'bool', value: false };
  const r = await proveSnapshot(s, k, { proofs });
  const broken = r.theorems.find((t) => t.name.endsWith('.inv001Holds'));
  assert.notEqual(broken.key, before.get(broken.name));
  assert.deepEqual([broken.status.startsWith('proved'), broken.given], [false, false]);
  for (const t of r.theorems) assert.equal(t.given, t.key === before.get(t.name) && t.status.startsWith('proved'), t.name);
});

test("a proof filed under another theorem's key, and one that rests on sorryAx, prove nothing", { skip }, async () => {
  const k = await kernel(), proofs = termsOnly(), s = snapshot('loan');
  const found = (await proveSnapshot(s, k, { proofs })).theorems, [a, b] = [...proofs.kept.keys()];
  const good = proofs.kept.get(a);
  proofs.kept.set(a, proofs.kept.get(b));
  forgetPlan();
  let times = {}, r = await proveSnapshot(s, k, { proofs, times });
  assert.deepEqual([r.ok, told(times)], [true, [found.length - 1, 0, 1]], 'it is not read as this one');
  assert.deepEqual(proofs.kept.get(a), good);
  // `sorryAx statement false`: of the right type, for any statement. The base library does not hold it, so the kernel refuses it.
  const doc = JSON.parse(dec.decode(good)), at = doc.theorems.at(-1);
  const add = (row) => doc.nodes.push(row) - 1;
  at[2] = add(['app', add(['app', add(['const', 'sorryAx', [0]]), at[1]]), add(['const', 'Bool.false', []])]);
  proofs.kept.set(a, enc.encode(JSON.stringify(doc)));
  forgetPlan();
  times = {};
  r = await proveSnapshot(s, k, { proofs, times });
  assert.equal(r.ok, true);
  assert.ok(times.proofs.refused.has(found.find((t) => at[0] === t.name).name), 'refused, and found again');
  assert.ok(r.theorems.every((t) => !t.axioms.includes('sorryAx')));
});
