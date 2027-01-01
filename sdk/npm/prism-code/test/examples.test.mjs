// The model's own examples, run on its rules, and the branches none of them reaches (src/journey/examples.mjs).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { hasExamples, runExamples } from '../src/journey/examples.mjs';

const enc = (s) => new TextEncoder().encode(s);
const hex = (s) => Buffer.from(s).toString('hex');
const v = (name) => ({ kind: 'var', name });
const nat = (n) => ({ kind: 'nat', value: String(n) });
const bytes = (s) => ({ kind: 'bytes', hex: hex(s) });
const record = (name, fields) => ({ kind: 'record', type: { module: 'Foundation.View', name }, fields: Object.entries(fields).map(([field, value]) => ({ field, value })) });
const list = (xs) => xs.reduceRight((tail, head) => ({ kind: 'cons', head, tail }), { kind: 'nil' });
const size = { kind: 'primitive', operation: 'length', arguments: [v('request')] };

/** `dispatch`: a request of more than 3 bytes is `long`, else the answer of `rule`, which has a branch of its own. */
const model = (examples, { long = 3 } = {}) => ({
  spec: 'lexlean/semantic-snapshot/2',
  modules: [{
    name: 'App', lean_module: 'My.App', imports: [],
    semantic: { declarations: [
      { kind: 'definition', name: 'rule', parameters: [{ name: 'n', type: { kind: 'nat' } }], result: { kind: 'bytes' },
        body: { kind: 'if', condition: { kind: 'beq', left: v('n'), right: nat(0) }, then_value: bytes('none'), else_value: bytes('some') } },
      { kind: 'definition', name: 'dispatch', parameters: [{ name: 'request', type: { kind: 'bytes' } }], result: { kind: 'bytes' },
        body: { kind: 'if', condition: { kind: 'blt', left: nat(long), right: size }, then_value: bytes('long'), else_value: { kind: 'call', function: { name: 'rule' }, arguments: [size] } } },
      { kind: 'definition', name: 'application', parameters: [], result: { kind: 'named', member: { name: 'TextApplication' } },
        body: record('TextApplication', {
          entryRoot: { kind: 'string', value: 'My.App.dispatch' }, libraryRoots: list([]),
          acceptanceVectors: list(examples.map(([request, response]) => record('AcceptanceVector', { request: bytes(request), response: bytes(response) }))),
          view: record('TextView', {}),
        }) },
    ] },
  }],
});

test('every example is run, and one the rules no longer answer is told with both answers', () => {
  const ran = runExamples(model([['', 'none'], ['ab', 'some'], ['abcd', 'long']]));
  assert.deepEqual([ran.total, ran.run, ran.passed, ran.failed], [3, 3, 3, []]);
  const broken = runExamples(model([['', 'none'], ['ab', 'some'], ['abcd', 'long']], { long: 1 }));
  assert.deepEqual(broken.failed, [{ index: 1, request: '"ab"', stated: '"some"', answered: '"long"', fault: null }]);
});

test('a branch no example reaches is named by its rule and its condition, the outermost only', () => {
  const branches = (examples) => runExamples(model(examples)).branches.map((b) => `${b.definition}: ${b.when}`);
  assert.deepEqual(branches([['', 'none'], ['ab', 'some'], ['abcd', 'long']]), []);
  assert.deepEqual(branches([['', 'none'], ['abcd', 'long']]), ['App::rule: (n =? 0) is false']);
  const [outer, ...rest] = branches([['abcd', 'long']]);
  assert.equal(outer, 'App::dispatch: (3 <? (length request)) is false');
  assert.deepEqual(rest, [], 'what lies inside a branch not reached is not named again');
});

test('past the bound nothing is said of the branches, and a model with no application has no examples', () => {
  const many = model(Array.from({ length: 40 }, () => ['ab', 'some']));
  assert.equal(runExamples(many).branches.length, 2);
  const cut = runExamples(many, { steps: 400 });
  assert.equal(cut.branches, null);
  assert.ok(cut.run < cut.total, 'what was not run is counted, and never said to pass');
  assert.ok(hasExamples(many) && !hasExamples({ modules: [] }));
  assert.equal(runExamples({ spec: 'lexlean/semantic-snapshot/2', modules: [] }), null);
});
