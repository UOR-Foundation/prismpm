---
name: prism
description: Author, kernel-verify and build self-verifying Prism applications (.holo archives) from LexLean 1.2 models (.lex.tex) using only the local prism-code CLI. Use whenever creating, editing, proving, auditing or packaging a Prism app, a prism.toml manifest or a LexLean model, or when asked whether a .holo can be trusted before it runs.
---

# Prism

Author, formally verify and package a deterministic Prism application from one authoritative LexLean 1.2 model, with `prism-code`, run by `npx`, as the only dependency.

## What runs, and where

- **One dependency.** Node.js 22 or later, whose `npx` runs `prism-code`.
- **The version is part of the command.** `<version>` below is the one `prism.project` names: put that number in. `init` alone is run with `@latest`, and so is a command on a `.holo` that has no project. Without a version `npx` runs whichever one it last kept.
- **Everything in this process.** LexLean checks the model as WebAssembly, Lean's own kernel proves every theorem as WebAssembly, and the app is written with nothing compiled. No command starts a server, a container, a cloud build or a host Lean toolchain, and none changes the machine's configuration.
- **Nothing is fetched or sent.** Nothing about a model leaves the machine. LexLean and Lean's kernel ship inside prism-code, each admitted only when its bytes have the BLAKE3 label prism-code pins, so a first run needs no network.
- **Say only what was established.** "Proved" is for what Lean's kernel proved. "Tested" is for what the acceptance vectors cover.

## Rules

Hold to all six before and during every change.

1. **One source of behavior.** Author all domain logic, state transitions, bounds, error codes and theorems in the `.lex.tex` modules. Never hand-edit what a build wrote, and never add fallback code beside the model.
2. **Keep the three kinds apart.** A theorem Lean's kernel proved is *built*. A standard cited from its authority is *imported*; never restate it as a local theorem. A runtime or benchmark figure is *open*; never call it proved.
3. **State it first.** Before changing behavior, state the guarantee as a theorem and the behavior as examples in the model, so `check` or `build` fails first for what is not there yet.
4. **No stubs.** No `sorry`, no undeclared axiom, no placeholder value, no flag hiding unfinished behavior. A theorem's `axioms` member lists exactly what its proof uses.
5. **Typed failures.** Model every rejection as an explicit typed answer with recovery text, and give each at least one rejecting example.
6. **Locked imports.** Resolve every import through the committed `lexlean.lock`. Never edit a lock by hand. After `lexlean.toml` or a lexicon of the project's own changes, `npx prism-code@<version> lock` writes the lock again, and LexLean checks it before it is written.

`prism-code check` enforces rules 4 and 6 and the theorems of rule 3. `build` and `verify` enforce the examples of rules 3 and 5. In a workspace made from the project template, which keeps ledgers under `model/` and scenarios under `features/`, `check` also runs the contract's ratchet for rules 1, 2 and 3 and reports each violation with a `contract.` code; `./references/template-contract.md` lists them. In a plain app, rules 1 and 2 are yours to keep.

## Where things are

Find the model root before editing: the project root, or the one subdirectory that holds a `lexlean.toml` (`app/` in a template workspace).

- `prism.toml`: the application's identity and its capability grant, deny by default.
- `prism.project`: the project's ID to a holospace, made once by `init`. No build reads it; never change it to pass a check.
- `lexlean.toml` and `lexlean.lock`: the LexLean project and its locked digests.
- `src/*.lex.tex`: the LexLean modules, the model and its proofs.
- `view/`: the app's own page, entered at `view/index.html`: its whole interface, authored, not proved, built from the design system.
- `design/theme.json` and `DESIGN.md`: the app's own look, when the user named one: its tokens, and the choice in words.
- `language/`: the lexicons the modules are bound to, when the project has them.
- `.prism/build/`: what `build` wrote. Never edit it.

`./references/lexlean-1.2.md` is the LexLean an app uses: every form, the rules LexLean holds them to, and the proof kinds the kernel accepts. LexLean's vocabulary is closed, so a guessed form is refused. Read it before the first edit.

## Workflow

### 1. Scaffold or inspect

Every Prism app starts with one command:

```bash
npx prism-code@latest init <app-name>
```

It writes the canonical template and this skill beside it, all inside the folder, fetching nothing, and never writes over a file that is there. Every app starts from the same template, simple or complex; there is no other to choose. Its LexLean app is in `app/src/`, a working model to replace with the app the user describes. Its ledgers are in `model/`: `ids.toml` lists each capability by ID, with a level and the theorems that prove it. Its scenarios, one for each ID, are in `features/suites/`. Its page is in `app/view/`, a starter to replace with the interface the user describes. Run again in a folder that holds a model, it leaves the model as it is. In an existing project, read `prism.toml`, `model/ids.toml` and the modules under `app/src/`, then establish where it stands:

```bash
npx prism-code@<version> check --json
```

### 2. Gate the manifest

Keep `prism.toml` deny by default. A pure text application needs no grant. Never write a credential, a token or a secret-shaped literal in it.

```bash
npx prism-code@<version> manifest --json
```

Fix every finding before going on.

### 3. Brief, then the model

Before any model code, turn the person's intent into a brief, however short their request. An exceptional app comes from facts you can check at every step, not from adjectives. Write it in the model's own files, so it cannot drift from what is built:

- **Thesis and audience.** One sentence each in `model/brief.toml` (`schema = "prism/brief/1"`): what the app proves and for whom, such as "Don't trust the casino. Check the proof." Every part of the app serves it.
- **Closed facts.** Every rule as exact data in the model, not a description of it: the table, the order, the payouts, every limit as a number. Leave no design decision for later.
- **One binding invariant.** The single equation the domain rests on (in roulette, (payout + 1) × numbers covered = 36 for every bet), stated as the flagship theorem.
- **Guarantees, theorem first.** Each as a row in `model/ids.toml` naming its theorem, written before its implementation so `check` fails first.
- **Refusals at every boundary.** Each as a `failure` row with its example. Each threshold as a `[[limit]]` in the brief with requests `below`, `at` and `above` it, each one a stated example, so an earlier guard never hides a later one.
- **A page that decides nothing.** The facts the page must never hold as `[[constant]]` rows; `check` refuses a page script that holds one, or a limit, as a literal (`page_may_show` gives the reason where the page only reads it).
- **Defects that must be caught.** For each guarantee, a plausible bug as a `[[defect]]` with the exact edit that plants it (`file`, `find`, `replace`). `npx prism-code@<version> defects` plants each in a copy and fails when the model does not catch it: a guarantee no bug can break proves nothing.
- **Open, honestly.** What is measured or assumed and never proved (randomness quality, the page, performance) as `open` rows in `model/ledger.toml`.

Run `npx prism-code@<version> brief` and show the person `BRIEF.md` before building, when they are there to read it; it marks each guarantee with its status and stays true as the app grows. A guarantee the kernel proved reads `proved, statement not accepted` until the person has read its statement and runs `npx prism-code@<version> brief --accept <ID> --by "<their name>"`; after any change to what the theorem states or reaches it reads `proved, statement changed since accepted`, and that is theirs to read and accept again, never yours. A guarantee marked `about a rule, not the app's answer` proves a rule and says nothing of how a request is read or answered: say so when you report it. Never weaken a gate to pass it: no deleted example, dropped theorem, added axiom, widened answer or waived page fact without its reason.

1. List the capability first: a row in `model/ids.toml` with its level, statement and `theorems`, then its scenario in `features/suites/`. A refusal is a row with `failure`, the exact response the app refuses with, and `negative`, and its scenario is tagged `@rejects`.
2. Write total functions over bounded inputs: explicit ranges, total matches.
3. State each guarantee as a theorem, and name it in its row as `Module.name`: say what would break it, then prove that never happens.
4. State examples for every accepted path and every refusal. Each becomes an acceptance vector, and a registered refusal needs one answered with exactly its text. `npx prism-code@<version> eval "<request>"` prints what the model on disk answers now, in under a second and before any build, so write the example from that answer once you have read it and agree; `eval --vectors` names each stated example the model no longer answers as stated, and `eval --as-vector "<request>"` prints the answer as the vector to paste once you agree with it.
5. `npx prism-code@<version> build` regenerates `CONFORMANCE.md` from `model/ids.toml`; never edit it by hand.
6. **A stateful app (a game, a board, a running total) keeps no state in the model.** The page sends the whole state with each request and the model answers the next state, so every transition is a total function the kernel can judge. The pattern, as the arcade starter (Lumen) and `references/apps/chess.md` write it:
   - Encode the state as fixed-width text: each number in a fixed count of digits (`level` in 2, `score` in 7), then the board one character a cell, so a field is read by its offset and the whole state has one length the model checks first.
   - Parse with fuel: a recursive reader takes a `Nat` fuel bounded by the state's length, so it terminates by construction and answers a typed refusal (`invalid request: …`) for any line that is not a state this app answered.
   - Write the next state with the same fixed widths, padding each number to its width; a number that would overflow its width is a rule of the model (cap it, or end the game), never a page's choice.
   - Name the events the page shows (a capture, a level cleared, game over) as one digit of the state, so the page draws what the model decided rather than working it out.
   - The page holds only the last answer and draws it; on a canvas, read every colour from the theme's tokens (`getComputedStyle(document.documentElement).getPropertyValue('--primary')`), never a literal.
   - Under `npx prism-code@<version> run --watch`, a change to the model alone reaches the open page without reloading it, so a game in progress keeps its state while you change its rules.

### 4. Build the page

Every app is two halves: the model in `app/src/`, which decides, and the page in `app/view/`, which shows. Build the page as a complete, polished interface for what the user asked for, whatever kind of app it is: a game board, a dashboard, an editor, a form, a tool. Never leave the starter page in place.

The page is built from the Prism design system, never from hand-written CSS. Read `references/design.md` (or `npx prism-code@<version> design --json`, which includes the app's theme) before writing it. `check` refuses anything outside the system and names what to use instead.

1. **Settle the look first, then name the product.** Give every app a short product name and a wordmark (`brand`). If the user named no style, choose the look yourself, as a good designer would, and say which: the default brand (no theme), or a preset that suits the app, written as `{"schema":"prism/theme/1","preset":"paper"}`: `paper` (cream, near-black ink, serif display, for sites and tools), `noir` (near-black, cream ink, gold accent, for dashboards), `evergreen` (warm paper, deep green), `terracotta` (warm paper, clay) or `midnight` (navy, gold, for games). If they named a style ("sci-fi", "playful", "like a bank"), offer three palettes, two type pairings and two densities in one short question. Record the answer: the words in `app/DESIGN.md`, the tokens in `app/design/theme.json` (`prism/theme/1`: a preset and only the colour roles, radii, families and modes that change). Re-read `app/DESIGN.md` at the start of every turn and keep to it.
2. **Design the protocol.** The model's request and answer lines are the page's only API: short, plain text the page writes and parses, such as `move QH KS` answered `ok <new state>`. An app that keeps state sends its state in the request and gets the next state in the answer, so the model decides every transition and the page only holds what it was given.
3. **Ask, never decide.** `const { invoke } = globalThis.prism;` then `await invoke(line)`. Every rule, score, legality and limit is the model's: the page draws what the model answered. The build writes `prism.js`, `prism.css` and `prism-ui.js`; never write any of them.
4. **Compose from the catalogue, which is shadcn/ui.** The components are shadcn/ui's own, compiled from its source: write the markup its components render, with the same `data-slot`, `data-variant` and `data-size` (`card` with `card-header`, `card-title`, `card-action`, `card-content`, `card-footer`; `item`; `field`; `empty`; `input-group`; `button-group`; `toggle-group`; `tabs`; `table`; `badge`; `sidebar-menu`). What you know of shadcn/ui applies; there is no React and no `className` of your own beyond the utilities. Keep the starter's `<head>`. Use components by name, `<button data-slot="button" data-variant="outline">`, on the element each is made for, and lay them out with utilities: Tailwind's names bound to the tokens (`flex gap-4 md:grid-cols-3 text-muted-foreground`). There are no arbitrary values, palette colours, inline styles or fonts of your own. Premium is a display face for titles, warm paper with one accent, few meaningful icons and generous space: open a page with `page-header` (an `eyebrow`, then the title) and a landing screen with `hero`; give figures as shadcn's section cards (a `card` whose header holds a `card-description`, a large `card-title` and a `card-action` badge with a trend icon, over a `card-footer`), or as `stat`; show a row's state as `status`; show choices as `choice` cards; number a long form with `steps`; search with `input-group`; and put an `icon` (`data-icon`, 156 lucide icons) only where it says something. Keep colour scarce: ink and paper, and one accent for the one thing that matters. Use the app patterns the catalogue has: `brand` for the wordmark, `app` and `toolbar` for the shell, `split` and `sidebar` for two panes, `list` and `list-item` for choices, `stat` and `chart` for figures, `thread`, `bubble` and `composer` for a conversation, `board` and `board-cell` for a board game, and `table-top`, `pile` and `playing-card` (dragged and dropped by the runtime, which sends `ui:move`) for a card game. Imitate the nearest reference app in `references/apps/`: chess, budget, messenger, dashboard or booking. Each carries its model (`app/src/`) before its page, so read the rules and state of the nearest one as well as its markup.
5. **One script, no imports.** Load each script with its own `<script>`; a holospace inlines every file into one document, so an `import` between files finds nothing. Do not take focus at load.
6. **Finished, not a demo.** A layout that works from phone to desktop, light, dark and immersive, keyboard use, and the loading, empty and error states the catalogue gives (`skeleton`, `empty`, `alert`, `field-error`).
7. **Pass the gate, then see it work.** Run `npx prism-code@<version> check --json` until it reports no `design.` diagnostic. Then run the app (`npx prism-code@<version> run`), open it in a real browser, take every action it offers, including the refusals, and look at it in light, dark and at a phone's width. Read the console: an error there is a bug. Fix what you find and look again.

The page is authored, not proved: say so. "Proved" stays for the model's theorems, and "tested" for its acceptance vectors.

### 5. Check after every edit

```bash
npx prism-code@<version> check --json
```

`check` reads `prism.toml`, checks the model and proves every theorem, in seconds, and writes nothing in the project. It also enforces the template contract, R1 to R6 in `AGENTS.md`: `CONFORMANCE.md` is generated from `model/ids.toml` (R1); every level is some-true, build or open (R2); every ID has a scenario, and every theorem a build ID names is stated and proved (R3); every refusal listed there has a `@rejects` scenario and a vector answered with it (R5); imports are locked (R6); and every universal policy file still has the label `template.lock` binds. Each violation is a diagnostic with a `contract.` code. It answers one JSON report: `ok`, a `summary` with the modules checked and the theorems proved, and `diagnostics`, each with a `code`, a `file`, a `line`, a `message` and often a `remediation`. Make exactly the fix a diagnostic names, in the model, and run it again until it exits 0.

Each theorem gets one of four answers. One that is not proved has a diagnostic with the reason and the next step; `summary.verdicts` counts all four, and `summary.theorems` lists the proved ones too when there are at most eight:

- **proved**: Lean's kernel accepted a proof, within the axioms the theorem declares.
- **refuted**: the kernel proved the opposite at the input it names. The rule or the statement is wrong; fix the one that is.
- **undecided**: it was judged, and neither was found. Never report it as false.
- **no verdict**: nothing judged it, so nothing is known. Fix what stopped the run first.

Every example the rules answer otherwise than stated fails the check, with what was stated and what is answered now, even when every theorem is proved: read those first, they are often the shortest way to the mistake. An `examples.branch` warning names a branch no example reaches; add an example that gets there. `examples.unread` says some examples were not run here, so nothing is known of those until `build`.

Exit codes: 0 passed; 1 a theorem is not proved, an example is answered otherwise than stated, or the contract is broken; 2 the manifest or the model does not check.

### 6. Build, then verify

```bash
npx prism-code@<version> build --json
npx prism-code@<version> verify --json
```

`build` checks again, writes the app under `app/.prism/build/` and replays its acceptance vectors. To try the app, run the project: `npx prism-code@<version> run --input "<request>"` builds it when the model changed, then runs exactly the holo that build wrote, and with no input serves its view. A project needs no signature to run what was proved here. A holo from anywhere else that carries its proof record is proved again by `run` before it starts; one that carries none is judged by the default policy. `verify` checks the model again, requires what is built to be the build of the model as it is on disk, and replays every vector on a fresh instance. The task is not done until `verify` exits 0 and its report shows every theorem proved, the identities verified and every vector passing.

A holo from anywhere else is judged the same way, before it runs:

```bash
npx prism-code@latest verify <AppName>.holo --json
npx prism-code@latest inspect <AppName>.holo
```

When a host application consumes the holo, write its typed bindings:

```bash
npx prism-code@latest generate <AppName>.holo --out src/client
```

## Never

- **Never weaken a gate to pass it.** Do not delete a rejecting example, drop a theorem, add an axiom or widen an answer to silence a failure. Repair the rule or the bound in the model.
- **Watch ordered rules.** In a rule table or a chain of guards, test the boundary values (zero, the greatest, one either side of a threshold), so an earlier rule never shadows a later one.
- **Never add another build step.** No container file, no server configuration and no outside compiler to work around a diagnostic.
- **Never edit a holo's bytes.** A holo that `verify` refuses is refused. Report it; do not run it.

## Reference

`npx prism-code@<version> --help --all` lists every command, and `--help` after one prints its own usage. What each exit code means:

<!-- generated:exits:begin -->
| Exit code | Name | Meaning |
| --- | --- | --- |
| 0 | ok | The verb did what you asked, or `check` reached a verdict the policy accepts. |
| 1 | vectors failed | A theorem of the model is not proved, at least one acceptance vector did not replay or the holo carries none, `replay` diverged, `verify-attestation` did not verify, `check` reached a verdict the policy rejects, or `pull` found a digest that does not match or a holo that fails verification and wrote nothing. |
| 2 | refused | The holo, capability file or manifest cannot be read or fails its checks, the model does not check, an identity check failed, a guest import, the holo's world or a provider is not granted, or a provider failed; or `check` reached no verdict: not a holo, an unreadable policy or an unknown format revision; or `push` or `pull` got no answer: an unreachable registry, refused credentials, a reference that does not exist or referrers that cannot be stored; or an export's bytes differ from the build manifest; or `generate` refused to write: the guest does not conform to its world, or a file in the output directory is not one it wrote; or `replay` could not be carried out. |
| 3 | signing failed | `attest` could not sign, or the optional sigstore packages are not installed. |
| 10 | proof mismatch | `run` refused a holo for a proof reason. 11 is a world mismatch, 12 a determinism violation, 13 a replay error. |
| 64 | usage | The arguments were wrong. |
| 70 | untyped | Dispatch threw something untyped: a guest trap, or a bug in the runtime. |

Node.js 22 or later, and nothing else. Every command runs in this process; LexLean and Lean's kernel ship in the package as WebAssembly, so no command needs a network, a server or a container. `--help` after any command prints that command's usage and runs nothing.
<!-- generated:exits:end -->

### Try it on the sample holo

The package ships a sample holo, `Calculator.holo`, so these run without building anything, in a folder where `npm install prism-code` has run.

<!-- generated:try:begin -->
```bash
npx prism-code@<version> --version   # print the installed version
npx prism-code@<version> inspect node_modules/prism-code/fixtures/Calculator.holo   # print what the holo says about itself, without running it
npx prism-code@<version> vectors node_modules/prism-code/fixtures/Calculator.holo   # replay its acceptance vectors; exit 0 means every one passed
```
<!-- generated:try:end -->

### Load a holo from code

Three calls: `load` opens a holo and verifies its digests, `dispatch` runs one request on the instance, `acceptance` replays the examples the holo carries.

<!-- generated:example:begin -->
```js
import { load } from 'prism-code';

const app = await load('./Calculator.holo');
console.log(app.name, app.identities.verified);

const response = await app.dispatch(new TextEncoder().encode('1\tadd\t20\t22'));
console.log(JSON.stringify(new TextDecoder().decode(response)));

const result = await app.acceptance();
console.log(result.passed, 'of', result.total, 'examples replayed');
```

```text
Calculator true
"1\tok\t42"
22 of 22 examples replayed
```
<!-- generated:example:end -->

### Docs

<!-- generated:docs:begin -->
- https://universal-coordinate-foundation.lovable.app/docs/llms.txt: the index of every page, written for agents
- https://universal-coordinate-foundation.lovable.app/docs/llms-full.md: every page in one file
- https://universal-coordinate-foundation.lovable.app/docs/reference/cli: every command, flag and exit code
- https://universal-coordinate-foundation.lovable.app/docs/reference/release-status: what has shipped and what is planned
- https://universal-coordinate-foundation.lovable.app/docs/guides/verify-and-inspect: check and inspect a holo
- https://universal-coordinate-foundation.lovable.app/docs/guides/agents: agents and holos
- https://universal-coordinate-foundation.lovable.app/docs/reference/holo-format: the byte layout of a holo
- Append `.md` to any page URL to get that page as Markdown.
<!-- generated:docs:end -->
