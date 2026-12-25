// What the report says of a guarantee is stated in LexLean and proved by Lean (model/report-honesty). This suite
// evaluates the model's own text beside the JavaScript that follows it (src/journey/report-rules.mjs) on generated
// rows, so a change to either that the other does not share is refused.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { SCOPE, STATUS, judged, scope, status } from '../src/journey/report-rules.mjs';
import { definitions, evaluator } from './support/lexlean-eval.mjs';

const read = (file) => readFileSync(new URL(`../model/report-honesty/${file}`, import.meta.url), 'utf8');
const MODEL = read('src/ReportHonesty.lex.tex');
const PROOFS = read('src/ReportHonestyProofs.lex.tex');
const model = evaluator(definitions(MODEL));
const proofs = evaluator(new Map([...definitions(MODEL), ...definitions(PROOFS)]));

const FIELDS = [...new RegExp('structure\\{\\s*name: Row,[\\s\\S]*?fields: \\[([\\s\\S]*?)\\]\\s*\\}').exec(MODEL)[1].matchAll(/\{name: (\w+), type: Nat\}/g)].map((f) => f[1]);
const BREAKS = [...PROOFS.matchAll(/statement: \(\((\w+) r\) = false\)/g)].map((m) => m[1]);

// A generator with a fixed seed, so a failure names the same row every run. Each row starts as one said proved and
// then has none, one or two facts changed, so every clause is broken on its own.
function* rows(count, seed) {
  const next = (n) => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return (seed >>> 8) % n;
  };
  for (let i = 0; i < count; i++) {
    const key = next(3);
    const r = { hasTheorem: 1, kernelProved: 1, hasAccepted: 1, keyNow: key, keyAccepted: key, reachesEntry: next(2) };
    for (let changes = next(3); changes > 0; changes--) r[FIELDS[next(FIELDS.length)]] = next(3);
    yield r;
  }
}

test("the JavaScript names exactly the model's fields and words", () => {
  assert.deepEqual(FIELDS, ['hasTheorem', 'kernelProved', 'hasAccepted', 'keyNow', 'keyAccepted', 'reachesEntry']);
  assert.equal(STATUS.length, 4);
  assert.equal(SCOPE.length, 2);
  for (const [name, code] of [['statusProved', 0], ['statusChanged', 1], ['statusNotAccepted', 2], ['statusNotProved', 3], ['scopeNamesAnswer', 0], ['scopeRuleOnly', 1]]) assert.equal(model(name, []), code, name);
});

test("status and scope are the model's, on 20,000 rows, and no theorem's counterexample occurs", () => {
  assert.equal(BREAKS.length, 6);
  const seen = new Set();
  const scopes = new Set();
  for (const r of rows(20000, 0x40e57)) {
    assert.equal(judged(r), model('judged', [r]), JSON.stringify(r));
    assert.equal(status(r), model('status', [r]), JSON.stringify(r));
    assert.equal(scope(r), model('scope', [r]), JSON.stringify(r));
    for (const breaks of BREAKS) assert.equal(proofs(breaks, [r]), false, `${breaks} ${JSON.stringify(r)}`);
    seen.add(status(r));
    scopes.add(scope(r));
  }
  assert.deepEqual([...seen].sort(), [0, 1, 2, 3]);
  assert.deepEqual([...scopes].sort(), [0, 1]);
});

test('proved is said only of the accepted statement judged now', () => {
  const said = { hasTheorem: 1, kernelProved: 1, hasAccepted: 1, keyNow: 'blake3:aa', keyAccepted: 'blake3:aa', reachesEntry: 1 };
  assert.equal(STATUS[status(said)], 'proved');
  // Planted defects: each fact that makes `proved` honest, taken away on its own.
  assert.equal(STATUS[status({ ...said, keyNow: 'blake3:bb' })], 'proved, statement changed since accepted');
  assert.equal(STATUS[status({ ...said, hasAccepted: 0, keyAccepted: '' })], 'proved, statement not accepted');
  assert.equal(STATUS[status({ ...said, kernelProved: 0 })], 'stated, not proved');
  assert.equal(STATUS[status({ ...said, hasTheorem: 0 })], 'stated, not proved');
});

test('the gap follows reach alone, whatever the status', () => {
  for (const r of rows(2000, 0x9a9)) {
    for (const s of rows(3, 0x51 + r.keyNow)) assert.equal(proofs('breaksGapBlind', [r, { ...s, reachesEntry: r.reachesEntry }]), false);
    assert.equal(SCOPE[scope({ ...r, reachesEntry: 0 })], "about a rule, not the app's answer");
    assert.equal(SCOPE[scope({ ...r, reachesEntry: 1 })], "names the app's answer");
  }
});

// The lock is the model's own, not another project's: it names this lexlean.toml by its bytes (as git stores them,
// with LF line endings) and the toolchain the project pins. prism-code lock writes it; nobody edits it.
test('the lock names this project\'s own lexlean.toml and the toolchain it pins', () => {
  const lf = (file) => read(file).replace(/\r\n/g, '\n');
  const lock = lf('lexlean.lock');
  const field = (name) => new RegExp(`^${name} = "([^"]*)"$`, 'm').exec(lock)?.[1];
  assert.equal(field('project_config_sha256'), createHash('sha256').update(lf('lexlean.toml')).digest('hex'));
  const pinned = new RegExp('^lean_toolchain = "([^"]*)"$', 'm').exec(lf('lexlean.toml'))[1];
  assert.equal(field('lean_toolchain'), pinned);
  assert.equal(lf('lean-toolchain').trim(), pinned);
});
