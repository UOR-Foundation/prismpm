/**
 * What is said of a theorem, one for one with `model/verdict` (Verdict.lex.tex), where Lean proves what the words
 * guarantee: proved only on an accepted proof within its declared axioms, refuted only when the kernel proved the
 * opposite, undecided only of a theorem that was judged, and no verdict of anything else. A result kept from an
 * earlier build is never said to be judged now. `factsOf` only hands the model its facts; it decides nothing.
 *
 * What the model does not cover: whether those facts are true. `factsOf` reads them from the prover's result, and that
 * reading, the search and the words printed are tested, not proved. No answer says that a theorem states what its
 * author meant.
 *
 * test/verdict-model.test.mjs holds each function to the model's own text. No import, so a page uses it too.
 */

const NO_STATE = 0, PROVED = 1, REFUTED = 2, UNDECIDED = 3;

/** The answers, by the model's numbers. */
export const VERDICT = Object.freeze(['no verdict', 'proved', 'refuted', 'undecided']);
/** Why a theorem is undecided, by the model's numbers. */
export const CAUSE = Object.freeze({ NONE: 0, NO_PROOF_FOUND: 41, FORM_NOT_COVERED: 42, AXIOMS_NOT_DECLARED: 43, LIMIT_REACHED: 44 });
/** What the search for a breaking input did, by the model's numbers. */
export const SEARCH = Object.freeze({ NONE: 0, BREAK_NOT_PROVED: 51, NOT_TRIED: 52, NO_BREAK: 53, CUT_SHORT: 54 });
/** When a result was reached, by the model's numbers. */
export const WHEN = Object.freeze([null, 'judged now', 'kept from an earlier build']);

export const state = (f) => (f.judged !== 1 ? NO_STATE
  : f.accepted === 1 && f.opposite === 1 ? NO_STATE
  : f.accepted === 1 && f.declared === 1 ? PROVED
  : f.opposite === 1 ? REFUTED : UNDECIDED);

export const cause = (f) => (state(f) !== UNDECIDED ? CAUSE.NONE
  : f.accepted === 1 ? CAUSE.AXIOMS_NOT_DECLARED
  : f.covered !== 1 ? CAUSE.FORM_NOT_COVERED
  : f.finished === 1 ? CAUSE.NO_PROOF_FOUND : CAUSE.LIMIT_REACHED);

export const searchResult = (f) => (state(f) !== UNDECIDED ? SEARCH.NONE
  : f.breakFound === 1 ? SEARCH.BREAK_NOT_PROVED
  : f.searchStarted !== 1 ? SEARCH.NOT_TRIED
  : f.searchEnded === 1 ? SEARCH.NO_BREAK : SEARCH.CUT_SHORT);

export const when = (f) => (state(f) === NO_STATE ? 0 : f.kept === 1 ? 2 : 1);

const one = (x) => (x ? 1 : 0);

/**
 * The model's `Facts` for one theorem, from the prover's own sentence about it (prove-core.mjs, `status`) and what
 * the search for a breaking input found (refute.mjs, `search`). `kept` says an earlier build judged it.
 */
export function factsOf(theorem, { kept = false } = {}) {
  const said = String(theorem?.detail ?? theorem?.status ?? '');
  const search = theorem?.search ?? {};
  const proved = said.startsWith('proved');
  const badList = /: it lists .+, outside Lean's standard axioms$/.test(said);
  const accepted = proved || / rests on /.test(said) || (badList && Array.isArray(theorem?.axioms));
  // The kernel stopped before it answered: that judges nothing, unless it then proved the opposite.
  const stopped = (badList && !accepted) || said === '' || /kernel stopped judging|kernel reported nothing/.test(said);
  return {
    judged: one(!stopped || search.opposite),
    accepted: one(accepted),
    declared: one(proved),
    covered: one(!/is not covered here yet|unsupported:/.test(said)),
    finished: one(!/proof search passed/.test(said)),
    opposite: one(search.opposite),
    searchStarted: one(search.started),
    searchEnded: one(search.ended),
    breakFound: one(search.inputs),
    kept: one(kept || theorem?.remembered),
  };
}

/** How many of `theorems` have each answer: `{ proved, refuted, undecided, 'no verdict' }`. */
export function counted(theorems) {
  const counts = { proved: 0, refuted: 0, undecided: 0, 'no verdict': 0 };
  for (const t of theorems) counts[VERDICT[state(factsOf(t))]] += 1;
  return counts;
}

/** How many of `theorems` are undecided only because the time the user allows a search ran out. */
export const cutShort = (theorems) => theorems.filter((t) => cause(factsOf(t)) === CAUSE.LIMIT_REACHED).length;
