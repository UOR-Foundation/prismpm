/**
 * What an author needs to know of a theorem Lean's kernel was asked about: the answer and why, where the model states
 * it, and what to try. From the model's own text, the kernel's own status and the search for a breaking input, and
 * nothing else: it changes no verdict, it only says it. No Node module, so the command line and a page both use it
 * (build-core.mjs, model-cli.mjs).
 */
import { CAUSE, SEARCH, VERDICT, WHEN, cause, factsOf, searchResult, state, when } from './verdict.mjs';

const text = (content) => (typeof content === 'string' ? content : new TextDecoder().decode(content));

/**
 * Where the model states the theorem `name`: `{ file, line }` of its `name:` member, or nulls when no file states it.
 * `files` is a Map, pairs or an object of path to content, text or bytes; `name` may be qualified (`Module.name`).
 */
export function theoremPlace(files, name) {
  const pairs = files instanceof Map ? [...files] : Array.isArray(files) ? files : Object.entries(files ?? {});
  const bare = String(name).split(/[.:]/).pop();
  for (const [file, content] of pairs) {
    if (!String(file).endsWith('.lex.tex')) continue;
    const lines = text(content).split(/\r?\n/);
    const at = lines.findIndex((l, i) => /^\s*name:/.test(l) && l.replace(/^\s*name:\s*/, '').replace(/\s*,?\s*$/, '') === bare && /^\s*theorem\{/.test(lines[i - 1] ?? ''));
    if (at >= 0) return { file, line: at + 1 };
  }
  return { file: null, line: null };
}

/** What to try when the kernel finds no proof, by what it said: the forms it covers, never a weaker theorem. */
export function proofRemedy(status) {
  const keep = 'Repair the definition or the theorem in the model; never weaken the theorem to make it pass.';
  if (/unsupported: this form of goal/.test(status)) return `This is undecided: the kernel's search does not cover this statement's form, so the theorem may be true or false of the model. Compare it with what the model answers first (prism-code eval). If it is true, state it as a breaks definition equal to false, ((breaksName …) = false), and prove it by linear_arithmetic. ${keep}`;
  if (/no certificate found/.test(status)) return `No proof was found: either the theorem is false of the model, or the search cannot see it. List every definition the proof unfolds, and give the theorem Nat parameters (1 and 0 for a Bool), which the search covers. ${keep}`;
  return keep;
}

/** The first six of a list, and how many more there are: a list cut short says so. */
const some = (list) => (list.length > 6 ? `${list.slice(0, 6).join(', ')} and ${list.length - 6} more` : list.join(', '));
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
const WHY = {
  [CAUSE.NO_PROOF_FOUND]: "no proof was found that Lean's kernel accepts.",
  [CAUSE.FORM_NOT_COVERED]: 'the proof search does not cover this form of statement or proof.',
  [CAUSE.AXIOMS_NOT_DECLARED]: 'a proof was accepted, and it rests on axioms the theorem does not declare or Lean does not hold standard.',
  [CAUSE.LIMIT_REACHED]: 'the proof search passed its limit.',
};

/**
 * One theorem's answer, explained: `{ verdict, when, reason, next, counterexample?, tried? }`. `verdict` and `when` are
 * the model's words (verdict.mjs); `reason` is what they rest on, line by line; `next` is what to do, or null when
 * there is nothing to do. `counterexample` is `{ inputs, answers, confirmed }`, `confirmed` only when Lean's kernel
 * proved the opposite there. Nothing here says which of a rule and a theorem is the wrong one.
 */
export function explained(theorem, { kept = false } = {}) {
  const f = factsOf(theorem, { kept });
  const said = String(theorem.detail ?? theorem.status ?? '');
  const search = theorem.search ?? {};
  const verdict = VERDICT[state(f)];
  const at = search.inputs ? (search.inputs.length ? search.inputs.map((i) => `${i.name}: ${i.value}`).join('; ') : 'the statement itself, which takes no input') : null;
  const seen = [
    ...(search.answers?.length ? [`There the model answers ${search.answers.join(', ')}.`] : []),
    ...(search.apart ? [`Numbers only in the theorem: ${some(search.apart.theorem)}. Only in its rules: ${some(search.apart.rules)}.`] : []),
  ];
  const found = search.inputs ? { counterexample: { inputs: search.inputs, answers: search.answers ?? [], confirmed: search.opposite === true } } : {};
  const answer = (reason, next) => ({ verdict, when: WHEN[when(f)], reason, next, ...found, ...(search.started ? { tried: search.tried } : {}) });
  if (verdict === 'proved') return answer([`Holds for every input the theorem allows, as stated. Rests on ${theorem.axioms?.length ? theorem.axioms.join(', ') : 'no axioms'}.`], null);
  if (verdict === 'refuted') return answer([`Broken by ${at}. Lean's kernel proved the opposite there, so the theorem is false of this model.`, ...seen], 'Decide which one you meant, the rule or the theorem, and change that one; never weaken the theorem to make it pass.');
  if (verdict === 'no verdict') return answer([...(at ? ['Not judged, so it is neither proved nor refuted.', `It seems to fail at ${at}, but Lean's kernel did not confirm that.`] : ['Not judged, so nothing is known about it yet.']), ...(said ? [`Lean's kernel gave no answer: ${said.replace(/^not proved: /, '')}.`] : [])], / passed \d+ ms/.test(said) ? 'It passed the time you allow each theorem. Give --theorem-ms a larger number, or leave it out, and run the command again.' : 'Close other programs and run the same command again.');
  // The list itself names what Lean does not hold standard: refused whatever the proof uses, so the list is what to change.
  const madeUp = /: it lists (.+), outside Lean's standard axioms$/.exec(said)?.[1];
  if (madeUp) return answer([`The theorem lists ${madeUp}, which is not one of Lean's standard axioms (Classical.choice, Quot.sound, propext). It is not said to be proved, whatever its proof uses.`], `Take ${madeUp} out of the theorem's axioms list. What it would assume has to be proved in the model.`);
  // Lean's kernel accepted a proof on axioms that are Lean's own: only the theorem's list is short, so say which to add.
  const missing = cause(f) === CAUSE.AXIOMS_NOT_DECLARED ? / rests on (.+), which it does not declare$/.exec(said)?.[1] : null;
  if (missing) return answer([`Lean's kernel accepted a proof, but it rests on ${missing}, which the theorem does not declare. Until it does, it is not said to be proved.`], `Add ${missing} to the theorem's axioms list. ${missing.includes(',') ? 'They are' : 'It is'} standard in Lean, and the statement stays as it is.`);
  const looked = {
    [SEARCH.BREAK_NOT_PROVED]: `It seems to fail at ${at}, but Lean's kernel did not confirm that${search.late ? ` within ${search.late} ms: the time ran out` : ''}.`,
    [SEARCH.NOT_TRIED]: `No input was tried${search.why ? `: ${search.why}` : ''}.`,
    [SEARCH.NO_BREAK]: `${plural(search.tried, 'input')} tried and none broke it. That is not a proof.`,
    [SEARCH.CUT_SHORT]: `${plural(search.tried, 'input')} tried and none broke it; others could not be run. That is not a proof.`,
  }[searchResult(f)];
  return answer(
    [`It may be true or false. Why: ${WHY[cause(f)]} (${said.replace(/^not proved: /, '')})`, looked, ...(search.inputs ? seen : [])],
    search.inputs ? `${search.late ? 'Give --theorem-ms a larger number, or work' : 'Work'} the theorem out by hand at that input first. If it fails there, decide which one you meant, the rule or the theorem, and change that one.` : proofRemedy(said),
  );
}

/**
 * The theorems a prover judged, each one that is not proved given `place`, `{ file, line }`, its `answer` as `explained`
 * gives it, and `remedy`, the answer's next step. A proved theorem is returned as it was; so is anything that is not a list.
 */
export function withProofHints(theorems, files) {
  if (!Array.isArray(theorems)) return theorems;
  return theorems.map((t) => {
    if (String(t.status).startsWith('proved')) return t;
    const answer = explained(t);
    return { ...t, place: theoremPlace(files, t.qualified ?? t.theorem), answer, remedy: answer.next };
  });
}

/**
 * Codes that say no verdict was reached, so nothing is said of the model: LexLean was refused its memory, Lean's
 * kernel could not run, or the prover does not cover a form the model uses, so no theorem was put to the kernel.
 */
const NOT_CHECKED = new Set(['lexlean.wasm-memory', 'kernel.unavailable', 'proof.not-judged']);
/** `{ checked: false, reason }` for such a code, and nothing for any other: a result without `checked` claims nothing by it. */
export const notChecked = (code, reason) => (NOT_CHECKED.has(code) ? { checked: false, reason: String(reason) } : {});
