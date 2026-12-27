/**
 * The model's own examples, its acceptance vectors, answered by the model's own rules before any holo is written, and
 * the branches of those rules that none of them reaches.
 *
 * A theorem that failed says which promise broke; an example that failed says what the app now answers. A build that
 * stops at the first hides the second, so both are read together. A branch no example reaches is where a rule can
 * change with nothing to show it: this names each one, and judges nothing. Only a condition's branches are named: a
 * `match` often has a case its caller rules out, such as a byte past the end, which no example could reach. Only the app's own modules are read, not
 * the `Foundation` ones it starts with.
 *
 * No Node module and no clock: the same model always gets the same answer.
 */
import { modelProgram } from './model-eval.mjs';

/** The most steps the examples may take together; past it nothing is said of the branches. */
export const EXAMPLE_STEPS = 5_000_000;
const FOUNDATION = /^Foundation(\.|$)/;
const INFIX = { beq: '=?', ble: '<=?', blt: '<?', and: '&&', or: '||', add: '+' };

/** A condition as the author wrote it, or null for a form that would not read as one line. */
function written(t) {
  if (INFIX[t.kind]) { const [l, r] = [written(t.left), written(t.right)]; return l && r ? `(${l} ${INFIX[t.kind]} ${r})` : null; }
  switch (t.kind) {
    case 'var': return t.name;
    case 'nat': case 'integer': case 'bool': return String(t.value);
    case 'string': return JSON.stringify(t.value);
    case 'not': { const x = written(t.value); return x && `(not ${x})`; }
    case 'project': { const x = written(t.value); return x && `${x}.${t.field}`; }
    case 'call': case 'primitive': { const xs = t.arguments.map(written); return xs.every(Boolean) ? `(${[t.function?.name ?? t.operation, ...xs].join(' ')})` : null; }
    default: return null;
  }
}
const short = (text) => (text && text.length <= 120 ? text : null);

/** The branches of the entry's rules not in `taken`, the outermost of each: `[{ definition, when }]`. */
function unreached({ entry, reach: { declared, resolve } }, taken) {
  const out = [], seen = new Set();
  const read = (t, here, definition) => {
    if (Array.isArray(t)) { for (const x of t) read(x, here, definition); return; }
    if (t === null || typeof t !== 'object') return;
    if (t.kind === 'if' || t.kind === 'match') {
      read(t.kind === 'if' ? t.condition : t.scrutinee, here, definition);
      const on = short(written(t.kind === 'if' ? t.condition : t.scrutinee));
      const arms = t.kind === 'if' ? [[t.then_value, `${on ?? 'its condition'} is true`], [t.else_value, `${on ?? 'its condition'} is false`]]
        : t.branches.map((b) => [b.body, `${on ?? 'its value'} is ${b.constructor.name}`]);
      // A condition no example evaluated has no branch taken: the branch around it is the one to name.
      if (!arms.some(([body]) => taken.has(body))) return;
      for (const [body, when] of arms) { if (taken.has(body)) read(body, here, definition); else if (t.kind === 'if') out.push({ definition, when }); }
      return;
    }
    if (t.kind === 'call') visit(resolve(here, t.function));
    for (const [key, x] of Object.entries(t)) if (key !== 'function') read(x, here, definition);
  };
  const visit = (name) => {
    const target = declared.get(name);
    if (seen.has(name) || target?.d?.kind !== 'definition' || FOUNDATION.test(target.module)) return;
    seen.add(name);
    read(target.d.body, target.module, name);
  };
  visit(entry);
  return out;
}

const text = (bytes) => { try { return JSON.stringify(new TextDecoder('utf-8', { fatal: true }).decode(bytes)); } catch { return `0x${Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')}`; } };
const same = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);

/** Whether the model states a text application, so has examples to run at all. */
export const hasExamples = (snapshot) => snapshot.modules.some((m) => m.semantic.declarations.some((d) => d.kind === 'definition' && d.result?.member?.name === 'TextApplication'));

/**
 * Run a snapshot's examples: `{ total, run, passed, failed: [{ index, request, stated, answered, fault }], branches }`,
 * `branches` the ones none of them reaches, or null when the examples were not all run within the bound. Null for a
 * model that states no text application, or that the evaluator does not cover.
 */
export function runExamples(snapshot, { steps = EXAMPLE_STEPS } = {}) {
  const taken = new Set();
  let program;
  try {
    program = modelProgram(snapshot, { stepLimit: steps, onBranch: (body) => taken.add(body) });
  } catch { return null; }
  if (program.uncovered.length) return null;
  const vectors = program.application.acceptanceVectors;
  taken.clear();
  let left = steps, run = 0;
  const failed = [];
  for (const [index, v] of vectors.entries()) {
    if (left <= 0) break;
    let answered = null, fault = null;
    try { answered = program.dispatch(v.request); } catch (error) { if (error.code === 'eval.steps') { left = 0; break; } fault = error.message; }
    left -= program.spent();
    run += 1;
    if (!answered || !same(answered, v.response)) failed.push({ index, request: text(v.request), stated: text(v.response), answered: answered && text(answered), fault });
  }
  return { total: vectors.length, run, passed: run - failed.length, failed, branches: run === vectors.length && run > 0 ? unreached(program, taken) : null };
}
