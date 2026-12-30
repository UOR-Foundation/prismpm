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

## Architecture owner register

- [PrismPM architecture](architecture/prismpm.md) covers the product model, build, runtime and verification boundaries.

The [ADR catalog](adr/README.md) records decision status. Accepted decisions cover [release acceptance](adr/001-release-acceptance-definition.md), [oracle independence](adr/003-independent-oracle-scope.md), [package API](adr/004-gate15-package-api-criteria.md), [reproducibility](adr/005-reproducibility-gate-criteria.md), [Foundry integration](adr/007-foundry-integration.md) and [diagnostic coverage](adr/008-diagnostic-coverage-tiers.md). Apply each within its stated version and scope.

Separate application indexes cover [DevRel](../devrel/ARCHITECTURE_INDEX.md), [Calculator](../examples/calculator-example/ARCHITECTURE_INDEX.md), [Dataflow Policy](../examples/dataflow-policy/ARCHITECTURE_INDEX.md) and [MNIST](../examples/mnist/ARCHITECTURE_INDEX.md).
