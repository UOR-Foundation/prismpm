# Working on this app

This is a Prism app. Its rules are a LexLean model, Lean's kernel proves what the model guarantees, and one command
builds it into one file, a holo, that anyone can check. This page is the same in every app, and `template.lock` binds it.

Read `.agents/skills/prism/SKILL.md` before the first edit: it says how to write the model and the page. If it is not
there, `npx prism-code@latest init` in this folder writes it and leaves the model as it is.

## Where things are

| Path | What it holds |
| --- | --- |
| `app/src/` | The rules, what they guarantee (theorems) and their examples (acceptance vectors). |
| `app/view/` | The page. It shows what the rules answer and decides nothing. |
| `model/` | The register: `model/ids.toml` lists each claim and the theorems that prove it. |
| `features/suites/` | One scenario for each claim. |
| `CONFORMANCE.md` | Written by `build` from the register. Never edit it. |

## Commands

```sh
npx prism-code@latest init my-app             # start an app, in a new folder
npx prism-code@<version> check --json         # after every edit: is the model right, and what is not
npx prism-code@<version> eval "<request>"     # what the rules answer now, before a build
npx prism-code@<version> build --json         # check, then write the app and replay its examples
npx prism-code@<version> verify --json        # judge what was built; the work is done when this exits 0
npx prism-code@<version> run                  # open the app; it keeps running. With --input "<request>" it answers once and ends
```

`<version>` is the one `prism.project` names, as `prism-code = "..."`. A holo from anywhere else has no project: use
`npx prism-code@latest verify <file>.holo`. Every command runs on this machine, in its own process, and sends nothing.

## Rules

| Rule | Requirement |
| --- | --- |
| R1 | The model is the one source of every claim and of what the app does. `CONFORMANCE.md` is written by `build`, never by hand. |
| R2 | Claim levels stay apart: an imported fact is reproduced from the authority it names, a built claim is proved here, and an open claim is measured and never called proved. |
| R3 | A capability begins as a registered ID and a scenario, before its implementation; a `build` ID names the theorems of the model that prove it. |
| R4 | Nothing is deferred, stubbed, or hidden behind a flag that turns the claimed capability off. |
| R5 | Every public failure is registered with the exact refusal it answers, a rejecting scenario, and a replayed example that is refused. |
| R6 | What ships uses only locked dependencies: no wildcard, path, Git or development-only substitute. |

`check` enforces them, and each refusal names its rule and what to do.

## Decisions that are not yours

Before a change to policy, architecture, security or release, read `GOVERNANCE.md`, `SECURITY.md` and
`ARCHITECTURE_INDEX.md`. NOT_ESTABLISHED there means the owner has not decided yet. That does not hold up ordinary
work. When a change needs an approval that is missing, stop that change and ask the owner. Never invent an approval,
an identity or an exception, and never edit the records in `.qortara/` by hand.

## Order of work

1. Register the claim in `model/ids.toml`, then write its scenario in `features/suites/`.
2. Write the rule in `app/src/`, the theorem its ID names, and an example for every answer and every refusal.
3. Run `check` until it exits 0, then `build`, then `verify`.
4. Before you trust a new theorem or example, break the rule once on purpose and see `check` or `build` refuse it.

Never weaken a theorem, an example or this page to make a check pass; correct the rule. Use no other build tool.
