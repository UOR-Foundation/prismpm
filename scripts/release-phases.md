# Publication phases

`release.yml` runs for the workspace version in `Cargo.toml` (`workspaceVersion`):
a dispatch on `main`, a push or dispatch on `release/vMAJOR.MINOR`, or the tag
`vVERSION` by a push or by the factory's cut (`prism-factory/README.md`). Source
verification runs one pass as the eight `just vv-part` jobs listed in
`scripts/vv-assemble.mjs`. All existing image, native,
package, oracle, bootstrap and reproducibility gates remain required.

A dispatch with `rehearsal=true`, the default, runs every check and publishes no GitHub
release assets, discovery aliases, crates or native-archive provenance. It still pushes
images by digest and signs them, because later checks read those exact images.

Only the tag publishes crates and the accepted release, and a tag run is never a
rehearsal. A branch run is a rehearsal, with one exception: a dispatch on `main`
with `rehearsal=false` and `publish-crates=false` publishes the
`sdk-oci-<source SHA>-<run ID>-<attempt>` verification prerelease described below
for that exact commit. The `crates` and `release` jobs are then skipped, not
passed: no version tag, discovery alias, Cargo receipt or release receipt is
written, and the run grants no SDK acceptance. A release branch cannot do this,
and no branch run can set `publish-crates=true`. Every push to a
release branch forces the workspace version, `rehearsal=true` and
`publish-crates=false`, independently of dispatch inputs. Merging release fixes
therefore qualifies the exact merge commit without manual Actions dispatch.
Branch-push signatures bind the actual `push` trigger; explicit dispatch signatures
continue to bind `workflow_dispatch`. Freeze that merge SHA through qualification.

With `publish-crates=false`, OCI images are pushed by digest without discovery aliases.
The `sdk-oci-<source SHA>-<run ID>-<attempt>` GitHub prerelease publishes their immutable references,
native archives, supply-chain files, checksums and reproducibility results.
It does not grant SDK acceptance or claim Cargo/ecosystem completion. Distinct
executions retain distinct evidence; validated GitHub run IDs and attempts name
their publications. The same attempt may reuse only an identical public prerelease:
metadata, source tag and every
downloaded asset must match. Complete, identical drafts may resume publication;
different bytes and incomplete drafts fail closed. The workflow never deletes,
overwrites or silently repairs them. Each credentialed writer independently
checks the allowed repository, source revision, event, ref and Cargo choice.
`scripts/release-publication.mjs` performs this publication. It is release
plumbing outside the build plumbing, so a publication fix never invalidates a
build receipt. It reads GitHub as the REST API answers: a draft is found in the
release list, since `releases/tags/{tag}` serves published releases only, and a
tag resolves through `git/ref/tags/{tag}`, whose 404 is the only absence.

All six native installed-SDK part records and their original command transcripts,
genuine product-CLI evidence, and complete browser/library logs are retained in
that same immutable publication. Deterministic USTAR archives bind each original
file; missing, substituted, aliased or over-bound inputs stop publication.
Each source `just vv-part` job retains separate stdout, stderr, exit status and its
original part receipt; the source part also retains the four bootstrap outputs.
Installed SDK source parts likewise retain all four fresh bootstrap outputs.
Native/SDK comparisons retain all four commands and separate output streams,
including expected exit code 6; negative stdout and stderr must both agree.
Source and native records bind source, architecture, GitHub run and attempt;
native records additionally bind the immutable SDK and native archive bytes.
Failed command originals are uploaded for diagnosis, never packed as success.
After a command exits, output pipes have five seconds to drain; an orphaned
pipe holder fails capture and its owned process group receives TERM, then KILL
after five further seconds. No deadline is imposed on a running foreground gate.
Private Docker/Buildx configuration is excluded, never published as evidence.
Capture bounds are 64 MiB per metadata/stderr file, 256 MiB per original command
stdout (including the installed CLI binary), and 1 GiB per complete gate closure;
excess evidence fails, never truncates. Source revision and immutable SDK image
remain bound independently of the run-specific discovery tag.
Retaining these records does not authenticate their claims or issue SDK acceptance.

New publications upload into a draft, download and compare every asset, then
publish. Both clean OCI rebuilds must equal the shipped platform digest with
the same labels, epoch and media types. Every declared layer in both layouts
is freshly streamed through EOF and checked against its exact size and digest.
Metadata is bounded to 16 MiB; each layer to 32 GiB, with at most 4,096 layers
and 128 GiB of declared layer bytes per layout. Files must be independent,
regular and unaliased. File and directory identities are checked during reads
and again before layout acceptance. This observes custody; it does not claim
atomic filesystem isolation. Missing or damaged layers and equal but unshipped
builds fail.
Buildx 0.28.0 uses digest-pinned BuildKit 0.26.2 and its `docker-container`
driver; the default Docker driver does not support digest-only exports.

Cargo publication is a separate explicit phase. Only its success permits the
existing versioned discovery aliases and `v0.4.0` publication job. Neither phase
substitutes for the independent ecosystem acceptance contract.

Each platform's full Syft 1.51.1 SPDX bytes are a layer in an OCI 1.1 artifact
whose subject is the exact child image. Its signed manifest binds source,
platform, image index and config. Cosign 3.1.7 verifies the pinned trust root,
GitHub issuer, exact workflow/ref/trigger/name and source SHA; ORAS re-fetches
the manifest and complete SPDX, checking both digests and byte equality.
Raw SPDX, subject/config bytes, artifact manifest/record, Sigstore bundle and
verification output remain downloadable. This proves authenticated transport,
not inventory completeness, vulnerability disposition or SDK acceptance.
`release-phases.mjs sbom-verify` reconstructs the same bindings and repeats
cryptographic registry verification; a saved success file is not sufficient.
Image-index signatures use the same exact source/workflow/ref/event policy and
pinned trust root; a signature from another allowed release ref is insufficient.

Before SDK acceptance, the release path still requires all eight parts (`scripts/vv-assemble.mjs`)
in the exact shipped SDK images on both architectures; the
source-devcontainer runs are not that evidence. No SDK acceptance receipt or
consumer lock is changed by this workflow split.

Regression tests: `node --test scripts/release-phases.test.mjs` in the PrismPM
devcontainer. They reject missing/failed/skipped gates, Cargo coupling,
unshipped reproducible bytes, source/ref drift and changed existing releases.
The dependency-free `node --test scripts/release-native-contract.test.mjs` runs
in the release policy job before source verification or image construction. It
checks native smoke expectations against the registered diagnostic exit and
workspace release version; its synthetic records are never release evidence.
Source verification shards import the devcontainer layer cache already populated
by the run's own devcontainer-image job. They do not write it concurrently. Cache misses rebuild as
usual, and every shard still runs its complete source check; no acceptance result
is cached. Hosted timing is required before claiming a release-duration reduction.
Publication tests use an isolated GitHub command fixture, not live publication.
The planted self-comparison defect in the shipped-digest check failed the real
reproducibility regression; restoring the comparison restored the passing gate.
Bypassing the raw-SPDX digest comparison also failed both candidate and release
payload regressions. Real ORAS roundtrips preserve payloads exceeding 16 MiB;
real offline Sigstore fixtures test signature verification and rejection.

## Qualifying the in-tree MNIST example against a published SDK

`examples/mnist` is a template instance whose SDK binding is a set of rendered
files: `prismpm.lock`, `template.lock`, `standards.lock`, the devcontainer and
the action pins of its `prismpm.yml`. They can only be produced from, and
checked in, a published image, so they follow the `sdk-oci` publication above
instead of being part of it. `.github/workflows/mnist-example.yml` does both
steps. It is dispatched by hand, never by a push, pull request or schedule,
holds `contents: read` only, and runs on `ubuntu-24.04` and `ubuntu-24.04-arm`.
`scripts/mnist-example-qualify.mjs` carries all of its logic;
`node --test scripts/mnist-example-qualify.test.mjs` covers the input rules,
the container arguments and the ordering with git, cosign and docker replaced.

Inputs are `sdk_image`, the index reference from the publication's
`sdk-image.txt`, `sdk_revision`, the commit that publication was built from,
and `mode`. Only `ghcr.io/uor-foundation/prismpm-sdk@sha256:<64 hex>` is
accepted; a tag, another repository, and the PrismPM 0.4.0 index are refused.
Before anything from the image is pulled or run, `release-phases.mjs
image-verify` must verify its signature against the pinned trust root as
`release.yml` dispatched on `main` at exactly `sdk_revision`, except for the published
[v0.5.0 index](https://github.com/UOR-Foundation/prismpm/releases/tag/v0.5.0).
That digest requires the push to `release/v0.5` at
`5a36dc03a8d61f2ddd580bdc9af771c36d40cff7` recorded in its provenance.
There is no fallback to a second signer.

Acceptance in both modes is `prismpm template check`, `prismpm lock check` and
`just vv`, unchanged and in that order, each started through the image's own
entrypoint as the runner's user with only `examples/mnist` mounted. No parent
repository, container socket or registry credential reaches the container.
The first failure stops the run; a command that did not run is reported as not
run. Each command's complete stdout and stderr are retained.

- `render` proposes the binding. It fetches the template repository at the
  example's template revision, requires the example's universal policy and
  renderer to equal that snapshot byte for byte, collects both platform
  inventories from the two exact children of the index, and runs the
  snapshot's `bootstrap/render.mjs` offline against the example, as the
  example's own `template-update.yml` does, and requires `prismpm template
  update` in the image to propose no change to the result. The template
  revision is that template commit, never a PrismPM commit; the action pin is
  `UOR-Foundation/PrismPM/action@<sdk_revision>`. The three commands then run
  against the rendered tree. A final job requires both architectures to have
  rendered identical bytes and uploads them as `mnist-example-rendered`.
  Nothing is committed: a person reviews that artifact and commits its files
  unchanged.
- `check` verifies a commit that carries those files. It requires them to
  select exactly `sdk_image`, the template revision and the action pin, runs
  the three commands against the checked-out tree at `GITHUB_SHA`, and fails
  if the tree is changed afterwards.

Each architecture uploads `receipt.json` with the revision, image digest,
architecture and every exit code. A receipt records one run of those commands.
It is not an SDK acceptance receipt, does not make the publication an accepted
release, and says nothing about Cargo publication. `just vv` reads the live
RustSec advisory database, so a later run of the same commit can differ.
