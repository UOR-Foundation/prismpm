/**
 * The model verbs, each in this process: `check`, `build` and `verify` of a project's LexLean model.
 *
 *   check [<dir>]     prism.toml, the template contract's ratchet when the workspace has its registers
 *                     (contract.mjs), then LexLean as WebAssembly checks the model, then Lean's kernel, as
 *                     WebAssembly, proves every theorem. Writes nothing in the project.
 *   build [<dir>]     check, then the app is written under <project>/.prism/build, with nothing compiled.
 *   verify <target>   a holo: its digests, its world within the grant, and every acceptance vector replayed
 *                     on a fresh instance; then, from the holo alone, Lean's kernel proves again every theorem
 *                     of the snapshot it carries and LexLean reads again the sources it carries
 *                     (journey/proof-record.mjs). The summary says each apart, never as one answer: `sealed`,
 *                     `vectors`, `reproved` and `sources`. A project: check again, then the same for what
 *                     `build` wrote, which must be the build of the model as it is on disk.
 *
 * No step starts another program, and nothing about the model is sent anywhere (journey/engine.mjs).
 *
 * Every verb answers one report, `prism/report/1`:
 *
 *   { ok, command, durationMs, summary, diagnostics: [{ code, severity, file, line, column, message, remediation }] }
 *
 * `checked: false`, with a `reason`, is added when no verdict was reached and nothing else failed (journey/proof-hints.mjs, notChecked).
 *
 * Exit codes: 0 the gate passed; 1 a theorem is not proved, a vector fails or a digest does not match; 2 the
 * manifest fails its checks or the model does not check (it does not parse, link or elaborate). A contract
 * violation is exit 1.
 */
import { holospaceOf } from './holospace-link.mjs';
import { copyFileSync, existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { holoWeight, weightLine } from './journey/weight.mjs';
import { basename, dirname, join, relative, resolve } from 'node:path';
import { kappa } from './blake3.mjs';
import { stoppable } from './journey/build-thread.mjs';
import { PrismCodeError, PrismError } from './errors.mjs';
import { lexleanProjectDir } from './tiers.mjs';
import { checkContract, checkRefusals, checkTheorems, contractRoot, isContract2, lexiconEntries, writeConformance } from './contract.mjs';
import { pageDigest, readSession, sourceDigest, sourceFiles, writeSession } from './journey/project.mjs';
import { explained, notChecked, theoremPlace } from './journey/proof-hints.mjs';
import { WHEN, counted, cutShort } from './journey/verdict.mjs';
import { LOCK, choice, writes } from './journey/lock-rule.mjs';

export const REPORT_SCHEMA = 'prism/report/1';
export const EXIT = Object.freeze({ OK: 0, FAILED: 1, REFUSED: 2, BROKEN: 70 });
/** What a tool of prism-code's own could not do: Lean's kernel or LexLean did not open, or ran out of memory. Nothing was judged, so it ends as no refused model does. */
const BROKEN = new Set(['kernel.unavailable', 'lexlean.wasm-memory']);
/** The most proved theorems a report names one by one; more are counted. */
const PROVED_LISTED = 8;

const forward = (path) => path.split('\\').join('/');

/** A report code of this module's own, written as an error so that it is registered like every code prism-code raises. */
const coded = (error) => ({ code: error.code, message: error.message });

/**
 * One diagnostic of the report. `at` is `file:line:column`, as the engine anchors a diagnostic, or `file:line`, as a
 * hint names the line a quoted name is written on (hints.mjs): then the column is null, and the place is still given.
 */
function diagnostic({ code, message, at = null, file = null, line = null, remediation = null, severity = 'error' }) {
  const m = at ? /^(.*?):(\d+)(?::(\d+))?$/.exec(at) : null;
  return {
    code: code ?? new PrismCodeError('report.uncoded', '').code,
    severity,
    file: m ? forward(m[1]) : file,
    line: m ? Number(m[2]) : line,
    column: m?.[3] ? Number(m[3]) : null,
    message: String(message ?? ''),
    remediation,
  };
}

/** The model's sources under `dir`, as `[path, text]` pairs, for proof-hints.mjs; none without a folder. */
const modelTexts = (dir) => (dir ? sourceFiles(dir).map((file) => [file, readFileSync(join(dir, file), 'utf8')]) : []);

/** The diagnostics of one engine step: each of its own, or the step's message when it names none. `dir` is the model's folder. */
function stepDiagnostics(result, fallback, dir = null) {
  // A title is a phrase of a lexicon the module uses, never free text: say so, since the diagnostic names only the word.
  // A stale lock names a command prism-code does not ship; this one does the same, and LexLean checks what it writes.
  const relock = (d) => (/carriage return|byte-order mark/.test(d.message ?? '') ? 'Run prism-code build: it saves the file again with the line endings LexLean reads, and changes nothing else in it. If this comes back, another program holds the file open: close it there first.' : d.code === 'LLC0102' ? 'Run prism-code lock, or prism-code build, which does it first: either writes lexlean.lock again for the project as it is, and keeps it only when LexLean accepts it. Never edit the lock by hand.' : null);
  const titled = (d) => (/^\\title\{/.test(d.line ?? '') ? 'A \\title is a phrase a lexicon of the module defines (language/*/entries), not free text. Keep the title the module had, or add the phrase as a lexicon entry.' : null);
  const own = (result.diagnostics ?? []).map((d) => diagnostic({ code: d.code, message: d.message, at: d.at, remediation: relock(d) ?? titled(d) ?? (d.notation ? `Write ${d.notation}.` : null) ?? (d.near ? `The problem is at ⟨here⟩ in \`${d.near}\`.` : null) ?? (d.didYouMean?.length ? `Write ${d.didYouMean.map((n) => `\`${n}\``).join(' or ')} instead.` : null) }));
  if (own.length > 0) {
    if (own[0].remediation === null) own[0].remediation = result.message ?? null;
    return own;
  }
  const missed = (result.theorems ?? []).filter((t) => !t.skipped && !String(t.status).startsWith('proved'));
  const left = (result.theorems ?? []).filter((t) => t.skipped).length;
  const texts = missed.length > 0 ? modelTexts(dir) : [];
  // Each says its answer, why, and what to do next (proof-hints.mjs), so nothing else has to be read to repair it.
  if (missed.length > 0) {
    return missed.map((t) => {
      const a = explained(t);
      return diagnostic({ ...coded(new PrismCodeError('proof.rejected', `${t.theorem} is ${a.verdict === 'no verdict' ? 'given no verdict' : a.verdict}.\n${a.reason.join('\n')}${left ? `\nThe build stopped here, so ${left} other theorem${left === 1 ? ' was' : 's were'} not judged.` : ''}`)), ...theoremPlace(texts, t.theorem), remediation: a.next });
    });
  }
  return [diagnostic({ code: result.code ?? fallback.code, message: result.message, remediation: result.next ?? null })];
}

/** The project: its root, the folder of its LexLean model, and the manifest when it has one. */
async function openProject(path, explicit) {
  const { readManifest } = await import('./node.mjs');
  const root = resolve(path ?? '.');
  const diagnostics = [];
  let manifest = null;
  let refused = false;
  if (existsSync(join(root, 'prism.toml'))) {
    try {
      const read = await readManifest(root);
      manifest = read.manifest;
      for (const w of read.warnings) diagnostics.push(diagnostic({ code: w.rule, message: w.message, file: 'prism.toml', severity: 'warning' }));
    } catch (error) {
      if (!(error instanceof PrismError)) throw error;
      diagnostics.push(diagnostic({ code: error.code, message: error.message, file: 'prism.toml', remediation: 'Fix prism.toml; it is deny by default and holds no secret.' }));
      refused = true;
    }
  }
  let dir = null;
  if (!refused) {
    try {
      dir = resolve(root, lexleanProjectDir(root, manifest?.model?.source ?? null, explicit ?? null));
    } catch (error) {
      if (!(error instanceof PrismError)) throw error;
      diagnostics.push(diagnostic({ code: error.code, message: error.message, remediation: 'Run npx prism-code@latest init <dir> to scaffold a project, or name the model with --project <dir>.' }));
      refused = true;
    }
  }
  return { root, dir, manifest, diagnostics, refused };
}

/** `{ checked: false, reason }` when every error of the report is that no verdict was reached; a failure beside it is the report's answer. */
const unread = (diagnostics) => {
  const errors = diagnostics.filter((d) => d.severity === 'error');
  const why = errors.map((d) => notChecked(d.code, d.message));
  return why.length > 0 && why.every((w) => w.checked === false) ? why[0] : {};
};
const report = (command, started, ok, summary, diagnostics) => ({ schema: REPORT_SCHEMA, ok, ...(ok ? {} : unread(diagnostics)), command, durationMs: Date.now() - started, summary, diagnostics });
const answer = (command, started, code, summary, diagnostics) => {
  const said = report(command, started, code === EXIT.OK, summary, diagnostics);
  const broken = said.checked === false && diagnostics.some((d) => d.severity === 'error' && BROKEN.has(d.code));
  return { code: broken ? EXIT.BROKEN : code, report: said };
};

/** The acceptance vectors the model states, `[{ request, response }]` as bytes, from its semantic snapshot; none when it states no text application. */
async function statedVectors(dir, env) {
  const { wasmSnapshot } = await import('./journey/lexlean-wasm.mjs');
  const { modelProgram } = await import('./journey/model-eval.mjs');
  const taken = await wasmSnapshot(dir, { env });
  if (!taken.ok) return [];
  try {
    return modelProgram(taken.snapshot).application.acceptanceVectors;
  } catch {
    return [];
  }
}

/** The acceptance vectors a semantic snapshot states, as statedVectors reads them; none when it states no text application. */
async function vectorsOf(snapshot) {
  const { modelProgram } = await import('./journey/model-eval.mjs');
  try {
    return modelProgram(snapshot).application.acceptanceVectors;
  } catch {
    return [];
  }
}

/** How many unreached branches a report names; the rest are counted. */
const BRANCHES_NAMED = 5;

/**
 * The model's examples as its rules answer them now (journey/examples.mjs): `{ ran, stated, theorems }`, whether it
 * states any and how many theorems it does; null when LexLean refuses the model or was refused its memory. `engine.examples`
 * stands in for tests.
 */
async function examplesNow(project, reused, { env, engine }) {
  if (engine) return engine.examples?.() ?? null;
  try {
    const { snapshot } = reused ?? (await (await import('./journey/lexlean-wasm.mjs')).wasmSnapshot(project.dir, { env }));
    if (!snapshot) return null;
    const { hasExamples, runExamples } = await import('./journey/examples.mjs');
    return { ran: runExamples(snapshot), stated: hasExamples(snapshot), theorems: snapshot.modules.flatMap((m) => m.semantic.declarations).filter((d) => d.kind === 'theorem').length };
  } catch (error) {
    if (error.code !== 'lexlean.wasm-memory') throw error;
    return null;
  }
}

/** The examples answered otherwise than stated. One the evaluator could not answer is not among them: that shows no mistake. */
const disagreeing = (examples) => (examples?.ran?.failed ?? []).filter((v) => v.answered !== null);
const disagreement = (v) => `for the request ${v.request} vector ${v.index + 1} states ${v.stated}, and the rules answer ${v.answered}`;

/**
 * The model's examples as its rules answer them now (journey/examples.mjs), for the report. One answered otherwise than
 * stated is an error, whether or not the theorems are proved: `build` refuses that model, so `check` does too. One the
 * quick evaluator could not answer shows no mistake, so with every theorem proved it is only a warning.
 */
function exampleReport({ ran, stated }, { proved, write }) {
  // A build that goes on replays every example through the app, so there nothing is left unsaid.
  const replayed = proved && write;
  const unread = (message) => diagnostic({ code: 'examples.unread', severity: 'warning', message, remediation: 'Nothing is known here of the examples not run; build replays every one through the app.' });
  if (!ran) return stated && !replayed ? { summary: null, diagnostics: [unread('The examples were not run here: this model uses a form the quick evaluator does not cover')] } : null;
  const diagnostics = replayed ? [] : ran.failed.map((v) => diagnostic({
    code: 'eval.vector', severity: proved && v.answered === null ? 'warning' : 'error',
    message: `Example ${v.index + 1}, ${v.request}: the model states ${v.stated}, and its rules now answer ${v.answered ?? `nothing (${v.fault})`}`,
    remediation: 'Correct the rule, or the example if the new answer is the one you mean.',
  }));
  for (const b of (ran.branches ?? []).slice(0, BRANCHES_NAMED)) diagnostics.push(diagnostic({
    code: 'examples.branch', severity: 'warning',
    message: `No example reaches ${b.definition} where ${b.when}: a mistake there can go unseen unless a theorem states it`,
    remediation: 'Add an acceptance vector whose request gets there, or a theorem that says what must hold.',
  }));
  if (ran.run < ran.total && !replayed) diagnostics.push(unread(`${ran.total - ran.run} of ${ran.total} examples were not run here: together they pass the quick evaluator's limit`));
  const more = (ran.branches?.length ?? 0) - BRANCHES_NAMED;
  if (more > 0) diagnostics.push(diagnostic({ code: 'examples.branch', severity: 'warning', message: `${more} more branch${more === 1 ? '' : 'es'} no example reaches`, remediation: 'summary.examples.branches in --json lists them all.' }));
  return { summary: { total: ran.total, run: ran.run, passed: ran.passed, branches: ran.branches }, diagnostics };
}

/** Check then prove, on `session`. Resolves `{ code, summary, diagnostics }`; `code` is null when both passed. */
async function gate(project, session, { env, log, engine, write = false, reused = null, times = {} }) {
  const { check, prove } = engine ?? (await import('./journey/engine.mjs'));
  const summary = { modulesChecked: sourceFiles(project.dir).length, lexiconEntriesBound: lexiconEntries(project.dir), theoremsDeclared: 0, theoremsVerified: 0, contractViolations: 0 };
  const diagnostics = [...project.diagnostics];
  // The template contract's ratchet (contract.mjs), when this is a template workspace: the project's own folder, its
  // root, or the folder above the model. Its violations are reported with the model's, and fail the gate with exit 1.
  const root = contractRoot(project.root, project.dir, dirname(project.dir));
  // `build` (template/2): CONFORMANCE.md is the register's generation, so build writes it before R1 judges it, as it
  // writes the app; `check` writes nothing and only compares.
  if (write && root && isContract2(root)) {
    try {
      writeConformance(root);
    } catch (error) {
      if (!(error instanceof PrismCodeError)) throw error;
    }
  }
  const contract = checkContract(root);
  const contractDiagnostic = (d) => ({ ...diagnostic({ code: d.code, message: d.message, file: d.file, remediation: d.remediation }), line: d.line, id: d.id ?? null });
  if (contract.applies) {
    Object.assign(summary, contract.summary);
    for (const d of contract.diagnostics) diagnostics.push(contractDiagnostic(d));
  }
  // The design gate (design/gate.mjs, DK-54): an app's own page is held to the design system. Its refusals are
  // reported with the model's, and fail the gate with exit 1, as a contract violation does.
  const design = await designDiagnostics(project.dir);
  // A warning is said and fails nothing.
  summary.designViolations = design.filter((d) => d.severity === 'error').length;
  diagnostics.push(...design);
  // A model whose inputs a past build judged (build-cache.mjs) is not checked or proved again: its theorems are the
  // ones that build's kernel judged, and its stated vectors are read from that build's snapshot.
  if (!reused) {
    const t0 = performance.now();
    const checked = await stoppable(() => check(project.dir, session, { env, log }));
    times.check = performance.now() - t0;
    if (!checked.ok) return { code: EXIT.REFUSED, summary, diagnostics: [...diagnostics, ...stepDiagnostics(checked, new PrismCodeError('model.unchecked', ''), project.dir)] };
  }
  // The examples need no proof, and show most mistakes at once. A build that would fail on one stops here, with the
  // theorems not judged and said to be; check says it now and goes on.
  const running = performance.now();
  const examples = await stoppable(() => examplesNow(project, reused, { env, engine }));
  if (examples) times.examples = performance.now() - running;
  const apart = disagreeing(examples);
  if (write && apart.length) {
    Object.assign(summary, { theoremsDeclared: examples.theorems, theoremsVerified: null, theoremsNotJudged: examples.theorems });
    const more = apart.length > 1 ? ` ${apart.length - 1} more example${apart.length === 2 ? ' differs' : 's differ'}.` : '';
    diagnostics.push(diagnostic({ ...coded(new PrismCodeError('build.vectors', `An example and the model's rules disagree: ${disagreement(apart[0])}.${more} The build stopped here, so ${examples.theorems} theorem${examples.theorems === 1 ? ' was' : 's were'} not judged.`)), remediation: 'Decide which one you meant, the rule or the example, and change that one, then build again.' }));
    return { code: EXIT.FAILED, summary, root, diagnostics };
  }
  for (const v of apart) log(`An example and the model's rules disagree: ${disagreement(v)}. Going on to the theorems.`);
  const proved = reused ? { ok: true, theorems: reused.theorems } : await stoppable(() => prove(project.dir, session, { stopAtBroken: write, env, log, times }));
  const judged = proved.theorems ?? proved.guarantees ?? [];
  summary.theoremsDeclared = judged.length;
  summary.theoremsVerified = proved.ok ? judged.length : judged.filter((t) => String(t.status).startsWith('proved')).length;
  const skipped = judged.filter((t) => t.skipped).length, remembered = reused ? 0 : judged.filter((t) => t.remembered).length;
  if (remembered) summary.theoremsRemembered = remembered;
  if (skipped) Object.assign(summary, { theoremsVerified: null, theoremsNotJudged: skipped });
  // Each theorem's answer with what it rests on. A long list of proved ones is only counted: a reader needs the others.
  const theorems = proved.theorems ?? [];
  if (theorems.length > 0) {
    summary.verdicts = counted(theorems);
    if (cutShort(theorems) > 0) summary.limitReached = cutShort(theorems);
    const few = summary.verdicts.proved <= PROVED_LISTED;
    summary.theorems = listed(theorems, few, reused !== null);
    if (!few) summary.provedNotListed = summary.verdicts.proved;
  }
  // --theorem-ms: each theorem's search and judging time, the slowest first.
  if (env.PRISM_THEOREM_MS) summary.theoremTimes = judged.map((t) => ({ name: t.theorem ?? t.name, searchMs: t.searchMs ?? null, kernelMs: t.ms ?? null, status: t.status })).sort((a, b) => (b.searchMs ?? 0) + (b.kernelMs ?? 0) - (a.searchMs ?? 0) - (a.kernelMs ?? 0));
  // R3 (template/2): every theorem a build ID names is stated by the model and proved, in this same check.
  const last = proved.ok ? [] : stepDiagnostics(proved, new PrismCodeError('proof.rejected', ''), project.dir);
  // Only of a model that was judged: with no verdict reached, the report says that and no more.
  const told = !examples || (!proved.ok && judged.length === 0) ? null : exampleReport(examples, { proved: proved.ok, write });
  if (told) {
    summary.examples = told.summary;
    last.push(...told.diagnostics.filter((d) => d.severity === 'error'));
    diagnostics.push(...told.diagnostics.filter((d) => d.severity === 'warning'));
  }
  let vectorsUnread = false;
  if (contract.applies) {
    // With no theorem judged and no verdict reached, nothing is known of the theorems the rows name.
    const unjudged = skipped > 0 || (!proved.ok && judged.length === 0 && notChecked(proved.code, '').checked === false);
    const named = unjudged ? { diagnostics: [] } : checkTheorems(root, new Map(judged.filter((t) => t.qualified).map((t) => [t.qualified, t])));
    for (const d of named.diagnostics) diagnostics.push(contractDiagnostic(d));
    summary.contractViolations += named.diagnostics.length;
    // R5 (template/2): every registered failure is the response of an acceptance vector the model states. build
    // replays every one of them, and refuses a build whose app answers one otherwise.
    // Only contract 2 registers failures; a template/1 workspace takes no second snapshot.
    let stated = [];
    try {
      if (isContract2(root) || existsSync(join(root, 'model', 'brief.toml'))) stated = reused ? await vectorsOf(reused.snapshot) : await statedVectors(project.dir, env);
    } catch (error) {
      // The vectors were not read, so nothing is said of the rows that need them; every other rule is still judged.
      if (error.code !== 'lexlean.wasm-memory') throw error;
      vectorsUnread = true;
      if (!last.some((d) => d.code === error.code)) last.push(diagnostic({ ...coded(error), remediation: 'Close other programs and run the same command again.' }));
    }
    const refused = isContract2(root) && !vectorsUnread ? checkRefusals(root, stated) : { diagnostics: [] };
    for (const d of refused.diagnostics) diagnostics.push(contractDiagnostic(d));
    summary.contractViolations += refused.diagnostics.length;
    // The brief (brief.mjs), when the workspace keeps one: every limit tested on both sides, no fact of the model held
    // by the page, every defect plantable. Its refusals fail the gate as a contract violation does.
    const { readBrief, checkBrief } = await import('./brief.mjs');
    const read = readBrief(root);
    const judgedBrief = read.brief ? checkBrief(root, read.brief, { requests: stated.map((v) => new TextDecoder().decode(v.request)), viewDir: join(project.dir, 'view') }) : [];
    const briefed = vectorsUnread ? judgedBrief.filter((d) => d.code !== 'brief.limit-untested') : judgedBrief;
    for (const d of [...read.diagnostics, ...briefed]) diagnostics.push(contractDiagnostic({ ...d, file: d.file }));
    summary.briefViolations = read.diagnostics.length + briefed.length;
    summary.contractViolations += summary.briefViolations;
  }
  // `last` holds what fails the gate here: theorems not proved, examples the rules answer otherwise, vectors not read.
  if (!proved.ok || last.length > 0) return { code: EXIT.FAILED, summary, root, diagnostics: [...diagnostics, ...last] };
  if (summary.contractViolations > 0 || summary.designViolations > 0) return { code: EXIT.FAILED, summary, root, diagnostics };
  return { code: null, summary, root, diagnostics, theorems };
}

/** Each theorem's answer with what it rests on; without `few`, of those not proved only. */
const listed = (theorems, few, kept) => theorems.filter((t) => !t.skipped).filter((t) => few || !String(t.status).startsWith('proved')).map((t) => ({ theorem: t.theorem ?? t.name, ...explained(t, { kept }) }));

/** What is wrong with the page of the app under `dir`, its files, its scripts and its design, as report diagnostics with paths from the working folder. */
async function designDiagnostics(dir) {
  if (!existsSync(join(dir, 'view', 'index.html'))) return [];
  const { checkDesign } = await import('./design/gate.mjs');
  const { pageLinks, unreadableScripts } = await import('./page-syntax.mjs');
  const files = (await import('./journey/lexlean-wasm.mjs')).projectFiles(dir);
  const unread = unreadableScripts(files).map((f) => ({ ...f, ...coded(new PrismCodeError('page.syntax', `This script cannot be read as JavaScript, so none of it runs: ${f.message}.`)), remediation: f.line ? 'Correct the script at the line named.' : 'Correct the script. Its line is not known: Node names none for a module.' }));
  const { missing, unnamed } = pageLinks(files);
  const absent = missing.map((f) => ({ ...f, ...coded(new PrismCodeError('page.missing', `The page names ${f.name}, which is not here${f.near ? `; ${f.near} is` : ''}. A browser goes on without it and says so only in its console.`)), remediation: f.near ? `Name ${f.near}, or add view/${f.name}.` : `Add view/${f.name}, or take the line that names it out.` }));
  const idle = unnamed.map((file) => ({ file, line: null, severity: 'warning', ...coded(new PrismCodeError('page.unnamed', 'No file of the page names this script, so nothing loads it.')), remediation: `Load it from view/index.html with its own <script src="${file.slice('view/'.length)}"></script>, or remove it.` }));
  return [...unread, ...absent, ...idle, ...checkDesign(files)].map((d) => diagnostic({ code: d.code, severity: d.severity, message: d.message, file: forward(relative(process.cwd(), join(dir, d.file)) || d.file), line: d.line, remediation: d.remediation }));
}

/**
 * What `work` answers for `command`, of the one text the project held from beginning to end (journey/one-text.mjs). A
 * project saved meanwhile gets no answer, passed or failed, and is told to be asked again. `work` is given that text;
 * a stand-in engine that reads nothing is given none.
 */
async function answerOfOneText(command, started, project, engine, work) {
  const { beginText, uncheckedError, unlessChanged, withOneText } = await import('./journey/one-text.mjs');
  const text = !engine || engine.keeps ? await unlessChanged(project.root, () => beginText(project.root, project.dir, { salt: 'sources=true' })) : undefined;
  const answered = text === null ? null : await unlessChanged(project.root, () => withOneText(text, () => work(text)));
  if (answered && text?.isChanged() !== true) return answered;
  return answer(command, started, EXIT.REFUSED, {}, [...project.diagnostics, diagnostic({ ...coded(uncheckedError()), remediation: 'Run the same command again.' })]);
}

/** `check`: the model checks and every theorem is proved. Writes nothing in the project. */
export async function modelCheck(path, { project: explicit = null, env = process.env, log = () => {}, engine = null } = {}) {
  const started = Date.now();
  const project = await openProject(path, explicit);
  if (project.refused) return answer('check', started, EXIT.REFUSED, {}, project.diagnostics);
  return answerOfOneText('check', started, project, engine, (text) => checkOf(project, text, { started, env, log, engine }));
}

/** `check` of an open project, whose files are `text`'s. */
async function checkOf(project, text, { started, env, log, engine }) {
  // A model whose inputs a past build judged (build-cache.mjs) is not checked or proved again, as in build; the
  // contract and the design gate still judge the files as they are now.
  const cache = engine ? null : await import('./journey/build-cache.mjs');
  // The model is judged the same whether its build carries sources or not: either build's record serves.
  const keys = cache ? ['sources=true', 'sources=false'].map((salt) => cache.buildKeys(project.root, project.dir, { salt, read: text.keys.read }).model) : [];
  const key = keys.find((k) => cache.keptModel(project.dir, k)) ?? null;
  const kept = key ? cache.keptModel(project.dir, key) : null;
  if (kept) log(`The model is the one an earlier build judged (${key}): not checked or proved again.`);
  const times = {};
  const gated = await gate(project, readSession(project.dir), { env, log, engine, reused: kept, times });
  Object.assign(gated.summary, spentOn(times));
  // check writes nothing, the lock included: it says that build writes a stale lock again, unless LexLean's own
  // LLC0102 already says so, whose remedy names lock and build.
  const stale = !engine && !gated.diagnostics.some((d) => d.code === 'LLC0102') && (await lockIsStale(project.dir));
  const diagnostics = stale ? [...gated.diagnostics, diagnostic({ ...coded(new PrismCodeError('lock.stale', 'lexlean.lock is not the lock of the project as it is: lexlean.toml, a workspace file or a lexicon changed since it was written.')), file: 'lexlean.lock', remediation: 'prism-code build writes it again first, and keeps it only when LexLean accepts it; check writes nothing.' })] : gated.diagnostics;
  return answer('check', started, gated.code ?? EXIT.OK, kept ? { ...gated.summary, reused: { model: key }, guarantees: await guaranteesOf(project) } : gated.summary, diagnostics);
}

/** Bytes as the text they are, or as hex when they are not UTF-8. */
const shownBytes = (bytes) => {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    return `0x${Buffer.from(bytes).toString('hex')}`;
  }
};

/**
 * A string in the model's notation: printable ASCII as itself, `"` and `\` escaped, every other scalar as `\uXXXX`.
 * The notation's escape takes four hexadecimal digits and a surrogate is no scalar, so a character above U+FFFF has
 * no spelling: null then.
 */
function lexString(text) {
  let out = '"';
  for (const c of text) {
    const point = c.codePointAt(0);
    if (point > 0xffff) return null;
    out += c === '"' || c === '\\' ? `\\${c}` : point >= 0x20 && point <= 0x7e ? c : `\\u${point.toString(16).padStart(4, '0')}`;
  }
  return `${out}"`;
}

/** The acceptance vector for `request` answered by `bytes`, in the model's own notation; null when the notation cannot write it. */
export function vectorText(request, bytes) {
  let response;
  try {
    response = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    return null;
  }
  const [asked, answered] = [lexString(request), lexString(response)];
  if (asked === null || answered === null) return null;
  return `(record Foundation.View.Text.V1.Model::AcceptanceVector {request := (prim utf8_encode ${asked} : Bytes), response := (prim utf8_encode ${answered} : Bytes)})`;
}

/**
 * `eval`: what the model on disk answers, before anything is built. Each request runs on a fresh instance of the
 * model's own program (journey/model-eval.mjs, the meaning a built guest is held to), so an author can write an
 * acceptance vector from the answer the rules give, and read it, rather than work it out by hand. With `vectors`,
 * every example the model states is run too, and each says whether the model still answers it as stated: the list to
 * review after a rule changed. With `asVector`, each answer comes with the vector to paste. Proves nothing and writes
 * nothing; `check` and `build` remain the gates.
 */
export async function modelEval(path, { project: explicit = null, requests = [], vectors = false, asVector = false, env = process.env } = {}) {
  const started = Date.now();
  const project = await openProject(path, explicit);
  if (project.refused) return answer('eval', started, EXIT.REFUSED, {}, project.diagnostics);
  const { wasmSnapshot } = await import('./journey/lexlean-wasm.mjs');
  const { modelProgram } = await import('./journey/model-eval.mjs');
  const taken = await wasmSnapshot(project.dir, { env });
  if (!taken.ok) {
    return answer('eval', started, EXIT.REFUSED, {}, [diagnostic({ ...coded(new PrismCodeError('eval.model', 'LexLean refused the model, so it has no program to run.')), remediation: 'Run prism-code check, fix what it names, then ask again.' })]);
  }
  let program;
  try {
    program = modelProgram(taken.snapshot);
  } catch (error) {
    return answer('eval', started, EXIT.REFUSED, {}, [diagnostic({ code: error.code ?? 'eval.model', message: error.message, remediation: 'The model states no text application this evaluator runs; check its application record.' })]);
  }
  const run = (bytes) => {
    const at = performance.now();
    try {
      const out = program.dispatch(bytes);
      return { response: shownBytes(out), bytes: out, ms: Math.round((performance.now() - at) * 1000) / 1000 };
    } catch (error) {
      return { fault: `${error.code ?? 'eval.fault'}: ${error.message}`, ms: Math.round((performance.now() - at) * 1000) / 1000 };
    }
  };
  const answers = requests.map((request) => {
    const { bytes, ...said } = run(new TextEncoder().encode(request));
    // --as-vector: the answer as the acceptance vector to paste into the model, once the author has read and agreed.
    const vector = asVector && !said.fault ? vectorText(request, bytes) : undefined;
    return { request, ...said, ...(vector !== undefined ? { vector } : {}) };
  });
  const stated = vectors
    ? program.application.acceptanceVectors.map((v, index) => {
        const got = run(v.request);
        const passed = got.bytes !== undefined && Buffer.from(got.bytes).equals(Buffer.from(v.response));
        return { index, request: shownBytes(v.request), stated: shownBytes(v.response), ...(passed ? {} : { answered: got.response ?? null, fault: got.fault }), passed };
      })
    : null;
  const faults = answers.filter((a) => a.fault).length;
  const failing = stated ? stated.filter((v) => !v.passed).length : 0;
  const summary = { answers, ...(stated ? { vectors: stated, vectorsPassed: stated.length - failing, vectorsTotal: stated.length } : {}) };
  const diagnostics = [
    ...answers.filter((a) => a.fault).map((a) => diagnostic({ code: 'eval.fault', message: `${JSON.stringify(a.request)}: ${a.fault}`, remediation: 'The model did not answer this request; a total function answers every one, a refusal included.' })),
    ...(stated ?? []).filter((v) => !v.passed).map((v) => diagnostic({ code: 'eval.vector', message: `Acceptance vector ${v.index} states ${JSON.stringify(v.stated.slice(0, 80))}, and the model answers ${JSON.stringify(String(v.answered ?? v.fault).slice(0, 80))}.`, remediation: 'Change the rule or the example in the model; the answer above is what the rule gives now.' })),
  ];
  return answer('eval', started, faults + failing === 0 ? EXIT.OK : EXIT.FAILED, summary, diagnostics);
}

/**
 * `lock`: write the project's lexlean.lock again after the project changed, or with `check` only say whether it is
 * current. The lock is proposed here (journey/relock.mjs) and judged by LexLean, which checks it byte for byte as
 * `lexlean lock --check`: nothing is written unless LexLean accepts it as the lock it would have written itself.
 */
export async function modelLock(path, { project: explicit = null, check = false, toolchain = false, env = process.env } = {}) {
  const started = Date.now();
  const project = await openProject(path, explicit);
  if (project.refused) return answer('lock', started, EXIT.REFUSED, {}, project.diagnostics);
  if (toolchain) return moveLock(project, started, env);
  const { runLexleanWasm } = await import('./journey/lexlean-wasm.mjs');
  const saved = check ? [] : await savedAsRead(project.dir);
  let candidate;
  try {
    candidate = await proposedLock(project.dir);
  } catch (error) {
    if (!(error instanceof PrismCodeError)) throw error;
    return answer('lock', started, EXIT.REFUSED, {}, [...project.diagnostics, diagnostic({ code: error.code, message: error.message, file: 'lexlean.toml', remediation: 'Change what the message names, then run prism-code lock again; never edit the lock by hand.' })]);
  }
  const file = join(project.dir, candidate.lockfile);
  const held = existsSync(file) ? readFileSync(file, 'utf8') : null;
  const summary = { lockfile: forward(relative(process.cwd(), file) || file), current: held === candidate.text, written: false, ...(saved.length > 0 ? { lineEndings: saved } : {}), packages: (candidate.text.match(/^\[\[package\]\]$/gm) ?? []).length };
  const staleLock = () => answer('lock', started, EXIT.FAILED, summary, [...project.diagnostics, diagnostic({ ...coded(new PrismCodeError('lock.stale', `${candidate.lockfile} is not the lock of the project as it is: lexlean.toml, a workspace file or a lexicon changed since it was written.`)), file: summary.lockfile, remediation: 'Run prism-code lock, which writes it again and has LexLean check it.' })]);
  if (!summary.current && check) return staleLock();
  // LexLean is the judge of a lock, the one on disk as much as one proposed here.
  const judge = (c) => runLexleanWasm(project.dir, ['--diagnostic-format', 'json', 'lock', '--check'], { env, files: [...(c.files ?? []), [`/${c.lockfile}`, new TextEncoder().encode(c.text)]] });
  let judged = await judge(candidate);
  // Which lock is kept, and whether it is written, is model/lock-rule's to say. A lock can be damaged and still read, by
  // one wrong character in a hash LexLean alone writes; then the one proposed anew is judged too.
  const first = one(judged.exit === 0);
  const facts = { ...(candidate.files ? { heldAccepted: 0, sameToolchain: 1, anewAccepted: first } : { heldAccepted: first, sameToolchain: 0, anewAccepted: 0 }), current: one(summary.current), checkOnly: one(check) };
  if (choice(facts) === LOCK.REFUSED && !candidate.files) {
    const anew = await lockAnew(project.dir);
    const again = anew && anew.text !== candidate.text ? await judge(anew) : null;
    Object.assign(facts, { sameToolchain: one(anew), anewAccepted: one(again?.exit === 0) });
    if (choice(facts) === LOCK.ANEW) {
      candidate = anew;
      judged = again;
      summary.current = held === candidate.text;
      facts.current = one(summary.current);
    }
  }
  if (choice(facts) === LOCK.REFUSED) {
    let said = [];
    try {
      said = JSON.parse(judged.stdout.toString()).diagnostics ?? [];
    } catch {
      // LexLean gave no command result; its exit code is the answer.
    }
    const why = said.map((d) => `${d.code}: ${d.message}`).join('; ') || `LexLean exited ${judged.exit}`;
    return answer('lock', started, EXIT.REFUSED, summary, [...project.diagnostics, diagnostic({ ...coded(new PrismCodeError('lock.refused', `LexLean does not accept the lock this command would write (${why}), so nothing was written.`)), file: summary.lockfile, remediation: 'The project needs something this command does not lock; the message says what LexLean found.' })]);
  }
  if (check && !summary.current) return staleLock();
  if (writes(facts)) {
    writeFileSync(file, candidate.text);
    summary.written = true;
  }
  return answer('lock', started, EXIT.OK, summary, project.diagnostics);
}

/**
 * `lock --toolchain`: move the project to the Lean toolchain of the template this package carries (relock.mjs,
 * `moveToToolchain`), as Prism IDE offers when LexLean names another toolchain (LLC0101). The lock's toolchain heads
 * are LexLean's own, so they are the template's; the moved `lexlean.toml`, `lean-toolchain` and lock are written only
 * when LexLean, checking the lock with them, accepts it.
 */
async function moveLock(project, started, env) {
  const { moveToToolchain } = await import('./journey/relock.mjs');
  const { projectFiles, runLexleanWasm } = await import('./journey/lexlean-wasm.mjs');
  const { templateToolchain } = await import('./journey/template.mjs');
  const reference = templateToolchain();
  let changed;
  try {
    changed = moveToToolchain(projectFiles(project.dir), reference);
  } catch (error) {
    if (!(error instanceof PrismCodeError)) throw error;
    return answer('lock', started, EXIT.REFUSED, { toolchain: reference.toolchain }, [...project.diagnostics, diagnostic({ code: error.code, message: error.message, file: 'lexlean.toml', remediation: 'Change what the message names, then run prism-code lock --toolchain again; never edit the lock by hand.' })]);
  }
  const moved = [...changed].map(([p, body]) => [p, new TextEncoder().encode(body)]);
  const summary = { toolchain: reference.toolchain, moved: moved.map(([p]) => p).sort(), written: false };
  const judged = await runLexleanWasm(project.dir, ['--diagnostic-format', 'json', 'lock', '--check'], { env, files: moved.map(([p, b]) => [`/${p}`, b]) });
  if (judged.exit !== 0) {
    let said = [];
    try {
      said = JSON.parse(judged.stdout.toString()).diagnostics ?? [];
    } catch {
      // LexLean gave no command result; its exit code is the answer.
    }
    const why = said.map((d) => `${d.code}: ${d.message}`).join('; ') || `LexLean exited ${judged.exit}`;
    return answer('lock', started, EXIT.REFUSED, summary, [...project.diagnostics, diagnostic({ ...coded(new PrismCodeError('lock.refused', `LexLean does not accept the project moved to ${reference.toolchain} (${why}), so nothing was written.`)), file: 'lexlean.lock', remediation: 'The project needs something this command does not lock; the message says what LexLean found.' })]);
  }
  for (const [p, b] of moved) writeFileSync(join(project.dir, p), b);
  summary.written = true;
  return answer('lock', started, EXIT.OK, summary, project.diagnostics);
}

const one = (x) => (x ? 1 : 0);

/** Save the project's text as LexLean reads it (journey/line-endings.mjs); the paths that were not so. */
async function savedAsRead(dir) {
  const { projectFiles } = await import('./journey/lexlean-wasm.mjs');
  const { saveAsLexLeanReads } = await import('./journey/line-endings.mjs');
  return saveAsLexLeanReads(dir, projectFiles(dir));
}

/** The same for the files beside the model, before the manifest among them is read. */
async function rootSavedAsRead(path) {
  const { rootFiles, saveAsLexLeanReads } = await import('./journey/line-endings.mjs');
  const root = resolve(path ?? '.');
  return existsSync(join(root, 'prism.toml')) ? saveAsLexLeanReads(root, rootFiles(root)) : [];
}

/**
 * The lock for the project as if it had none, proposed from the one this package ships: `{ lockfile, text, files }`,
 * `files` the project with that lock's shipped lexicon among them; or null when none can be proposed so. Only for a
 * project on the toolchain of the shipped lock: moving to it is `lock --toolchain`, which the caller asks for.
 */
async function lockAnew(dir) {
  const { lockCandidate, withShippedLexicon } = await import('./journey/relock.mjs');
  const { projectFiles } = await import('./journey/lexlean-wasm.mjs');
  const { shippedLexicon, templateToolchain } = await import('./journey/template.mjs');
  const { lock, toolchain } = templateToolchain();
  const read = projectFiles(dir);
  const here = read.get('/lean-toolchain');
  if (!here || new TextDecoder().decode(here).trim() !== toolchain) return null;
  read.set('/lexlean.lock', new TextEncoder().encode(lock));
  const files = withShippedLexicon(read, shippedLexicon);
  try {
    const candidate = lockCandidate(files);
    return candidate.lockfile === 'lexlean.lock' ? { ...candidate, files } : null;
  } catch (error) {
    if (!(error instanceof PrismCodeError)) throw error;
    return null;
  }
}

/** The lock the project's files call for (journey/relock.mjs): from the lock it holds, else, when that one cannot be read as a lock, anew. */
async function proposedLock(dir) {
  const { lockCandidate } = await import('./journey/relock.mjs');
  const { projectFiles } = await import('./journey/lexlean-wasm.mjs');
  const { templateToolchain } = await import('./journey/template.mjs');
  try {
    return lockCandidate(projectFiles(dir), { seed: () => templateToolchain().lock });
  } catch (error) {
    const anew = error instanceof PrismCodeError ? await lockAnew(dir) : null;
    if (!anew) throw error;
    return anew;
  }
}

/** Whether the project's lock differs from the one its files give now; false when no lock can be proposed here. */
async function lockIsStale(dir) {
  let candidate;
  try {
    candidate = await proposedLock(dir);
  } catch {
    return false;
  }
  const file = join(dir, candidate.lockfile);
  return !existsSync(file) || readFileSync(file, 'utf8') !== candidate.text;
}

/** What a build wrote, from the session: `{ kind, path, source }`, or null. */
function builtOf(session) {
  const holo = session.status.built;
  if (holo?.path) return { kind: 'holo', path: holo.path, source: holo.text, page: holo.page ?? null, pageKind: holo.pageKind ?? 'generated', address: holo.address };
  const rule = session.status.ruleApp;
  if (rule?.path) return { kind: 'rule-app', path: rule.path, source: session.status.lastBuild?.text ?? null, address: rule.address };
  return null;
}

/** Each step a report times, in the order it runs, as a reader sees it. What none of them covers is said as the rest. */
const STEPS = { check: 'check the model', examples: 'run the examples', open: "open Lean's kernel", break: 'look for a breaking input', find: 'find proofs', judge: 'judge proofs', write: 'write the app' };
const whole = (times) => Object.fromEntries(Object.keys(STEPS).filter((s) => times[s] !== undefined).map((s) => [s, Math.round(times[s])]));
/** A report's `times`, and its `proofs`: how many were kept, each judged again in this run, how many of those were refused, and how many were searched for. */
const spentOn = (times) => ({ times: whole(times), ...(times.proofs ? { proofs: Object.fromEntries(Object.entries(times.proofs).map(([how, names]) => [how, names.size])) } : {}) });
/** Where the time of a report went: the steps of a tenth of a second or more, and the rest. Null for a quick one. */
function timesLine(times, total) {
  const seconds = (ms) => `${(ms / 1000).toFixed(1)} s`;
  const steps = Object.entries(times).filter(([s, ms]) => STEPS[s] && ms >= 100);
  const rest = total - Object.values(times).reduce((n, ms) => n + ms, 0);
  return steps.length ? [...steps.map(([s, ms]) => `${STEPS[s]} ${seconds(ms)}`), ...(rest >= 100 ? [`the rest ${seconds(rest)}`] : [])].join(', ') : null;
}

/** A kept build's summary, its answers said to be kept: nothing was judged in this run. */
const asKept = (summary) => (summary.theorems ? { ...summary, theorems: summary.theorems.map((t) => ({ ...t, when: t.when && WHEN[2] })) } : summary);

/** Whether the holo on disk is still the bytes the build named, by their label. */
const isAsBuilt = (built) => kappa(new Uint8Array(readFileSync(built.path))) === built.address;

/** `{ holospace }` for a built holo: the link to its own holospace and the file that page asks for; else nothing. */
function holospaceMember(built, file) {
  const holospace = built.holo ? holospaceOf(built.address, file) : null;
  return holospace ? { holospace } : {};
}

/**
 * `build`: check, then write the app. `out` also copies what was written into that folder. A holo carries the
 * files that decide its model unless `sources` is false (`--no-sources`).
 */
export async function modelBuild(path, { project: explicit = null, out = null, sources = true, env = process.env, log = () => {}, engine = null, mended = null } = {}) {
  const started = Date.now();
  // A lock this build wrote again is said in its report: `lock` as { lockfile, written, packages }.
  let lock = mended;
  const wrote = ({ summary: { lockfile, written, packages } }) => (written ? { lockfile, written, packages } : null);
  const beside = engine ? [] : await rootSavedAsRead(path);
  const project = await openProject(path, explicit);
  if (project.refused) return answer('build', started, EXIT.REFUSED, {}, project.diagnostics);
  const saved = engine ? [] : [...beside, ...(await savedAsRead(project.dir))];
  if (saved.length > 0) log(`${saved.join(', ')}: saved again with the line endings LexLean reads; nothing else in ${saved.length === 1 ? 'it' : 'them'} changed.`);
  // A lock that is not the project's as it is now is written again first, as `prism-code lock` writes it: proposed
  // here, kept only when LexLean accepts it. A lock LexLean refuses stops the build with LexLean's reason.
  if (!engine && (await lockIsStale(project.dir))) {
    const relocked = await modelLock(path, { project: explicit, env });
    if (relocked.code !== EXIT.OK) return answer('build', started, relocked.code, relocked.report.summary, relocked.report.diagnostics);
    lock = wrote(relocked.report);
    log(`${relocked.report.summary.lockfile} was not the lock of the project as it is; it is written again, and LexLean accepted it.`);
  }
  const session = readSession(project.dir);
  // Nothing unchanged runs again (build-cache.mjs): the same inputs answer the kept build, whose holo must still be the
  // bytes of its label; the same model with a new page reuses the judged model and writes only the holo. A stand-in
  // engine (tests) is never given what a real one kept.
  const cache = await import('./journey/build-cache.mjs');
  // The one reading its keys name is the text this build is of; every later one is held to it (one-text.mjs).
  const { beginText, changedError, unlessChanged, withOneText } = await import('./journey/one-text.mjs');
  const times = {};
  const notOneText = (summary = {}) => answer('build', started, EXIT.REFUSED, { ...lock, ...summary, ...spentOn(times) }, [...project.diagnostics, diagnostic({ ...coded(changedError()), remediation: 'Run the same command again.' })]);
  const text = !engine || engine.keeps ? await unlessChanged(project.root, () => beginText(project.root, project.dir, { salt: `sources=${sources}` })) : undefined;
  if (text === null) return notOneText();
  const keys = text?.keys;
  const changed = () => text?.isChanged() === true;
  const source = sourceDigest(project.dir, text?.files);
  const hit = keys ? cache.keptBuild(project.dir, keys.build) : null;
  if (hit) {
    const root = contractRoot(project.root, project.dir, dirname(project.dir));
    if (root && isContract2(root)) {
      try {
        writeConformance(root);
      } catch (error) {
        if (!(error instanceof PrismCodeError)) throw error;
      }
    }
    log(`Every input is the one the build named ${keys.build} read, and its holo is still ${hit.address}: nothing ran again.`);
    let artifact = hit.holo;
    if (out) {
      mkdirSync(resolve(out), { recursive: true });
      artifact = join(resolve(out), basename(hit.holo));
      copyFileSync(hit.holo, artifact);
    }
    session.status.lastBuild = { text: source, result: { ok: true, address: hit.address } };
    writeSession(project.dir, session);
    return answer('build', started, EXIT.OK, { ...lock, ...asKept(hit.summary), artifact: forward(relative(process.cwd(), artifact) || artifact), reused: { build: keys.build } }, hit.diagnostics);
  }
  const kept = keys ? cache.keptModel(project.dir, keys.model) : null;
  const ofOneText = (work) => unlessChanged(project.root, () => withOneText(text, work));
  const gated = await ofOneText(() => gate(project, session, { env, log, engine, write: true, reused: kept, times }));
  if (!gated) return notOneText();
  if (gated.code !== null) {
    if (changed()) return notOneText();
    // A lock can read and still hold a wrong hash, which only LexLean sees. It is mended once, as `lock` mends it.
    if (!engine && !mended && gated.diagnostics.some((d) => d.code === 'LLC0102' || /lexlean\.lock$/.test(d.file ?? ''))) {
      const relocked = await modelLock(path, { project: explicit, env });
      if (relocked.report.summary.written) {
        log(`${relocked.report.summary.lockfile} was not a lock LexLean accepts; it is written again, and LexLean accepted it.`);
        return modelBuild(path, { project: explicit, out, sources, env, log, mended: wrote(relocked.report) });
      }
    }
    return answer('build', started, gated.code, { ...lock, ...gated.summary, ...spentOn(times) }, gated.diagnostics);
  }
  const { build } = engine ?? (await import('./journey/engine.mjs'));
  const built = await ofOneText(() => build(project.dir, session, { env, log, sources, root: project.root, times, ...(kept ? { reuse: kept } : {}) }));
  if (!built || changed()) {
    delete session.status.lastBuild;
    writeSession(project.dir, session);
    return notOneText(gated.summary);
  }
  if (built.ok) session.status.lastBuild = { text: source, result: { ok: true, address: built.address } };
  writeSession(project.dir, session);
  const summary = { ...gated.summary, ...(built.vectors ? { vectorsPassed: built.vectors.passed, vectorsTotal: built.vectors.total } : {}), ...(built.carries ? { carries: built.carries } : {}), ...(built.page ? { page: built.page } : {}), ...(built.design ? { design: { components: built.design.components.length, sheet: built.design.sheet, runtime: built.design.runtime } } : {}) };
  // What the gate remembered, the record has the kernel judge again: the build says what it did last.
  if (built.ok && built.judgedNow && summary.theoremsRemembered) {
    delete summary.theoremsRemembered;
    if (summary.theorems) summary.theorems = listed(gated.theorems.map((t) => ({ ...t, remembered: false })), !summary.provedNotListed, false);
  }
  if (!built.ok) return answer('build', started, EXIT.FAILED, { ...lock, ...summary, ...spentOn(times) }, [...gated.diagnostics, ...stepDiagnostics(built, new PrismCodeError('build.failed', ''))]);
  const written = built.holo ?? built.app;
  let artifact = written;
  if (out) {
    mkdirSync(resolve(out), { recursive: true });
    artifact = join(resolve(out), basename(written));
    copyFileSync(written, artifact);
  }
  const weight = /\.holo$/i.test(written) ? holoWeight(readFileSync(written)) : null;
  const done = { ...summary, ...holospaceMember(built, forward(relative(process.cwd(), artifact) || artifact)), artifact: forward(relative(process.cwd(), artifact) || artifact), address: built.address, bytes: built.bytes ?? statSync(written).size, ...(weight ? { weight } : {}), site: built.site ? forward(relative(process.cwd(), built.site) || built.site) : null };
  if (keys) {
    if (built.kept) cache.keepModel(project.dir, keys.model, built.kept);
    done.guarantees = await guaranteesOf(project);
    cache.keepBuild(project.dir, keys.build, { holo: resolve(written), address: built.address, summary: done, diagnostics: gated.diagnostics });
  }
  // Not kept with the build: a later run that reuses it writes no lock.
  return answer('build', started, EXIT.OK, { ...lock, ...done, ...spentOn(times), ...(kept ? { reused: { model: keys.model } } : {}) }, gated.diagnostics);
}

/**
 * What `build` last wrote for the project, when it is still the build of the model as it is on disk: `{ kind, path,
 * address }`, or null when nothing is built, the sources or the page changed since, or that build did not pass. `run` of a
 * project uses it to skip a build that would write the same bytes.
 */
export async function modelBuilt(path, { project: explicit = null } = {}) {
  const project = await openProject(path, explicit);
  if (project.refused) return null;
  const session = readSession(project.dir);
  const built = builtOf(session);
  if (!built || !built.address || !existsSync(built.path)) return null;
  const last = session.status.lastBuild;
  if (last?.result?.ok !== true || last.result.address !== built.address) return null;
  const source = sourceDigest(project.dir);
  if (built.source !== source || last.text !== source) return null;
  if (built.kind === 'holo' && ((built.page ?? null) !== pageDigest(project.dir) || !isAsBuilt(built))) return null;
  return { kind: built.kind, path: built.path, address: built.address };
}

/**
 * Load what was built and replay every acceptance vector on a fresh instance; for a holo, then prove it again
 * and read its sources again, from the holo alone. Resolves `{ summary, diagnostics, code }`.
 *
 * The summary's members are separate answers: `sealed` (the holo's bytes are the ones it names), `vectors` (it
 * answers its own examples), `reproved` (Lean's kernel just accepted a proof of every theorem its snapshot
 * states) and `sources` (LexLean, on the sources it carries, writes that snapshot). A holo that carries no proof
 * record or no sources reports that, and it fails only a policy that requires the claim; a record or sources
 * that are carried and do not hold fail the verification.
 */
async function replay(kind, path, { policy = null, env = process.env, log = () => {} } = {}) {
  const summary = { artifact: forward(relative(process.cwd(), path) || path), identitiesVerified: false, vectorsPassed: 0, vectorsTotal: 0 };
  const diagnostics = [];
  let app;
  let acceptance;
  try {
    if (kind === 'rule-app') {
      const { loadRuleApp } = await import('./journey/rule-app.mjs');
      app = await loadRuleApp(readFileSync(path));
      summary.identitiesVerified = true;
    } else {
      const { fromFile } = await import('./node.mjs');
      app = await fromFile(path);
      summary.identitiesVerified = app.identities.verified === true;
    }
    acceptance = await app.acceptance();
  } catch (error) {
    if (!(error instanceof PrismError) && !error.code) throw error;
    return { code: EXIT.FAILED, summary, diagnostics: [diagnostic({ code: error.check ?? error.code, message: error.message, file: summary.artifact, remediation: 'The artifact is refused as it is. Build it again from the model; never edit its bytes.' })] };
  }
  summary.vectorsPassed = acceptance.passed;
  summary.vectorsTotal = acceptance.total;
  summary.sealed = { passed: summary.identitiesVerified };
  summary.vectors = { passed: acceptance.total > 0 && acceptance.failed.length === 0, replayed: acceptance.passed, total: acceptance.total };
  if (!summary.identitiesVerified) diagnostics.push(diagnostic({ ...coded(new PrismCodeError('holo.identities', 'The identities the holo states are not the identities of its bytes.')), file: summary.artifact, remediation: 'Build it again from the model.' }));
  if (acceptance.total === 0) diagnostics.push(diagnostic({ ...coded(new PrismCodeError('vectors.none', 'The artifact carries no acceptance vector, so nothing was replayed.')), file: summary.artifact, remediation: 'State examples in the model: one for every accepted path and every typed error.' }));
  for (const f of acceptance.failed.slice(0, 12)) diagnostics.push(diagnostic({ ...coded(new PrismCodeError('vectors.failed', `Acceptance vector ${f.index} answers otherwise than the model states.`)), file: summary.artifact, remediation: 'Repair the rule or the example in the model, then build again.' }));
  // The assurance level is reported, and judged only when the caller names a policy: a holo built in this
  // process carries no signed statement, so its level is what its own bytes support.
  if (kind === 'holo') {
    const { check } = await import('./check.mjs');
    const { relexHere, reproveHere } = await import('./journey/reprove-here.mjs');
    const { proofRecordOf } = await import('./journey/proof-record.mjs');
    const carried = proofRecordOf(new Uint8Array(readFileSync(path)));
    // Why LexLean did not finish on the sources, when it did not: the verdict keeps only the reason (vendor/verify.mjs).
    let unfinished = null;
    const readAgain = relexHere({ env, log });
    // And why Lean's kernel did not open, when it did not.
    let unopened = null;
    const judgeAgain = reproveHere({ env, log });
    const reprove = async (holoBytes) => {
      const judged = await judgeAgain(holoBytes);
      unopened = judged.code ?? null;
      return judged;
    };
    const relex = async (holoBytes) => {
      const read = await readAgain(holoBytes);
      unfinished = read.code ?? null;
      return read;
    };
    try {
      const verdict = await check(path, { ...(policy ? { policy } : {}), reprove, relex });
      summary.level = verdict.level;
      summary.reproved = verdict.reproved;
      summary.sources = verdict.sources ?? { present: false, matchesSnapshot: null, semantic_id: null, lexlean: null, reason: 'The holo carries no sources object.' };
      // Sources LexLean could not read are not read again; nothing says they do not give the snapshot.
      if (unfinished === 'lexlean.wasm-memory') summary.sources = { ...summary.sources, matchesSnapshot: null };
      // A record the holo carries and the kernel does not bear out is a failure; a holo with none only says so.
      if (unopened === 'kernel.unavailable') {
        diagnostics.push(diagnostic({ ...coded(new PrismCodeError('kernel.unavailable', verdict.reproved?.reason ?? "Lean's kernel could not be opened.")), file: summary.artifact, remediation: 'Verify again once the kernel can be had. Nothing is said against the holo.' }));
      } else if ((carried.statement || carried.snapshot) && verdict.reproved?.passed !== true) {
        diagnostics.push(diagnostic({ ...coded(new PrismCodeError('verify.reproved', verdict.reproved?.reason ?? 'The holo was not proved again.')), file: summary.artifact, remediation: 'Build the holo again from its model; never edit its bytes.' }));
      }
      if (unfinished === 'lexlean.wasm-memory') {
        diagnostics.push(diagnostic({ ...coded(new PrismCodeError('lexlean.wasm-memory', `The sources the holo carries were not read again: ${verdict.sources.reason}`)), file: summary.artifact, remediation: 'Close other programs and verify again. Nothing is said against the holo.' }));
      } else if (verdict.sources?.present && verdict.sources.matchesSnapshot === false) {
        diagnostics.push(diagnostic({ ...coded(new PrismCodeError('verify.sources', verdict.sources.reason ?? "The sources the holo carries do not give its snapshot.")), file: summary.artifact, remediation: 'Build the holo again from its model; never edit its bytes.' }));
      }
      if (policy) {
        summary.policy = verdict.policy?.name ?? null;
        // A policy that refuses is always said. Its own reasons withhold no level; a refusal that rests on the evidence gives the evidence's.
        if (!verdict.passed) {
          const own = verdict.reasons.filter((r) => r.withholds === null);
          const why = own.length ? own : verdict.reasons.length ? verdict.reasons : [{ check: undefined, message: 'The holo does not meet the policy.' }];
          for (const r of why) diagnostics.push(diagnostic({ code: r.check, message: r.message, file: summary.artifact }));
        }
      }
    } catch (error) {
      if (!(error instanceof PrismError)) throw error;
      // No verdict was reached. That fails a policy, and it fails a holo that carries a record nothing then checked.
      if (policy || carried.statement || carried.snapshot) diagnostics.push(diagnostic({ code: error.check ?? error.code, message: error.message, file: summary.artifact }));
    }
  }
  return { code: diagnostics.some((d) => d.severity === 'error') ? EXIT.FAILED : null, summary, diagnostics };
}

/** `verify`: a holo, or a project and what `build` wrote for it. */
export async function modelVerify(target, { project: explicit = null, policy = null, env = process.env, log = () => {}, engine = null } = {}) {
  const started = Date.now();
  const path = resolve(target ?? '.');
  const info = existsSync(path) ? statSync(path) : null;
  if (!info) return answer('verify', started, EXIT.REFUSED, {}, [diagnostic({ ...coded(new PrismCodeError('load.path', `${path} does not exist`)), remediation: 'Name a holo, or a project directory.' })]);
  if (info.isFile()) {
    const kind = /\.rule-app\.json$/.test(path) ? 'rule-app' : 'holo';
    const replayed = await replay(kind, path, { policy, env, log });
    return answer('verify', started, replayed.code ?? EXIT.OK, replayed.summary, replayed.diagnostics);
  }
  const project = await openProject(path, explicit);
  if (project.refused) return answer('verify', started, EXIT.REFUSED, {}, project.diagnostics);
  return answerOfOneText('verify', started, project, engine, () => verifyOf(project, { started, policy, env, log, engine }));
}

/** `verify` of an open project: check it again, then judge what `build` wrote for it. */
async function verifyOf(project, { started, policy, env, log, engine }) {
  const session = readSession(project.dir);
  const gated = await gate(project, session, { env, log, engine });
  if (gated.code !== null) return answer('verify', started, gated.code, gated.summary, gated.diagnostics);
  const built = builtOf(session);
  if (!built || !existsSync(built.path)) {
    return answer('verify', started, EXIT.FAILED, gated.summary, [...gated.diagnostics, diagnostic({ ...coded(new PrismCodeError('verify.unbuilt', 'The model checks and is proved, and nothing is built from it yet.')), remediation: 'Run prism-code build, then verify again.' })]);
  }
  if (built.source !== sourceDigest(project.dir)) {
    return answer('verify', started, EXIT.FAILED, gated.summary, [...gated.diagnostics, diagnostic({ ...coded(new PrismCodeError('verify.stale', 'What is built is the build of an earlier model: the sources changed since.')), remediation: 'Run prism-code build, then verify again.' })]);
  }
  if (built.kind === 'holo' && (built.page ?? null) !== pageDigest(project.dir)) {
    return answer('verify', started, EXIT.FAILED, gated.summary, [...gated.diagnostics, diagnostic({ ...coded(new PrismCodeError('verify.stale', "What is built carries an earlier page: the files under view/ changed since.")), remediation: 'Run prism-code build, then verify again.' })]);
  }
  const replayed = await replay(built.kind, built.path, { policy, env, log });
  // A holo that verifies and is not the one this project's build wrote is another app: never reported as this one.
  if ((replayed.code ?? EXIT.OK) === EXIT.OK && built.kind === 'holo' && !isAsBuilt(built)) {
    return answer('verify', started, EXIT.FAILED, gated.summary, [...gated.diagnostics, diagnostic({ ...coded(new PrismCodeError('verify.stale', `The file at ${forward(relative(process.cwd(), built.path))} is not the holo this project's build wrote, ${built.address}.`)), remediation: 'Run prism-code build, then verify.' })]);
  }
  return answer('verify', started, replayed.code ?? EXIT.OK, { ...gated.summary, ...replayed.summary, address: built.address ?? null, ...(built.kind === 'holo' ? { page: built.pageKind } : {}) }, [...gated.diagnostics, ...replayed.diagnostics]);
}

/** How the model's theorems stand, in one line: a count of each answer, or that none was reached. */
function theoremsLine(s, ok) {
  if (s.theoremsDeclared === 0) return ok ? 'it states no theorem' : 'no theorem was judged, so nothing is known of them yet';
  const others = Object.entries(s.verdicts ?? {}).filter(([word, n]) => word !== 'proved' && n > 0).map(([word, n]) => `, ${n} ${word}`).join('');
  if (s.theoremsNotJudged) return `${s.theoremsNotJudged} of ${s.theoremsDeclared} theorems not judged: the build stopped at the first mistake found`;
  return `${s.theoremsVerified} of ${s.theoremsDeclared} theorems proved by Lean's kernel${s.reused ? ', in the earlier build named below' : s.theoremsRemembered ? `, ${s.theoremsRemembered === s.theoremsVerified ? 'all' : `${s.theoremsRemembered} of them`} remembered from an earlier run on this machine` : ' in this process'}${others}`;
}

/** The guarantees' standing for a project, as brief-cli.mjs counts it; null where there is no register or no kept build, or it cannot be read. */
async function guaranteesOf(project) {
  try {
    return await (await import('./brief-cli.mjs')).guaranteeCounts(project.root, project.dir);
  } catch {
    return null;
  }
}

/** The report as a person reads it. */
export function formatReport(r) {
  const lines = [`${r.ok ? 'ok      ' : r.checked === false ? 'not checked' : 'failed  '} ${r.command}, in ${r.durationMs} ms`];
  const s = r.summary;
  if (s.lockfile) lines.push(`  lock       ${s.lockfile}: ${s.written ? 'written again, and checked by LexLean' : s.current ? 'current, as LexLean checks it' : 'not current'}; ${s.packages} package${s.packages === 1 ? '' : 's'}`);
  if (s.lineEndings) lines.push(`  saved      ${s.lineEndings.join(', ')}: again, with the line endings LexLean reads; nothing else in them changed`);
  if (s.modulesChecked !== undefined) lines.push(`  model      ${s.modulesChecked} module${s.modulesChecked === 1 ? '' : 's'}; ${theoremsLine(s, r.ok)}`);
  // Those not proved are the report's errors below, each with its explanation; here are the ones that hold.
  for (const t of (s.theorems ?? []).filter((x) => x.verdict === 'proved')) lines.push(`  proved     ${t.theorem}: ${t.when}. ${t.reason.join(' ')}`);
  const went = s.times && timesLine(s.times, r.durationMs);
  if (went) lines.push(`  time       ${went}`);
  if (s.proofs?.kept || s.proofs?.refused) lines.push(`  proofs     ${s.proofs.kept} kept from before and judged again, ${s.proofs.searched} searched for${s.proofs.refused ? `, ${s.proofs.refused} kept and not accepted` : ''}`);
  if (s.guarantees) lines.push(`  guarantees ${s.guarantees.accepted} proved for a statement someone accepted, ${s.guarantees.notAccepted} proved and not accepted, ${s.guarantees.changed} proved with a statement changed since it was accepted${s.guarantees.ruleOnly ? `; ${s.guarantees.ruleOnly} about a rule, not the app's answer` : ''} (prism-code brief)`);
  if (s.idsRegistered !== undefined) lines.push(`  contract   ${s.idsRegistered} IDs, ${s.scenarios} scenarios, ${s.authorities} authorities, ${s.claims} claims; ${s.contractViolations} violation${s.contractViolations === 1 ? '' : 's'}`);
  if (s.artifact) lines.push(`  artifact   ${s.artifact}${s.address ? ` (${s.address})` : ''}`);
  if (s.weight) lines.push(`  size       ${weightLine(s.weight)}`);
  if (s.vectorsTotal !== undefined) lines.push(`  vectors    ${s.vectorsPassed} of ${s.vectorsTotal} acceptance vectors pass`);
  if (s.holospace) lines.push(...(s.holospace.run ? [`  holospace  ${s.holospace.run}: builds when the model changed, then opens the app in its own holospace on this machine`, `             or open ${s.holospace.link}`] : [`  holospace  open ${s.holospace.link}`]), `             and choose ${s.holospace.choose}: the app runs there, in its own holospace, in your browser`);
  if (s.identitiesVerified !== undefined) lines.push(`  identities ${s.identitiesVerified ? 'verified' : 'NOT verified'}${s.level ? `; assurance level ${s.level}` : ''}`);
  if (s.reproved) lines.push(`  reproved   ${s.reproved.passed ? `Lean's kernel accepted a proof of all ${s.reproved.theorems.length} theorems again, from the holo alone` : `NOT proved again: ${s.reproved.reason}`}`);
  if (s.sources) lines.push(`  sources    ${!s.sources.present ? 'not carried' : s.sources.matchesSnapshot === true ? "LexLean, on the sources the holo carries, writes its snapshot" : s.sources.matchesSnapshot === null ? `carried, not read again${s.sources.reason ? `: ${s.sources.reason}` : ''}` : `do NOT give the snapshot: ${s.sources.reason}`}`);
  if (s.reused?.build) lines.push(`  reused     every input is the one an earlier build read (${s.reused.build}), and its holo is unchanged: nothing ran again`);
  if (s.reused?.model) lines.push(`  reused     the model is the one an earlier build judged (${s.reused.model}): not checked or proved again${r.command === 'build' ? '; the holo was written with the new page' : ''}`);
  for (const a of s.answers ?? []) {
    lines.push(`  asked      ${JSON.stringify(a.request)}`, `  answered   ${a.fault ? `FAULT ${a.fault}` : JSON.stringify(a.response)} (${a.ms} ms)`);
    if (a.vector === null) lines.push('  vector     none: the request or answer is not text the notation can write (not UTF-8, or a character above U+FFFF)');
    else if (a.vector) lines.push(`  vector     ${a.vector}`);
  }
  if (s.carries) lines.push(`  carries    ${['snapshot', 'sources', 'proof'].map((member) => `${member === 'proof' ? 'proof record' : member} ${s.carries[member] ? 'yes' : 'no'}`).join(', ')}`);
  for (const d of r.diagnostics) {
    lines.push(`  ${d.severity === 'warning' ? 'warning' : 'error  '} ${d.file ? `${d.file}${d.line ? `:${d.line}${d.column ? `:${d.column}` : ''}` : ''}: ` : ''}${d.code}: ${d.message.replace(/\n/g, '\n    ')}`);
    if (d.remediation) lines.push(`          ${d.remediation}`);
  }
  return `${lines.join('\n')}\n`;
}
