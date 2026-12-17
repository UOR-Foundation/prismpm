// A model's proving work, as independent batches for any number of kernels.
//
// The model is lowered once and its declarations written once. From that point, any set of theorems is written as one
// file that continues the base library: the declarations, then those theorems' proofs. Files for different batches
// share nothing but the declarations, so kernels can judge them at the same time. Each theorem carries its Merkle key
// (lower.mjs), so a caller that has judged it before under that key need not write it at all.
//
//   const p = plan(snapshot, library, { hash });
//   p.theorems           -> [{ name, key, proof, declared, status, deps }]; status is set when it is not to be judged here
//   p.batches(names, n, cost) -> at most n groups of names, slowest first into the lightest group
//   p.file(names)        -> the text a kernel judges for those theorems (check_suffix over the base library)
import { emitter } from "./emit.mjs";
import { lower } from "./lower.mjs";

// LexLean's proof kinds the proof finder covers, by the name it knows them by.
export const COVERED = Object.freeze({ linear_arithmetic: "linear_arithmetic", decide: "decide", reflexivity: "rfl", simplify: "simplify" });

/** Whether a proof of this kind is found or built here: by the finder, or from the shape LexLean gives (`structured`). */
export const covers = (em, kind) => !!COVERED[kind] || em.STRUCTURED.has(kind);

/**
 * The proof of a lowered theorem `th` ({ name, proof, proofJson }): a proof LexLean gives by its shape (induction,
 * cases, apply, ...) is built from that shape, each part by its own kind; the others are found. A `simplify` the
 * finder cannot do is then built from its shape: its rewrites by the hypotheses and the theorems it names.
 * Returns `{ name, type, value, deps }`, `deps` the theorems the proof applies, which are written before it.
 */
export function proofOf(em, th) {
  if (!COVERED[th.proof]) return em.structured(th.name, th.proofJson);
  const mark = em.checkpoint();
  try {
    return em.theorem(script(th));
  } catch (e) {
    if (th.proof !== "simplify" || !th.proofJson) throw e;
    em.rollback(mark);
    try { return em.structured(th.name, th.proofJson); } catch { em.rollback(mark); throw e; }
  }
}

/**
 * Each theorem's status after its proof is sought: a proof found or built, or why not. A theorem whose proof applies
 * another that is not proved here is not proved either. `theorems` are `{ name, status }` with status null to seek.
 */
export function seek(em, theorems, byName) {
  const mark = em.checkpoint();
  for (const t of theorems) {
    if (t.status) continue;
    try { t.deps = proofOf(em, byName.get(t.name)).deps ?? []; } catch (e) { t.status = `not proved: no proof found (${e.message})`; }
    em.rollback(mark);
  }
  const at = new Map(theorems.map((t) => [t.name, t]));
  for (let changed = true; changed; ) {
    changed = false;
    for (const t of theorems) {
      const dep = t.status ? null : (t.deps ?? []).find((d) => !at.get(d) || at.get(d).status);
      if (dep) { t.status = `not proved: it applies ${dep}, which is not proved here`; changed = true; }
    }
  }
}

/** The names to write for `names`: each theorem after the theorems its proof applies. */
export function withDeps(names, depsOf) {
  const order = [], seen = new Set();
  const visit = (n) => { if (seen.has(n)) return; seen.add(n); for (const d of depsOf(n) ?? []) visit(d); order.push(n); };
  for (const n of names) visit(n);
  return order;
}

export function plan(snapshot, library, { hash = null } = {}) {
  const em = emitter(library);
  const lowered = lower(snapshot, em, { hash });
  const declarations = em.lines(), mark = em.checkpoint();
  const byName = new Map(lowered.theorems.map((th) => [th.name, th]));
  const theorems = lowered.theorems.map((th) => ({
    name: th.name, key: th.key, proof: th.proof, declared: [...th.axioms].sort(),
    status: covers(em, th.proof) ? null : `not proved: the proof kind ${th.proof} is not covered here yet`,
  }));
  // Each proof is found once, here, so a batch is never one that cannot be written.
  seek(em, theorems, byName);
  const depsOf = (n) => theorems.find((t) => t.name === n)?.deps;
  return {
    theorems, declarations: lowered.declared.length, recursive: lowered.recursive.length, bytes: declarations.length,
    // Slowest first into the lightest group: within 4/3 of the best split. `cost(key)` is a theorem's last judging time
    // in milliseconds; without one, a theorem counts a millisecond for each declaration it reaches.
    batches(names, n, cost = () => null) {
      const costOf = (name) => cost(byName.get(name).key) ?? byName.get(name).weight;
      const sorted = [...names].sort((a, b) => costOf(b) - costOf(a));
      const groups = Array.from({ length: Math.max(1, Math.min(n, sorted.length)) }, () => ({ names: [], load: 0 }));
      for (const name of sorted) { const g = groups.reduce((a, b) => (b.load < a.load ? b : a)); g.names.push(name); g.load += costOf(name); }
      return groups.filter((g) => g.names.length).map((g) => g.names);
    },
    file(names) {
      for (const n of withDeps(names, depsOf)) em.write(proofOf(em, byName.get(n)));
      const proofs = em.since(mark), text = declarations + (proofs.length ? proofs.join("\n") + "\n" : "");
      em.rollback(mark);
      return text;
    },
  };
}

const script = (th) => ({ name: th.name, ns: th.name.slice(0, th.name.lastIndexOf(".")), script: [{ kind: COVERED[th.proof] }], binders: [], raw: "", text: "" });
