/**
 * Which lock a project keeps, one for one with `model/lock-rule` (LockRule.lex.tex): the one proposed from the lock it
 * holds when LexLean accepts it, else one proposed anew, on the same toolchain and only when LexLean accepts that, else
 * none. `check` writes nothing. test/lock-rule-model.test.mjs holds each function to the model's own text.
 */
export const LOCK = Object.freeze({ REFUSED: 0, FROM_HELD: 1, ANEW: 2 });

export const choice = (f) => (f.heldAccepted === 1 ? LOCK.FROM_HELD : f.sameToolchain === 1 && f.anewAccepted === 1 ? LOCK.ANEW : LOCK.REFUSED);

export const writes = (f) => choice(f) !== LOCK.REFUSED && f.current !== 1 && f.checkOnly !== 1;
