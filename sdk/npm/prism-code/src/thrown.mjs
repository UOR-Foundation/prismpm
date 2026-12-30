// What a command prints for an error it threw (bin/prism-code.mjs). Internal: not part of `prism.errors`.
import { PrismError } from './errors.mjs';

/** A failure a command foresees: an error of this package, or one that names its check as `part.reason`. */
const foreseen = (error) => error instanceof PrismError || (typeof error?.code === 'string' && /^[a-z][a-z0-9-]*\.[a-z0-9.-]+$/.test(error.code));

/**
 * What a command prints for an error it threw. A foreseen one is its code and message. Anything else is a fault of
 * prism-code itself, and says so: nothing is known of the model from this run, how to report it, then the trace, with
 * the user's home folder (`home`) left out.
 */
export function thrownText(error, { version = '', runtime = '', home = null } = {}) {
  if (foreseen(error)) return `${error.code}: ${error.message}\n${error.check ? `check: ${error.check}\n` : ''}`;
  const trace = String(error?.stack ?? error);
  const forward = home?.replaceAll('\\', '/');
  const shown = home ? trace.replaceAll(home, '~').replaceAll(forward, '~') : trace;
  return `prism-code failed: this is a fault in prism-code, not in your model. Nothing is known of the model from this run.
Run the same command again. If it fails again, report it with the lines below: https://github.com/UOR-Foundation/prismpm/issues
prism-code ${version}${runtime ? `, ${runtime}` : ''}
${shown}\n`;
}
