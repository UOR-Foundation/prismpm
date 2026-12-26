/**
 * One theorem's proof, kept under its own key, so an edit searches again only for the proofs of the theorems it
 * reaches. The key is the theorem's (vendor/kernel-path/lower.mjs: its statement and proof and every definition it
 * reaches), with its name, the kernel, the library and the lowering.
 *
 * What is kept is the proof, never a verdict on it. It is written out again among the model's declarations as they
 * are now, under the statement the model gives now, and Lean's kernel judges it in this run like one just found.
 * One that does not read, states anything else, or is not accepted is let go, and its proof searched for as ever.
 *
 * No import of Node: prove-core.mjs runs in a page too.
 */
import { E, L } from '../vendor/kernel-path/emit.mjs';
import { derive } from './proof-cache.mjs';

const TERM_SCHEMA = 'prism/kernel-proof-term/1';
const LABEL = /^blake3:[0-9a-f]{64}$/;

/** The key a theorem's proof is kept under, or null when one of its parts is not known. */
export function termKey({ name, theorem, kernel, library, lowering }) {
  return [theorem, kernel, library, lowering].every((label) => LABEL.test(label ?? '')) ? derive(TERM_SCHEMA, [kernel, library, lowering, theorem, name]) : null;
}

const levelOut = (l) => (l.k === 'zero' ? 0 : l.k === 'succ' ? ['s', levelOut(l.l)] : l.k === 'param' ? ['p', l.name] : [l.k, levelOut(l.a), levelOut(l.b)]);
function levelIn(l) {
  if (l === 0) return L.zero;
  if (l[0] === 's') return L.succ(levelIn(l[1]));
  if (l[0] === 'p') return L.param(l[1]);
  if (l[0] === 'max' || l[0] === 'imax') return L[l[0]](levelIn(l[1]), levelIn(l[2]));
  throw new Error('not a level');
}

/** The proofs of `names` in `lines`, which continue `library`: a Map of name to its theorems, `[{ name, type, value }]`, the last its own. */
export function termsOf(library, lines, names) {
  const own = { in: new Map(), il: new Map(), ie: new Map() }, wanted = new Set(names), out = new Map(), thms = [];
  for (const line of lines.split('\n')) {
    if (!line) continue;
    const o = JSON.parse(line), kind = ['in', 'il', 'ie'].find((k) => k in o);
    if (kind) own[kind].set(o[kind], o);
    else if (o.thm) thms.push(o.thm);
  }
  const once = (kind, have, read) => { const made = new Map(); return (ix) => { if (!own[kind].has(ix)) return have[ix]; if (!made.has(ix)) made.set(ix, read(own[kind].get(ix))); return made.get(ix); }; };
  const name = once('in', library.names, (o) => { const p = o.str ?? o.num, pre = name(p.pre), tail = o.str ? p.str : String(p.i); return pre ? `${pre}.${tail}` : tail; });
  const level = once('il', library.levels, (o) => ('succ' in o ? L.succ(level(o.succ)) : 'param' in o ? L.param(name(o.param)) : 'max' in o ? L.max(...o.max.map(level)) : L.imax(...o.imax.map(level))));
  const expr = once('ie', library.exprs, (o) => ('bvar' in o ? E.bvar(o.bvar)
    : o.sort !== undefined ? E.sort(level(o.sort))
    : o.const ? E.const(name(o.const.name), o.const.us.map(level))
    : o.app ? E.app(expr(o.app.fn), expr(o.app.arg))
    : o.lam ? E.lam(name(o.lam.name), expr(o.lam.type), expr(o.lam.body), o.lam.binderInfo)
    : o.forallE ? E.pi(name(o.forallE.name), expr(o.forallE.type), expr(o.forallE.body), o.forallE.binderInfo)
    : 'natVal' in o ? E.nat(o.natVal)
    : 'strVal' in o ? E.str(o.strVal)
    : o.letE ? E.let(name(o.letE.name), expr(o.letE.type), expr(o.letE.value), expr(o.letE.body))
    : E.proj(name(o.proj.typeName), o.proj.idx, expr(o.proj.struct))));
  let parts = [];
  for (const t of thms) {
    const of = name(t.name);
    parts.push([of, t]);
    if (!wanted.has(of)) continue;
    // What stands before it may be another theorem, one not asked for.
    out.set(of, parts.filter(([n]) => n === of || n.startsWith(`${of}.`)).map(([n, x]) => ({ name: n, type: expr(x.type), value: expr(x.value) })));
    parts = [];
  }
  return out;
}

/** The bytes of a proof kept: its theorems in order, their terms each written once. */
export function termBytes(key, theorems) {
  const nodes = [], at = new Map();
  const go = (e) => {
    if (at.has(e)) return at.get(e);
    const row = e.k === 'bvar' ? ['bvar', e.i]
      : e.k === 'sort' ? ['sort', levelOut(e.l)]
      : e.k === 'const' ? ['const', e.name, e.us.map(levelOut)]
      : e.k === 'app' ? ['app', go(e.fn), go(e.arg)]
      : e.k === 'lam' || e.k === 'pi' ? [e.k, e.name, go(e.type), go(e.body), e.bi]
      : e.k === 'nat' ? ['nat', e.n]
      : e.k === 'str' ? ['str', e.s]
      : e.k === 'let' ? ['let', e.name, go(e.type), go(e.value), go(e.body)]
      : e.k === 'proj' ? ['proj', e.typeName, e.idx, go(e.struct)] : null;
    if (!row) throw new Error(`a term of kind ${e.k} is not kept`);
    nodes.push(row);
    at.set(e, nodes.length - 1);
    return nodes.length - 1;
  };
  const written = theorems.map((t) => [t.name, go(t.type), go(t.value)]);
  return new TextEncoder().encode(JSON.stringify({ schema: TERM_SCHEMA, key, theorems: written, nodes }));
}

/** A kept proof read back for `name`, whose statement is now `statement`; null when it is not one of `key`, or states anything else. */
export function readTerm(bytes, { key, name, statement }) {
  try {
    const kept = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
    if (kept.schema !== TERM_SCHEMA || kept.key !== key) return null;
    const made = [];
    const of = (ix) => { if (!made[ix]) throw new Error('a term names one that is not before it'); return made[ix]; };
    for (const [k, a, b, c, d] of kept.nodes) {
      made.push(k === 'bvar' ? E.bvar(a) : k === 'sort' ? E.sort(levelIn(a)) : k === 'const' ? E.const(a, b.map(levelIn)) : k === 'app' ? E.app(of(a), of(b))
        : k === 'lam' || k === 'pi' ? E[k](a, of(b), of(c), d) : k === 'nat' ? E.nat(a) : k === 'str' ? E.str(a) : k === 'let' ? E.let(a, of(b), of(c), of(d)) : k === 'proj' ? E.proj(a, b, of(c)) : null);
    }
    const theorems = kept.theorems.map(([n, type, value]) => ({ name: n, type: of(type), value: of(value) }));
    const last = theorems.at(-1);
    // Equal terms are one object (emit.mjs), so this is the statement itself, not one that looks like it.
    if (last.name !== name || last.type !== statement || theorems.slice(0, -1).some((t) => !t.name.startsWith(`${name}.`))) return null;
    return theorems;
  } catch {
    return null;
  }
}
