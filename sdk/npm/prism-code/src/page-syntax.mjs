/**
 * Whether the scripts of an app's page can be read as JavaScript at all: one that cannot never runs, and the browser
 * says so only in a console no one has open. Each is compiled and none is run. A page is authored, not proved, so
 * nothing more is said of what its scripts do. And whether the files a page names are there: a script or a stylesheet
 * that is not is as silent, and so is a script no file of the page names.
 */
import { spawnSync } from 'node:child_process';
import { Script } from 'node:vm';
import { DESIGN_RUNTIME, DESIGN_SHEET, htmlTags, usesDesign, withoutCssComments, withoutHtmlComments, withoutJsComments } from './design/compile.mjs';
import { PAGE_CLIENT } from './journey/app-view.mjs';
import { distance } from './journey/hints.mjs';

/** A script's type that a browser runs: none, a JavaScript name, or `module`; any other holds data. */
const RUNS = /^(|module|(text|application)\/(x-)?(java|ecma)script)$/i;

/** What is wrong with `code`, `{ line, message }` counted from its first line, or null. Node names no line of a module's fault.
 * With `either`, only what reads neither as a script nor as a module: how a page's file is loaded is not always in the
 * page, as one that another imports. Its line is the script's when both ways stop at the same fault. */
function fault(code, module, either = false) {
  if (!module) {
    try { new Script(code, { filename: 'page' }); return null; } catch (error) {
      const said = { line: Number(/^page:(\d+)/.exec(error.stack ?? '')?.[1]) || 1, message: error.message }, module = either && fault(code, true);
      return !either || module?.message === said.message ? said : module;
    }
  }
  // Most modules read as the body of an async function, without starting anything.
  try { new Script(`(async () => {"use strict";${code}\n})`); return null; } catch { /* it may import or export: ask Node itself */ }
  const read = spawnSync(process.execPath, ['--experimental-vm-modules', '--no-warnings', '--input-type=module', '--eval', 'import { SourceTextModule } from "node:vm"; import { readFileSync } from "node:fs"; try { new SourceTextModule(readFileSync(0, "utf8"), { identifier: "page" }); } catch (e) { process.stdout.write(JSON.stringify({ line: null, message: e.message })); }'], { input: code, encoding: 'utf8', timeout: 10_000, windowsHide: true });
  try { return JSON.parse(read.stdout); } catch { return null; } // it read, or could not be asked: nothing is said
}

/** The scripts of the page in `files` (a Map of `/path` to bytes) that cannot be read: `[{ file, line, message }]`. */
export function unreadableScripts(files) {
  const out = [], text = (bytes) => new TextDecoder().decode(bytes);
  const say = (file, code, module, before = 0, either = false) => { const f = fault(code, module, either); if (f) out.push({ file, line: f.line && before + f.line, message: f.message }); };
  const page = [...files].filter(([p]) => p.startsWith('/view/')).map(([p, bytes]) => [p.slice(1), bytes]);
  for (const [path, bytes] of page.filter(([p]) => /\.html?$/i.test(p))) {
    const whole = text(bytes);
    for (const tag of htmlTags(whole).filter((t) => t.tag === 'script' && RUNS.test(t.attrs.get('type')?.trim() ?? ''))) {
      if (tag.attrs.get('src') === undefined && tag.body) say(path, tag.body, tag.attrs.get('type')?.trim().toLowerCase() === 'module', whole.slice(0, tag.bodyIndex).split('\n').length - 1);
    }
  }
  for (const [path, bytes] of page.filter(([p]) => /\.m?js$/i.test(p))) say(path, text(bytes), /\.mjs$/i.test(path), 0, true);
  return out;
}

/** The file of the page that `ref`, written in the page file `from`, names: its path under view/, or null for an address elsewhere. */
function named(ref, from) {
  if (/^([a-z][a-z\d+.-]*:|\/\/)/i.test(ref)) return null;
  const url = new URL(ref, `http://page/${from}`);
  try { return decodeURIComponent(url.pathname).slice(1); } catch { return url.pathname.slice(1); }
}

/**
 * What the page in `files` (as above) names and does not have, and the scripts it has and nothing names:
 * `{ missing: [{ file, line, name, near }], unnamed: [file] }`, `near` a file of the same kind with nearly that name.
 * `build` writes `prism.js` beside every page, and the design system's two files beside one that links its sheet.
 */
export function pageLinks(files) {
  const page = new Map([...files].filter(([p]) => p.startsWith('/view/')).map(([p, bytes]) => [p.slice(6), new TextDecoder().decode(bytes)]));
  const written = [PAGE_CLIENT, ...(usesDesign(new Map([...files].filter(([p]) => p === '/view/index.html').map(([, bytes]) => ['index.html', bytes]))) ? [DESIGN_SHEET, DESIGN_RUNTIME] : [])];
  const kind = (path) => /\.(css|m?js)$/i.exec(path)?.[1].toLowerCase().replace('mjs', 'js');
  const missing = [];
  for (const [file, text] of page) {
    if (!/\.html?$/i.test(file)) continue;
    const tags = htmlTags(text);
    if (tags.some((t) => t.tag === 'base')) continue; // its addresses are counted from somewhere else
    for (const { tag, attrs, index } of tags) {
      const ref = (tag === 'script' && RUNS.test(attrs.get('type')?.trim() ?? '') ? attrs.get('src') : tag === 'link' && /\bstylesheet\b/i.test(attrs.get('rel') ?? '') ? attrs.get('href') : '')?.trim();
      const path = ref ? named(ref, file) : null;
      if (path === null || page.has(path) || written.includes(path)) continue;
      const near = [...page.keys(), ...written].filter((p) => kind(p) === kind(path)).map((p) => [distance(p, path), p]).filter(([d]) => d <= 3).sort((a, b) => a[0] - b[0])[0]?.[1] ?? null;
      missing.push({ file: `view/${file}`, line: text.slice(0, index).split('\n').length, name: path, near });
    }
  }
  const said = [...page].map(([p, text]) => [p, kind(p) === 'js' ? withoutJsComments(text) : kind(p) === 'css' ? withoutCssComments(text) : withoutHtmlComments(text)]);
  const unnamed = [...page.keys()].filter((p) => kind(p) === 'js' && !said.some(([q, text]) => q !== p && new RegExp(`(^|[^\\w-])${p.split('/').pop().replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\w-])`).test(text)));
  return { missing, unnamed: unnamed.map((p) => `view/${p}`) };
}
