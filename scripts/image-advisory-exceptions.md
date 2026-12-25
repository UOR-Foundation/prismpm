# Image advisory exceptions

`prismpm` rejects every finding in a scanned image that is rated high or
critical, and refuses a release that has one. A finding that no change to the
SDK image can clear yet may be named in
[`model/image-advisory-exceptions.json`](../model/image-advisory-exceptions.json).
Anything that can be fixed in the image is fixed there and is never listed.

The list is compiled into the CLI. It applies to the SDK image that
`prismpm.lock` names and to nothing else: a project cannot add an entry, and a
project's own component images are never excepted. A change to the list is a
change to the product and is reviewed like one; `.github/CODEOWNERS` decides
who must approve it.

## An entry

| Member | Meaning |
| --- | --- |
| `advisory` | One identifier or alias of the finding's advisory group. |
| `ecosystem`, `package`, `version` | Exactly as the scan record states them. |
| `location` | The absolute path in the image that OSV-Scanner reports as the package's source: the binary a module is linked into, or the package database. |
| `platforms` | `linux/amd64`, `linux/arm64` or both, sorted. The finding must be present on each. |
| `subject_kind` | Always `sdk-image`. |
| `reason` | One of the four reasons below. |
| `evidence` | An https link that supports the reason. |
| `approver` | The account name of the person who approved the entry. |
| `approved`, `expires` | `YYYY-MM-DD`, UTC. The entry is in force from `approved` up to, not including, `expires`. |
| `tracking` | The issue of this organization that tracks removal of the entry. |

Entries are sorted by ecosystem, package, version, location and advisory, and
members are sorted by name. [`schemas/image-advisory-exceptions.schema.json`](../schemas/image-advisory-exceptions.schema.json)
describes the shape; the gate checks the rest. The list holds at most 512
entries.

## Reasons

| Reason | The gate checks, from the scan result, at every judgement | The approver attests | Longest validity |
| --- | --- | --- | --- |
| `no-fixed-version` | Each advisory record of the finding states only open ranges for this package in this ecosystem and release. A `fixed`, `last_affected` or `limit` event, or a record that cannot be read this way, voids the entry. | Nothing about the reason. | 90 days |
| `no-fix-in-archive` | The finding is an operating-system package. Its records state a fix for Ubuntu Pro alone: only in an entry whose ecosystem has the `Pro` component, with every fixed version carrying the `esm` marker, and every other entry for the package open. A fix stated for the ordinary archive voids the entry. | No archive the image build can reach serves the fixed version. | 90 days |
| `no-upstream-release` | The finding is a Go or crates.io module read from an `artifact` source, and its record states a fix, so `no-fixed-version` is not available. | The module has a fix, and no release of the upstream binary at `location` contains it. | 30 days |
| `version-not-stated` | The finding is a Go module read from an `artifact` source, its recorded version is exactly `(devel)`, and its record states a fix. A Go binary records `(devel)` for a module built from its own source tree, and the scanner cannot compare that with any range. A stated version voids the entry. | The release of the binary at `location` contains the fix. | 30 days |

For every reason the approver also attests their own identity, the evidence and
tracking links, and that the finding is tolerable until the expiry date. The
gate cannot check those.

## What fails

The gate has no warning state. It fails with `PP7801` when an entry is
malformed, duplicated or out of order, is approved on a future date, has
expired, is valid for longer than its reason allows, names no finding on a
platform it lists, names more than one finding, names a finding that is not
rejected, or no longer holds for its reason. An expired entry stops every
release, not only one that still has the finding, so remove an entry when its
finding is gone.

A scan record carries the list, its digest, the number of excepted findings
and, on each excepted finding, the entry that covers it. A cached record that
was judged under another list is refused; delete
`.prism/cache/advisory-scans` and run `prismpm fetch --locked` again.

## Proposing entries

```sh
prismpm fetch --locked
node scripts/image-advisory-exceptions.mjs propose \
  .prism/cache/advisory-scans/sha256/<sdk image digest>/linux-amd64.json \
  .prism/cache/advisory-scans/sha256/<sdk image digest>/linux-arm64.json
```

A release or qualification run that the gate refused keeps the same two
records in its evidence, under `refused-advisory-scans/sha256/<sdk image digest>/`
(see [the installed product CLI gate](product-sdk-check.md)).

A record's `result` is the scanner's result without two enumerations that no
rule reads: the `versions` of each `affected` entry and the `binaries` of its
`ecosystem_specific`. Ratings, version ranges, identifiers and aliases are kept
as the scanner wrote them, so the findings are those of the full result.

The script checks each record's result against its digest, derives every
finding from that result again, and refuses a record whose own findings
disagree. It prints JSON with four lists of rejected findings:

- `candidates`: findings that qualify for `no-fixed-version`, or for
  `no-fix-in-archive` on the evidence in the table above. Each has an `entry`
  without `approved`, `approver`, `evidence`, `expires` and `tracking`. The
  gate refuses an entry that lacks any of them, so a candidate cannot be pasted
  into the list unreviewed.
- `fix_stated`: findings whose records state a fix, with the versions. Fix
  these in the image. `linked_module` says whether `no-upstream-release` could
  apply at all; only a person can decide that it does. A Go row whose `version`
  is `(devel)` is one the scanner could not compare: if the release of the
  binary contains the fix, `version-not-stated` applies.
- `unverifiable`: findings whose records the gate cannot read either way.
- `excepted`: findings the record already shows as covered, with their entry.

The script approves nothing and writes no file.
