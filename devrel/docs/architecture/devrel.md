# Prism DevRel architecture

The project provides a model-driven developer resource catalog and example builder. The following source map describes custody, not a claim of current publication or production qualification.

| Boundary | Source | Responsibility |
| --- | --- | --- |
| Product model | [app/src](../../app/src/), [model](../../model/) | Model and registered claims |
| Catalog | [devrel/subjects.json](../../devrel/subjects.json), [crates/devrel](../../crates/devrel/) | Pinned subject inventory and catalog generation |
| Builder | [builder/cli.mjs](../../builder/cli.mjs), [examples](../../examples/) | Prompt-driven generation and examples |
| Experience | [site](../../site/), [brand](../../brand/), [frame](../../frame/) | Site, design authority and frame integration |
| Generation | [Justfile](../../Justfile), [generate workflow](../../.github/workflows/generate.yml) | Existing repin, regeneration and automated write boundary |
| Qualification | [VERIFICATION.md](../../VERIFICATION.md), [prismpm.lock](../../prismpm.lock), [bootstrap](../../.github/workflows/bootstrap.yml) | Locked native acceptance; do not replace it with documentation checks |
| Publication | [Pages workflow](../../.github/workflows/pages.yml) | Existing proof-bearing example and site publication; separately governed |

Preserve generated [CONFORMANCE.md](../../CONFORMANCE.md), locked policy and native verification. Owner appointments and release authority remain NOT_ESTABLISHED in this register. Do not infer that a successful build authorizes production publication.
