# SDK, compiler and product qualification

Status: implemented

Source inventory observed at `79cc32264f2d50f91b5eb10ad83652e21dced90d`. This status describes existing source boundaries, not a new design approval, claim of correctness or qualification.

Specifications and SDK/compiler inputs drive executable tooling; model and conformance records describe acceptance, not release authority. Examples and imported projects retain their own verification boundaries.

| Boundary | Existing owning source |
| --- | --- |
| Normative product sources | [SPEC.md](../../SPEC.md), [CONTRACTS.md](../../CONTRACTS.md) |
| Product implementation and workspace | [crates/prismpm](../../crates/prismpm), [Cargo.toml](../../Cargo.toml), [sdk](../../sdk), [language](../../language), [stdlib](../../stdlib) |
| Integration interfaces | [bindings](../../bindings), [adapters](../../adapters) |
| Model and conformance evidence | [model](../../model), [features](../../features), [CONFORMANCE.md](../../CONFORMANCE.md) |
| Release and verification boundaries | [RELEASE-STATUS.md](../../RELEASE-STATUS.md), [RELEASES.md](../../RELEASES.md), [VERIFICATION.md](../../VERIFICATION.md) |
| Examples and developer tooling | [examples](../../examples), [devrel](../../devrel) |

Follow the existing [verification map](../../VERIFICATION.md) and [repository governance](../../GOVERNANCE.md). Record exact-revision tests separately; this page does not change product gates.
