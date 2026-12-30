/**
 * `demo tamper` (#1033): one byte of a copy of a holo is changed, and the copy is judged as `check` judges any holo.
 *
 * The copy is made in memory, so the file is only read, nothing is left behind, and a folder that cannot be written is
 * no obstacle. The demo claims a refusal only when `check` finds nothing altered in the file as it is and names the
 * altered copy's integrity as the reason: a holo refused for another reason, such as its level, shows nothing here.
 */
import { kappa } from './blake3.mjs';
import { check } from './check.mjs';
import { PrismCodeError } from './errors.mjs';

/** Why the bytes are altered, in the words of `check`, or null when it finds them whole. */
async function alteration(bytes, judge) {
  const verdict = await judge(bytes, { policy: { name: 'demo', minimum: 'P0' } });
  return verdict.reasons.find((r) => r.check === 'holo.integrity')?.message ?? null;
}

/**
 * Change one byte in a copy of `bytes` and judge both. Resolves `{ refused, reason, at, from, to, original, altered }`:
 * the byte's place and its two values, and the two files' labels. Throws `demo.altered` when the holo given is altered
 * already, for then there is nothing to compare with.
 */
export async function demoTamper(bytes, { judge = check } = {}) {
  const found = await alteration(bytes, judge);
  if (found !== null) throw new PrismCodeError('demo.altered', `This holo is altered already, so there is nothing to show: ${found}`);
  const at = Math.floor(bytes.length / 2);
  const copy = Uint8Array.from(bytes);
  copy[at] ^= 1;
  const reason = await alteration(copy, judge);
  return { refused: reason !== null, reason, at, from: bytes[at], to: copy[at], original: kappa(bytes), altered: kappa(copy) };
}

/** What the command prints. */
export function tamperText(shown, path) {
  return [
    `${path}`,
    `  as it is     ${shown.original}`,
    '               check finds nothing altered in it',
    `  a copy       byte ${shown.at} changed from ${shown.from} to ${shown.to}`,
    `               ${shown.altered}`,
    `               ${shown.refused ? 'REFUSED' : 'NOT REFUSED'}${shown.reason ? `: ${shown.reason}` : ''}`,
    '',
    shown.refused ? 'Your file was only read. The copy was never run, and is gone.' : 'check did not see the change. This is a fault in prism-code; please report it.',
    '',
  ].join('\n');
}
