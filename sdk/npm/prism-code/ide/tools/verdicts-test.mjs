// What the workbench forgets when a model is not judged (src/verdicts.mjs). Run: node ide/tools/verdicts-test.mjs
import assert from 'node:assert/strict';
import { forgetVerdict, refusedForMemory } from '../src/verdicts.mjs';

// A page as it stands after a proved check: marks, a proof and the contract's inputs.
const proved = () => {
  const page = {
    state: { proof: { table: false, proved: 2, total: 2 } }, contract: 'judged', match: 'the app is this model', drawn: null,
    marks: new Map([['/a lexlean', 1], ['/a prism-guarantees', 1], ['/b prism-guarantees', 1]]),
    clearMarks: (path, owner) => page.marks.delete(`${path} ${owner}`),
    contractUnjudged: () => { page.contract = 'unjudged'; },
    hideMatch: () => { page.match = null; },
    proofChanged: () => { page.drawn = page.state.proof; },
  };
  page.drawn = page.state.proof;
  return page;
};

// LexLean did not answer: no proof, no guarantee and no earlier diagnostic stands, and the page is drawn without them.
const unread = proved();
forgetVerdict(unread, ['/a', '/b'], { unread: true });
assert.deepEqual([unread.state.proof, unread.drawn, unread.contract, unread.match, [...unread.marks.keys()]], [null, null, 'unjudged', null, []]);

// LexLean answered with diagnostics: they are its own, for these files, and stay.
const refused = proved();
forgetVerdict(refused, ['/a', '/b']);
assert.deepEqual([refused.state.proof, refused.drawn, [...refused.marks.keys()]], [null, null, ['/a lexlean']]);

// LexLean read the model and the kernel did not judge it: the proof goes, and what does not rest on it stays.
const unproved = proved();
forgetVerdict(unproved, ['/a', '/b'], { read: true });
assert.deepEqual([unproved.state.proof, unproved.drawn, unproved.contract, unproved.match, [...unproved.marks.keys()]], [null, null, 'judged', 'the app is this model', ['/a lexlean']]);

const said = 'LexLean was refused the memory it needs to run `snapshot --all`';
assert.equal(refusedForMemory({ id: 1, error: said, code: 'lexlean.wasm-memory' }), said);
assert.equal(refusedForMemory({ id: 1, built: { ok: false, stage: 'prove', code: 'lexlean.wasm-memory', message: said, theorems: null } }), said);
for (const other of [null, undefined, { error: 'x' }, { built: { ok: false, code: 'kernel.unavailable', message: 'x' } }, { built: { ok: true, theorems: [] } }, { result: { ok: true } }]) assert.equal(refusedForMemory(other), null);

console.log('the workbench keeps no verdict for files that were not judged');
