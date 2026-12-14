/**
 * The next LexLean, beside the pinned one: a second pin, used for `serve` alone.
 *
 * LEXLEAN_WASM (lexlean-wasm.mjs) stays the compiler every check, snapshot and build of this package is judged by.
 * That compiler has no `serve`, so each check starts a new instance. The next line of LexLean has it, and reads a
 * project in the forms that line writes: `lexlean/project/2` and `lexlean/lock/4`, whose hashes are BLAKE3 κ-labels.
 * Moving the first pin there moves every lock, snapshot and archive this repository holds, which is its own change.
 * Until then this module keeps one instance of the next compiler for the editor's fast check.
 *
 * A project on disk stays as the pinned compiler reads it. `nextView` derives the two files the next compiler needs,
 * in memory, and nothing here is trusted on its own: `lexleanNextServe` keeps a view only when the next compiler's own
 * `lock --check` accepts it as the lock it would have written. Every answer names the compiler that gave it
 * (`compiler`), so a caller can tell a fast check from the build's verdict. The build stays the authority.
 *
 * What a view can hold: a language-1.2 project with LexLean's embedded lexicons and lexicons kept in a folder
 * (`kind = "path"`). A project with a source package, an artifact source or a PDF provider is refused, and so is a
 * lock that names anything else. A lock on disk that is stale is refused too: the view never hides what the pinned
 * compiler would report.
 *
 * No import of Node: files in, files out.
 */
import { PrismCodeError } from '../errors.mjs';
import { kappa } from '../blake3.mjs';
import { COMMAND_RESULT, PRODUCTION_PROJECTION, lexleanRun, lexleanServe, serveFacet } from './lexlean-core.mjs';
import { lockCandidate } from './relock.mjs';

const enc = new TextEncoder();
const dec = new TextDecoder();
const quoted = (value) => JSON.stringify(String(value));
const refused = (message) => new PrismCodeError('lock.unresolved', message);

/**
 * The next compiler: UOR-Foundation/lexlean at the head of draft PR #728 on the 0.5 line, the executable for
 * wasm32-wasip1 without `production-data`, as the repository's release workflow builds it (twice, refused unless the
 * two agree). Built at 06ab45ea and again at 6d4ee997 to the same bytes. `url` is the pre-release asset
 * UOR-Foundation/lexlean wasm-snapshot-6d4ee99; nothing here fetches it yet, so `PRISM_LEXLEAN_NEXT_WASM` names the file.
 */
export const LEXLEAN_NEXT_WASM = Object.freeze({
  commit: '6d4ee997c14c7027e91295ae9063961de8f53323',
  kappa: 'blake3:2fd987d475b9c97393e4a4180f5be0a671bc187e3aca934cd61566c7f3434c91',
  sha256: 'ba17bb2af8d98dd4ea5648e3d3f418dba534f0064d463819759e4ec56ba1467b',
  bytes: 20924728,
  encoding: 'gzip',
  encodedBytes: 4538746,
  url: 'https://github.com/UOR-Foundation/lexlean/releases/download/wasm-snapshot-6d4ee99/lexlean-6d4ee99.wasm.gz',
});

/**
 * What the next compiler states of itself for language 1.2: its compiler-semantics ID and the labels of the lexicons
 * it embeds. They are LexLean's own, read from the locks that commit holds, and are not computed here; a wrong one is
 * a lock `lock --check` refuses.
 */
export const NEXT_SEMANTICS = Object.freeze({
  language: '1.2',
  compiler_semantics: 'blake3:236eff02c4f356787edb51c0f82461497ce1b7b03624ac35645bdb5b4cc09bf0',
  embedded: Object.freeze({
    'lexlean.core@1.2.0': Object.freeze({ tree: 'blake3:1335378be2ecc63829a21de194b8bb413376cf89a6586c45f65740af5a38dcff', manifest: 'blake3:2849b32a5b173ab42d35386a7b3606db9d120c2ae64bec1ddbbf7c3b71089be5' }),
    'lexlean.std.bool@1.2.0': Object.freeze({ tree: 'blake3:7becccdde09615bd0fff4866cbaa12076ccc8b1c8417f7a3776ba42c238684e8', manifest: 'blake3:cd851a8327cd69875094fccf04164e5fbb4f5ce866667ea48a36fbd7dec66c2a' }),
    'lexlean.std.nat@1.2.0': Object.freeze({ tree: 'blake3:35eb218aadbdb0caf4fc8567e0052fc4c21cced95416a2df4c64bab9e87f7d0d', manifest: 'blake3:de03ecbd4fb28dc206fb07a6ce449ec8752ad18303939e9343d77e30a32d018d' }),
  }),
  // The production targets the next compiler registers, by the digest of each descriptor (`production targets`).
  targets: Object.freeze({
    'js-std': 'blake3:86b5bfcec234512fcd7745c5e28b04856c5b561c9ceb3db70cedc8f46906a8bb',
    'rust-core': 'blake3:bb17205dee908bf6b8d9a4ebd77276f49fee6fe03224ae02d7b55aaca88dfa95',
    'rust-std': 'blake3:5612cb444962378932ef301a5bd8a3c00da8df08d5ed28f95b8a7bbc9090afa0',
    'ts-std': 'blake3:ad39339e526ec3c4421ca7a9b534f442e20015c7d5f7b9b4a572f084784fcc3f',
  }),
});

/** LexLean's tree κ (`lexlean-tree-v2`): each file, sorted by path, framed by the lengths of its path and bytes. */
export function treeKappa(entries) {
  const sorted = [...entries].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  const parts = [enc.encode('lexlean-tree-v2\0')];
  for (const [path, bytes] of sorted) {
    const name = enc.encode(path);
    const head = new DataView(new ArrayBuffer(4));
    head.setUint32(0, name.length);
    const size = new DataView(new ArrayBuffer(8));
    size.setBigUint64(0, BigInt(bytes.length));
    parts.push(new Uint8Array(head.buffer), name, new Uint8Array(size.buffer), bytes);
  }
  const all = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) {
    all.set(p, at);
    at += p.length;
  }
  return kappa(all);
}

const member = (block, name) => new RegExp(`^${name} = "([^"\\n]*)"$`, 'm').exec(block)?.[1] ?? null;
const bytesOf = (content) => (typeof content === 'string' ? enc.encode(content) : content);

/**
 * The project as the next compiler reads it: the same files, with `lexlean.toml` as `lexlean/project/2` and the lock
 * as `lexlean/lock/4`. `files` is the instance's view, a Map of `/`-rooted paths to bytes (lexlean-wasm.mjs,
 * `projectFiles`), with the project at `root`. A project already in the next forms is returned as it is. Throws
 * `lock.unresolved` when the view cannot be written here; the message says what stands in the way.
 */
export function nextView(files, { root = '/' } = {}) {
  const at = (path) => `${root}${path}`;
  const configBytes = files.get(at('lexlean.toml'));
  if (!configBytes) throw refused('The project has no lexlean.toml.');
  const config = dec.decode(bytesOf(configBytes)).replace(/\r\n/g, '\n');
  const spec = member(config, 'spec');
  if (spec === 'lexlean/project/2') return files;
  if (spec !== 'lexlean/project/1') throw refused(`lexlean.toml is a ${spec}, which this prism-code does not show to the next LexLean.`);
  if (member(config, 'language') !== NEXT_SEMANTICS.language) throw refused(`The project is in language ${member(config, 'language')}; the next LexLean is asked for language ${NEXT_SEMANTICS.language} alone.`);
  if (/^\[\[source_package\]\]$|^\[\[artifact_source\]\]$|^\[pdf\]$/m.test(config)) throw refused('The project declares a source package, an artifact source or a PDF provider, whose hashes this command does not write again.');
  const lockfile = member(config, 'lockfile') ?? 'lexlean.lock';
  const held = files.get(at(lockfile));
  if (!held) throw refused(`The project has no ${lockfile}.`);
  const lock = dec.decode(bytesOf(held)).replace(/\r\n/g, '\n');
  if (member(lock, 'spec') !== 'lexlean/lock/2') throw refused(`${lockfile} is a ${member(lock, 'spec')}, not the lexlean/lock/2 a lexlean/project/1 is locked by.`);
  // The view's lock is written from the files as they are, so it is always current. The lock on disk must be too, or
  // the next compiler would accept a project the pinned one refuses as stale (LLC0102).
  const own = new Map([...files].filter(([path]) => path.startsWith(root)).map(([path, bytes]) => [path.slice(root.length), bytesOf(bytes)]));
  let current;
  try {
    current = lockCandidate(own).text;
  } catch (error) {
    throw refused(error.message);
  }
  if (current !== lock) throw refused(`${lockfile} is not the lock of the project's files as they are (the pinned LexLean reports it stale, LLC0102): write it again with \`prism-code lock\`.`);

  const next = config.replace(/^spec = "lexlean\/project\/1"$/m, 'spec = "lexlean/project/2"');
  const nextBytes = enc.encode(next);
  const out = ['spec = "lexlean/lock/4"', `language = ${quoted(NEXT_SEMANTICS.language)}`, `compiler_semantics = ${quoted(NEXT_SEMANTICS.compiler_semantics)}`, `project_config_kappa = ${quoted(kappa(nextBytes))}`, `lean_toolchain = ${quoted(member(lock, 'lean_toolchain'))}`];
  for (const block of lock.split(/\n(?=\[\[)/).slice(1)) {
    if (block.startsWith('[[workspace_file]]')) {
      const path = member(block, 'path');
      const bytes = files.get(at(path));
      if (!bytes) throw refused(`${lockfile} pins the workspace file ${path}, which the project no longer has.`);
      out.push('', '[[workspace_file]]', `path = ${quoted(path)}`, `kappa = ${quoted(kappa(bytesOf(bytes)))}`);
      continue;
    }
    if (!block.startsWith('[[package]]')) throw refused(`${lockfile} holds a ${block.split('\n')[0]} table, which this command does not write again.`);
    const id = member(block, 'id');
    const version = member(block, 'version');
    const kind = member(block, 'kind');
    const imports = /^imports = (\[.*\])$/m.exec(block)?.[1] ?? '[]';
    let source;
    let revision;
    let labels;
    if (kind === 'builtin') {
      labels = NEXT_SEMANTICS.embedded[`${id}@${version}`];
      if (!labels) throw refused(`The next LexLean's labels of its embedded package ${id}@${version} are not held here.`);
      source = 'embedded';
      revision = 'compiler-semantics';
    } else if (kind === 'path') {
      source = member(block, 'source');
      revision = 'none';
      const manifest = files.get(at(`${source}/lexicon.toml`));
      if (!manifest) throw refused(`The lexicon ${id} is locked at ${source}, which holds no lexicon.toml.`);
      const prefix = at(`${source}/`);
      const tree = [...files].filter(([path]) => path === `${prefix}lexicon.toml` || path.startsWith(`${prefix}entries/`)).map(([path, bytes]) => [path.slice(prefix.length), bytesOf(bytes)]);
      labels = { tree: treeKappa(tree), manifest: kappa(bytesOf(manifest)) };
    } else {
      throw refused(`${lockfile} holds the ${kind} package ${id}, which this command does not write again.`);
    }
    out.push('', '[[package]]', `id = ${quoted(id)}`, `version = ${quoted(version)}`, `kind = ${quoted(kind)}`, `source = ${quoted(source)}`, `revision = ${quoted(revision)}`, `tree_kappa = ${quoted(labels.tree)}`, `manifest_kappa = ${quoted(labels.manifest)}`, `imports = ${imports}`);
  }
  const view = new Map(files);
  view.set(at('lexlean.toml'), nextBytes);
  view.set(at(lockfile), enc.encode(`${out.join('\n')}\n`));
  return view;
}

/** The targets the pinned compiler registers; a root declares those in its model, as the pinned compiler reads it. */
const PINNED_TARGETS = new Set(['rust-core', 'rust-std']);
const EFFECTS = ['allocation', 'files', 'overflow', 'process', 'recursion'];

/**
 * A trial, until one compiler reads the model: production targets a root is declared for outside its model.
 *
 * The pinned compiler refuses a model that names a target it does not register (`LLT4001`), and the next compiler
 * projects a root only for a target the model declares (`LLC0203`). So a target only the next compiler has, `js-std`,
 * cannot be declared in a model the pinned compiler still builds. `withTargets` adds it to the view the next compiler
 * reads, and to nothing else: the project on disk, and every check and build of the pinned compiler, are unchanged.
 *
 * `declarations` is a list of `{ root, targets, effects }`: `root` the root's full name (`<module_prefix>.<module>.
 * <name>`), `targets` the targets to add, `effects` the effects to admit for a root whose model declares none. Only
 * what the model cannot say is taken from here: the root must be `executable: true` in its model, a target the pinned
 * compiler registers is declared in the model, and an effect list the model already states is kept as it is. Every
 * answer of a server given declarations names them (`overlay`), so a caller sees that the model it was answered for is
 * not byte for byte the model on disk. Throws `lock.unresolved` when a declaration cannot be applied.
 */
export function withTargets(files, declarations, { root = '/' } = {}) {
  if (!declarations?.length) return files;
  const at = (path) => `${root}${path}`;
  const config = dec.decode(bytesOf(files.get(at('lexlean.toml')) ?? new Uint8Array())).replace(/\r\n/g, '\n');
  const prefix = member(config, 'module_prefix');
  const roots = [.../^source_roots = \[(.*)\]$/m.exec(config)?.[1].matchAll(/"([^"]+)"/g) ?? []].map((m) => m[1]);
  const view = new Map(files);
  for (const { root: name, targets = [], effects = null } of declarations) {
    if (!prefix || !name?.startsWith(`${prefix}.`)) throw refused(`The root ${name} is not named in the project's module prefix ${prefix}.`);
    const segments = name.slice(prefix.length + 1).split('.');
    const short = segments.pop();
    if (segments.length === 0) throw refused(`The root ${name} names no module.`);
    for (const target of targets) {
      if (!NEXT_SEMANTICS.targets[target]) throw refused(`The next LexLean registers no target ${target}.`);
      if (PINNED_TARGETS.has(target)) throw refused(`The pinned LexLean registers ${target}: declare it on ${name} in the model.`);
    }
    for (const effect of effects ?? []) if (!EFFECTS.includes(effect)) throw refused(`${effect} is not an effect (${EFFECTS.join(', ')}).`);
    const path = roots.map((source) => at(`${source}/${segments.join('/')}.lex.tex`)).find((candidate) => view.has(candidate));
    if (!path) throw refused(`No source root holds the module ${segments.join('.')} of the root ${name}.`);
    const text = dec.decode(bytesOf(view.get(path)));
    const head = `definition{\n  name: ${short},\n`;
    const start = text.indexOf(head);
    if (start < 0 || text.indexOf(head, start + 1) >= 0) throw refused(`${path.slice(root.length)} does not hold exactly one definition ${short}.`);
    const end = text.indexOf('\n}', start + head.length);
    const block = text.slice(start, end);
    if (!/^  executable: true,?$/m.test(block)) throw refused(`${name} is not \`executable: true\` in its model; mark it there, where the pinned LexLean reads it too.`);
    const production = /^  production: \{effects: \[([^\]]*)\], targets: \[([^\]]*)\]\}(,?)$/m.exec(block);
    const list = (items) => [...new Set(items)].sort().join(', ');
    let next;
    if (production) {
      const held = production[2].split(',').map((s) => s.trim()).filter(Boolean);
      next = block.replace(production[0], `  production: {effects: [${production[1]}], targets: [${list([...held, ...targets])}]}${production[3]}`);
    } else {
      if (!effects) throw refused(`${name} declares no production field in its model, so its effects are to be given with its targets.`);
      next = `${block},\n  production: {effects: [${list(effects)}], targets: [${list(targets)}]}`;
    }
    view.set(path, enc.encode(text.slice(0, start) + next + text.slice(end)));
  }
  return view;
}

/**
 * A `lexlean/production-request/2` for the next compiler: each of `roots` (`{ root, package, version, targets }`) for
 * the targets named, by the next compiler's own descriptor digests.
 */
export function nextProductionRequest(roots) {
  return {
    roots: roots.map(({ root, package: name, version = '0.1.0', targets = ['js-std'] }) => ({
      package: { name, version },
      root,
      targets: [...targets].sort().map((id) => {
        if (!NEXT_SEMANTICS.targets[id]) throw refused(`The next LexLean registers no target ${id}.`);
        return { digest: NEXT_SEMANTICS.targets[id], id };
      }),
    })),
    spec: 'lexlean/production-request/2',
  };
}

/**
 * `lexlean production project` through the next compiler's kept instance: the model checked and the packages a
 * request names rendered, in one elaboration, and certified by nothing (`certified: false`). Resolves `{ check,
 * projection, compiler, overlay, ms }`, `check` and `projection` each `{ body, kappa }` or `{ refused }`.
 */
export async function lexleanNextProject(server, request) {
  const answer = await server.ask({ media_types: [COMMAND_RESULT, PRODUCTION_PROJECTION], params: { request } });
  return { check: serveFacet(answer, COMMAND_RESULT), projection: serveFacet(answer, PRODUCTION_PROJECTION), compiler: answer.compiler, overlay: answer.overlay, ms: answer.ms };
}

/** The view of `files`, kept only when the next compiler accepts its lock as the one it would have written. */
async function acceptedView(module, files, options) {
  const view = nextView(files, options);
  if (view === files) return view;
  const r = await lexleanRun(module, view, ['lock', '--check']);
  if (r.exit !== 0) throw refused(`The next LexLean does not accept the lock written for it (exit ${r.exit}): ${String(r.stderr).slice(0, 400)}`);
  return view;
}

/**
 * `lexlean serve` of the next compiler, kept, over a project the pinned compiler reads: `{ ask, setFiles, pages,
 * compiler }`, as lexleanServe gives them. `module` is the compiled next compiler and `pin` what it was admitted by
 * (LEXLEAN_NEXT_WASM unless a caller tries another build). `ask` resolves the answer with `compiler: { kappa, commit }`
 * beside it. `setFiles` is async here: the new files are shown through a view of their own, and a view the next
 * compiler does not accept leaves the instance on the files it had. `targets` are declarations for `withTargets`,
 * applied to every view; with any, each answer carries them as `overlay`.
 */
export async function lexleanNextServe(module, files, { root = '/', pin = LEXLEAN_NEXT_WASM, targets = [] } = {}) {
  const compiler = Object.freeze({ kappa: pin.kappa, commit: pin.commit });
  const overlay = targets.length ? Object.freeze(targets.map((d) => Object.freeze({ ...d }))) : undefined;
  const lockOf = (map) => {
    const config = map.get(`${root}lexlean.toml`);
    return config ? `${kappa(bytesOf(config))} ${[...map].filter(([path]) => path.endsWith('.lock') || /\/(lexicon\.toml|entries\/[^/]+)$/.test(path) || !path.slice(root.length).includes('/')).map(([path, bytes]) => `${path}=${kappa(bytesOf(bytes))}`).join(' ')}` : '';
  };
  let view = withTargets(await acceptedView(module, files, { root }), targets, { root });
  let locked = lockOf(files);
  const server = await lexleanServe(module, view);
  return Object.freeze({
    compiler,
    pages: server.pages,
    async setFiles(files2) {
      // A save of a source changes nothing a lock states, so the lock the compiler accepted still holds: only the
      // changed files are new. Anything a lock reads (the project file, a workspace file, a lexicon) is judged again.
      const same = lockOf(files2) === locked;
      view = withTargets(same ? nextView(files2, { root }) : await acceptedView(module, files2, { root }), targets, { root });
      locked = lockOf(files2);
      server.setFiles(view);
    },
    async ask(request) {
      return { ...(await server.ask(request)), compiler, ...(overlay ? { overlay } : {}) };
    },
  });
}
