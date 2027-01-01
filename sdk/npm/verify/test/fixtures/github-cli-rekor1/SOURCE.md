# Public GitHub artifact provenance fixture

Unmodified `reusable-workflow-attestation.sigstore.json` from
[GitHub CLI, commit fea3a83c6647560cbab9245ac8c3056a7c78e646](https://github.com/cli/cli/blob/fea3a83c6647560cbab9245ac8c3056a7c78e646/pkg/cmd/attestation/test/data/reusable-workflow-attestation.sigstore.json)
(MIT, included license). Git blob `4150fad017018a4901863e45a9fd61a6a7a3c12e`;
SHA-256 `88e35c3496fc9b9bd29629b69271bd32738e170f0d85a12d67da0c72c743f3bd`.

The signed SLSA statement identifies public workflow
[malancas/attest-demo](https://github.com/malancas/attest-demo/blob/95baf27389e83e6a5c48f42e190d48d7abcea19e/.github/workflows/shared.yml),
whose exact pinned [reusable workflow](https://github.com/github/artifact-attestations-workflows/blob/09b495c3f12c7881b3cc17209a327792065c1a1d/.github/workflows/attest.yml)
invokes actions/attest-build-provenance at `173725a1209d09b31f9d30a3890cf2757ebbff0d` (v1.1.2).
The signed subject has SHA-256 `49a3aa6075e0f49f82843e74b5baa614ad2a588e6675612bf108a0a008c5ac25`.
Use the existing public Sigstore root in `../sigstore-rekor1/trusted_root.json`.
No private material or regenerated signature is included. This fixture tests
transparency signature/body/inclusion and the certificate clock, not artifact
content, independent DSSE signature validation, policy or signing identity.
