/**
 * The search for an input that breaks a theorem no proof was found for, and Lean's kernel's word on it.
 *
 * The search runs the model's own definitions (model-eval.mjs) at inputs taken from the numbers the model names. It is
 * never trusted: an input it finds is put to the kernel, which is asked to prove that the theorem's whole statement at
 * that input, its conditions included, implies `false = true`. Only then is the theorem refuted. An input the kernel
 * does not confirm stays a suspicion, and is said to be one.
 *
 * The inputs tried and their number are fixed by the model alone, so the same model always gets the same answer. No
 * Node module and no clock here: a page's worker runs it as the command line does.
 */
import { equal, modelProgram } from './model-eval.mjs';

/** The most inputs tried for one theorem, and the most steps the evaluator takes for one of them. */
export const TRIES = 2000;
export const STEPS = 20_000;
/** How long the kernel may take over one opposite, in ms, when the caller gives no bound. */
export const OPPOSITE_MS = 10_000;

const STANDARD = ['Classical.choice', 'Quot.sound', 'propext'];
const NAT = { kind: 'nat' };
const FIXED = { uint8: 255n, uint32: 4294967295n, uint64: 18446744073709551615n };
class NotCovered extends Error {}
const refuse = (why) => { throw new NotCovered(why); };

/** Every node of a term, the term itself first. */
function* nodes(t) {
  if (Array.isArray(t)) { for (const x of t) yield* nodes(x); return; }
  if (t === null || typeof t !== 'object') return;
  yield t;
  for (const x of Object.values(t)) yield* nodes(x);
}

/** The definitions `term` calls, and those they call: `Module::name` to `{ d, module }`. */
function reached({ declared, resolve }, term, here, into = new Map()) {
  for (const t of nodes(term)) {
    if (t.kind !== 'call') continue;
    const name = resolve(here, t.function), target = declared.get(name);
    if (into.has(name) || target?.d?.kind !== 'definition') continue;
    into.set(name, target);
    reached({ declared, resolve }, target.d.body, target.module, into);
  }
  return into;
}

// A type is a node of the same kind with no value, as in a subtraction's result: only a literal names a number.
const numbersIn = (term) => [...nodes(term)].filter((t) => (t.kind === 'nat' || t.kind === 'integer') && t.value !== undefined).map((t) => BigInt(t.value));
const distinct = (xs) => [...new Set(xs)].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));

/** Each number named, the ones beside it, and 0, 1 and 2, smallest first. */
const near = (numbers) => distinct([0n, 1n, 2n, ...numbers.flatMap((n) => [n, n + 1n, ...(n > 0n ? [n - 1n] : [])])]);

/** What a parameter of `type` can be: its leaf values, how leaves make a value, and how a value is written as a term. */
function shapeOf(reach, type, here, given, depth = 0) {
  if (type.kind === 'nat') return { leaves: [given.numbers], value: ([v]) => v, term: ([v]) => ({ kind: 'nat', value: String(v) }) };
  if (type.kind === 'bool') return { leaves: [[false, true]], value: ([v]) => v, term: ([v]) => ({ kind: 'bool', value: v }) };
  if (FIXED[type.kind]) return { leaves: [given.numbers.filter((n) => n <= FIXED[type.kind])], value: ([v]) => v, term: ([v]) => ({ kind: 'integer', representation: type.kind, value: String(v) }) };
  if (type.kind === 'string') return { leaves: [given.texts], value: ([v]) => v, term: ([v]) => ({ kind: 'string', value: v }) };
  if (type.kind === 'bytes') return { leaves: [given.requests], value: ([v]) => v, term: ([v]) => ({ kind: 'bytes', hex: Array.from(v, (b) => b.toString(16).padStart(2, '0')).join('') }) };
  if (type.kind !== 'named' || (type.arguments ?? []).length || depth > 4) refuse(`an input of type ${type.member?.name ?? type.kind}`);
  const name = reach.resolve(here, type.member), target = reach.declared.get(name);
  if (target?.d?.kind !== 'structure' || (target.d.type_parameters ?? []).length) refuse(`an input of type ${type.member.name}`);
  const fields = target.d.fields.map((f) => ({ name: f.name, shape: shapeOf(reach, f.type, target.module, given, depth + 1) }));
  const parts = (row) => { let at = 0; return fields.map(({ name: field, shape }) => ({ field, shape, row: row.slice(at, (at += shape.leaves.length)) })); };
  return {
    leaves: fields.flatMap((f) => f.shape.leaves),
    value: (row) => ({ fields: Object.fromEntries(parts(row).map((p) => [p.field, p.shape.value(p.row)])) }),
    term: (row) => ({ kind: 'record', type: { module: target.module, name: target.d.name }, fields: parts(row).map((p) => ({ field: p.field, value: p.shape.term(p.row) })) }),
  };
}

/** Whether a statement holds at `env`. A form that is not named here is not guessed at. `took` is told the steps of each part. */
function holds(program, t, env, here, took = () => {}) {
  const value = (x) => { try { return program.evaluate(x, env, here, STEPS); } finally { took(program.spent()); } };
  const at = (x) => holds(program, x, env, here, took);
  switch (t.kind) {
    case 'eq': return equal(value(t.left), value(t.right));
    case 'le': return value(t.left) <= value(t.right);
    case 'lt': return value(t.left) < value(t.right);
    case 'implies': return !at(t.premise) || at(t.conclusion);
    case 'prop_and': return at(t.left) && at(t.right);
    case 'prop_or': return at(t.left) || at(t.right);
    case 'iff': return at(t.left) === at(t.right);
    default: return refuse(`a statement with ${t.kind}`);
  }
}

/** The inputs to try, in a fixed order: every combination when there are few enough, else a fixed choice of them. */
function* rowsOf(leaves) {
  const total = leaves.reduce((n, values) => n * values.length, 1);
  if (total <= TRIES) {
    for (let k = 0; k < total; k += 1) { let x = k; yield leaves.map((values) => { const v = values[x % values.length]; x = Math.floor(x / values.length); return v; }); }
    return;
  }
  let seed = 7;
  const next = (n) => { seed = (Math.imul(seed, 1103515245) + 12345) & 0x7fffffff; return (seed >>> 8) % n; };
  for (let k = 0; k < TRIES; k += 1) yield leaves.map((values) => values[next(values.length)]);
}

/** `term` with each parameter replaced by its value's term; refused where a name bound inside hides a parameter. */
function closed(term, given) {
  if (Array.isArray(term)) return term.map((x) => closed(x, given));
  if (term === null || typeof term !== 'object') return term;
  if (term.kind === 'var' && given.has(term.name)) return given.get(term.name);
  const bound = [term.binder?.name, ...(term.binders ?? []), ...(term.kind === 'lambda' ? [...term.captures, ...term.parameters.map((p) => p.name)] : [])];
  if (bound.some((name) => given.has(name))) refuse('a name bound inside the statement');
  return Object.fromEntries(Object.entries(term).map(([key, x]) => [key, closed(x, given)]));
}

/** A value as a person reads it. */
export function shown(v) {
  if (typeof v === 'bigint' || typeof v === 'boolean') return String(v);
  if (typeof v === 'string') return JSON.stringify(v);
  if (v instanceof Uint8Array) { try { return JSON.stringify(new TextDecoder('utf-8', { fatal: true }).decode(v)); } catch { return `0x${Array.from(v, (b) => b.toString(16).padStart(2, '0')).join('')}`; } }
  if (v?.fields) return Object.entries(v.fields).map(([field, x]) => `${field} = ${shown(x)}`).join(', ');
  if (v?.c) { const name = v.c.slice(v.c.lastIndexOf('.') + 1); return v.a.length ? `${name}(${v.a.map(shown).join(', ')})` : name; }
  return String(v);
}

/** One theorem's place in the snapshot by its Lean name: `{ d, module }`, or null. */
function stated(snapshot, name) {
  for (const m of snapshot.modules) for (const d of m.semantic.declarations) if (d.kind === 'theorem' && `${m.lean_module}.${d.name}` === name) return { d, module: m.name };
  return null;
}

/** What the rules under a statement answered at `env`: the calls it makes, those of a `breaks` definition in its place. */
function answersAt(program, statement, env, here) {
  const out = [];
  const read = (term, scope, module, opened) => {
    for (const t of nodes(term)) {
      if (t.kind !== 'call' || t.arguments.length === 0) continue;
      const target = program.reach.declared.get(program.reach.resolve(module, t.function));
      let values;
      try { values = t.arguments.map((x) => program.evaluate(x, scope, module, STEPS)); } catch { continue; } // an argument bound inside the term
      if (!opened && target?.d?.result?.kind === 'bool') { read(target.d.body, new Map(target.d.parameters.map((p, i) => [p.name, values[i]])), target.module, true); continue; }
      const line = `${t.function.name}(${values.map(shown).join('; ')}) = ${shown(program.evaluate(t, scope, module, STEPS))}`;
      if (!out.includes(line)) out.push(line);
    }
  };
  try { read(statement, env, here, false); } catch { /* only an explanation: what was read stands */ }
  return out.slice(0, 4);
}

/**
 * Numbers the theorem names and its rules do not, and the reverse, each read from the text; null unless both have some.
 * The rules' numbers come nearest to one of the theorem's first, since a mistyped number is read beside the right one.
 */
function numbersApart(program, statement, here) {
  const own = [statement], rules = [];
  for (const [name, { d }] of reached(program.reach, statement, here)) (/(^|::)breaks/.test(name) ? own : rules).push(d.body);
  const said = distinct(own.flatMap(numbersIn)), ruled = distinct(rules.flatMap(numbersIn));
  const theorem = said.filter((n) => !ruled.includes(n)).map(String), model = ruled.filter((n) => !said.includes(n)).map(String);
  const far = (n) => theorem.map((t) => (BigInt(n) > BigInt(t) ? BigInt(n) - BigInt(t) : BigInt(t) - BigInt(n))).reduce((a, b) => (a < b ? a : b));
  return theorem.length && model.length ? { theorem, rules: model.sort((a, b) => (far(a) < far(b) ? -1 : far(a) > far(b) ? 1 : 0)) } : null;
}

/**
 * Look for an input that breaks one theorem. Resolves `{ started, ended, tried, inputs, answers?, apart?, why?, statement? }`:
 * `inputs`, the breaking input as `[{ name, value }]` or null; `statement`, the theorem's own statement at it. `within`
 * is the most steps all inputs may take together and `ms` the longest; past either the search ends as one cut short.
 */
export function searchBreak(program, { d, module: here }, { within = Infinity, ms = null } = {}) {
  const none = (why) => ({ started: false, ended: false, tried: 0, inputs: null, why });
  let shapes;
  try {
    const terms = [d.statement, ...[...reached(program.reach, d.statement, here).values()].map((x) => x.d.body)];
    const given = {
      numbers: near(terms.flatMap(numbersIn)),
      texts: ['', ...new Set(terms.flatMap((t) => [...nodes(t)].filter((x) => x.kind === 'string' && x.value !== undefined).map((x) => x.value)))],
      requests: [new Uint8Array(0), ...program.application.acceptanceVectors.map((v) => v.request)],
    };
    shapes = d.parameters.map((p) => ({ name: p.name, ...shapeOf(program.reach, p.type, here, given) }));
  } catch (error) {
    return none(error.message);
  }
  const parts = (row) => { let at = 0; return shapes.map((s) => ({ s, row: row.slice(at, (at += s.leaves.length)) })); };
  const envOf = (row) => new Map(parts(row).map(({ s, row: r }) => [s.name, s.value(r)]));
  let fault = null, left = within;
  const until = ms ? performance.now() + ms : Infinity;
  // true: the statement fails here. null: it could not be read here, so this input was not tried.
  const breaks = (row) => { try { return !holds(program, d.statement, envOf(row), here, (n) => { left -= n; }); } catch (error) { fault = error.message; return null; } };
  const leaves = shapes.flatMap((s) => s.leaves);
  let tried = 0, unread = 0, found = null;
  for (const row of rowsOf(leaves)) {
    if (left <= 0 || performance.now() > until) { unread += 1; break; }
    const b = breaks(row);
    if (b === null) { unread += 1; if (tried === 0 && unread >= 20) break; continue; }
    tried += 1;
    if (b) { found = row; break; }
  }
  if (!found) return tried === 0 ? none(fault ?? 'there was no input to try') : { started: true, ended: unread === 0, tried, inputs: null };
  // The smallest value of each part that still breaks it, so the reason is easy to see.
  for (let again = true; again;) {
    again = false;
    leaves.forEach((values, i) => {
      if (typeof found[i] !== 'bigint') return;
      const smaller = values.find((v) => v < found[i] && breaks(found.map((x, j) => (j === i ? v : x))) === true);
      if (smaller !== undefined) { found = found.map((x, j) => (j === i ? smaller : x)); again = true; }
    });
  }
  const env = envOf(found);
  let statement = null;
  try { statement = closed(d.statement, new Map(parts(found).map(({ s, row }) => [s.name, s.term(row)]))); } catch { /* shown, and not put to the kernel */ }
  return {
    started: true, ended: true, tried, statement,
    inputs: [...env].map(([name, value]) => ({ name, value: shown(value) })),
    answers: answersAt(program, d.statement, env, here),
    apart: numbersApart(program, d.statement, here),
  };
}

/** The model with its theorems left out and, in module `here`, one that says `statement` is impossible, under a name of its own. */
function oppositeOf(snapshot, here, statement) {
  let name = 'opposite';
  while (snapshot.modules.some((m) => m.semantic.declarations.some((d) => d.name === name))) name += '1';
  const impossible = { kind: 'eq', left: { kind: 'bool', value: false }, right: { kind: 'bool', value: true } };
  const opposite = { kind: 'theorem', name, parameters: [], statement: { kind: 'implies', premise: statement, conclusion: impossible }, proof: { kind: 'decide' }, axioms: STANDARD };
  return { ...snapshot, modules: snapshot.modules.map((m) => ({ ...m, semantic: { ...m.semantic, declarations: [...m.semantic.declarations.filter((d) => d.kind !== 'theorem'), ...(m.name === here ? [opposite] : [])] } })) };
}

/** Ask the open kernel `k` for the opposite of `at`'s theorem at the input found; `search` then says what it answered. */
async function confirm(snapshot, k, at, statement, search, prove, within) {
  if (k.resettable) k.reset();
  const said = String((await prove(oppositeOf(snapshot, at.module, statement), k, { theoremMs: within, evaluate: true })).theorems[0]?.status ?? '');
  if (said.startsWith('proved')) search.opposite = true;
  else if (/ passed \d+ ms/.test(said)) search.late = within;
  return search;
}

/** The most steps spent on one theorem before its proof is searched for: a mistake shows within a few inputs, or later. */
export const FIRST_STEPS = 200_000;

/**
 * Which of `names` the kernel refutes at once: a Map of name to its `search`, for `proveSnapshot`'s `broken`. A
 * theorem with no breaking input within FIRST_STEPS, or whose opposite the kernel did not prove, is not in it: nothing
 * is known of it yet, and its proof is searched for as ever.
 */
export async function refutedFirst(snapshot, k, names, prove, { theoremMs = null } = {}) {
  const found = new Map();
  let program;
  try { program = modelProgram(snapshot); } catch { return found; }
  for (const name of names) {
    const at = stated(snapshot, name);
    const { statement, ...search } = at ? searchBreak(program, at, { within: FIRST_STEPS, ms: theoremMs }) : {};
    if (statement && (await confirm(snapshot, k, at, statement, search, prove, theoremMs ?? OPPOSITE_MS)).opposite) found.set(name, search);
  }
  return found;
}

/**
 * Give each theorem of `result` that is not proved its `search`, and ask the open kernel `k` to prove the opposite at
 * each breaking input found. `prove` is prove-core.mjs's `proveSnapshot`. Each is judged alone; the kernel's
 * check of it is stopped at `theoremMs`, else OPPOSITE_MS, where it can be (kernel-thread.mjs), and leaves `search.late`. Returns `result`, its verdicts unchanged:
 * this adds what is known of a theorem that failed, and can turn none of them into a pass. When every theorem is
 * proved, or the model was refused, it does nothing.
 */
export async function searchOpposites(snapshot, k, result, prove, { theoremMs = null } = {}) {
  const missed = result.refusal ? [] : result.theorems.filter((t) => !String(t.status).startsWith('proved') && !t.search && !t.skipped);
  if (!missed.length) return result;
  let program;
  try {
    program = modelProgram(snapshot);
  } catch (error) {
    for (const t of missed) t.search = { started: false, ended: false, tried: 0, inputs: null, why: error.message };
    return result;
  }
  const within = theoremMs ?? OPPOSITE_MS;
  for (const t of missed) {
    const at = stated(snapshot, t.name);
    if (!at) continue;
    const { statement, ...search } = searchBreak(program, at, { ms: theoremMs });
    t.search = search;
    if (statement) await confirm(snapshot, k, at, statement, search, prove, within);
  }
  return result;
}
