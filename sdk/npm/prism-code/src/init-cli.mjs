/**
 * The `init` verb (issue #281), shared by `prism-code init` and the
 * `create-prism-code` scaffolder, so both write the same project.
 *
 *   init [<dir>] [--name <name>] [--no-skill]
 *
 * `npx prism-code@latest init` is the one command a Prism app starts with. It
 * writes the canonical template, which this package
 * carries and admits by BLAKE3 label (journey/template.mjs): the app's LexLean
 * model in `app/`, its registers in `model/`, its scenarios in
 * `features/suites/`, and the universal policy `check` holds it to, with its app
 * named for the new app. There is no choice of template: every app, simple or
 * complex, starts from the same one.
 * It also writes `prism.toml` naming the app, and the Prism skill, so an agent
 * in that folder knows the one path: check, build, verify. Run again in a folder
 * that holds a model, it leaves the model as it is and writes only the skill.
 *
 * It never writes over a file of the person's: a README, LICENSE or .gitignore that is there is kept and ours left
 * out, and any other file in the way stops it before it writes, with the command that starts beside those files.
 *
 * Everything is written inside the folder: nothing here starts another program,
 * reaches the network or changes the machine.
 *
 * Exit codes: 0 scaffolded, 2 refused (a file exists, a bad name), 64 usage.
 */
import { randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join, resolve } from 'node:path';
import { PROJECT_FILE, projectFileText, projectIdOf } from './journey/project-id.mjs';
import { nameFromDirectory, nextSteps, shadowingInstall } from './init.mjs';
import { PrismCodeError } from './errors.mjs';
import { parseManifest } from './manifest.mjs';
import { pinLine } from './version-pin.mjs';
import { VERSION } from './version.mjs';
import { sourceFiles } from './journey/project.mjs';
import { PAGE_FOLDER } from './journey/app-view.mjs';
import { APP_FOLDER, appNames, writeTemplate } from './journey/template.mjs';

/** Where the skill goes in a project: the folder most agents read project skills from. */
export const SKILL_FOLDER = '.agents/skills/prism';
/** Where Claude Code looks instead: a pointer to the skill, never a second copy of it. */
export const SKILL_POINTER = '.claude/skills/prism';
/** Both: what `init` writes for an agent, which is no part of the app. */
export const SKILL_FOLDERS = Object.freeze([SKILL_POINTER, SKILL_FOLDER]);

export const INIT_USAGE = `Usage: init [<dir>] [--name <name>] [--no-skill]

  <dir>               the project directory, created when absent; default the current directory
  --name <name>       the app's name, in prism.toml and its model; default the directory's name
  --no-skill          do not write the Prism skill into ${SKILL_FOLDER}, nor the pointer to it in ${SKILL_POINTER}

Every app starts from the canonical template, which this package carries. No file of yours is written over.
`;

const VALUE_OPTIONS = ['name'];
const FLAGS = ['help', 'no-skill'];

function parse(argv) {
  const positional = [];
  const options = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--') {
      positional.push(...argv.slice(i + 1));
      break;
    }
    if (a.startsWith('--')) {
      const eq = a.indexOf('=');
      const key = eq > 0 ? a.slice(2, eq) : a.slice(2);
      if (VALUE_OPTIONS.includes(key)) options[key] = eq > 0 ? a.slice(eq + 1) : argv[++i];
      else if (FLAGS.includes(key)) options[key] = true;
      else if (key === 'template') return { error: 'init no longer takes --template: every app starts from the one canonical template' };
      else if (key === 'force') return { error: 'init no longer takes --force: it never writes over a file of yours. To start over, start in a new folder' };
      else if (key === 'sdk-image') return { error: 'init no longer takes --sdk-image: prism-code runs no SDK image; check, build and verify run in this process' };
      else return { error: `unknown option ${a}` };
    } else positional.push(a);
  }
  for (const key of VALUE_OPTIONS) if (Object.hasOwn(options, key) && (typeof options[key] !== 'string' || options[key] === '')) return { error: `--${key} takes a value` };
  if (positional.length > 1) return { error: 'init takes at most one directory' };
  return { positional, options };
}

/** Write the skill this package ships into the project, once, and the pointer to it. Returns each folder with what it holds. */
async function writeSkill(directory) {
  const { copySkill, skillPointer } = await import('./skills.mjs');
  copySkill(join(directory, ...SKILL_FOLDER.split('/')), { references: false });
  const pointer = join(directory, ...SKILL_POINTER.split('/'));
  mkdirSync(pointer, { recursive: true });
  writeFileSync(join(pointer, 'SKILL.md'), skillPointer(SKILL_FOLDER));
  return [[SKILL_FOLDER, 'the Prism skill, for the agent that works here'], [SKILL_POINTER, 'where Claude Code looks: a pointer to it']];
}

/** The command that starts an app beside the files that are in the way: a new folder under a name that is free in `cwd`. */
function besideThem(cwd) {
  let name = 'my-app';
  for (let n = 2; existsSync(join(cwd, name)); n++) name = `my-app-${n}`;
  return `Nothing was written. To start in a new folder beside your files: npx prism-code@latest init ${name}`;
}

/**
 * The project's ID (journey/project-id.mjs): the one `prism.project` holds, or a new one, from 32 random bytes, written
 * there when the folder has none. A file that states no well-formed ID is left as it is and reported, never replaced.
 * Returns `{ id, made }`, `id` null when the file is there and states none.
 */
export function ensureProjectId(directory) {
  const file = join(directory, PROJECT_FILE);
  if (existsSync(file)) return { id: projectIdOf(readFileSync(file, 'utf8')), made: false };
  const id = randomBytes(32).toString('hex');
  // The prism-code that made the project (version-pin.mjs): an older one started here hands off to it.
  writeFileSync(file, `${projectFileText(id)}# The prism-code that made this project. An older prism-code started here runs this one instead.\n${pinLine(VERSION)}\n`);
  return { id, made: true };
}

/**
 * Write the starter page into the app's `view/` (app-view.mjs), unless the app has a page already. The page is the
 * same bytes for every app: it ships in the holo, so a name taken from the folder would move the app's address.
 * Returns the paths written, relative to the app folder.
 */
export function writeStarterPage(appDir) {
  if (existsSync(join(appDir, PAGE_FOLDER))) return [];
  const written = [];
  mkdirSync(join(appDir, PAGE_FOLDER), { recursive: true });
  for (const file of readdirSync(STARTER_PAGE).sort()) {
    writeFileSync(join(appDir, PAGE_FOLDER, file), readFileSync(join(STARTER_PAGE, file), 'utf8').replaceAll('\r\n', '\n'));
    written.push(`${PAGE_FOLDER}/${file}`);
  }
  return written;
}

const STARTER_PAGE = fileURLToPath(new URL('../templates/view/', import.meta.url));

/** What prism-code writes in a project that git must not keep: the template's own .gitignore names each. */
const IGNORED = ['**/.prism/', '**/.lexlean/', '**/.lake/', '**/session.json'];

/** The app's prism.toml: named `name`, its model in the template's app, deny by default. Throws `manifest.invalid` for a name the manifest refuses. */
export function templateManifest(name) {
  const text = [
    '[application]',
    `name = ${JSON.stringify(name)}`,
    'version = "0.1.0"',
    'description = "A Prism application, started from the canonical template."',
    '',
    '[model]',
    `source = "${APP_FOLDER}/src"`,
    `watch = ["${APP_FOLDER}/src/**/*.lex.tex", "${APP_FOLDER}/language/**/*.toml", "${APP_FOLDER}/lexlean.toml", "${APP_FOLDER}/view/**", "model/**/*.toml", "features/**/*.feature"]`,
    '',
    '# Deny by default: an empty set grants the holo nothing.',
    '[capabilities]',
    '',
  ].join('\n');
  parseManifest(text);
  return text;
}

/**
 * Run `init` with `argv` (the arguments after the verb). Writes to `out` and
 * `err` (`process.stdout`-like) and resolves to an exit code.
 */
export async function runInit(argv, { out = process.stdout, err = process.stderr, cwd = process.cwd() } = {}) {
  const parsed = parse(argv);
  if (parsed.error) {
    err.write(`${parsed.error}\n\n${INIT_USAGE}`);
    return 64;
  }
  const { positional, options } = parsed;
  if (options.help) {
    out.write(INIT_USAGE);
    return 0;
  }
  const shown = positional[0] ?? '.';
  const directory = resolve(cwd, shown);
  // A name given in words ("My App") is made the name a manifest takes, as a folder's name is, rather than refused.
  const name = nameFromDirectory(options.name ?? directory);
  // The project's ID is made once and kept, by a second init too: it is what a holospace knows the project by.
  const identity = () => {
    const { id, made } = ensureProjectId(directory);
    const what = id === null ? 'states no project ID; left as it is' : `${made ? 'a new project ID' : 'the project ID, kept'}: it names this project's holospace, and no build reads it`;
    out.write(`  ${PROJECT_FILE.padEnd(22)} ${what}\n`);
  };
  const skill = async () => {
    if (options['no-skill']) return;
    for (const [folder, what] of await writeSkill(directory)) out.write(`  ${folder.padEnd(22)} ${what}\n`);
  };

  // A folder that already holds a model keeps it: init then only writes the skill, so it is safe to run again.
  const held = sourceFiles(join(directory, APP_FOLDER)).length > 0 || sourceFiles(directory).length > 0;
  if (held) {
    out.write(`${name} in ${directory}\n  a LexLean model is here already; left as it is\n`);
    identity();
    await skill();
    out.write(nextSteps(shown, { shadow: shadowingInstall(directory) }));
    return 0;
  }
  let made;
  let manifest;
  try {
    manifest = templateManifest(name);
    if (existsSync(join(directory, 'prism.toml'))) throw new PrismCodeError('init.exists', `prism.toml already exists in ${directory}`);
    made = writeTemplate(directory, { name });
  } catch (error) {
    if (!(error instanceof PrismCodeError)) throw error;
    err.write(`${error.code}: ${error.message}\n${['init.exists', 'template.exists'].includes(error.code) ? `${besideThem(cwd)}\n` : ''}`);
    return 2;
  }
  writeFileSync(join(directory, 'prism.toml'), manifest);
  const page = writeStarterPage(join(directory, APP_FOLDER));
  out.write(`Creating ${name} in ${directory}\n`);
  // Which prism-code made it, by the BLAKE3 label of the package that is running (self-label.mjs): the one to compare
  // with the label published for this version away from npm.
  const { packageLabel } = await import('./self-label.mjs');
  out.write(`  prism-code ${VERSION.padEnd(11)} ${packageLabel().blake3}, the package that is running\n`);
  out.write(`  prism.toml             application ${name} 0.1.0, no capabilities granted\n`);
  out.write(`  the canonical template ${made.written.length + made.kept.length} files, each checked by its label, ${made.label}\n`);
  out.write(`  ${`${APP_FOLDER}/src/`.padEnd(22)} the model to edit, module ${appNames(name).module}: grow its one claim into your app\n`);
  out.write(`  ${''.padEnd(22)} build names the holo for the app: ${name}.holo\n`);
  if (made.yours.length > 0) out.write(`  ${made.yours.join(', ')}  yours, kept as they are; ours are not written\n`);
  const unignored = made.yours.includes('.gitignore') ? IGNORED.filter((line) => !readFileSync(join(directory, '.gitignore'), 'utf8').split(/\r?\n/).includes(line)) : [];
  if (unignored.length > 0) out.write(`  add to your .gitignore: ${unignored.join('  ')}\n`);
  if (page.length > 0) out.write(`  ${`${APP_FOLDER}/view/`.padEnd(22)} the app's own page: replace it with the app's interface; it asks the model through prism.js\n`);
  identity();
  await skill();
  out.write(nextSteps(shown, { shadow: shadowingInstall(directory) }));
  return 0;
}
