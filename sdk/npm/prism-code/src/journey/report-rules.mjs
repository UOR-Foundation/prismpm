/**
 * What the report says of a guarantee, one for one with `model/report-honesty`
 * (ReportHonesty.lex.tex), where Lean proves what the words guarantee:
 *
 * - `status`: `proved` is said only of a statement someone accepted and whose
 *   key is the one the kernel judged now. A statement that changed since, or
 *   that nobody accepted, is said so, and never plain `proved`.
 * - `scope`: a guarantee whose theorems do not reach the app's entry is about a
 *   rule, not the app's answer, whatever its status. A theorem that does reach
 *   it only names the answer: nothing here says how much it states of it.
 *
 * Keys are compared as strings here and as numbers in the model; each rule is
 * equality on them, so the two agree (test/report-honesty-model.test.mjs).
 */

/** The statuses, by the model's numbers. */
export const STATUS = Object.freeze(['proved', 'proved, statement changed since accepted', 'proved, statement not accepted', 'stated, not proved']);
/** The scopes, by the model's numbers. */
export const SCOPE = Object.freeze(["names the app's answer", "about a rule, not the app's answer"]);

export const judged = (r) => r.hasTheorem === 1 && r.kernelProved === 1;

export const status = (r) => (judged(r) ? (r.hasAccepted === 1 ? (r.keyNow === r.keyAccepted ? 0 : 1) : 2) : 3);

export const scope = (r) => (r.reachesEntry === 1 ? 0 : 1);
