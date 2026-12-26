// One set of instructions, short and true: what a new project tells an agent, and what the public quickstart tells a
// person, names only commands this prism-code has, in the one form that runs the project's own version, and only files
// that are there. The commands themselves are run, on the app init writes, in standalone.test.mjs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, mkdtempSync, readFileSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runInit } from '../src/init-cli.mjs';
import { namedVerbs, shippedVerbs } from '../src/skills.mjs';

const sink = { write() {} };
const project = join(mkdtempSync(join(tmpdir(), 'prism-one-')), 'my-app');
assert.equal(await runInit([project], { out: sink, err: sink }), 0);
const at = (path) => readFileSync(join(project, ...path.split('/')), 'utf8').replaceAll('\r\n', '\n');
const SKILL = '.agents/skills/prism';
const ACTION = 'docs/qortara/governance-actions/external-instruction-lock-8931c560d6673f1b327e.json';
const pages = {
  'AGENTS.md': at('AGENTS.md'),
  'README.md': at('README.md'),
  [`${SKILL}/SKILL.md`]: at(`${SKILL}/SKILL.md`),
  '.claude/skills/prism/SKILL.md': at('.claude/skills/prism/SKILL.md'),
  ...Object.fromEntries(['CLAUDE.md', 'GOVERNANCE.md', 'SECURITY.md', 'ARCHITECTURE_INDEX.md', 'docs/README.md', 'docs/qortara-template-pin.json', '.qortara/.gitignore', '.qortara/ledger.jsonl', '.qortara/shadow.jsonl', ACTION].map((path) => [path, at(path)])),
  'the quickstart': readFileSync(new URL('../../../../docs/site/get-started/quickstart.md', import.meta.url), 'utf8').replaceAll('\r\n', '\n'),
};
const verbs = shippedVerbs();

/** Every way a page names a command that is not the one that works, each named with its page. */
function wrongCommands(name, text) {
  const out = [];
  // Someone else's command: `<word> check` where a sentence says to run it, or where it stands in code.
  const code = [...text.matchAll(/```(?:bash|sh)\n([\s\S]*?)```|`([^`\n]+)`/g)].map((m) => m[1] ?? m[2]).join('\n');
  for (const [, word, verb] of [...text.matchAll(/\b[Rr]un ()?([a-z][\w-]*) (check|build|verify|eval)\b/g), ...code.matchAll(/^()?([a-z][\w-]*) (check|build|verify|run|eval|deploy)\b/gm)].map((m) => m.slice(1))) if (word !== 'prism-code') out.push(`${name}: ${word} ${verb} is not a command a new project has`);
  for (const [, version, rest] of text.matchAll(/npx prism-code(@[^\s`]+)?(?: ([a-z-]+))?/g)) {
    if (version === undefined) out.push(`${name}: a bare npx prism-code${rest ? ` ${rest}` : ''} runs whichever version npx last kept`);
    else if (!/^@(latest|<version>|\d+\.\d+\.\d+)$/.test(version)) out.push(`${name}: npx prism-code${version} names no version`);
    else if (rest === 'init' && version !== '@latest') out.push(`${name}: init is written with @latest`);
  }
  // A tool a new project does not have, asked for in words: its checks, its runtime, or one of its commands.
  for (const [asked] of text.matchAll(/\b(?:qortara|prismpm)(?:['’]s)?\s+(?:[\w-]+\s+)?(?:checks?|runtime|repository|gates?)\b/gi)) out.push(`${name}: ${asked.replace(/\s+/g, ' ')} is not in a new project`);
  for (const verb of namedVerbs(text)) if (!verbs.has(verb)) out.push(`${name}: prism-code ${verb} is not a command`);
  return out;
}

test('every command a new project and the quickstart name is ours, exists, and runs the version that is meant', () => {
  assert.deepEqual(Object.entries(pages).flatMap(([name, text]) => wrongCommands(name, text)), []);
});

test('a command that cannot be followed is named: qortara, a bare npx prism-code, and an invented one with a version', () => {
  assert.deepEqual(wrongCommands('AGENTS.md', `${pages['AGENTS.md']}\nRun qortara check all at the gate.\n`), ['AGENTS.md: qortara check is not a command a new project has', 'AGENTS.md: qortara check is not in a new project']);
  // The words the files had, before a new project stopped asking for a tool it does not have.
  for (const [text, asked] of [['use the Qortara runtime rather\nthan manually editing evidence', 'Qortara runtime'], ['architecture entrypoint, and Qortara lifecycle\nchecks', 'Qortara lifecycle checks'], ["Run prismpm template check and Qortara's mandatory checks.", 'prismpm template check']]) assert.ok(wrongCommands('x', text).includes(`x: ${asked} is not in a new project`), text);
  assert.deepEqual(wrongCommands('SKILL.md', `${pages[`${SKILL}/SKILL.md`]}\n\`npx prism-code check\`\n`), ['SKILL.md: a bare npx prism-code check runs whichever version npx last kept']);
  assert.deepEqual(wrongCommands('AGENTS.md', `${pages['AGENTS.md']}\n\`npx prism-code@<version> nosuchverb\`\n`), ['AGENTS.md: prism-code nosuchverb is not a command']);
});

// What an app has only once an agent wrote it, or a build did.
const LATER = /^(app\/)?(\.prism\/.*|DESIGN\.md|design\/theme\.json|view\/prism(-ui)?\.(js|css))$|^prism(-ui)?\.(js|css)$|^(BRIEF\.md|model\/brief\.toml|src\/client)$|^node_modules\//;

test('every file and folder they name is in the new project', () => {
  const missing = [];
  for (const [name, text] of Object.entries(pages)) {
    if (name === 'the quickstart') continue;
    for (const [, span] of text.replace(/```[\s\S]*?```/g, '').matchAll(/`([^`\n]+)`/g)) {
      const path = span.replace(/^\.\//, '').replace(/\/$/, '');
      if (!/^[\w.@-]+(\/[\w.@-]+)*$/.test(path) || !(span.includes('/') || /\.(md|toml|json|lock|js|css|html|project)$/.test(span)) || LATER.test(path) || /^\.\w+$/.test(path) || /^(prism|uor|lexlean|template)\/.*\d$/.test(path)) continue;
      if (![project, join(project, 'app'), join(project, 'model'), join(project, SKILL)].some((root) => existsSync(join(root, path)))) missing.push(`${name}: ${span}`);
    }
  }
  assert.deepEqual(missing, []);
});

test('the kit the governance files came from is pinned only for files that are still its bytes', () => {
  const pinned = Object.entries(JSON.parse(at('docs/qortara-template-pin.json')).files);
  assert.equal(pinned.length, 7);
  for (const [path, { sha256, bytes }] of pinned) {
    const held = readFileSync(join(project, ...path.split('/')));
    assert.deepEqual([`sha256:${createHash('sha256').update(held).digest('hex')}`, held.length], [sha256, bytes], path);
  }
});

test('AGENTS.md is one page that names the skill, the commands and R1 to R6, and CLAUDE.md is that page', () => {
  const text = pages['AGENTS.md'];
  assert.ok(Buffer.byteLength(text) <= 5000, `${Buffer.byteLength(text)} bytes`);
  assert.ok(text.includes(`${SKILL}/SKILL.md`));
  for (const verb of ['check', 'build', 'verify', 'run', 'eval']) assert.ok(text.includes(`npx prism-code@<version> ${verb}`), verb);
  assert.match(text, /npx prism-code@latest init/);
  assert.match(text, /read `GOVERNANCE\.md`, `SECURITY\.md`/);
  assert.match(text, /stop that change and ask the owner\. Never invent an approval/);
  for (const rule of ['R1', 'R2', 'R3', 'R4', 'R5', 'R6']) assert.match(text, new RegExp(`^\\| ${rule} \\|`, 'm'), rule);
  assert.equal(at('CLAUDE.md'), '@AGENTS.md\n');
  assert.match(at('prism.project'), /^prism-code = "\d+\.\d+\.\d+"$/m, 'the version the commands stand for is where the page says');
});

test('the skill is in the project once, and where Claude Code looks there is a pointer to it', () => {
  const pointer = pages['.claude/skills/prism/SKILL.md'];
  assert.deepEqual(readdirSync(join(project, '.claude', 'skills', 'prism')), ['SKILL.md']);
  assert.ok(pointer.split('\n').length <= 12 && pointer.includes(`${SKILL}/SKILL.md`), pointer);
  // An agent chooses a skill by its name and description, so the pointer has the skill's own.
  const front = (text) => /^---\n[\s\S]*?\n---\n/.exec(text)?.[0];
  assert.equal(front(pointer), front(pages[`${SKILL}/SKILL.md`]));
});
