# PrismPM architecture

## Scope

The [specification](../../SPEC.md) defines product behavior. The [model register](../../model/) describes capabilities and diagnostics. The [model crate](../../crates/model/) and [CLI](../../crates/prismpm/src/) consume these contracts. Start with [application build](../../crates/prismpm/src/application_build.rs) for artifact construction and [binary verification](../../crates/prismpm/src/binary_verification/) for its checks.

## Interfaces

The [SDK](../../sdk/) packages tools and runtime inputs. [prism-code](../../sdk/npm/prism-code/) includes the [browser IDE](../../sdk/npm/prism-code/ide/). The [reference generator](../../sdk/docs/README.md) owns generated documentation. Check [contracts](../../CONTRACTS.md) before changing an interface.

## Verification

Check writer output, reader compatibility and independent [oracles](../../sdk/oracles/) separately. The [format proposals](../adr/README.md) include different writer rules in ADR-018 and ADR-019. A reader accepting an archive does not prove that the current writer emits it. Use [conformance](../../CONFORMANCE.md) and revision-specific [verification records](../../VERIFICATION.md) to assess the claim.
