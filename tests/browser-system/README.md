# Browser-system source fixture

`Release.lex.tex` models A/B releases for the language-1.2 `Calculator.lex.tex`
beside it, selected through this fixture's LexLean configuration (which also
declares the `prism.arch` lexicon the stdlib modules title themselves from).
Both models and manifests bind
`sha256:5d046a897a1baee01444e5c591db16acd3cb24a09f3cc767dc059b8899469e59`.

This is the application model that LexLean 0.4.4 and emitter
`6363582fa76aea220498739274087e6615edbf630103ae080a180feede315818`
(`model/emitter-inputs.toml`) project for this Calculator. The digest was read
from the PP2101 refusal of `prismpm check` and `prismpm build --release A`,
run from a `prismpm` built from these sources outside the SDK image, on a
project assembled as `scripts/product-sdk-check.mjs` assembles it. An installed
SDK has not reported this value; the installed product check of the next
release run is its first installed confirmation. The digest changes whenever
the compiler semantics, an emitter input, this Calculator, this LexLean
configuration, the `prism.arch` lexicon or the Calculator example's Lake
workspace files change.

The binding before it, `sha256:4abf3927...f34d8`, was reported by an installed
SDK under LexLean 0.4.3 in a genuine PP2101 refusal. The four bindings were
explicitly updated each time; verification never repairs stale source or
removes negative controls.

Run in a Docker-enabled devcontainer with the immutable imported-oracle image
available to its daemon (no image pull is performed by the oracle runner):

```sh
export PRISMPM_TEST_SDK_IMAGE=ghcr.io/uor-foundation/prismpm-sdk-candidate@sha256:60226bc791d4c0e5613402a6be7e63f4963d3faf7f327befcf56fc0e41d0ce21
cargo test --locked --offline -p prismpm --lib browser_system_ -- --nocapture --test-threads=1
cargo xtask conformance system-oci
```

All three original owners must pass, including named A/B proofs, real SPDX
oracles and source-free export. These source checks do not qualify the installed
SDK, Foundry deployment or release. The image supplies imported oracle tooling
only; it is not accepted as the current SDK. Historical evidence remains in Git
history.
