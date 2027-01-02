# Architecture and responsibility map

| Area | Source |
| --- | --- |
| Product behavior | [Specification](../SPEC.md) and [contracts](../CONTRACTS.md) |
| Compiler and runtime | `crates/`, `language/`, `stdlib/` and `sdk/` |
| Evidence | [Verification](../VERIFICATION.md), [conformance](../CONFORMANCE.md) and `model/` |
| Delivery | [Release status](../RELEASE-STATUS.md) and [release process](../RELEASES.md) |
| Governance | [Governance](../GOVERNANCE.md), [security](../SECURITY.md) and [contributing](../CONTRIBUTING.md) |
| Review routing | [Current routing file](../.github/CODEOWNERS) |

The specification defines product requirements. The existing review routing does not establish new appointments. Confirm accountable authority and effective checks before protected delivery.

## Repository implementation boundaries

- [Repository architecture and source boundaries](architecture/repository-boundaries.md).

## Embedded architecture registers

These are existing component entrypoints and retain their own local verification scope. They do not inherit root qualification.

- [devrel/ARCHITECTURE_INDEX.md](../devrel/ARCHITECTURE_INDEX.md)
- [examples/calculator-example/ARCHITECTURE_INDEX.md](../examples/calculator-example/ARCHITECTURE_INDEX.md)
- [examples/dataflow-policy/ARCHITECTURE_INDEX.md](../examples/dataflow-policy/ARCHITECTURE_INDEX.md)
- [examples/mnist/ARCHITECTURE_INDEX.md](../examples/mnist/ARCHITECTURE_INDEX.md)
