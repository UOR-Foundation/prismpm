# Repository governance

PrismPM maintains the Prism application model, compiler integration, SDKs, verification, runtime and delivery tooling. Apply the [Foundation Governance Framework](https://github.com/UOR-Foundation/.github/blob/main/governance/GOVERNANCE.md) and [repository standards](https://github.com/UOR-Foundation/.github/blob/main/STANDARDS.md). [SPEC.md](SPEC.md) remains normative for product behavior. Existing model, conformance, dependency, security, review, and release requirements are preserved. The common repository governance structure does not impose the product SDK on other Foundation repositories.

Use scoped issues and PRs, retain accepted approvals, and report evidence at the tested revision. [CODEOWNERS](.github/CODEOWNERS) records current review routing, not proof of a new appointment. Confirm effective provider controls and authority separately. Retain the existing MIT/Apache license terms. [Security](SECURITY.md), [architecture](ARCHITECTURE_INDEX.md) and [verification](VERIFICATION.md) govern their respective boundaries.

The existing conformance gate also checks committed governance paths and rejects a planted missing GOVERNANCE.md using a temporary Git index. This check does not replace format rules, proof checks, artifact admission or publication authority. Qualification is only an actual check result; no structural or semantic pass is inferred from file presence.

The historical product starter and its versioned contracts remain unchanged in this alignment. The separate product-side migration is tracked in [issue 965](https://github.com/UOR-Foundation/prismpm/issues/965). No starter admission or SDK release is authorized here.

## Authority

Apply the existing authority and escalation rules in the [Foundation Governance Framework](https://github.com/UOR-Foundation/.github/blob/main/governance/GOVERNANCE.md); existing local roles and accepted decisions remain authoritative. See [MAINTAINERS.md](MAINTAINERS.md). No appointment is created here.

## Decisions

Follow the decision and approval requirements of the [Foundation Governance Framework](https://github.com/UOR-Foundation/.github/blob/main/governance/GOVERNANCE.md) and any existing stronger local gate. Use scoped issues, focused pull requests and exact-revision evidence; no check result grants decision authority.

## Changes and amendments

Follow the amendment, exception and escalation rules in the [Foundation Governance Framework](https://github.com/UOR-Foundation/.github/blob/main/governance/GOVERNANCE.md). Preserve accepted repository-specific obligations in [VERIFICATION.md](VERIFICATION.md); changes to policy or protected operations require applicable authority.
