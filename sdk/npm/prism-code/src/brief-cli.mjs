/**
 * `prism-code brief` and `prism-code defects`: the brief (brief.mjs) as a page people read and as defects the model
 * must catch.
 *
 *   brief     writes BRIEF.md at the workspace root from model/ids.toml, model/ledger.toml and model/brief.toml: each
 *             guarantee marked proved (by the last build's kernel), stated or open, each refusal, each limit with its
 *             three examples, the facts the page never holds, and each defect with what caught it when last run.
 *   defects   plants each [[defect]] in a copy of the workspace, runs check and every stated example there, and
 *             requires the model to refuse it. A defect the model does not refuse is brief.defect-missed: the
 *             guarantee it names does not bite. The results are kept for brief, under the model's .prism/cache.
 *
 * Both read files and run the same check and eval as the commands of those names; neither changes the model.
 */
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative, resolve } from 'node:path';
import { PrismCodeError } from './errors.mjs';
import { contractRoot, parseRegister } from './contract.mjs';
import { BRIEF_FILE, readBrief, renderBrief } from './brief.mjs';
import { rowFacts, statementsOf } from './journey/report-facts.mjs';
import { STATUS, status as statusRule, scope as scopeRule } from './journey/report-rules.mjs';

const describe = (error) => ({ code: error.code, message: error.message });

const SKIP = new Set(['.prism', '.lexlean', '.lake', 'node_modules', '.git', '.claude', '.agents']);
const DEFECTS_FILE = join('.prism', 'cache', 'defects.json');

/** `{ root, model }`: the template workspace at or above `path`, and its LexLean project folder. */
function workspaceOf(path) {
  const at = resolve(path ?? '.');
  const root = contractRoot(at, dirname(at));
  if (!root) throw new PrismCodeError('brief.workspace', `${at} is not inside a Prism workspace: there is no model/ids.toml here or above.`);
  const model = existsSync(join(root, 'app', 'lexlean.toml')) ? join(root, 'app') : root;
  return { root, model };
}

const register = (root, file) => {
  const path = join(root, 'model', file);
  return existsSync(path) ? parseRegister(readFileSync(path, 'utf8')) : {};
};

/**
 * What the last build's kernel judged for the model as it is now: `{ kept, statements }`, the theorems it kept with
 * their statement keys and what the snapshot it judged says of them (report-facts.mjs); both null when no build did.
 */
async function judgedNow(root, model) {
  const cache = await import('./journey/build-cache.mjs');
  for (const salt of ['sources=true', 'sources=false']) {
    const kept = cache.keptModel(model, cache.buildKeys(root, model, { salt }).model);
    if (kept) return { kept: kept.theorems ?? [], statements: statementsOf(kept.snapshot) };
  }
  return { kept: null, statements: null };
}

/** Where acceptances are kept: beside the registers, and outside the model's build key, as the brief is. */
export const ACCEPTED_FILE = 'model/accepted.toml';

/** The acceptances of the workspace at `root`, by row ID: `{ key, by }`. A file that does not read holds none. */
export function readAccepted(root) {
  const path = join(root, ACCEPTED_FILE);
  const out = new Map();
  if (!existsSync(path)) return out;
  try {
    for (const r of parseRegister(readFileSync(path, 'utf8')).accepted ?? []) if (typeof r.id === 'string' && typeof r.key === 'string') out.set(r.id, { key: r.key, by: typeof r.by === 'string' ? r.by : null });
  } catch { /* an unreadable file accepts nothing: every row reads as not accepted */ }
  return out;
}

const acceptedText = (all) => [
  '# Written by `prism-code brief --accept <ID> --by <name>`. Each row says that someone read the statement the',
  '# kernel proved for a guarantee of model/ids.toml, named by its statement key. A key that no longer matches the',
  '# model is reported as a changed statement; nothing here is proved, and no build reads it.',
  'schema = "prism/accepted/1"',
  ...[...all].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)).flatMap(([id, a]) => ['', '[[accepted]]', `id = ${JSON.stringify(id)}`, `key = "${a.key}"`, ...(a.by ? [`by = "${a.by}"`] : [])]),
  '',
].join('\n');

/** The register's rows with what was accepted for each, as the report's facts read them. */
const withAccepted = (rows, all) => rows.map((r) => (all.has(r.id) ? { ...r, accepted: all.get(r.id).key, accepted_by: all.get(r.id).by } : r));

const diagnosticOf = (error, remediation) => ({ ...describe(error), file: 'model/ids.toml', line: null, remediation });

/**
 * `brief --accept <ID> --by <name>`: record in model/accepted.toml the key of the statement the last build's kernel
 * proved for the row, and who read it. Refused for a row no build proved as the model is now, so a key is never
 * accepted unseen by the kernel. The file is outside the model's build key, so accepting changes no verdict; it is
 * written whole, parsed again first, and kept only when it still reads
 * and holds the key. Resolves `{ code, report }`.
 */
export async function acceptRow(path, id, by) {
  const started = Date.now();
  const { root, model } = workspaceOf(path);
  const file = join(root, 'model', 'ids.toml');
  const text = existsSync(file) ? readFileSync(file, 'utf8') : '';
  const answer = (diagnostics, summary = {}) => ({ code: diagnostics.length ? 1 : 0, report: { schema: 'prism/report/1', ok: !diagnostics.length, command: 'brief', durationMs: Date.now() - started, summary: { accepted: null, ...summary }, diagnostics } });
  const row = withAccepted(parseRegister(text).id ?? [], new Map()).find((r) => r.id === id);
  if (!row) return answer([diagnosticOf(new PrismCodeError('brief.accept-unknown', `model/ids.toml has no row with the ID ${JSON.stringify(id)}.`), 'Name a row of model/ids.toml by its id.')]);
  const { kept, statements } = await judgedNow(root, model);
  const { facts, key } = rowFacts(row, kept, statements);
  if (facts.kernelProved !== 1 || !key) return answer([diagnosticOf(new PrismCodeError('brief.accept-unproved', `${id} is not proved by a build of the model as it is now${kept && !key ? ', or that build kept no statement key for its theorems' : ''}: there is no judged statement to accept.`), 'Run prism-code build, then accept the row: a statement is accepted only once the kernel has proved it.')]);
  const name = String(by ?? '').replace(/["\\\r\n]/g, ' ').trim();
  const all = readAccepted(root);
  all.set(id, { key, by: name || null });
  const next = acceptedText(all);
  if ((parseRegister(next).accepted ?? []).find((r) => r.id === id)?.key !== key) return answer([diagnosticOf(new PrismCodeError('brief.schema', `${ACCEPTED_FILE} could not be written for ${id} and still read; nothing was written.`), 'Name the row by an ID of letters, digits and dashes.')]);
  writeFileSync(join(root, ACCEPTED_FILE), next);
  return answer([], { accepted: { id, key, by: name || null, status: STATUS[statusRule({ ...facts, hasAccepted: 1, keyAccepted: key })] } });
}

/**
 * How the guarantees of the workspace at `root` stand, by the report's rules, for the model in `model` as the last
 * build judged it: `{ accepted, changed, notAccepted, ruleOnly }`, or null when no build judged the model as it is
 * or the workspace has no register. What `check` and `build` print beside the kernel's count.
 */
export async function guaranteeCounts(root, model) {
  if (!existsSync(join(root, 'model', 'ids.toml'))) return null;
  const { kept, statements } = await judgedNow(root, model);
  if (kept === null) return null;
  const facts = withAccepted(register(root, 'ids.toml').id ?? [], readAccepted(root)).filter((r) => Array.isArray(r.theorems) && r.theorems.length).map((r) => rowFacts(r, kept, statements).facts);
  const count = (code) => facts.filter((f) => statusRule(f) === code).length;
  return { accepted: count(0), changed: count(1), notAccepted: count(2), ruleOnly: facts.filter((f) => statusRule(f) !== 3 && scopeRule(f) === 1).length };
}

/** `brief`: write BRIEF.md and resolve `{ code, report }` as the other model commands do. */
export async function modelBrief(path, { print = false } = {}) {
  const started = Date.now();
  const { root, model } = workspaceOf(path);
  const ids = register(root, 'ids.toml');
  const ledger = register(root, 'ledger.toml');
  const read = readBrief(root);
  const defectsPath = join(model, DEFECTS_FILE);
  const defectsRun = existsSync(defectsPath) ? JSON.parse(readFileSync(defectsPath, 'utf8')) : null;
  const name = /^\s*name\s*=\s*"([^"]*)"/m.exec(existsSync(join(root, 'prism.toml')) ? readFileSync(join(root, 'prism.toml'), 'utf8') : '')?.[1] ?? null;
  const { kept, statements } = await judgedNow(root, model);
  const rows = withAccepted(ids.id ?? [], readAccepted(root));
  const text = renderBrief({ name, brief: read.brief, ids: rows, claims: ledger.claim ?? [], kept, statements, defectsRun });
  const file = join(root, 'BRIEF.md');
  if (!print) writeFileSync(file, text);
  const judgedRows = kept === null ? [] : rows.filter((r) => Array.isArray(r.theorems) && r.theorems.length).map((r) => rowFacts(r, kept, statements).facts);
  const count = (code) => (kept === null ? null : judgedRows.filter((f) => statusRule(f) === code).length);
  const summary = {
    brief: relative(process.cwd(), file).split('\\').join('/') || 'BRIEF.md',
    hasBrief: read.brief !== null,
    guarantees: rows.filter((r) => !r.failure).length,
    refusals: rows.filter((r) => r.failure).length,
    proved: count(0),
    changed: count(1),
    notAccepted: count(2),
    ruleOnly: kept === null ? null : judgedRows.filter((f) => statusRule(f) !== 3 && scopeRule(f) === 1).length,
    limits: read.brief?.limits.length ?? 0,
    defects: read.brief?.defects.length ?? 0,
    defectsCaught: defectsRun ? defectsRun.results.filter((r) => r.caught).length : null,
    text: print ? text : undefined,
  };
  return { code: read.diagnostics.length ? 1 : 0, report: { schema: 'prism/report/1', ok: !read.diagnostics.length, command: 'brief', durationMs: Date.now() - started, summary, diagnostics: read.diagnostics } };
}

/**
 * What a check says of the model: its errors by name, the brief's own left out. A warning judges nothing, so it catches
 * no defect, and neither does a form the prover does not cover. A check that met no memory or no kernel, or a theorem with
 * no verdict or whose search ran out of the time allowed (the report's `verdicts` and `limitReached`), says nothing of the model, so it is thrown: counted, it would be a defect caught by a full machine or a short limit.
 */
export function saidOf(diagnostics, { verdicts, limitReached = 0 } = {}) {
  const unread = diagnostics.find((x) => x.code === 'lexlean.wasm-memory' || x.code === 'kernel.unavailable');
  if (unread) throw new PrismCodeError(unread.code, unread.message);
  const open = (verdicts?.['no verdict'] ?? 0) + limitReached;
  if (open > 0) throw new PrismCodeError('kernel.unavailable', `${open} of the theorems had no verdict or ran out of time, so no defect can be judged. Close other programs, raise PRISM_THEOREM_MS if you set it, and run the same command again.`);
  return new Set(diagnostics.filter((x) => x.severity !== 'warning' && x.code !== 'proof.not-judged' && !String(x.code).startsWith('brief.')).map((x) => (x.id ? `${x.code} ${x.id}` : x.code)));
}

/** `defects`: plant each defect in a copy, judge it there, and keep what caught each. */
export async function modelDefects(path, { log = () => {} } = {}) {
  const started = Date.now();
  const { root, model } = workspaceOf(path);
  const read = readBrief(root);
  if (!read.brief) throw new PrismCodeError('brief.missing', `There is no ${BRIEF_FILE} to read defects from; write one with [[defect]] rows (prism-code brief explains it).`);
  // A row without its fields plants nothing, so it is refused by name before any model is judged.
  if (read.diagnostics.length) return { code: 2, report: { schema: 'prism/report/1', ok: false, command: 'defects', durationMs: Date.now() - started, summary: { defects: read.brief.defects.length, caught: 0, results: [] }, diagnostics: read.diagnostics } };
  const { modelCheck, modelEval } = await import('./model-cli.mjs');
  // What the unchanged model says, so a defect is caught only by what it changes: the brief's own findings and a
  // diagnostic already there are no catch.
  const judged = async (at) => {
    const checked = await modelCheck(at, {});
    const evaluated = await modelEval(at, { vectors: true });
    return {
      said: saidOf(checked.report.diagnostics, checked.report.summary),
      differ: new Set(evaluated.report.diagnostics.filter((x) => x.code === 'eval.vector').map((x) => x.message)),
      faults: evaluated.code,
    };
  };
  const baseline = await judged(model);
  const results = [];
  for (const d of read.brief.defects) {
    const copy = mkdtempSync(join(tmpdir(), 'prism-defect-'));
    try {
      cpSync(root, copy, { recursive: true, filter: (src) => !SKIP.has(src.split(/[\\/]/).pop()) });
      const file = join(copy, d.file);
      const text = existsSync(file) ? readFileSync(file, 'utf8') : null;
      if (text === null || text.split(d.find).length !== 2) {
        results.push({ guarantee: d.guarantee, defect: d.defect, caught: false, planted: false, by: ['not planted: find must occur once in file'] });
        continue;
      }
      writeFileSync(file, text.replace(d.find, () => d.replace));
      log(`Planted "${d.defect}" (${d.guarantee}); checking the model with it.`);
      const now = await judged(join(copy, relative(root, model)));
      const by = [...now.said].filter((x) => !baseline.said.has(x)).slice(0, 6);
      const differ = [...now.differ].filter((x) => !baseline.differ.has(x)).length;
      if (differ) by.push(`${differ} acceptance vector${differ === 1 ? '' : 's'}`);
      results.push({ guarantee: d.guarantee, defect: d.defect, caught: by.length > 0, planted: true, by });
    } finally {
      rmSync(copy, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
    }
  }
  const kept = join(model, DEFECTS_FILE);
  mkdirSync(dirname(kept), { recursive: true });
  writeFileSync(kept, JSON.stringify({ schema: 'prism/defects-run/1', at: new Date().toISOString(), results }, null, 2));
  const missed = results.filter((r) => !r.caught);
  const diagnostics = missed.map((r) => ({ ...describe(r.planted ? new PrismCodeError('brief.defect-missed', `The defect "${r.defect}" was planted and the model still checks and answers every stated example as before: ${r.guarantee} does not catch it.`) : new PrismCodeError('brief.defect-unplantable', `The defect "${r.defect}" could not be planted: its find text does not occur exactly once.`)), file: BRIEF_FILE, line: null, severity: 'error', remediation: r.planted ? 'State the theorem or the example that this bug breaks, so the model refuses it; a guarantee that no plausible bug can break proves nothing.' : 'Make find a text that occurs exactly once in the file.' }));
  return { code: missed.length ? 1 : 0, report: { schema: 'prism/report/1', ok: !missed.length, command: 'defects', durationMs: Date.now() - started, summary: { defects: results.length, caught: results.length - missed.length, results }, diagnostics } };
}
