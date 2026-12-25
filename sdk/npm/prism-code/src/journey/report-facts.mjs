/**
 * The facts the report's rules judge (report-rules.mjs, model/report-honesty), read from what a build kept: the
 * model's semantic snapshot and the kernel's verdict on each theorem with its statement key. Nothing is decided
 * here; these functions only hand the model its `Row`.
 *
 * A theorem's statement key is the prover's Merkle key (vendor/kernel-path/lower.mjs): the label of its statement
 * and of every declaration it reaches. A guarantee's key is a BLAKE3 hash of its theorems' names and keys, so it
 * changes when any of them does. It is a derived key and not a κ: it names no stored bytes and nothing is fetched by
 * it, so it is written `statement-key:<hex>` and never in a κ's form. What a theorem reaches is walked from its
 * statement alone, never from its proof.
 */
import { kappa } from '../blake3.mjs';
import { modelProgram } from './model-eval.mjs';

const enc = new TextEncoder();
const LABEL = /^blake3:[0-9a-f]{64}$/;
const KEY = /^(?:statement-key|blake3):([0-9a-f]{64})$/;

/**
 * A guarantee's key in its one written form, `statement-key:<hex>`, or null for anything else. The `blake3:` form
 * prism-code 0.11.17 wrote to model/accepted.toml reads as the same key.
 */
export const asKey = (text) => (typeof text === 'string' && KEY.test(text) ? `statement-key:${KEY.exec(text)[1]}` : null);

/** The first twelve hex digits of a guarantee's key, as the brief's table shows it; empty for no key. */
export const shortKey = (text) => (asKey(text) ?? '').slice(14, 26);

/** `Module.name`, as a register and a kept verdict name a theorem, for the snapshot's `Module::name`. */
const qualified = (name) => name.replace('::', '.');

/**
 * What the snapshot says of its theorems, by `Module.name`: `{ parameters, reaches }`. `parameters` are the names the
 * statement ranges over, each with its type's kind; `reaches` is every definition the statement reaches, as
 * `Module::name`. `entry` is the definition that answers a request, or null when the model has no text application.
 */
export function statementsOf(snapshot) {
  let program = null;
  try { program = modelProgram(snapshot); } catch { /* a model with no text application has no entry to reach */ }
  const declared = new Map();
  for (const m of snapshot.modules) for (const d of m.semantic.declarations) declared.set(`${m.name}::${d.name}`, { d, module: m.name });
  const imports = new Map(snapshot.modules.map((m) => [m.name, m]));
  // An unqualified name is the module's own, else the one module it imports that declares it.
  const resolve = program?.reach.resolve ?? ((here, member) => {
    if (member.module) return `${member.module}::${member.name}`;
    if (declared.has(`${here}::${member.name}`)) return `${here}::${member.name}`;
    const from = (imports.get(here)?.imports ?? []).map((i) => i.module ?? i.name ?? i).find((mod) => declared.has(`${mod}::${member.name}`));
    return `${from ?? here}::${member.name}`;
  });
  const reachOf = (term, here) => {
    const seen = new Set();
    const walk = (t, at) => {
      if (Array.isArray(t)) { for (const x of t) walk(x, at); return; }
      if (t === null || typeof t !== 'object') return;
      if (t.kind === 'call' && t.function) visit(resolve(at, t.function));
      for (const key of Object.keys(t)) if (key !== 'function') walk(t[key], at);
    };
    const visit = (name) => {
      if (seen.has(name)) return;
      seen.add(name);
      const target = declared.get(name);
      if (target?.d?.kind === 'definition') walk(target.d.body, target.module);
    };
    walk(term, here);
    return seen;
  };
  const theorems = new Map();
  for (const [name, { d, module }] of declared) {
    if (d.kind !== 'theorem') continue;
    theorems.set(qualified(name), {
      parameters: (d.parameters ?? []).map((p) => ({ name: p.name, type: p.type?.kind === 'named' ? p.type.member?.name ?? 'named' : p.type?.kind ?? null })),
      reaches: reachOf(d.statement, module),
    });
  }
  return { entry: program?.entry ?? null, theorems };
}

/** The key of a guarantee: a BLAKE3 hash of its theorems' names and statement keys, in name order; null when one has no key. */
export function guaranteeKey(names, keyOf) {
  const pairs = [...names].sort().map((n) => [n, keyOf(n) ?? null]);
  if (!pairs.length || pairs.some(([, key]) => !LABEL.test(key ?? ''))) return null;
  return asKey(kappa(enc.encode(JSON.stringify(['prism-code/guarantee-key/1', pairs]))));
}

/**
 * The model's `Row` for one register row. `kept` is the theorems a build kept (`{ qualified, status, key }`), or
 * null when no build judged the model as it is; `statements` is what `statementsOf` read from that build's snapshot.
 * Also `key`, the guarantee's key now, and `parameters`, what its theorems range over, for the report to print.
 */
export function rowFacts(row, kept, statements) {
  const names = Array.isArray(row.theorems) ? row.theorems : [];
  const byName = new Map((kept ?? []).map((t) => [t.qualified ?? t.name, t]));
  const proved = (n) => String(byName.get(n)?.status ?? '').startsWith('proved');
  const key = kept ? guaranteeKey(names, (n) => byName.get(n)?.key) : null;
  const accepted = asKey(row.accepted);
  const entry = statements?.entry ?? null;
  const reaches = names.length > 0 && entry !== null && names.every((n) => statements.theorems.get(n)?.reaches.has(entry));
  return {
    facts: {
      hasTheorem: names.length ? 1 : 0,
      kernelProved: kept && names.length && names.every(proved) ? 1 : 0,
      hasAccepted: accepted ? 1 : 0,
      keyNow: key ?? '',
      keyAccepted: accepted ?? '',
      reachesEntry: reaches ? 1 : 0,
    },
    key,
    parameters: names.map((n) => ({ theorem: n, parameters: statements?.theorems.get(n)?.parameters ?? null })),
  };
}
