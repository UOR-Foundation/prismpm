/**
 * Lean's kernel judging a model's theorems, with no disk, no process and no network of its own. model-prove.mjs is
 * its Node side (the pinned files, the kernel's image and the verdicts kept on this machine); a browser worker gives
 * it the same three files through the build's ports (toolchain.mjs) and runs the same functions, so a theorem is
 * judged the same way in both.
 *
 * Nothing here is trusted to be right: the kernel refuses a wrong term. A theorem is reported proved only when the
 * kernel accepted its proof in this run, or under the same Merkle key in a run whose verdict the caller kept, and
 * the axioms it rests on are among those it declares and Lean's three standard ones.
 */
import { kappa } from '../blake3.mjs';
import { emitter, loadLibrary } from '../vendor/kernel-path/emit.mjs';
import { lower } from '../vendor/kernel-path/lower.mjs';
import { covers, proofOf } from '../vendor/kernel-path/plan.mjs';
import { bindLines, inadmissible, numbering, proofsBundle, proofsKey, readBundle } from './proof-cache.mjs';
import { readTerm, termBytes, termKey, termsOf } from './proof-term.mjs';
import { judgeDeclarations } from '../vendor/kernel-path/declarations.mjs';
import { lexleanDeclare } from './lexlean-core.mjs';
import { admitBytes } from './toolchain.mjs';
import { searchOpposites } from './refute.mjs';

/** Lean's three standard axioms: no theorem may rest on any other. */
export const STANDARD_AXIOMS = Object.freeze(['Classical.choice', 'Quot.sound', 'propext']);

/** The kernel's files are not here and could not be had. `code` is `kernel.unavailable`: it says nothing about an app. */
export class ModelKernelMissing extends Error {
  constructor(message) {
    super(message);
    this.name = 'ModelKernelMissing';
    this.code = 'kernel.unavailable';
  }
}

const enc = new TextEncoder();

/** Add the time since `t0` to `step` of `times`, when the caller asked where the time goes. */
export const spent = (times, step, t0) => { if (times) times[step] = (times[step] ?? 0) + performance.now() - t0; };

/** Told in `times`, by name so that two passes of one build count a theorem once: proofs `kept`, `refused` and `searched` for. */
const counted = (times, how, names) => {
  if (!times) return;
  times.proofs ??= { kept: new Set(), refused: new Set(), searched: new Set() };
  for (const n of names) if (how !== 'kept' || !times.proofs.searched.has(n)) times.proofs[how].add(n);
};

/**
 * The longest the kernel is given over `n` theorems of `all` when some of their proofs were kept and no limit was asked
 * for: past it they are halved, and one alone is searched for again. A half has its share, and never under ten seconds
 * for each theorem: passing it costs a search and says nothing of the theorem.
 */
export const keptLimit = (n, all) => Math.max(10_000 * n, Math.round((300_000 * n) / all));

/**
 * Which of the proofs `kept` in `group` the kernel's answer `r` is against: the one it names, by its own name or a
 * part's, or those that rest on axioms their theorem does not declare. A kernel that ran out of its memory or its stack
 * is against none until one stands alone; a refusal that names nothing is against them all.
 */
export function refusedKept(r, group, kept, declared) {
  if (r.exit === 0) return kept.filter((n) => !verdictOf({ axioms: r.axioms[n] ?? null, declared: declared(n) }).startsWith('proved'));
  if (trapped(r)) return group.length === 1 ? kept : [];
  const refused = /declaration '([^']+)'/.exec(r.output)?.[1];
  return refused ? kept.filter((n) => refused === n || refused.startsWith(`${n}.`)) : kept;
}

/**
 * Open Lean's kernel with the base library resident. `factory` is the default export of the kernel's loader
 * (`lean-kernel.mjs`), `wasm` the kernel's bytes and `baseText` the library export, each already admitted by its
 * κ-label. `image`, when given, is the whole memory of a kernel that had loaded this library: the kernel resumes
 * from it instead of reading the library, and when that fails for any reason a fresh kernel reads the library, so
 * an image only saves time. `keepImage` is given the image of a kernel that read the library.
 *
 * With `resettable`, the kernel's memory as it is once the library is resident is held, and `reset()` lays it back:
 * the kernel is then as it was before anything was judged, so what one batch declared cannot stand in for the next.
 * It costs one copy of the kernel's memory. `memory()` is a copy of the kernel's memory as it is now, for a caller
 * that keeps images in a format of its own (kernel-image.mjs). `labels`, `{ kernel, library }`, are the κ-labels the
 * caller admitted the kernel's module and its library by; they are handed back, so a record of what this kernel
 * judged can name it (`kernelRecord`).
 * Resolves `{ library, baseText, check, memory, reset, resettable, resumed, labels?, setAside? }`.
 */
export async function openKernel({ factory, wasm, baseText, image = null, keepImage = null, resettable = false, labels = null }) {
  const said = [];
  // A kernel, and its memory, taken from the instance: a view of memory made after it grows always reaches its end,
  // where a view kept from before the growth does not.
  const start = async () => {
    let memory = null;
    const made = await factory({
      instantiateWasm: (imports, done) => {
        WebAssembly.instantiate(wasm, imports).then((r) => { memory = Object.values(r.instance.exports).find((x) => x instanceof WebAssembly.Memory) ?? null; done(r.instance, r.module); });
        return {};
      },
      print: (line) => said.push(line),
      printErr: (line) => said.push(line),
    });
    if (made.ccall('checker_ready', 'number', [], []) !== 0) throw new Error('the kernel did not start');
    return { made, heap: () => (memory ? new Uint8Array(memory.buffer) : made.HEAPU8) };
  };
  let { made: module, heap } = await start();
  const run = (entry, text) => {
    said.length = 0;
    module.FS.writeFile('/in.ndjson', text);
    let exit;
    try { exit = module.ccall(entry, 'number', ['string'], ['/in.ndjson']); } catch (error) { exit = 3; said.push(`trap: ${error?.message ?? error}`); }
    module.FS.unlink('/in.ndjson');
    const axioms = {}, rest = [];
    for (const line of said) {
      const a = /^axioms (\S+): ?(.*)$/.exec(line);
      if (a) axioms[a[1]] = a[2] ? a[2].split(', ').sort() : [];
      else rest.push(line);
    }
    return { exit, axioms: exit === 0 ? axioms : {}, output: rest.join('\n').slice(-600) };
  };
  let resumed = false, setAside = null;
  if (image) {
    try {
      // The image can be larger than a fresh kernel's memory (80.5 MB against 64 MB on CI). malloc of only the
      // difference can be met from free space inside the current memory, which then never grows; asking for the
      // image's whole size makes the runtime grow memory past it.
      if (image.length > heap().length && !module._malloc(image.length)) throw new Error('the kernel could not grow to its image');
      const now = heap();
      if (now.length < image.length) throw new Error(`the kernel grew to ${now.length} bytes, not its image's ${image.length}`);
      now.set(image);
      if (now.length > image.length) now.fill(0, image.length);
      // The resumed kernel must answer as a kernel over its library: checking nothing is accepted, or it is not resumed.
      const probe = run('check_suffix', '');
      if (probe.exit !== 0) throw new Error(`the resumed kernel did not answer (${probe.output.slice(0, 120)})`);
      resumed = true;
    } catch (error) {
      // Why the image was set aside, said with the kernel, so a slow start is never a mystery.
      setAside = String(error?.message ?? error);
      ({ made: module, heap } = await start());
    }
  }
  if (!resumed) {
    const loaded = run('load_library', baseText);
    if (loaded.exit !== 0) throw new Error(`the kernel refused its base library: ${loaded.output}`);
    if (keepImage) await keepImage(heap().slice());
  }
  const loaded = resettable ? heap().slice() : null;
  const reset = () => {
    if (!loaded) throw new Error('this kernel was not opened resettable');
    // Memory only grows: what lies past the held copy was allocated since, and is cleared.
    const now = heap();
    now.set(loaded);
    if (now.length > loaded.length) now.fill(0, loaded.length);
  };
  // A check the kernel refuses can leave it unfit to judge the next (#964): a resettable kernel is laid back after one.
  const check = (text) => { const r = run('check_suffix', text); if (r.exit !== 0 && loaded) reset(); return r; };
  let library = null;
  return { get library() { return (library ??= loadLibrary(baseText)); }, baseText, check, memory: () => heap().slice(), reset, resettable, resumed, ...(labels ? { labels } : {}), ...(setAside ? { setAside } : {}) };
}

/** Refuse names outside the policy independently of the proof and any cached verdict. */
function listedAxiomsProblem(declared) {
  const listed = declared.filter((a) => !STANDARD_AXIOMS.includes(a));
  return listed.length ? `not proved: it lists ${listed.join(', ')}, outside Lean's standard axioms` : null;
}

/** A theorem's verdict from listed and observed axioms, one for one with model/listed-axioms. */
export function verdictOf(th) {
  const got = th.axioms;
  return listedAxiomsProblem(th.declared) ?? (got === null ? 'not proved: the kernel reported nothing for it'
    : got.some((a) => !STANDARD_AXIOMS.includes(a)) ? `not proved: it rests on ${got.filter((a) => !STANDARD_AXIOMS.includes(a)).join(', ')}, outside Lean's standard axioms`
    : got.some((a) => !th.declared.includes(a)) ? `not proved: it rests on ${got.filter((a) => !th.declared.includes(a)).join(', ')}, which it does not declare`
    : got.length < th.declared.length ? 'proved, on fewer axioms than declared' : 'proved');
}

/** A kernel answer that is no verdict on any theorem: the kernel trapped, its stack or its memory exhausted. */
const trapped = (r) => r.exit === 3 || /^trap: |INTERNAL PANIC/m.test(r.output);

/**
 * Prove every theorem of a model from its semantic snapshot, on an open kernel `k`. `known` is the verdicts the
 * caller kept, by Merkle key; a theorem found there is not judged again, and `keep`, when given, is handed the map
 * after new verdicts were added. `proofs`, `{ get(key), put?(key, bytes) }`, is where the model's proofs are kept
 * by their key (proof-cache.mjs): a bundle it gives is judged by the kernel now, each theorem held to its statement,
 * in place of finding the proofs. A bundle the kernel does not accept whole, or under which a theorem would not be
 * proved, is set aside (`setAside` says why) and the proofs are found as ever. When a proof was found for every
 * theorem and the kernel accepted them all, they are handed to `put`. Resolves
 * `{ ok, theorems: [{ name, key, proof, declared, axioms, status, remembered, given, ms }], declarations, judged, remembered, given, resumed, ms, setAside?, refusal? }`.
 *
 * A proof found here may rest on fewer axioms than the Lean text LexLean writes; that is proved, and said. When the
 * kernel refuses one theorem's proof, that theorem is set aside as not proved and the rest are judged again, so one
 * false theorem never hides the others. `times`, when given, is told how long finding (`find`) and judging (`judge`) took.
 * `proofs.term(key)` and `proofs.keepTerm(key, bytes)`, when it has them, keep one theorem's proof under its own key
 * (proof-term.mjs): after an edit only the theorems it reaches are searched for, and every proof is judged again.
 * `broken(names)` is asked, before any proof is searched for, which of `names` the kernel has just refuted (refute.mjs).
 */
export async function proveSnapshot(snapshot, k, { known = new Map(), keep = null, proofs = null, theoremMs = null, evaluate = false, log = () => {}, times = null, broken = null, stopAtBroken = false } = {}) {
  const started = performance.now();
  const elapsed = () => Math.round(performance.now() - started);
  let p;
  try {
    p = planOf(snapshot, k.library, evaluate);
  } catch (error) {
    return { ok: false, theorems: [], declarations: 0, judged: 0, remembered: 0, given: 0, ms: elapsed(), refusal: error.message.replace(/^lower: /, '') };
  }
  const theorems = p.theorems.map((th) => {
    const status = listedAxiomsProblem(th.declared) ?? th.status;
    const v = status ? null : known.get(th.key);
    return { name: th.name, key: th.key, proof: th.proof, declared: th.declared, axioms: v?.axioms ?? null, status, remembered: !!v, given: false, ms: v?.ms ?? null };
  });
  const named = (n) => theorems.find((t) => t.name === n);
  let todo = theorems.filter((t) => !t.status && !t.remembered).map((t) => t.name);
  const judged = todo.length;
  const counts = () => ({ declarations: p.declarations, judged, remembered: theorems.filter((t) => t.remembered).length, given: theorems.filter((t) => t.given).length });
  // Proofs found before, here or elsewhere, by the model's key: judged by the kernel now, never taken on their word.
  const key = proofs && k.labels ? proofsKey({ semanticId: snapshot?.semantic_id, kernel: k.labels.kernel, library: k.labels.library, lowering: LOWERING_LABEL }) : null;
  let setAside = null;
  if (key && todo.length) {
    let bytes = null;
    try { bytes = await proofs.get(key); } catch { /* a store that cannot be read gives nothing */ }
    const t0 = performance.now();
    const checked = await checkGiven(p, k, todo, bytes, key);
    if (bytes) spent(times, 'judge', t0);
    // Under the bundle's proofs every theorem must be proved within its declared axioms, or the proofs are found here.
    const short = checked.ok ? todo.filter((n) => !verdictOf({ axioms: checked.axioms[n] ?? null, declared: named(n).declared }).startsWith('proved')) : [];
    if (checked.ok && short.length === 0) {
      for (const n of todo) Object.assign(named(n), { axioms: checked.axioms[n], ms: checked.ms, given: true });
      for (const n of todo) known.set(named(n).key, { axioms: checked.axioms[n], ms: checked.ms });
      counted(times, 'kept', todo);
      todo = [];
    } else setAside = checked.ok ? `under the proofs kept for this model, ${short.length} theorems would rest on axioms they do not declare` : checked.reason;
  }
  // An input that breaks a theorem is found sooner than the search for its proof gives up. Only what the kernel confirmed
  // is taken from `broken`; with `stopAtBroken` the others are then left without a verdict, and said to be.
  if (broken && todo.length) {
    const t0 = performance.now(), found = await broken(todo);
    spent(times, 'break', t0);
    for (const [n, search] of found) Object.assign(named(n), { status: 'not proved: an input breaks it', search });
    todo = todo.filter((n) => !found.has(n));
    if (stopAtBroken && found.size) {
      for (const n of todo) Object.assign(named(n), { status: "not proved: Lean's kernel reported nothing for it", skipped: true });
      todo = [];
    }
  }
  // Each theorem whose own key has a proof kept is written with it, not searched for. The kernel judges it all the same.
  const keyOf = (n) => (k.labels ? termKey({ name: n, theorem: named(n).key, kernel: k.labels.kernel, library: k.labels.library, lowering: LOWERING_LABEL }) : null);
  if (typeof proofs?.term === 'function') {
    const t0 = performance.now();
    for (const n of todo) {
      let bytes = null;
      try { bytes = keyOf(n) && proofs.term(keyOf(n)); } catch { /* one that cannot be read is searched for */ }
      if (bytes) p.give(n, keyOf(n), bytes);
    }
    spent(times, 'find', t0);
  }
  // --theorem-ms: each theorem's proof is found on its own, named before its search starts so a stall names itself,
  // and timed; one whose search passed the bound is not proved, and the kernel's wait is bounded the same way below.
  if (theoremMs) {
    // One written by an earlier pass of this build stands, and is asked for with the others: left out, it would be found again.
    const sought = todo.filter(p.written);
    for (const n of todo.filter((x) => !sought.includes(x))) {
      log(`finding the proof of ${n}`);
      const t0 = performance.now();
      // Asked for with those before it, so what is found stands and is not searched for twice.
      const { missed, cut } = p.file([...sought, n], { withinMs: theoremMs });
      spent(times, 'find', t0);
      const t = named(n);
      t.searchMs = Math.round(performance.now() - t0);
      if (cut || t.searchMs > theoremMs) t.status = `not proved: the proof search passed ${theoremMs} ms (${t.searchMs} ms)`;
      else if (missed.has(n)) t.status = missed.get(n);
      else sought.push(n);
    }
    todo = todo.filter((n) => !named(n).status);
  }
  const asked = todo.length;
  // The theorems are judged together; a refusal that names its theorem sets that one aside and the rest are judged
  // again. A refusal that names none (the kernel trapped: its stack or its memory ran out) is no verdict on the
  // others, so they are halved and each half judged on its own, until the theorem that trapped stands alone.
  const groups = [todo];
  while (groups.length) {
    let group = groups.shift();
    while (group.length) {
      const searching = performance.now();
      const file = p.file(group, { withinMs: theoremMs && theoremMs * group.length, refused: new Set(theorems.filter((t) => t.status).map((t) => t.name)) });
      spent(times, 'find', searching);
      for (const [n, why] of file.missed) if (named(n)) named(n).status = why;
      group = group.filter((n) => !file.missed.has(n));
      if (!group.length) break;
      const limit = theoremMs ? theoremMs * group.length : group.some(p.given) ? keptLimit(group.length, asked) : undefined;
      const t0 = performance.now(), r = k.check(file.text, limit), ms = Math.round((performance.now() - t0) / group.length);
      spent(times, 'judge', t0);
      if (r.timedOut || r.ended) await k.restart();
      if (r.timedOut && !theoremMs) log(`Lean's kernel passed ${Math.round(limit / 1000)} s ${group.length === 1 ? `on the proof kept for ${group[0]}: a proof is searched for again` : `on ${group.length} theorems, proofs kept among them: they are judged in halves`}.`);
      // A proof kept that the kernel does not accept says nothing of its theorem: it alone is let go, and searched for.
      const refusedNow = refusedKept(r, group, group.filter(p.given), (n) => named(n).declared);
      if (refusedNow.length) {
        counted(times, 'refused', refusedNow);
        p.letGo(refusedNow, group);
        continue;
      }
      if (r.exit === 0) {
        for (const n of group) { const t = named(n); t.axioms = r.axioms[n] ?? null; t.ms = ms; if (p.given(n)) t.given = true; if (t.axioms) known.set(t.key, { axioms: t.axioms, ms }); }
        counted(times, 'searched', group.filter((n) => !p.given(n) && !p.found(n)));
        counted(times, 'kept', group.filter(p.given));
        if (typeof proofs?.keepTerm === 'function') {
          const fresh = group.filter((n) => !p.given(n) && keyOf(n) && verdictOf(named(n)).startsWith('proved'));
          try { for (const [n, theorems] of p.terms(fresh)) proofs.keepTerm(keyOf(n), termBytes(keyOf(n), theorems)); } catch { /* not kept: searched for again */ }
        }
        // A proof of every theorem the prover covers was found in this run and accepted: the model's whole bundle, kept by its key.
        const whole = group.length === asked && theorems.every((t) => t.status || group.includes(t.name));
        if (key && whole && typeof proofs.put === 'function') {
          try {
            await proofs.put(key, proofsBundle({ key, semanticId: snapshot.semantic_id, kernel: k.labels.kernel, library: k.labels.library, lowering: LOWERING_LABEL, theorems: group, lines: file.proofs }));
          } catch { /* not kept: the next run finds them again */ }
        }
        break;
      }
      const last = r.output.split('\n').slice(-1)[0].slice(0, 200);
      const refused = /declaration '([^']+)'/.exec(r.output)?.[1];
      const culprit = theorems.find((t) => t.name === refused && group.includes(t.name));
      if (culprit) {
        culprit.status = `not proved: Lean's kernel refused the proof found (${last})`;
        group = group.filter((n) => n !== culprit.name);
        continue;
      }
      if (!trapped(r)) return { ok: false, theorems, ...counts(), ms: elapsed(), refusal: `Lean's kernel refused the lowered model: ${r.output}` };
      if (group.length === 1) { named(group[0]).status = `not proved: Lean's kernel stopped judging the proof found (${last})`; break; }
      p.hold(group);
      const half = Math.ceil(group.length / 2);
      groups.unshift(group.slice(0, half), group.slice(half));
      break;
    }
  }
  if (judged && keep) await keep(known);
  for (const th of theorems) if (!th.status) th.status = verdictOf(th);
  const ok = theorems.length > 0 && theorems.every((t) => t.status.startsWith('proved'));
  return { ok, theorems, ...counts(), resumed: !!k.resumed, ms: elapsed(), ...(setAside ? { setAside } : {}) };
}

/**
 * The plan of the model last put to the kernel, by the κ of its snapshot. One build asks for it more than once: to
 * check the theorems, then for the record its holo carries. A proof found for the first is given again for the next,
 * and the kernel judges it again each time. Only what was found is held here, never a verdict.
 */
let planned = null;
function planOf(snapshot, library, evaluate) {
  const hash = (s) => kappa(enc.encode(s));
  if (evaluate) return planOnce(snapshot, library, { hash, evaluate });
  const of = hash(JSON.stringify(snapshot));
  if (planned?.of !== of || planned.library !== library) planned = { of, library, plan: planOnce(snapshot, library, { hash }) };
  return planned.plan;
}
/** Let go of the plan held, and the proofs found in it. */
export const forgetPlan = () => { planned = null; };

/**
 * The proofs written so far by the emitter `em`, each found by `find(name)` once. Asked for the proofs of `names`,
 * those already written stand and only the others are found. When one written before is not asked for, as after the
 * kernel refused it, the emitter goes back to where it stood before that proof, and what came after it is found again:
 * what is written is then always what finding `names` one after another writes. When writing one fails, `letGo(name)`
 * says whether a proof kept for it was let go: it is then found. `has(name)` of what is returned says whether one is written.
 */
export function foundOnce(em, find, letGo = () => false) {
  const mark = em.checkpoint();
  let written = [];
  const ask = (names) => {
    const asked = new Set(names);
    const first = written.findIndex((w) => !asked.has(w.name));
    if (first >= 0) {
      em.rollback(written[first].before);
      written = written.slice(0, first);
    }
    const have = new Set(written.map((w) => w.name)), missed = new Map();
    for (const name of names) {
      if (have.has(name)) continue;
      const before = em.checkpoint();
      for (let again = true; again;) {
        again = false;
        try {
          em.write(find(name));
          written.push({ name, before });
        } catch (e) {
          em.rollback(before);
          again = letGo(name);
          if (!again) missed.set(name, `not proved: no proof found (${e.message})`);
        }
      }
    }
    const lines = em.since(mark);
    return { proofs: lines.length ? `${lines.join('\n')}\n` : '', missed };
  };
  ask.has = (name) => written.some((w) => w.name === name);
  return ask;
}

/**
 * `library` for a proof search that can be stopped: the search looks a declaration up at every step, and each look past
 * the time `allow(ms)` gave throws. The search runs to its end without a pause, so nothing outside it could stop it.
 */
export function stoppableLibrary(library, clock = () => performance.now()) {
  let until = Infinity, looks = 0, past = false, given = null;
  const get = (name) => {
    // Once past it every look throws, so a search that tries another way after a failure stops too.
    if (past || (until !== Infinity && (looks += 1) % 64 === 0 && (past = clock() > until))) throw new Error(`the proof search passed ${given} ms`);
    return library.decls.get(name);
  };
  return { library: { ...library, decls: { get, has: (name) => library.decls.has(name) } }, allow: (ms) => { past = false; given = ms; until = ms ? clock() + ms : Infinity; }, passed: () => past };
}

/**
 * A model lowered once, its declarations written once, and the proof of each theorem found only when it is asked
 * for, and then once: the planner of vendor/kernel-path/plan.mjs, whose `plan` finds every proof as it plans and
 * again as it writes them. Proofs a store gives are then never found at all.
 *   p.theorems      -> [{ name, key, proof, declared, status }]; status is set for a proof kind not covered
 *   p.declarations  -> how many declarations the lowering wrote; p.text, their lines
 *   p.file(names)   -> { text, proofs, missed }: the declarations and the proofs of `names` (`proofs`, those lines
 *                      alone), and each name no proof was found for, with why
 * With `evaluate`, each statement, a closed one, is proved by the kernel evaluating it whole, not by a proof found here.
 */
export function planOnce(snapshot, library, { hash = null, evaluate = false } = {}) {
  const { library: stoppable, allow, passed } = stoppableLibrary(library);
  const em = emitter(stoppable);
  const lowered = lower(snapshot, em, { hash });
  const text = em.lines();
  const byName = new Map(lowered.theorems.map((th) => [th.name, th]));
  const theorems = lowered.theorems.map((th) => ({
    name: th.name, key: th.key, proof: th.proof, declared: [...th.axioms].sort(),
    status: covers(em, th.proof) ? null : `not proved: the proof kind ${th.proof} is not covered here yet`,
  }));
  // Proofs kept (proof-term.mjs), by name: the theorems of one, its parts first, as finding it writes them.
  // `held` are those found in this plan, held while the emitter goes back over them.
  const given = new Map(), held = new Map(), saved = new Set();
  const rewritten = (theorems) => {
    for (const t of theorems.slice(0, -1)) { em.write(t); em.lib.decls.set(t.name, { levelParams: [], type: t.type }); }
    return theorems.at(-1);
  };
  const depsOf = new Map();
  const find = (n) => {
    if (given.has(n) || held.has(n)) return rewritten(given.get(n) ?? held.get(n));
    if (evaluate) return em.structured(n, { kind: 'decide' });
    const proof = proofOf(em, byName.get(n));
    depsOf.set(n, proof.deps ?? []);
    return proof;
  };
  const proofsOf = foundOnce(em, find, (n) => given.delete(n) || held.delete(n));
  let proofsNow = '';
  const statusOf = (n) => theorems.find((t) => t.name === n)?.status;
  return {
    theorems, declarations: lowered.declared.length, text,
    /** `refused`: theorems already not proved; a proof that applies one of them is not written. */
    file(names, { withinMs = null, refused = new Set() } = {}) {
      allow(withinMs);
      const missed = new Map();
      const learn = (n) => {
        if (depsOf.has(n) || given.has(n) || held.has(n) || !byName.has(n)) return;
        const before = em.checkpoint();
        try { depsOf.set(n, find(n).deps ?? []); } catch (e) { depsOf.set(n, []); missed.set(n, `not proved: no proof found (${e.message})`); }
        em.rollback(before);
      };
      const order = [], seen = new Set();
      const visit = (n) => {
        if (seen.has(n) || !byName.has(n)) return;
        seen.add(n);
        learn(n);
        for (const d of depsOf.get(n) ?? []) visit(d);
        if (missed.has(n)) return;
        const dep = (depsOf.get(n) ?? []).find((d) => refused.has(d) || missed.has(d) || statusOf(d));
        if (dep) { missed.set(n, `not proved: it applies ${dep}, which is not proved here`); return; }
        order.push(n);
      };
      for (const n of names) visit(n);
      const found = proofsOf(order), cut = passed();
      allow(null);
      proofsNow = found.proofs;
      for (const [n, why] of found.missed) missed.set(n, why);
      return { text: text + found.proofs, proofs: found.proofs, missed, cut };
    },
    // A proof kept for `name`, taken when it is of its statement as it is now; one already found or given here stands.
    give(name, key, bytes) {
      if (given.has(name) || saved.has(name)) return;
      const theorems = readTerm(bytes, { key, name, statement: em.lib.decls.get(`LexStmt.${name}`)?.value });
      if (theorems) given.set(name, theorems);
    },
    given: (name) => given.has(name),
    written: (name) => proofsOf.has(name),
    found: (name) => saved.has(name),
    // `names` let go of the proofs kept for them: what was written from the first of them on is written again.
    letGo(names, group) {
      this.hold(group);
      for (const n of names) given.delete(n);
      proofsOf(group.filter((n) => !names.includes(n)));
    },
    hold(group) {
      try { for (const [n, theorems] of termsOf(library, text + proofsNow, group.filter((x) => !given.has(x) && !held.has(x)))) held.set(n, theorems); } catch { /* found again */ }
    },
    // The proofs just written of `names`, to be kept, each once.
    terms(names) {
      const fresh = names.filter((n) => !saved.has(n));
      for (const n of fresh) saved.add(n);
      return fresh.length ? termsOf(library, text + proofsNow, fresh) : new Map();
    },
  };
}

/**
 * The proofs of `todo` in a bundle (proof-cache.mjs), judged by the kernel `k` over the declarations of `p`, each
 * held to its statement by a bind. Resolves `{ ok, axioms, ms }`, or `{ ok: false, reason }` for no bundle (reason
 * null), or one that is not this model's, leaves a theorem out, has a line a proof may not have, or that the kernel
 * does not accept whole.
 */
async function checkGiven(p, k, todo, bytes, key) {
  if (!bytes) return { ok: false, reason: null };
  const bundle = readBundle(bytes, key);
  if (!bundle) return { ok: false, reason: 'the proofs kept for this model are not a bundle of its key' };
  const missing = todo.filter((n) => !bundle.theorems.includes(n));
  if (missing.length) return { ok: false, reason: `the proofs kept for this model leave out ${missing.length} theorems` };
  const lines = !bundle.lines || bundle.lines.endsWith('\n') ? bundle.lines : `${bundle.lines}\n`;
  const wrong = inadmissible(lines, numbering(k.library, p.text).top);
  if (wrong) return { ok: false, reason: `the proofs kept for this model are refused: ${wrong}` };
  let binds;
  try {
    binds = bindLines(todo, numbering(k.library, p.text, lines));
  } catch {
    return { ok: false, reason: 'the proofs kept for this model do not read' };
  }
  const t0 = performance.now();
  const r = k.check(p.text + lines + binds);
  const ms = Math.round((performance.now() - t0) / todo.length);
  if (r.exit !== 0) return { ok: false, reason: `Lean's kernel refused the proofs kept for this model (${r.output.split('\n').slice(-1)[0].slice(0, 200)})` };
  const unbound = todo.filter((n) => !r.axioms[n] || !r.axioms[`LexBind.${n}`]);
  if (unbound.length) return { ok: false, reason: `the kernel reported nothing for ${unbound.length} of the proofs kept for this model` };
  return { ok: true, axioms: r.axioms, ms };
}

/**
 * Prove every theorem of a model from the kernel declarations LexLean wrote for it (`lexlean declare`, LexLean
 * CL-29), on an open kernel `k`: a proof LexLean produced is judged as it is, and a proof is found here for each
 * other theorem. A produced proof the kernel refuses is set aside and its theorem found like any other.
 * Resolves the same shape as `proveSnapshot`, each theorem also carrying `produced` and, when set aside, `setAside`.
 */
export async function proveDeclared(document, k) {
  const started = performance.now();
  const elapsed = () => Math.round(performance.now() - started);
  const empty = (refusal) => ({ ok: false, theorems: [], declarations: 0, judged: 0, remembered: 0, ms: elapsed(), refusal });
  if (document?.spec !== 'lexlean/kernel-declarations/2' || !document.library) return empty("LexLean wrote no declarations over this kernel's library");
  // The planner reads the kernel's answer as lines; the axioms of an accepted run come with it.
  const lines = (text) => text.split(/\r?\n/);
  const check = (text) => { const r = k.check(text); return { exit: r.exit, out: lines(r.output), axioms: r.axioms }; };
  let j;
  try {
    j = judgeDeclarations({ spec: document.spec, library: document.library, theorems: document.theorems, refused: document.refused ?? [] }, document.suffix, k.baseText, check);
  } catch (error) {
    return empty(error.message);
  }
  if (j.declarations.exit !== 0) return empty(`Lean's kernel refused LexLean's declarations: ${j.declarations.out.slice(-2).join(' ')}`);
  const p = j.plan;
  const theorems = p.theorems.map((th) => ({
    name: th.name, proof: th.proof, declared: th.declared, produced: th.produced ?? null,
    axioms: th.produced ? (j.declarations.axioms?.[th.produced] ?? null) : null,
    status: listedAxiomsProblem(th.declared) ?? th.status, remembered: false, ms: null, ...(j.setAside.has(th.name) ? { setAside: j.setAside.get(th.name) } : {}),
  }));
  let todo = theorems.filter((t) => !t.status && !t.produced).map((t) => t.name);
  const judged = todo.length;
  while (todo.length) {
    const t0 = performance.now(), r = k.check(p.file(todo)), ms = Math.round((performance.now() - t0) / todo.length);
    if (r.exit === 0) {
      for (const n of todo) { const t = theorems.find((x) => x.name === n); t.axioms = r.axioms[n] ?? null; t.ms = ms; }
      break;
    }
    const named = /declaration '([^']+)'/.exec(r.output)?.[1];
    const culprit = theorems.find((t) => t.name === named && todo.includes(t.name));
    if (!culprit) return { ...empty(`Lean's kernel refused the proofs found: ${lines(r.output).slice(-1)[0]}`), theorems };
    culprit.status = `not proved: Lean's kernel refused the proof found (${lines(r.output).slice(-1)[0].slice(0, 200)})`;
    todo = todo.filter((n) => n !== culprit.name);
  }
  for (const th of theorems) if (!th.status) th.status = verdictOf(th);
  const ok = theorems.length > 0 && theorems.every((t) => t.status.startsWith('proved'));
  return { ok, theorems, declarations: lines(document.suffix).filter(Boolean).length, judged, remembered: 0, produced: theorems.filter((t) => t.produced).length, setAside: j.setAside.size, resumed: !!k.resumed, ms: elapsed() };
}

/**
 * The κ-label of the code that lowers a snapshot to kernel declarations and finds the proofs: the bytes of
 * vendor/kernel-path's emit.mjs, lower.mjs and plan.mjs, in that order. Written here, since a page cannot read its
 * own modules' bytes; a test holds it to those files, so a change to them changes it.
 */
export const LOWERING_LABEL = 'blake3:bfa15840f5ebb84de3f92f8967eb6b1bff3ebbd96bd7384a6e74f6e802fe59d8';

/** A theorem's verdict as the kernel-proof predicate names it (`https://uor.foundation/prism/kernel-proof/v1`). */
const recordedStatus = (status) => (status.startsWith('proved') ? 'proved' : /is not covered here yet|no proof found/.test(status) ? 'unsupported' : 'refused');

/**
 * Lean's kernel's verdict on every theorem a semantic snapshot states, judged now on the open kernel `k` and from
 * nothing kept: the predicate of a kernel-proof statement, and what a re-proof compares it with. Resolves
 * `{ semantic_id, kernel, library, lowering, theorems: [{ name, status, axioms }], refusal }`, the theorems sorted
 * by name. `status` is `proved` (the kernel accepted a proof within the theorem's declared axioms), `refused` (it
 * accepted none, or one that rests on other axioms) or `unsupported` (this prover finds no proof of that kind, so
 * nothing was judged). `refusal` is why the model could not be put to the kernel at all, or null; the theorems
 * are then none. `kernel` and `library` are the labels the kernel was opened with, or null.
 *
 * `proofs` is as `proveSnapshot` takes it: proofs kept by the model's key are judged in place of finding them. A
 * bundle holds only proofs this prover finds, so the verdict is the same either way; only the time differs. `why`, a
 * Map, is told the reason of each theorem not proved, which the record itself does not hold.
 */
export async function kernelRecord(snapshot, k, { proofs = null, times = null, theoremMs = null, log = () => {}, why = null } = {}) {
  if (k.resettable) k.reset();
  const result = await proveSnapshot(snapshot, k, { proofs, times, theoremMs, log });
  for (const t of result.theorems) if (why && !t.status.startsWith('proved')) why.set(t.name, t.status.replace(/^not proved: /, ''));
  const theorems = result.theorems
    .map((t) => {
      const status = recordedStatus(t.status);
      return { name: t.name, status, axioms: status === 'proved' ? [...new Set(t.axioms ?? [])].sort() : [] };
    })
    .sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
  return { semantic_id: snapshot.semantic_id ?? null, kernel: k.labels?.kernel ?? null, library: k.labels?.library ?? null, lowering: LOWERING_LABEL, theorems, refusal: result.refusal ?? null };
}

const short = (name) => name.slice(name.lastIndexOf('.') + 1);

/**
 * One theorem as the build reports it: `{ theorem, name, proof, status, detail, axioms, remembered, ms }`. `status`
 * is one of three answers. `proved`: the kernel accepted a proof within the declared axioms. `not proved`: the
 * kernel accepted a proof, and it rests on axioms the theorem does not declare or Lean does not hold standard, or the
 * theorem lists a nonstandard axiom (a policy refusal, not evidence of kernel acceptance).
 * `not settled`: no proof was accepted, which says nothing about whether the statement is true. `detail` is the
 * full sentence, and `search`, when set, what the search for a breaking input found (refute.mjs): the words an author
 * reads, refuted among them, are told from both by verdict.mjs.
 */
export function reported(th) {
  const status = th.status.startsWith('proved') ? 'proved' : / rests on |: it lists /.test(th.status) ? 'not proved' : 'not settled';
  return { theorem: short(th.name), name: th.name, proof: th.proof, status, detail: th.status, axioms: th.axioms ?? null, remembered: th.remembered === true, ms: th.ms ?? null, ...(th.search ? { search: th.search } : {}) };
}

/**
 * The prover the build asks (build-core.mjs, `prove`), over an open kernel. LexLean's own declarations are judged
 * when this LexLean writes them; otherwise the model is lowered here from its semantic snapshot. `known` and `keep`
 * are the verdicts kept and `proofs` where proofs are kept by their key, as `proveSnapshot` takes them. With
 * `record: false` no kernel-proof record is made: that is a second whole pass of the kernel, which only a caller that
 * writes a holo needs; with `proofs`, it judges the proofs the first pass kept instead of finding them again.
 * Resolves `{ ok, theorems, via, declarations, judged, remembered, resumed, ms, message, record? }`, each theorem as
 * `reported` gives it. A model the prover cannot put to the kernel is `ok: false` with every answer withheld: that
 * is a limit of the prover, and the message says so.
 */
export function kernelProver(k, { known = new Map(), keep = null, record = true, proofs = null } = {}) {
  return async ({ files, snapshot, lexlean }) => {
    let result = null;
    let via = 'the semantic snapshot';
    const declared = await lexleanDeclare(lexlean, files, k.baseText);
    if (declared.ok) {
      result = await proveDeclared(declared.document, k);
      via = "LexLean's own declarations";
    } else if (!declared.unsupported) {
      return { ok: false, theorems: [], via, message: 'LexLean refused the model, so it has no declarations.' };
    } else {
      result = await searchOpposites(snapshot, k, await proveSnapshot(snapshot, k, { known, keep, proofs }), proveSnapshot);
    }
    const theorems = result.theorems.map(reported);
    const common = { theorems, via, declarations: result.declarations, judged: result.judged, remembered: result.remembered, resumed: result.resumed === true, ms: result.ms };
    if (result.refusal) return { ok: false, ...common, message: `The model could not be put to Lean's kernel: ${result.refusal}. This is a limit of this prover, not a verdict on the app.` };
    const missed = theorems.filter((t) => t.status !== 'proved');
    if (missed.length) return { ok: false, ...common, message: `${missed.length} of ${theorems.length} theorems are not proved: ${missed.slice(0, 3).map((t) => `${t.theorem} (${t.detail.replace(/^not proved: /, '')})`).join('; ')}.` };
    // What the holo records is the verdict a re-proof reaches from the snapshot alone, so it is judged that way here.
    return { ok: true, ...common, ...(record ? { record: await kernelRecord(snapshot, k, { proofs }) } : {}), message: `Lean's kernel accepted a proof of every one of the model's ${theorems.length} theorems over ${result.declarations} declarations, from ${via}, each within its declared axioms.` };
  };
}

/** The kernel's loader as a module, from its admitted bytes, in a page or a worker: imported from a blob. */
export async function loaderFromBlob(glue) {
  const url = URL.createObjectURL(new Blob([glue], { type: 'text/javascript' }));
  try {
    return (await import(/* webpackIgnore: true */ url)).default;
  } finally {
    URL.revokeObjectURL(url);
  }
}

/**
 * Open the kernel from its three files, each admitted through the build's ports (toolchain.mjs) by its κ-label.
 * `pins` is `{ loader, kernel, library }`, each `{ kappa, url, encoding }`; `load` turns the loader's bytes into
 * its factory (`loaderFromBlob` in a page). `image` and `keepImage` are as `openKernel` takes them.
 * Throws `ModelKernelMissing` for a file that cannot be had or is not the pinned one.
 */
export async function openKernelFrom(pins, { store = null, fetch = null, load = loaderFromBlob, image = null, keepImage = null, resettable = false } = {}) {
  const refuse = (message) => new ModelKernelMissing(message);
  const [glue, wasm, base] = await Promise.all([
    admitBytes(pins.loader, { store, fetch, refuse, what: "the kernel's loader" }),
    admitBytes(pins.kernel, { store, fetch, refuse, what: "Lean's kernel" }),
    admitBytes(pins.library, { store, fetch, refuse, what: "the kernel's base library" }),
  ]);
  return openKernel({ factory: await load(glue), wasm, baseText: new TextDecoder().decode(base), image, keepImage, resettable, labels: { kernel: pins.kernel.kappa, library: pins.library.kappa } });
}
