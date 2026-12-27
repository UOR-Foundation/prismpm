// The brief, model/brief.toml (src/brief.mjs): limits tested on both sides, a page that decides nothing, defects that
// can be planted, and the page people read.
import test from 'node:test';
import assert from 'node:assert/strict';
import { counted, cutShort } from '../src/journey/verdict.mjs';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { modelDefects, saidOf } from '../src/brief-cli.mjs';
import { checkBrief, holdsLiteral, readBrief, renderBrief } from '../src/brief.mjs';
import { asKey, guaranteeKey, rowFacts, shortKey } from '../src/journey/report-facts.mjs';

function workspace(t, brief, files = {}) {
  const root = mkdtempSync(join(tmpdir(), 'prism-brief-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  mkdirSync(join(root, 'model'), { recursive: true });
  if (brief !== null) writeFileSync(join(root, 'model', 'brief.toml'), brief);
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(join(root, path, '..'), { recursive: true });
    writeFileSync(join(root, path), text);
  }
  return root;
}

const BRIEF = `schema = "prism/brief/1"
thesis = "Check the proof."
audience = "Players"

[[limit]]
name = "inside maximum"
value = 100
below = "place 99"
at = "place 100"
above = "place 101"

[[constant]]
name = "red set"
value = "1,3,5,7"

[[defect]]
guarantee = "RT-01"
defect = "a split pays 18"
file = "app/src/Bets.lex.tex"
find = "body: 17"
replace = "body: 18"
`;

test('a workspace with no brief is judged as before', (t) => {
  assert.deepEqual(readBrief(workspace(t, null)), { brief: null, diagnostics: [] });
});

test('a brief that is not prism/brief/1, or a row without its fields, is brief.schema', (t) => {
  const read = readBrief(workspace(t, 'schema = "other"\n\n[[limit]]\nname = "x"\n'));
  assert.ok(read.diagnostics.every((d) => d.code === 'brief.schema'));
  assert.ok(read.diagnostics.some((d) => /not prism\/brief\/1/.test(d.message)));
  assert.ok(read.diagnostics.some((d) => /no `below` request/.test(d.message)));
});

test('every side of a limit must be a stated example; the page may hold no limit or constant; a defect must plant once', (t) => {
  const root = workspace(t, BRIEF, {
    'app/src/Bets.lex.tex': 'definition{\n  name: splitPays,\n  body: 17\n}\n',
    'app/view/app.js': '// the inside maximum is 100 in a comment only\nconst max = 100;\nconst reds = "1,3,5,7";\n',
  });
  const { brief, diagnostics } = readBrief(root);
  assert.deepEqual(diagnostics, []);
  const found = checkBrief(root, brief, { requests: ['place 99', 'place 100'], viewDir: join(root, 'app', 'view') });
  assert.deepEqual(found.map((d) => d.code).sort(), ['brief.limit-untested', 'brief.page-decides', 'brief.page-decides']);
  assert.match(found.find((d) => d.code === 'brief.limit-untested').message, /`above`.*place 101/);
  // All three sides stated, the page drawing from answers, the defect plantable: nothing to say.
  writeFileSync(join(root, 'app', 'view', 'app.js'), 'const max = answer.limit;\n');
  assert.deepEqual(checkBrief(root, brief, { requests: ['place 99', 'place 100', 'place 101'], viewDir: join(root, 'app', 'view') }), []);
  // A find text that occurs twice plants nowhere for sure.
  writeFileSync(join(root, 'app', 'src', 'Bets.lex.tex'), 'body: 17\nbody: 17\n');
  assert.deepEqual(checkBrief(root, brief, { requests: ['place 99', 'place 100', 'place 101'] }).map((d) => d.code), ['brief.defect-unplantable']);
});

test('page_may_show waives a fact the page only reads, with its reason kept', (t) => {
  const root = workspace(t, BRIEF.replace('value = "1,3,5,7"', 'value = "1,3,5,7"\npage_may_show = "the legend lists them, the model decides"'), { 'app/view/app.js': 'const reds = "1,3,5,7";\n' });
  const { brief } = readBrief(root);
  assert.deepEqual(checkBrief(root, brief, { requests: ['place 99', 'place 100', 'place 101'], viewDir: join(root, 'app', 'view') }).filter((d) => d.code === 'brief.page-decides'), []);
});

test('a literal is a whole number token or a quoted text, not a digit inside another', () => {
  assert.equal(holdsLiteral('x = 100;', 100), true);
  assert.equal(holdsLiteral('x = 1000; y = 0.100; z = a100;', 100), false);
  assert.equal(holdsLiteral('const s = "1,3,5";', '1,3,5'), true);
  assert.equal(holdsLiteral('const s = "1,3,5,7";', '1,3,5'), false);
});

test('the brief page marks each guarantee proved, stated or open, and each defect by its last run', () => {
  const { brief } = { brief: { thesis: 'Check the proof.', audience: 'Players', limits: [], constants: [], defects: [{ guarantee: 'RT-01', defect: 'a split pays 18' }, { guarantee: 'RT-02', defect: 'a bet after close' }] } };
  const ids = [
    { id: 'RT-01', level: 'build', statement: 'The edge is 1/37', theorems: ['Bets.edge'] },
    { id: 'RT-02', level: 'build', statement: 'No bet after close', theorems: ['Table.closed'] },
    { id: 'RT-03', level: 'open', statement: 'The entropy is fair' },
    { id: 'RT-04', level: 'build', statement: 'Refused', theorems: ['Bets.edge'], failure: 'over the limit' },
  ];
  const kept = [{ theorem: 'edge', qualified: 'Bets.edge', status: 'proved', key: `blake3:${'a'.repeat(64)}` }];
  const text = renderBrief({ name: 'Roulette', brief, ids, kept, statements: { entry: null, theorems: new Map() }, defectsRun: { results: [{ defect: 'a split pays 18', caught: true, by: ['contract.theorem-unproved RT-01'] }, { defect: 'a bet after close', caught: false, by: [] }] } });
  assert.match(text, /^# Roulette: its brief/);
  assert.match(text, /\*\*Thesis\.\*\* Check the proof\./);
  // Proved by the kernel is not yet `proved`: nobody accepted the statement.
  assert.match(text, /\| RT-01 \| proved, statement not accepted \| about a rule, not the app's answer \| [0-9a-f]{12} \|/);
  assert.match(text, /\| RT-02 \| stated, not proved \|/);
  assert.match(text, /\| RT-03 \| open \|/);
  assert.match(text, /## Refusals[\s\S]*\| RT-04 \| proved, statement not accepted \| over the limit \|/);
  assert.match(text, /a split pays 18 \| caught by contract\.theorem-unproved RT-01/);
  assert.match(text, /a bet after close \| \*\*missed\*\*/);
  assert.match(renderBrief({ ids, kept: null }), /\| RT-01 \| stated, not checked yet \|/);
});

test('proved is said only of the accepted statement the kernel judged now, and the gap is printed whatever the status', () => {
  const key = (c) => `blake3:${c.repeat(64)}`;
  const kept = (c) => [{ qualified: 'Bets.edge', status: 'proved', key: key(c) }, { qualified: 'Bets.entry_pays', status: 'proved', key: key('e') }];
  const statements = { entry: 'Bets::handle', theorems: new Map([
    ['Bets.edge', { parameters: [{ name: 'stake', type: 'nat' }], reaches: new Set(['Bets::payout']) }],
    ['Bets.entry_pays', { parameters: [{ name: 'request', type: 'bytes' }], reaches: new Set(['Bets::handle', 'Bets::payout']) }],
  ]) };
  const rule = { id: 'RT-01', level: 'build', statement: 'The edge is 1/37', theorems: ['Bets.edge'] };
  const answer = { id: 'RT-02', level: 'build', statement: 'Every request is paid by the rule', theorems: ['Bets.entry_pays'] };
  const accepted = guaranteeKey(['Bets.edge'], () => key('a'));
  const line = (rows, c) => renderBrief({ ids: rows, kept: kept(c), statements });

  assert.match(line([rule], 'a'), /\| RT-01 \| proved, statement not accepted \| about a rule, not the app's answer \|/);
  const signed = { ...rule, accepted, accepted_by: 'Ada' };
  assert.match(line([signed], 'a'), /\| RT-01 \| proved \| about a rule, not the app's answer \|/);
  assert.match(line([signed], 'a'), /RT-01: Bets\.edge: for every stake \(nat\)\. Accepted by Ada at key /);
  // The same row after a definition its theorem reaches changed: the kernel still proves it, and it is no longer `proved`.
  assert.match(line([signed], 'b'), /\| RT-01 \| proved, statement changed since accepted \| about a rule, not the app's answer \|/);
  // A row whose theorem reaches the entry names the answer; nothing more is claimed of it.
  assert.match(line([answer], 'a'), /\| RT-02 \| proved, statement not accepted \| names the app's answer \|/);
  // A kernel that did not prove the theorem is never outvoted by an acceptance.
  assert.match(renderBrief({ ids: [signed], kept: [{ qualified: 'Bets.edge', status: 'not proved: no proof found', key: key('a') }], statements }), /\| RT-01 \| stated, not proved \|/);
  // A verdict kept with no statement key is never plain `proved`, accepted or not.
  assert.doesNotMatch(renderBrief({ ids: [signed], kept: [{ qualified: 'Bets.edge', status: 'proved', key: null }], statements }), /\| RT-01 \| proved \|/);
});

test('a guarantee key changes with any theorem key or name, and rowFacts hands the model its row', () => {
  const k = (c) => `blake3:${c.repeat(64)}`;
  const keys = new Map([['A.one', k('1')], ['A.two', k('2')]]);
  const base = guaranteeKey(['A.one', 'A.two'], (n) => keys.get(n));
  assert.match(base, /^statement-key:[0-9a-f]{64}$/, 'a derived key, never written in a κ\'s form');
  assert.equal(asKey(`blake3:${base.slice(14)}`), base, 'the form 0.11.17 wrote reads as the same key');
  assert.equal(asKey('blake3:short'), null);
  assert.equal(shortKey(base), base.slice(14, 26));
  assert.equal(guaranteeKey(['A.two', 'A.one'], (n) => keys.get(n)), base, 'order of the register does not matter');
  assert.notEqual(guaranteeKey(['A.one', 'A.two'], (n) => (n === 'A.two' ? k('3') : keys.get(n))), base);
  assert.notEqual(guaranteeKey(['A.one'], (n) => keys.get(n)), base);
  assert.equal(guaranteeKey(['A.one', 'A.missing'], (n) => keys.get(n)), null);
  const statements = { entry: 'A::handle', theorems: new Map([['A.one', { parameters: [], reaches: new Set(['A::handle']) }], ['A.two', { parameters: [], reaches: new Set(['A::rule']) }]]) };
  const kept = [{ qualified: 'A.one', status: 'proved', key: k('1') }, { qualified: 'A.two', status: 'proved', key: k('2') }];
  assert.deepEqual(rowFacts({ theorems: ['A.one'] }, kept, statements).facts, { hasTheorem: 1, kernelProved: 1, hasAccepted: 0, keyNow: guaranteeKey(['A.one'], (n) => keys.get(n)), keyAccepted: '', reachesEntry: 1 });
  // Every theorem of the row must reach the entry, or the row is about a rule.
  assert.equal(rowFacts({ theorems: ['A.one', 'A.two'] }, kept, statements).facts.reachesEntry, 0);
  assert.equal(rowFacts({ theorems: ['A.one'], accepted: 'not a key' }, kept, statements).facts.hasAccepted, 0);
  assert.equal(rowFacts({ theorems: ['A.one'] }, null, null).facts.kernelProved, 0);
});

test('a check that met no memory is no finding on the model, so it catches no planted defect', () => {
  const found = [{ code: 'LLT4001', message: 'x' }, { code: 'contract.row', id: 'RT-01', message: 'x' }, { code: 'brief.schema', message: 'x' }];
  assert.deepEqual([...saidOf(found)], ['LLT4001', 'contract.row RT-01']);
  assert.deepEqual([...saidOf([...found, { code: 'examples.branch', severity: 'warning', message: 'x' }])], ['LLT4001', 'contract.row RT-01'], 'a warning catches no defect');
  assert.throws(() => saidOf([{ code: 'kernel.unavailable', message: 'x' }]), { code: 'kernel.unavailable' });
  assert.equal(saidOf([{ code: 'proof.not-judged', message: 'x' }]).size, 0);
  // A theorem the kernel was stopped on was not judged, so it is no catch either.
  assert.throws(() => saidOf([{ code: 'proof.rejected', message: 'x' }], { verdicts: { proved: 2, refuted: 0, undecided: 0, 'no verdict': 1 } }), { code: 'kernel.unavailable' });
  assert.deepEqual([...saidOf([{ code: 'proof.rejected', message: 'x' }], { verdicts: { proved: 2, refuted: 1, undecided: 0, 'no verdict': 0 } })], ['proof.rejected']);
  // Nor is one whose search ran out of the time allowed; undecided for any other cause is a lost theorem.
  const late = [{ status: 'not proved: the proof search passed 300 ms (412 ms)' }], lost = [{ status: 'not proved: no proof found (x)' }];
  assert.deepEqual([cutShort(late), cutShort(lost)], [1, 0]);
  assert.throws(() => saidOf([{ code: 'proof.rejected', message: 'x' }], { verdicts: counted(late), limitReached: cutShort(late) }), /PRISM_THEOREM_MS/);
  assert.equal(saidOf([{ code: 'proof.rejected', message: 'x' }], { verdicts: counted(lost), limitReached: cutShort(lost) }).size, 1);
  assert.throws(() => saidOf([...found, { code: 'lexlean.wasm-memory', message: 'no verdict' }]), { code: 'lexlean.wasm-memory', message: 'no verdict' });
});

test('defects refuses a row without its fields by name, and plants nothing', async (t) => {
  const root = workspace(t, BRIEF.replace('guarantee = "RT-01"\ndefect = "a split pays 18"\n', ''), { 'model/ids.toml': '', 'app/lexlean.toml': '', 'app/src/Bets.lex.tex': 'body: 17' });
  const lines = [];
  const { code, report } = await modelDefects(root, { log: (line) => lines.push(line) });
  assert.equal(code, 2);
  assert.equal(report.ok, false);
  assert.deepEqual(report.diagnostics.map((d) => [d.code, d.message]), [['brief.schema', 'defect 1 has no `guarantee`.'], ['brief.schema', 'defect 1 has no `defect`.']]);
  assert.deepEqual(lines, []);
});
