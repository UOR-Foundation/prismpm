# MNIST

![MNIST: verified handwritten digit classification](assets/readme-banner.webp)

This example is maintained in [UOR-Foundation/prismpm](https://github.com/UOR-Foundation/prismpm) under `examples/mnist`. It was migrated from the standalone repository `UOR-Foundation/mnist`, branch `consolidation/mnist-sdk-194` at `d1bf800e65235a10a21dc617e5816ec8d755b35d`; that repository was archived on 2026-12-29 and is read-only at [The-UOR-Foundation-Archive/mnist](https://github.com/The-UOR-Foundation-Archive/mnist). The complete history of that branch is recoverable from [`migration-history/mnist.bundle`](../../migration-history/mnist.bundle). References written `mnist#N` below are issues and pull requests of that source repository, cited as provenance; its open issues now continue in this repository.

A neural network can classify an image correctly in a test and still leave questions about how its arithmetic and generated implementation behave. This project is a reference example of expressing an existing handwritten-digit classifier in a formal model, deriving a Rust library and attaching evidence that can be checked separately from the model source.

The checked claim is narrower than universal classification accuracy: the model requires a 784-byte image and constrains the result to a digit, while the comparison with ONNX Runtime is a measured result on a finite test set. The accumulator overflow proof is not yet established.

## Start here

- **Inspect the product:** [production request](production/request.json) names the classifier root and target; [bundle result](dist/result.json) binds the generated artifacts and source identities. Compare the root and target in both files as a document-first evaluation.
- **Replay the bundle:** with the LexLean compiler at the commit the [model workflow](.github/workflows/model.yml) pins (the commit the LexLean `v0.4.4` tag names), from this directory (`examples/mnist`) run:

  ```sh
  lexlean production verify-artifact dist
  ```

  Successful verification exits zero. The [SDK checks](#gates) also replay the model and run all six conformance tests.
- **Understand the evidence:** read [what is established and what is measured](#what-is-established-and-what-is-measured), [conformance tests](crates/conformance/tests/mnist.rs) and [verification policy](VERIFICATION.md). The model, lock and bundle committed here are the LexLean 0.4.4 and Lean v4.32.2 migration proposed in the source repository as [mnist#26](https://github.com/The-UOR-Foundation-Archive/mnist/pull/26), rebound to the commit the LexLean `v0.4.4` tag names; this README describes that migrated model, not the source repository's `main` branch.

## Contents

- [The model](#the-model)
- [What is established, and what is measured](#what-is-established-and-what-is-measured)
- [The product](#the-product)
- [Layout](#layout)
- [Gates](#gates)

The ONNX Model Zoo's int8 MNIST network as one LexLean model: its parameters
are content-addressed artifacts, its network is a language-1.2 graph, its
boundary is a contract with validators and evidence, and its product is a
certified Rust package bundle that replays offline. Everything under
`src/Mnist/` is the single source; the Lean, the LaTeX, the kernel theorems,
the certificates and the Rust package are derived from it by the locked
LexLean compiler, and nothing in this directory implements the model in any
other language (R1).

## The model

`mnist-12-int8.onnx` (CNTK-trained, quantized with Intel Neural Compressor;
`model/authorities.toml`): uint8 activations with zero point 0, int8 weights,
int32 biases, about 6,000 parameters.

| Module | What it states |
| --- | --- |
| `Params` | the ten parameter tensors as `int_tensor` artifacts of the ONNX initializers' bytes (`artifacts/`, configured by BLAKE3 label in `lexlean.toml`; the kernel ties each decoded value to its bytes), and the accessors the network reads them through |
| `Core` | list utilities, the 32-bit fixed-point requantization, dot product, argmax |
| `Conv` | the fused 5×5 convolution: one fold per output row over five padded rows and the accumulator row |
| `Pool` | 2×2 and 3×3 max pooling |
| `Network` | conv1 (1→8), pool, conv2 (8→16), pool, flatten, the ten output codes, `classifyRows : list (list int) → nat` |
| `Model` | the product boundary: a `bytes` image, the contract `ImageClassifier`, the realization `MnistNet`, the evidence, the model `MnistModel`, and the production root `classify` |
| `Image0`, `Conv1Image0`, `Conv2Image0A/B`, `Scenarios` | the kernel-checked forward pass on test image 0 and the unit scenarios |

The contract: precondition `IsImage b` (784 bytes), postcondition
`IsDigit y` (`y ≤ 9`), each with an executable validator and its soundness
theorem. The realization is the network over the image's rows; the evidence
is the universal theorem that every image satisfying the precondition is
classified to a digit (`satisfies_contract`), so the postcondition check is
discharged by proof and only the precondition runs at the boundary:
`Mnist.Model.classify : bytes → result nat contract_violation` refuses an
input that is not 784 bytes and returns a digit otherwise.

Requantization is exact integer arithmetic,
`clamp((acc + bias) · M + 2³¹ + Z · 2³² quot 2³², 0, 255)` with
`M = round(s_in · s_w / s_out · 2³²)` per channel, the multipliers artifacts
derived from the model's scales. Every input-sized loop is a `list_fold`; there is no indexing of the image,
and the recorded eligibility analysis admits `allocation` and `overflow`.
This is not a claim of recursion-free generated Rust. The source repository's
library before the LexLean 0.4.4 migration contained self-calling fold drivers
(for example `f9` and `f12`); in the library committed here those two are
loops, but no check in this example establishes that the whole generated
crate is free of recursion. See [rendering evidence](docs/evidence/rendering.md)
for the distinction between the registered effect analysis and runtime
behavior, now tracked in [#1069](https://github.com/UOR-Foundation/prismpm/issues/1069) (originally mnist#4).
The `MN-02` register row still says the runtime closure contains no recursion
and has not been restated.

## What is established, and what is measured

Kernel-checked by `lexlean verify` (the attestation the bundle carries):

- each artifact's decoded value is the decoding of its bytes (`W.decoded`),
  and the accessors read what the tensors hold (one kernel, bias, multiplier
  and weight column of each layer, decided);
- the forward pass on test image 0, layer by layer: all eight conv1 channels,
  pool, pad, all sixteen conv2 channels, pool, flatten, all ten output codes,
  argmax, each a decided theorem whose output is the next theorem's input,
  and the compositions `conv1 image0`, `conv2 image0`, `features image0`,
  `codes image0` and `classifyRows image0 = 7` closed by rewriting with them;
- the validators' soundness, and `IsImage b → IsDigit b (MnistNet b)` for
  every `b`;
- certificates A, B and E of the root: source to calculus, calculus to the
  rendered crate, and their composition.

Not established, and said so: that the accumulators never overflow is not a
theorem (the `overflow` effect stays declared and checked at every
operation); the bound on the constants is what the parameters make it, and
the universal lemma over the fused fold is future work.

Measured, and gated by `cargo test` (`MN-05`): the committed package returns
onnxruntime 1.29.0's class on all 10,000 test images (98.92%, 108 errors)
and refuses a 783-byte input. Measured and only reported (`model/ledger.toml`,
`docs/evidence/head-to-head.md`): 8.7 ms per image on one 2-vCPU
container against 66 µs for onnxruntime; where the time goes and what
LexLean #84 does about it is `docs/evidence/rendering.md`. Those timings were
recorded in the source repository before the LexLean 0.4.4 migration changed
the generated library, and they have not been measured again on the package
committed here.

## The product

`production/request.json` is the `lexlean/production-request/2` that names
the root, the package `mnist` and the `rust-std` target, pinned to the source,
semantic and lock identities. `just model-export` runs
`lexlean production build` on it (which verifies the project) and copies the
bundle to `dist/`: the package `dist/packages/rust-std/mnist` (a safe Rust
2021 library with no dependencies exporting `run(Bytes) -> R<Result<u64,
(bool, bool)>>`), its provenance, the attestation, the certificates, the
lowered program, the crate, and `result.json` binding all of it.
`lexlean production verify-artifact dist` replays the bundle without the
source, Lean or the network (`MN-04`).

## Layout

| Path | Role |
| --- | --- |
| `src/Mnist/*.lex.tex` | the model (above) |
| `artifacts/` | the parameter tensors, content-addressed |
| `lexlean.toml`, `lexlean.lock` | the LexLean project (language 1.2), its artifact sources and its lock |
| `production/request.json` | the production export request |
| `dist/` | the certified bundle the request produces |
| `fixtures/mnist/` | the MNIST test set and onnxruntime's predictions (authorities) |
| `prismpm.toml` | the PrismPM project |
| `model/`, `features/suites/` | the conformance register, authorities, ledger and scenarios |
| `docs/evidence/` | the measurements |

## Gates

`just vv` is the acceptance gate. `just model-verify` runs the LexLean side
alone (`lock --check`, `fmt --check --all`, `check --all`, `build --all`,
`verify --all`, `production verify-artifact dist`); `just model-export`
rebuilds `dist/`. The conformance tests `MN-01`..`MN-06` drive the `lexlean`
command and the committed bundle from `cargo test`.

`.github/workflows/model.yml` is the source repository's workflow for those
checks, with LexLean built at the pinned commit. It is kept as the record of
that procedure: GitHub does not run workflows from this directory, so it does
not run in PrismPM. The pinned commit is the one the LexLean `v0.4.4` tag
names. It includes LexLean #99, the certificate-budget fix that the source
repository had pinned as an unmerged head, stating that the bundle's
certificate B needs it. In PrismPM, the SDK image build runs
[`scripts/sdk-mnist-check.sh`](../../scripts/sdk-mnist-check.sh), which copies
this directory and runs `lexlean lock --check`, `lexlean check --all`,
`lexlean production verify-artifact dist` and `cargo metadata --frozen` on the
copy with the packaged compiler.

This example was instantiated from
[UOR-Foundation/template](https://github.com/UOR-Foundation/template) at
`1bea460bac6ea50bae53a7eeb674589d7900e6cb`. The [render run](https://github.com/UOR-Foundation/prismpm/actions/runs/52849824656)
produced identical bindings on Linux AMD64 and ARM64. The
[committed check](https://github.com/UOR-Foundation/prismpm/actions/runs/52865714530)
at `7a6d2933` verified the signed PrismPM v0.5.0 image, ran
`prismpm template check`, `prismpm lock check` and `just vv`, and left
both trees clean. See [prismpm.lock](prismpm.lock) and [template.lock](template.lock)
for the bindings. This evidence covers that revision only.

The older v0.4.0 probe failed in the source repository's
[run 49399762075](https://github.com/The-UOR-Foundation-Archive/mnist/actions/runs/49399762075)
its LexLean 0.4.0 reported language 1.0, where this model is language 1.2,
and rejected that repository's `lexlean.lock` with `LLC0102`, so the model
and artifact checks after it did not run (originally recorded in
mnist#11). The full
acceptance requirement is unchanged; that failed probe is not permission to
replace the lock or to weaken the gate.

## Dependency updates

Review dependencies manually with each SDK refresh and when an advisory
affects the example. The nested Dependabot file and nested workflows do
not schedule updates in PrismPM. From the repository root, inventory the
locked inputs with Python 3.11 or later before proposing a change:

```sh
python3 - <<'PY'
import pathlib, re, tomllib
root = pathlib.Path("examples/mnist")
for pkg in tomllib.loads((root / "Cargo.lock").read_text())["package"]:
    if "source" in pkg:
        print(pkg["name"], pkg["version"], pkg["source"])
for path in sorted((root / ".github/workflows").glob("*.yml")):
    for ref in sorted(set(re.findall(r"(?m)^\s*(?:-\s*)?uses:\s*([^\s#]+)", path.read_text()))):
        print(path.name, ref)
PY
```

For [#1071](https://github.com/UOR-Foundation/prismpm/issues/1071), the
qualified lock already contains serde 1.0.230 and serde_json 1.0.157.
Keep flate2 1.1.10, sha2 0.10.9 and toml 0.8.23 at this baseline.
Review the flate2 patch separately from the sha2 and toml API changes.
The newer archived proposal (mnist#28) supersedes mnist#18. Neither proposal
qualifies a replacement lock here.

Review the archived mnist#20 action changes against the current template.
Update template-owned files through the template renderer. Preserve the
compiler pin in `model.yml` and run `node --test scripts/lexlean-pin.test.mjs`
from the root when changing pins. Require immutable action commits and
reject wildcard, path, Git or development substitutes for production inputs.

For each candidate, review the manifest and lock diff. If SDK bindings
change, run `render` and review the agreed files before committing them
unchanged. Run the [MNIST workflow](../../.github/workflows/mnist-example.yml)
in `check` mode on the exact candidate. Require both native receipts,
all three gates above, MN-01 through MN-06 and clean trees. Keep the
previous locks if either architecture fails. Record the revision, image
digest and evidence links in the pull request.

Licensed under [MIT](LICENSE-MIT) or [Apache-2.0](LICENSE-APACHE).
