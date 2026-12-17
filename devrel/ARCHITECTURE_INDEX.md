# Architecture index

Start with [README.md](README.md) for the reader journey and [AGENTS.md](AGENTS.md) for model and acceptance boundaries.

| Area | Canonical entrypoint | Role |
| --- | --- | --- |
| Prism/LexLean model | [app/src](app/src), [model](model) | Source of modeled behavior and proofs |
| Generated coverage | [CONFORMANCE.md](CONFORMANCE.md), [devrel/subjects.json](devrel/subjects.json) | Capability catalog and pinned subject inventory |
| Prompt builder | [builder/cli.mjs](builder/cli.mjs), [examples](examples) | Prompt validation and generated application examples |
| Catalog implementation | [crates/devrel](crates/devrel), [scripts/subjects.sh](scripts/subjects.sh) | Read pinned subject models and build indexed resources |
| Site and publication | [site](site), [.github/workflows/pages.yml](.github/workflows/pages.yml) | Published tutorials, case studies and docs |
| Generation | [.github/workflows/generate.yml](.github/workflows/generate.yml), [Justfile](Justfile) | Updates generated catalog from pinned subjects |
| Native acceptance | [.github/workflows/bootstrap.yml](.github/workflows/bootstrap.yml), [prismpm.lock](prismpm.lock) | Full locked-SDK `just vv` boundary |
| Governance and security | [GOVERNANCE.md](GOVERNANCE.md), [MAINTAINERS.md](MAINTAINERS.md), [SECURITY.md](SECURITY.md) | Authority status, people and private reporting status |

**Source boundaries:** Do not hand-edit the generated catalog, conformance records or pinned universal policy to manufacture a passing result. Follow `AGENTS.md`. The README's hosted site links may still reference the historic `afflom.github.io` publication origin; that is not evidence of an org Pages migration.

## Architecture owner register

The sole canonical owner register is [docs/README.md](docs/README.md). The preceding source map is retained for navigation. Record authenticated scope appointments and decisions there; a map entry does not confer authority.
