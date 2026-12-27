# Upgrade notes

What changes for you in each release, newest first. The full list of changes is in the
[changelog](https://github.com/UOR-Foundation/prismpm/blob/main/sdk/npm/prism-code/CHANGELOG.md).

## Move a project to a newer version

1. In `prism.project`, set the line `prism-code = "<version>"` to the new version.
2. Run `npx prism-code@<version> check`, then `build`, then `verify`, with that version.
3. If a command now refuses what passed before, read its section here first. A new refusal is most often a mistake that
   was there all along.

A holo built with an older version still opens. `npx prism-code@<version> verify app.holo` judges it again.

## 0.12.0

**What can stop you**

- `check` exits 1 when a theorem is proved but a stated example is wrong. It only warned before; `build` refused it
  already. Correct the rule, or the example if the new answer is the one you mean.
- `check` and `verify` exit 2 with `check.changed` when a project file is saved while they run. Run the command again.

**What is new**

- `prism-code guide` prints the long guides. A new project no longer carries a copy of them. An older project
  keeps its copy, and nothing needs to change there.
- `prism-code demo tamper` changes one byte in a copy of your app and shows the refusal. Your app is not touched.
- `prism-code run <app.holo> --mcp` gives a coding agent the app as a tool.
- A full disk or a damaged download is told as what it is, and leaves no part of an app behind.

## 0.11.21

**Update if you use 0.11.0 to 0.11.20.** If a project file was saved while a build ran, 0.11.4 to 0.11.20 could report
rules as proved that Lean's kernel had not checked, and 0.11.0 to 0.11.20 could take an app built from other text as the
current build. Judge every app you built with one of them again: `npx prism-code@latest verify app.holo`.
