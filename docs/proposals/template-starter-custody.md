# Prism starter custody transfer candidate

Status: QUARANTINE / NOT ADMITTED / DO NOT PUBLISH.

This isolated candidate is prepared for the technology-neutral Template
transition, tracked in [UOR-Foundation/template#121](https://github.com/UOR-Foundation/template/issues/121).
It does not establish technical source eligibility, approve #118, change
the currently shipped bundle, or supersede the existing product contract.

## Source evidence

- PrismPM base: `25c5b38fbccf1d5461fd164ff6ce100b85f31d9d`
- Historical candidate source: UOR-Foundation/template `a53f7fbf3caf550b03956a8794f2fcbdef21eae6`
  (PR #118, unmerged).
- Existing bundle index: `9621a53b002d92d151e334711cb15f477a8b4c23`
- Preserved quarantine projection: `df831dfeafecd2197b881c4bbf721c4ef02e3614`

All 48 imported regular files in `sdk/npm/prism-code/starter/` have the same
paths, modes and blob identities as the verified historical projection
and the corresponding objects already stored in this repository. This is
a staged authoring source, outside the existing package.json files allow-list.
It is not an independently accepted or releasable starter.

No existing package file, generated bundle, workflow, lock, API, test or
consumer source is changed by this commit. In particular the existing
packager still uses its old source. The imported locked AGENTS.md retains
historic managed routing; the imported README still contains old onboarding
claims. Do not apply these as producer policy, and do not run init from
this candidate as though it were approved.

## Outstanding transition work

1. Resolve #118 technical merits and source eligibility, including the
   APP-01 request boundary, historical TC evidence and targeted R5 refusals.
2. Amend and qualify the technical contract for Prism application scope.
   Reconcile inherited governance routing, exact lock labels, license
   notices and application README in the same authorized transition.
3. Integrate the committed-subtree packager, safe destination validation
   and release-source admission with existing package tests. Preserve old
   pins, package compatibility and exact publication identity.
4. Run actual init, rename, check, build, verify, refusal and supported
   platform qualification. Establish protected source and publish gates.
5. Admit the neutral producer and independently owned technical starter
   only after the applicable owner decisions and effective provider checks.

Related open PrismPM PRs #818 (attributes) and #655 (register behavior) are
not modified. Coordinate before changing overlapping behavior. This
candidate creates no new issue, PR, version, tag, or publication.

## Scoped policy successor (candidate only)

The imported application contract is scoped to Prism workspaces, with R1-R6
and the actual verification map preserved. The historical managed Qortara
append is removed only from the proposed new application starter; actual
repository governance and mandatory gates remain independently applicable.
The README no longer claims inherited onboarding or recommends an unpinned
latest version, and distinguishes dispatch from runtime boundaries. The
original MIT/Apache notices are byte-identical. No APP-01 register, model,
scenario or generated conformance edit was performed: the request-boundary
and R5 acceptance work remains explicitly held.

Executed the exact pinned upstream BLAKE3 implementation (e06d6dd1) in an
isolated JS environment, checked empty and abc official digests, and
recomputed all three original lock labels (3/3 matched). The candidate
lock changes only the AGENTS label and issuer; VERIFICATION and machine
contract labels are unchanged. New AGENTS label:
`blake3:c25847ac16c062fb4c2d64729b75e3caf09aa67f3711df320bba7828ba46428d`.
Schema/contract version remain the existing draft-compatible format;
release semantic version and issuer migration require accepted disposition.
The new lock is byte-consistent, not an authorization or a release receipt.
Historical locks and existing packaged bundle remain untouched.

## Integrated committed-subtree packager

The existing pin-template script is replaced on this held branch with a
PrismPM-owned subtree reader and consistency validation. It resolves HEAD
once, disables replacement objects, requires regular blobs and portable
paths, excludes producer-only records, and verifies the complete policy set
and issuer before constructing the index. Preview does not write; generation
and check use the existing output layout. The schema-1 index retains its
existing fields and adds source_path and source_tree. Reader and test
compatibility with a new generated index still require qualification.

Exact locally tested Git blobs:
- starter-source.mjs: fdb9be3ad6a01a6eab41b145c32a386e95fa6cc0
- pin-template.mjs: 8f362cd5bb0bd00a1d2da3e1e96e8be4532e7182
- template-paths.mjs: c6847e64bc4698a0b77442a24ccaaf9bf4106a83
- starter-source.test.mjs: 2537507d550a754139901d32d1fe7e8a2eba812e

Node 22.16.0 / Git 2.47.3 on Linux: 22/22 tests pass (zero skips).
The exact upstream BLAKE3 blob e06d6dd1 was reconstructed and Git-hash
verified, not substituted. Real raw malformed tree tests refuse dot and
dot-dot, Git-reserved names, NTFS alias, device and separator names,
symlinks, executable entries and case collisions. Tests also refuse
producer journals, incomplete/duplicate policy entries, wrong issuer,
wrong contract label and changed policy. Actual subprocess preview,
generation and check exercised on an isolated fixture; invalid source
left the existing generated index unchanged. No actual candidate bundle
generation, full package test, native platform qualification or publish
was performed. A self-consistent lock does not authenticate source
authority. Existing bundle/index/objects remain byte-identical; writer
destination preflight and release admission are still held work.
