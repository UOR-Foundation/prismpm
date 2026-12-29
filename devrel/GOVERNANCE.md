# Repository governance

This folder was the repository `UOR-Foundation/prism-devrel`, now read-only at [The-UOR-Foundation-Archive/prism-devrel](https://github.com/The-UOR-Foundation-Archive/prism-devrel). It lives in PrismPM under `devrel`, and [PrismPM's governance record](../GOVERNANCE.md) governs the repository this folder is in. Observations below about `main`, rulesets, Pages and workflows describe the standalone repository. This is an **evidence-bounded onboarding proposal**. It does not independently establish an accountable owner, reviewer appointments, waiver authority, or GitHub protections.

## Roles and decision authority

- **Foundation organization:** The repository is under `UOR-Foundation`; organization membership does not establish a named person as repository Owner.
- **Accountable repository Owner and amendment authority:** **NOT_ESTABLISHED** pending authenticated Foundation owner confirmation.
- **Appointed Maintainers:** **NOT_ESTABLISHED**. See [MAINTAINERS.md](MAINTAINERS.md) for accepted contribution evidence.
- **Contributors:** Merged code/doc work is recorded as contribution evidence, **not** maintainership.
- **Proposed review routing:** Subject to owner acceptance, not assumed from admin permissions.

## Contribution and review process

Propose changes in a pull request. Preserve the [repository's instructions](AGENTS.md), model-source authority, generated-file boundaries, pinned SDK/template and complete `just vv` acceptance. The existing `.github/workflows/bootstrap.yml` executes `just vv` in the locked SDK for PRs, and `main`/tags also run on both native architectures. Do not bypass failures, substitute an abbreviated gate for release or treat a passing workflow as effective branch protection.

Required review count, exceptions, escalation, CODEOWNERS and final merge authority: **NOT_ESTABLISHED pending authenticated owner decision**. No permission grant or review waiver is created by this document.

## Security and amendments

Follow [SECURITY.md](SECURITY.md); do not post vulnerabilities publicly. Private intake and incident authority have not yet been established. Amend this policy only through the accepted owner/review process once established; meanwhile record the decision as open in the [Foundation tracker](https://github.com/UOR-Foundation/.github/issues/19).

## GitHub enforcement

At baseline readback (2026-11-25), `main` was reported **unprotected** with no effective rulesets and no enforced required contexts. A written rule is not a configured GitHub rule. The intended Tier 2 minimum is a PR gate, native exact-head bootstrap acceptance sourced to the verified GitHub Actions integration, and deletion/non-fast-forward protection. Do not install required contexts or bypass exceptions by guesswork. Owner-controlled settings activation must be followed by settings readback and negative/positive tests. GitHub Pages and generated-catalog automation must continue functioning with controls in place.

CI runner minutes, merge latency and monetary impact: **NOT_MEASURED**.

## Decisions

### Foundation common governance alignment

The [Foundation Framework v2.3](https://github.com/UOR-Foundation/.github/blob/main/governance/GOVERNANCE.md) and [Repository Standards](https://github.com/UOR-Foundation/.github/blob/main/STANDARDS.md) apply, including the neutral baseline in section 6.3. Qortara Logic is preferred, not a universal runtime dependency. Use approved connected or native tools where available, or the portable issue/PR procedure; distinguish actual qualification from advisory evaluation. Preserve locked product acceptance and record exact revision, applicable requirements, results, authority and readback. Never fabricate ledger or Shadow Genome evidence.

The earlier Tier 0 observation in [issue #30](https://github.com/The-UOR-Foundation-Archive/prism-devrel/issues/30) is historical. Current connected observations at base `dbd4e76d` report `main protected: false` and 0 returned rulesets including parents. Reconcile the discrepancy through authorized effective-policy inspection; do not infer a settings change or waive stronger controls. Generated-catalog direct-push automation and Pages publication require separate enforcement and authority review. Local appointments and exceptions remain NOT_ESTABLISHED.

## Amendments

Use the Foundation's authenticated amendment and exception process. The repository-specific delegated amendment authority remains NOT_ESTABLISHED; preserve existing stricter product and provider requirements until reconciled by the accountable owner.
