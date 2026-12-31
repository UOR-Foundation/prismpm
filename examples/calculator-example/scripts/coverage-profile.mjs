import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';

export const sha256 = bytes => 'sha256:' + createHash('sha256').update(bytes).digest('hex');
const bytes = readFileSync(new URL('./coverage-register.json', import.meta.url));
if (sha256(bytes) !== 'sha256:d82dec1eefe65fb06cf25367c83c6d1c3e7d641583f51156ee27c9fe56ca8ab7') {
  throw new Error('review the pinned coverage register comparison before updating it');
}
const {baseline, candidate} = JSON.parse(bytes);
function register(kind, original, total) {
  const retained = new Set(baseline[kind].retained);
  const rows = candidate[kind].rows;
  const current = new Map(rows.map(([key, category, statement]) => [key, {category, statement}]));
  if (retained.size !== original || current.size !== total || rows.length !== total ||
      [...retained].some(id => !current.has(id))) {
    throw new Error('incomplete historical or candidate register ' + kind);
  }
  return current;
}
export const features = register('ids', 147, 285);
export const diagnostics = register('errors', 83, 129);
export const totalCases = features.size + diagnostics.size;

export function checkedStandards(lock, standardsBytes) {
  // The 0.5.0 platform-lock module still writes protocol version 0.3.0.
  if (lock.schema !== 'prismpm/sdk-lock/2' || lock.sdk_version !== '0.3.0' ||
      lock.standards_lock !== 'sha256:86bba86b3e0c103d2efece0aee919fb4e6ec48bd19e7a837d6465bc534d7ddd2' ||
      sha256(standardsBytes) !== lock.standards_lock) {
    throw new Error('coverage requires the reviewed SDK protocol and locked standards');
  }
  return JSON.parse(standardsBytes);
}
