# MNIST architecture

MNIST is a worked example of the ONNX int8 network expressed in LexLean. The source, generated artifacts, measured results and proofs have distinct authority.

| Boundary | Source | Responsibility |
| --- | --- | --- |
| Network and contract | [src/Mnist](../../src/Mnist/), [Model.lex.tex](../../src/Mnist/Model.lex.tex) | Authoritative model, validators and theorem obligations |
| Tensor inputs | [artifacts](../../artifacts/), [Params.lex.tex](../../src/Mnist/Params.lex.tex), [lexlean.toml](../../lexlean.toml) | Digest-bound model parameters |
| Compiler | [lexlean.lock](../../lexlean.lock), [lean-toolchain](../../lean-toolchain) | Existing toolchain and dependency identity; migration separately governed |
| Export | [production request](../../production/request.json), [dist](../../dist/), [Justfile](../../Justfile) | Source-owned export and offline artifact replay |
| Conformance | [model](../../model/), [features](../../features/), [crates/conformance](../../crates/conformance/) | Registered claims, scenarios and checks |
| Evidence | [fixtures](../../fixtures/), [head-to-head](../evidence/head-to-head.md), [rendering](../evidence/rendering.md) | Measured accuracy and historical timing, not universal performance proof |
| Native qualification | [bootstrap](../../.github/workflows/bootstrap.yml), [model workflow](../../.github/workflows/model.yml), [VERIFICATION.md](../../VERIFICATION.md) | Existing compiler and full SDK gate |

Preserve the distinction between kernel-established results, measured accuracy, and open overflow proof obligations described in [README.md](../../README.md). Do not manually edit generated exports or conformance to manufacture acceptance. Required SDK locks are absent at the observed base; complete native acceptance is not established by the committed bundle. Accountable scope owner remains NOT_ESTABLISHED.
