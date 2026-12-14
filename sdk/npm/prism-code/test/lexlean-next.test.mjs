// The next LexLean beside the pinned one (lexlean-next.mjs): the view of a project the next compiler reads, and the
// kept `serve` over it. The view is tested on the template this package ships, with no compiler. With
// PRISM_LEXLEAN_NEXT_WASM naming the next compiler's file, the real module judges the view, serves the template, and
// is compared with the pinned compiler on the same models: the same verdict and the same diagnostic codes.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { COMMAND_RESULT, lexleanCheck, serveFacet } from '../src/journey/lexlean-core.mjs';
import { LEXLEAN_NEXT_WASM, NEXT_SEMANTICS, lexleanNextServe, nextProductionRequest, nextView, treeKappa, withTargets } from '../src/journey/lexlean-next.mjs';
import { hasLexleanWasm, lexleanModule, projectFiles } from '../src/journey/lexlean-wasm.mjs';
import { lockCandidate } from '../src/journey/relock.mjs';
import { kappa } from '../src/blake3.mjs';

const enc = new TextEncoder();
const dec = new TextDecoder();
const TEMPLATE = fileURLToPath(new URL('../templates/text-request', import.meta.url));
const text = (files, path) => dec.decode(files.get(path));

/**
 * The template with the lock of its files as they are on this machine. A Windows checkout gives `lean-toolchain` CRLF
 * line ends, which the committed lock does not state; the lock is written again as `prism-code lock` writes it.
 */
function template() {
  const files = projectFiles(TEMPLATE);
  files.set('/lexlean.lock', enc.encode(lockCandidate(files).text));
  return files;
}

test('the view is the same project with lexlean.toml as project/2 and the lock as lock/4, in κ-labels', () => {
  const files = template();
  const view = nextView(files);
  assert.notEqual(view, files);
  assert.equal(text(files, '/lexlean.toml').split('\n')[0], 'spec = "lexlean/project/1"', 'the project on disk is untouched');
  const config = text(view, '/lexlean.toml');
  assert.equal(config, text(files, '/lexlean.toml').replace('lexlean/project/1', 'lexlean/project/2'));
  const lock = text(view, '/lexlean.lock');
  const head = lock.split('\n\n')[0].split('\n');
  assert.deepEqual(head.slice(0, 3), ['spec = "lexlean/lock/4"', 'language = "1.2"', `compiler_semantics = "${NEXT_SEMANTICS.compiler_semantics}"`]);
  assert.equal(head[3], `project_config_kappa = "${kappa(enc.encode(config))}"`, 'the label of the project file the view holds');
  assert.equal(/sha256/.test(lock), false, 'no SHA-256 member is left');
  // Every workspace file by the bytes it has, every embedded package by the next compiler's own labels.
  for (const [, path, label] of lock.matchAll(/\[\[workspace_file\]\]\npath = "([^"]+)"\nkappa = "([^"]+)"/g)) assert.equal(label, kappa(files.get(`/${path}`)), path);
  for (const [name, labels] of Object.entries(NEXT_SEMANTICS.embedded)) {
    const id = name.slice(0, name.lastIndexOf('@'));
    if (!lock.includes(`id = "${id}"`)) continue;
    assert.ok(lock.includes(`tree_kappa = "${labels.tree}"\nmanifest_kappa = "${labels.manifest}"`), id);
  }
  // Everything else is the same bytes.
  for (const [path, bytes] of files) if (path !== '/lexlean.toml' && path !== '/lexlean.lock') assert.equal(view.get(path), bytes, path);
});

test('a lexicon kept in a folder is labelled from its files, by the tree κ of the next line', () => {
  const lexicon = 'package = "demo.words"\nversion = "1.0.0"\nimports = []\n';
  const entry = enc.encode('entry');
  const files = new Map([
    ['/lexlean.toml', enc.encode('spec = "lexlean/project/1"\nname = "demo"\nlanguage = "1.2"\nlockfile = "lexlean.lock"\n\n[[lexicon_source]]\npackage = "demo.words"\nkind = "path"\npath = "words"\n')],
    ['/lexlean.lock', enc.encode('spec = "lexlean/lock/2"\nlanguage = "1.2"\ncompiler_semantics = "00"\nproject_config_sha256 = "00"\nlean_toolchain = "leanprover/lean4:v4.32.2"\n\n[[package]]\nid = "demo.words"\nversion = "1.0.0"\nkind = "path"\nsource = "words"\nrevision = "none"\ntree_sha256 = "00"\nmanifest_sha256 = "00"\nimports = []\n')],
    ['/words/lexicon.toml', enc.encode(lexicon)],
    ['/words/entries/a.toml', entry],
    ['/words/notes.txt', enc.encode('not part of the tree')],
  ]);
  files.set('/lexlean.lock', enc.encode(lockCandidate(files).text));
  const lock = text(nextView(files), '/lexlean.lock');
  assert.ok(lock.includes(`tree_kappa = "${treeKappa([['lexicon.toml', enc.encode(lexicon)], ['entries/a.toml', entry]])}"`));
  assert.ok(lock.includes(`manifest_kappa = "${kappa(enc.encode(lexicon))}"`));
  // The tree κ frames each path and its bytes; the order given does not matter and the tag is the next line's.
  assert.equal(treeKappa([['b', entry], ['a', entry]]), treeKappa([['a', entry], ['b', entry]]));
  assert.notEqual(treeKappa([['a', entry]]), treeKappa([['a', enc.encode('other')]]));
});

test('a project already in the next forms is shown as it is, and what cannot be written again is refused', () => {
  const next = new Map([['/lexlean.toml', enc.encode('spec = "lexlean/project/2"\nlanguage = "1.2"\n')]]);
  assert.equal(nextView(next), next);
  const base = template();
  const withConfig = (edit) => new Map([...base, ['/lexlean.toml', enc.encode(edit(text(base, '/lexlean.toml')))]]);
  const refuses = (files, pattern) => assert.throws(() => nextView(files), (error) => error.code === 'lock.unresolved' && pattern.test(error.message));
  refuses(new Map(), /no lexlean\.toml/);
  refuses(withConfig((t) => `${t}\n[[source_package]]\npackage = "std"\nversion = "1.0.0"\nkind = "path"\npath = "std"\n`), /source package/);
  refuses(withConfig((t) => `${t}\n[[artifact_source]]\nsha256 = "00"\npath = "a.bin"\n`), /artifact source/);
  refuses(withConfig((t) => t.replace('language = "1.2"', 'language = "1.1"')), /language 1\.1/);
  refuses(withConfig((t) => t.replace('lexlean/project/1', 'lexlean/project/9')), /lexlean\/project\/9/);
  refuses(new Map([...base].filter(([path]) => path !== '/lexlean.lock')), /no lexlean\.lock/);
  refuses(new Map([...base].filter(([path]) => path !== '/lean-toolchain')), /lean-toolchain/);
  // A lock that is stale on disk is stale in the view: the pinned compiler would refuse it (LLC0102).
  refuses(new Map([...base, ['/lean-toolchain', enc.encode('leanprover/lean4:v0.0.0\n')]]), /LLC0102/);
});

// A model with two executable roots, one that states its production field and one that does not.
const MODEL = [
  '\\begin{lexlean}{Main}',
  '\\begin{semanticmodule}',
  'definition{',
  '  name: total,',
  '  parameters: [a : Nat, b : Nat],',
  '  result: Nat,',
  '  body: (a + b),',
  '  executable: true,',
  '  production: {effects: [overflow], targets: [rust-std]}',
  '}',
  '',
  'definition{',
  '  name: twice,',
  '  parameters: [a : Nat],',
  '  result: Nat,',
  '  body: (a + a),',
  '  executable: true',
  '}',
  '',
  'definition{',
  '  name: helper,',
  '  parameters: [a : Nat],',
  '  result: Nat,',
  '  body: a',
  '}',
  '\\end{semanticmodule}',
  '\\end{lexlean}',
  '',
].join('\n');
const modelProject = () => new Map([
  ['/lexlean.toml', enc.encode('spec = "lexlean/project/2"\nlanguage = "1.2"\nmodule_prefix = "Demo"\nsource_roots = ["src"]\n')],
  ['/src/Shapes/Main.lex.tex', enc.encode(MODEL)],
]);

test('withTargets adds a target only to the view: to a stated production field, or as a field with the effects given', () => {
  const files = modelProject();
  const view = withTargets(files, [
    { root: 'Demo.Shapes.Main.total', targets: ['js-std'] },
    { root: 'Demo.Shapes.Main.twice', targets: ['js-std', 'ts-std'], effects: ['overflow', 'allocation'] },
  ]);
  assert.equal(text(files, '/src/Shapes/Main.lex.tex'), MODEL, 'the files given are untouched');
  const seen = text(view, '/src/Shapes/Main.lex.tex');
  assert.ok(seen.includes('  executable: true,\n  production: {effects: [overflow], targets: [js-std, rust-std]}\n}'), 'merged and sorted, the effects as the model states them');
  assert.ok(seen.includes('  executable: true,\n  production: {effects: [allocation, overflow], targets: [js-std, ts-std]}\n}'), 'a field of its own, sorted');
  assert.equal(seen.replace(/,\n  production: \{effects: \[allocation, overflow\], targets: \[js-std, ts-std\]\}/, '').replace('targets: [js-std, rust-std]', 'targets: [rust-std]'), MODEL, 'nothing else changes');
  assert.equal(withTargets(files, []), files);
});

test('withTargets takes from outside only what the model cannot say, and refuses the rest', () => {
  const files = modelProject();
  const refuses = (declaration, pattern) => assert.throws(() => withTargets(files, [declaration]), (error) => error.code === 'lock.unresolved' && pattern.test(error.message));
  refuses({ root: 'Demo.Shapes.Main.helper', targets: ['js-std'], effects: [] }, /not `executable: true`/);
  refuses({ root: 'Demo.Shapes.Main.total', targets: ['rust-std'] }, /declare it on .* in the model/);
  refuses({ root: 'Demo.Shapes.Main.total', targets: ['c-std'] }, /registers no target c-std/);
  refuses({ root: 'Demo.Shapes.Main.twice', targets: ['js-std'] }, /effects are to be given/);
  refuses({ root: 'Demo.Shapes.Main.twice', targets: ['js-std'], effects: ['network'] }, /network is not an effect/);
  refuses({ root: 'Demo.Shapes.Other.total', targets: ['js-std'] }, /No source root holds the module Shapes\.Other/);
  refuses({ root: 'Demo.Shapes.Main.absent', targets: ['js-std'] }, /exactly one definition absent/);
  refuses({ root: 'Other.Shapes.Main.total', targets: ['js-std'] }, /module prefix Demo/);
});

test('nextProductionRequest names each target by the next compiler\'s descriptor digest', () => {
  assert.deepEqual(nextProductionRequest([{ root: 'Demo.Shapes.Main.total', package: 'shapes' }]), {
    roots: [{ package: { name: 'shapes', version: '0.1.0' }, root: 'Demo.Shapes.Main.total', targets: [{ digest: NEXT_SEMANTICS.targets['js-std'], id: 'js-std' }] }],
    spec: 'lexlean/production-request/2',
  });
  assert.throws(() => nextProductionRequest([{ root: 'r', package: 'p', targets: ['c-std'] }]), { code: 'lock.unresolved' });
});

const NEXT = process.env.PRISM_LEXLEAN_NEXT_WASM;

test('the next compiler accepts the view, serves the template from one instance, and names itself', { skip: NEXT ? false : 'PRISM_LEXLEAN_NEXT_WASM names no file' }, async () => {
  const next = await lexleanModule({ env: { ...process.env, PRISM_LEXLEAN_WASM: NEXT }, pin: LEXLEAN_NEXT_WASM });
  const server = await lexleanNextServe(next.module, template());
  assert.deepEqual(server.compiler, { kappa: LEXLEAN_NEXT_WASM.kappa, commit: LEXLEAN_NEXT_WASM.commit });
  const first = await server.ask({ media_types: [COMMAND_RESULT] });
  assert.deepEqual(first.compiler, server.compiler);
  assert.equal(serveFacet(first, COMMAND_RESULT).body.exit_code, 0);
  const pages = server.pages();
  const second = await server.ask({ media_types: [COMMAND_RESULT] });
  assert.equal(serveFacet(second, COMMAND_RESULT).body.semantic_id, serveFacet(first, COMMAND_RESULT).body.semantic_id);
  assert.ok(server.pages() >= pages && pages > 0, 'one instance answered both');
});

/** The template with MODEL added to it as the module `Shapes.Main`, and its lock written again for that. */
function templateWithModel() {
  const files = projectFiles(TEMPLATE);
  const config = text(files, '/lexlean.toml').replace('entrypoints = ["src/TextRequest.lex.tex"]', 'entrypoints = ["src/Shapes/Main.lex.tex", "src/TextRequest.lex.tex"]');
  files.set('/lexlean.toml', enc.encode(config));
  files.set('/src/Shapes/Main.lex.tex', enc.encode(MODEL.replace('\\begin{lexlean}{Main}', '\\begin{lexlean}{Shapes.Main}\n\\useglossary{lexlean.std.nat@1.2.0}\n\\useglossary{prism.arch@1.0.0}\n\\title{Text application model}')));
  files.set('/lexlean.lock', enc.encode(lockCandidate(files).text));
  return files;
}

test('the next compiler projects JavaScript for a root declared for js-std outside its model, and says so', { skip: NEXT ? false : 'PRISM_LEXLEAN_NEXT_WASM names no file' }, async () => {
  const { lexleanNextProject } = await import('../src/journey/lexlean-next.mjs');
  const next = await lexleanModule({ env: { ...process.env, PRISM_LEXLEAN_WASM: NEXT }, pin: LEXLEAN_NEXT_WASM });
  const root = 'PrismTextRequest.Shapes.Main.total';
  const request = nextProductionRequest([{ root, package: 'shapes' }]);
  const without = await lexleanNextProject(await lexleanNextServe(next.module, templateWithModel()), request);
  assert.equal(without.check.body.exit_code, 0, JSON.stringify(without.check.body.diagnostics));
  assert.ok(without.projection.refused, 'the model alone does not declare js-std');
  assert.equal(without.overlay, undefined);
  const declared = [{ root, targets: ['js-std'] }];
  const withIt = await lexleanNextProject(await lexleanNextServe(next.module, templateWithModel(), { targets: declared }), request);
  assert.equal(withIt.check.body.exit_code, 0);
  assert.equal(withIt.projection.body.certified, false);
  assert.deepEqual(withIt.projection.body.files.map((f) => f.path), ['packages/js-std/shapes/lexlean-package.json', 'packages/js-std/shapes/package.json', 'packages/js-std/shapes/src/index.js']);
  assert.deepEqual(withIt.overlay, declared, 'the answer names what was declared outside the model');
  assert.deepEqual(withIt.compiler, { kappa: LEXLEAN_NEXT_WASM.kappa, commit: LEXLEAN_NEXT_WASM.commit });
});

test('agreement: the pinned compiler and the next give a model the same verdict and the same diagnostic codes', { skip: NEXT && hasLexleanWasm() ? false : 'needs both compilers on this machine' }, async () => {
  const files = template();
  const source = [...files.keys()].find((path) => path.endsWith('.lex.tex'));
  const next = await lexleanModule({ env: { ...process.env, PRISM_LEXLEAN_WASM: NEXT }, pin: LEXLEAN_NEXT_WASM });
  const server = await lexleanNextServe(next.module, files);
  const { module } = await lexleanModule();
  const verdictOf = (result) => ({ exit: result.exit_code, codes: result.diagnostics.map((d) => d.code).sort() });
  const judge = async (label, edit) => {
    const edited = new Map(files);
    if (edit) edited.set(source, enc.encode(edit(text(files, source))));
    await server.setFiles(edited);
    const fast = verdictOf(serveFacet(await server.ask({ media_types: [COMMAND_RESULT] }), COMMAND_RESULT).body);
    // The pinned compiler is given the same files, as they are.
    const pinned = verdictOf(await lexleanCheck(module, edited));
    assert.deepEqual(fast, pinned, label);
    return fast;
  };
  assert.equal((await judge('the template as shipped')).exit, 0);
  assert.notEqual((await judge('a source that no longer closes its module', (t) => t.replace('\\end{semanticmodule}', ''))).exit, 0);
  assert.equal((await judge('the template restored')).exit, 0);
});
