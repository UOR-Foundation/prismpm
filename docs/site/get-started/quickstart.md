---
title: Quickstart
description: Start an app from one command, change its rule, see Lean refute a mistake, and share one file anyone can check.
available_in: "0.2.0"
---
In five minutes you start a working app, change its rule, see a mistake caught before anything runs, and end with one file that anyone can check. You need Node.js 22 or later and nothing else.

This walkthrough targets the prism-code 0.12.0 starter on Node.js 22 or later. `@latest` selects the current release. If you already have a project, check [which workflow fits your project](/docs/get-started/introduction) before running any commands. Use the version recorded in your project for all subsequent steps.

## Start the app

```bash
npx prism-code@latest init my-app
cd my-app
```

`init` writes a small working app into `my-app` and nothing outside it. It ends by printing the commands you run next, each with the version that made your project:

```text
Next:
  cd my-app
  npx prism-code@<version> run                      checks, proves and builds the app, then opens it in its own holospace, with its editor

The gates run does, each on its own, every step in this process:
  npx prism-code@<version> check --json             the model checks and every theorem is proved
  npx prism-code@<version> build --json             check, then write the app
  npx prism-code@<version> verify --json            judge what was built and replay every acceptance vector
  npx prism-code@<version> run --input <text>       one request, answered and printed
```

On this page `<version>` stands for that number. It is also in the file `prism.project`, so you and everyone who works on the project run the same version.

## Open it

```bash
npx prism-code@<version> run
```

The app opens in your browser. It takes a name and accepts it only when it is 3 to 20 bytes long. It keeps running until you stop it with Ctrl-C.

To ask it one thing without a browser:

```bash
npx prism-code@<version> run --input ada
```

```text
accepted
```

## Change the rule

The rule is one line of `app/src/App.lex.tex`:

```tex
((3 <=? size) && (size <=? 20))
```

Change 20 to 30 and check it:

```bash
npx prism-code@<version> check
```

The check fails. The app also states a guarantee, `accepts_only_allowed_lengths`, which still says 20, and Lean's kernel, the program that judges proofs, names a length that breaks it. Decide which one you meant, the rule or the guarantee, and change that one. Then `check` passes again.

This is the whole loop: change a rule, run `check`, read what it names.

## Build one file

```bash
npx prism-code@<version> build
npx prism-code@<version> verify
```

`build` checks again, writes the app as one file, `app/.prism/build/my-app.holo`, and replays every example the model states. `verify` judges what was built. The file is called a holo. It carries the app, its rules and the record of what was proved.

Anyone can judge it, with no copy of your project:

```bash
npx prism-code@latest verify my-app.holo
```

## Work with an agent

Open the folder in Claude Code, Codex, Cursor or another coding agent and say what you want the app to do. The agent reads `AGENTS.md`, which says where the rules and the page are and which commands to run, and the Prism skill beside it. It is done when `verify` passes.

## Next steps

- [Core concepts](/docs/get-started/core-concepts)
- [Write the model](/docs/guides/write-the-model)
- [Use with agents](/docs/guides/agents)
