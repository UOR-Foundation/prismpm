# Proposal: capabilities for Prism apps, on the spec's browser application track

> **Historical proposal — non-normative; not adopted.** This is revision 2 from 2026-11-24, retained for review, not an approved implementation or policy. The current [SPEC.md](../../SPEC.md) and accepted decisions take precedence. [#886](https://github.com/UOR-Foundation/prismpm/issues/886) subsequently landed as DK-52 (`2a210230`); authored Views and their existing `prism.js` contract remain supported. Current DK-52 through DK-57 already have assignments. All identifiers, proof claims, routes, grants, hosting, pricing and delivery phases below are historical proposals or proposed acceptance obligations, not new assignments, proven implementation, release admission or owner decisions. Any future implementation requires a fresh conforming design, qualification and separate approval.

| | |
| --- | --- |
| Status | Historical draft, revision 2; non-normative reference only. Holospace, IDE and Solitaire review and owner decisions remain outstanding |
| Builds on | SPEC.md §12.9 DK-20 and DK-21 (browser effects host, browser application declaration), §12.10 DK-22 (private browser compiler), §12.11 DK-23 and §12.11.3 DK-38 (closed presentation, design catalogues), §12.12 (durable operation journal), §12.16 (session world); proposals #279, #283, #629, #631 |
| Owner's decisions | "Yes, design it" (capabilities); "Spec track, in LexLean" (2026-11-24), to "Which should Prism apps use?" between the spec's track and hand-written pages |
| Revision 2 | Rebased on DK-20 to DK-38 after an independent conformance review of revision 1. Revision 1 ignored §12.9, extended the closed text profile, used `prism/capabilities/2` (the canonical invalid fixture), and claimed theorems the provers cannot reach. Each finding is answered in "Conformance" |

## Summary

The spec already says how a rich browser app declares what it needs: `Foundation.Browser.Application.V1.Model.BrowserApplication` (profile `prismpm/browser-application/1`, DK-21).

- **Its `requestedEffects`** name a resource and an adapter:
  - `Guest`, to call a guest;
  - `Random` and `Digest`;
  - `Sign` and `Verify`;
  - `Store`, a namespace with bounds.
- **Its `durability`** declares a journal with signing.
- **Its `view`** is a LexLean presentation root (DK-23), styled by a design catalogue (DK-38).
- **"Requested effects are not effective grants"** (§12.9).

The whole track is marked a private prerequisite, and `PP2011` refuses public generation until complete runtime acceptance.

This proposal does three things:
1. **Completes that track and opens it,** so `npx prism-code@latest init` produces browser applications whose effects really run, granted by the person and enforced by the holospace's gate.
2. **Adds only the adapters the apps the owner named need and DK-21 lacks:** `Fetch` (content by label from a declared origin), `Peer` (rooms carried by the host), `Files` (a file the person picks), `Notify` and `Clipboard`. They go in a new profile version, `prismpm/browser-application/2`, and the `/1` bytes are unchanged.
3. **Uses no hand-written page and no raw markup.** The interface is LexLean, per the owner's decision.

## What already exists, and is reused unchanged

| Need | Spec surface | State |
| --- | --- | --- |
| Declare stores, signing, a journal | DK-21 `RequestedEffect`, `Durability` | Declarations accepted; `PP2011` refuses generation |
| Run storage, crypto and guest effects in a browser | DK-20 browser effects host (`EffectStorageGrant`, `EffectSigningGrant`, `Random`, `Digest`, `InvokeGuest`) | Private |
| Compile the declared roots | DK-22 private compiler | Private; emits no View or holo |
| The interface, in LexLean | DK-23 `Foundation.View.Browser.V1.Model`, bounded `Wire` codec, closed DOM adapter | Private |
| The look, proved | DK-38 `Design` catalogues (light and dark tokens, closed fonts, a kernel-checked contrast theorem for the Hologram catalogue, pinned axe-core) | Private |
| Durable replay | §12.12 journal; §12.14 session kernel; §12.16 session world | Private, or proposed |
| A grant format for operators (Node) | #279 `prism/capabilities/1` | Implemented |
| The browser gate | The holospace's capability-gate kernel (Hologram-Technologies/holospace) | Implemented for workspace and storage; not for guests or Views |

## What this proposal adds

### 1. `prismpm/browser-application/2`: five adapters, nothing else changed

`RequestedAdapter` gains these constructors:

| Adapter | Fields | Meaning |
| --- | --- | --- |
| `Fetch` | origin, maximum bytes | Fetch bytes by BLAKE3 label from this origin. The host checks the label; the bytes are data, never code |
| `Peer` | room namespace, maximum message bytes | Join, send and receive in rooms of this namespace; the host carries them and chooses the transport |
| `Files` | maximum bytes | Read or write one file the person picks, each time |
| `Notify` | — | Show a notification |
| `Clipboard` | maximum bytes | Write text to the clipboard |

- **Versioning.** Under the spec's rule, a new field or constructor is a new profile, as text/3 is to text/2 (§3, SPEC.md:355-360). So this is `/2` with its own model-document version and its own `PP` validation code. The `/1` bytes and every `/1` app are unchanged.
- **Pins.** The stdlib pin and the template's lock move with it (R6).
- **No `Server` adapter.** The owner has not decided whether an app may reach a server (open question 1). Under "100% serverless", none is proposed.
- **Validation, not a theorem.** Bounds and namespaces are checked as a closed profile is (`PP2010`'s rule, extended). Revision 1 wrongly called this relation a theorem.

### 2. The grant: requested is never granted

- **In a holospace.** The holospace reads the requested effects from the holo. They are bounded by its own limits: a `Store` over its 64 MiB is cut, and the real figure is shown. The person grants or refuses them. Its gate decides each use, and a request not granted answers `ask` or `deny`, never `allow`.
- **Grant lifetime.** Grants are kept per holospace and never moved between addresses. A published app gets a new holospace when its address changes; a project's holospace (`prism.project`) is stable across rebuilds.
- **In Node (`prism-code run`).** The grant comes from `prism.toml` or a capability file, which needs new kinds in #279's format. Because `prism/capabilities/2` is today's canonical invalid fixture (`sdk/npm/spec/test/fixtures/capabilities/capabilities-v1/invalid/wrong-schema.json`, `sdk/npm/conformance/scenarios/capabilities.json:221`, `test/capabilities.test.mjs:132`), the new format is `prism/capabilities/3`. Those three fixtures stay invalid as they are, and a `/3` file adds `allow-` and `deny-` lists for `store`, `fetch`, `peer`, `files`, `notify` and `clipboard`.
- **The kind map.**
  - Old kinds stay valid.
  - `store` subsumes `key-value-stores` for browser applications.
  - `fetch` is a narrower `outbound-hosts`: origin plus label.
- **Selecting the version in `prism.toml`.** Inline `[capabilities]` has no schema member today, so `/3` is chosen by a new `schema` member, and its absence means `/1`.
- **Exit code.** `run` refuses an app whose requested effects its grant does not cover. It exits 2, the standalone spec's "manifest policy violation", naming the missing grant. Revision 1 left the code unstated.
- **Matching rule.** A requested effect is covered when a granted entry of its kind names the same resource with bounds at least as large. This is a per-resource rule, which #283 explicitly is not; #283's kind-level rule stays for worlds.

### 3. The gate: one kernel, each effect mapped

The holospace's gate kernel answers one line of eight words (Holospace session, 2026-11-24). Its resources are proved: `show`, `read`, `write`, `network`, `secrets`, `exec`.

| Adapter | Gate resource | Target |
| --- | --- | --- |
| `Store` | `read`, `write` with `own` | the namespace's prefix |
| `Sign`, `Verify` | `secrets` | the slot and context; the host signs, and the app never reads a key |
| `Random`, `Digest`, `Guest` | none; pure host primitives | — |
| `Fetch` | `network` | the origin, then the label check |
| `Peer` | `network` | the room |
| `Files`, `Notify`, `Clipboard` | `show` | — |

- **What the kernel needs.** The gate's `declared` word is one bit, so it cannot tell `Fetch` from `Peer`, or `Files` from `Notify`. Telling them apart needs the kernel to take the adapter and target. That is a kernel change with its proofs, owned by the Holospace session, which must be asked before any adapter is added.
- **The in-repo copy is older.** `sdk/npm/prism-code/model/ide-capability-gate` is version 3, with six words and three answers, and is older than the holospace's. The holospace's kernel is the one that applies.

### 4. Where effects are reached: no page code

The page is DK-23's closed DOM adapter, rendering the app's LexLean presentation. It runs no app code.
- **Effects are the model's,** run by DK-20's browser effects host after the gate allows them.
- **There is no `prism.js` call surface,** and no new page intent. Revision 1's `store.get`, `peer.join` and the rest are withdrawn.
- **The only intent** remains `application.invoke` to the model. The subsequently merged #886/DK-52 authored-page contract is not amended; the no-page-code restriction above describes only the proposed browser-application track.

### 5. Two records

- **The model's effects,** with their inputs and outcomes, go into the §12.12 durable operation journal, or the session world's step journal (§12.16). A session is rebuilt by replaying them.
- **The gate's decisions** (adapter, resource, answer) go into a per-holospace log of uses. It is durable, readable by the person, and never replayed.
- **`prism-code run`** keeps the same split: effects in the history it records with `--record`, decisions in its log.

### 5b. What waits for one origin per holospace

`Sign`, `Verify`, `Peer` and app-to-app `Guest` calls are not safe while every holospace shares one origin. Any code in that origin could:
- use a non-extractable key handle;
- join another app's rooms;
- call as another app.

So they wait for the owner's domain (open question 2). `Store`, `Fetch`, `Files`, `Notify`, `Clipboard`, `Random` and `Digest` do not wait.

## Proposed proof and test obligations (not completed evidence)

| Claim | Kind |
| --- | --- |
| A requested effect is never used unless granted | The gate kernel's theorems (holospace), and in `prism-code`: an `allowed` predicate over adapter, resource and grant, proved by `linear_arithmetic` over Nat codes, as the chess model's `legalWith` theorems are |
| `/2` validation (bounds, namespaces, closed constructors) | Validation rules with `PP` codes; tested by negative fixtures |
| Effects host behaviour (store writes, signatures, fetch label checks) | Tested; DK-20 executes actual effects |
| Replay of journaled effects | Tested by replay of recorded sessions (§12.12, #284) |

## Template contract: what an implementation registers

| Item | Proposed |
| --- | --- |
| IDs | Historical candidates DK-52 through DK-54 covered browser-application/2 adapters, Node grants and holospace gate binding. These IDs are occupied in current SPEC; fresh IDs must be allocated if this proposal is separately accepted |
| Scenarios | `features/suites/sdk.feature`, one per ID, refusals tagged `@rejects` |
| Theorems | `Capabilities.allowed_only_if_granted`, `Capabilities.never_beyond_bounds`; each `/2` validation rule as a refusal with a vector |
| Diagnostics | `capabilities.ungranted` (Node run, exit 2); `capabilities.invalid` extended for `/3`; `PP2028` for `/2` profile validation (next free after `PP2027`); `holo.capabilities` retired for browser applications only, kept for text applications |
| Conformance | Cases in `crates/conformance` for `/3` parsing and the matching rule |
| Errors | `CapabilityDeniedError` (`capability_denied`, already registered) for every refused use |

## Phases

| Phase | Delivers | Owner |
| --- | --- | --- |
| 1 | Open the DK-20 to DK-38 track for `init`: the builder emits browser applications with a LexLean presentation and the Hologram catalogue, and `PP2011` is lifted when its acceptance list is met | prism-code; the spec's acceptance requirements in §12.9 to §12.11 decide when |
| 2 | `/2` adapters and `/3` grants in Node; `run` enforces and logs | prism-code |
| 3 | The holospace reads requested effects and prompts, and the gate decides `Store`, `Fetch`, `Files`, `Notify`, `Clipboard` | Holospace |
| 4 | `Sign`, `Verify`, `Peer`, app-to-app `Guest`, after one origin per holospace | Holospace, with uor-comms |
| 5 | Holo Messenger, a game with saves and chess, built from `init` on this track | everyone |

## Conformance (review of revision 1, answered)

| Finding | Answer |
| --- | --- |
| Blocking | |
| B1 `/2` collides with fixtures | The grant format is `/3`; the fixtures are kept |
| B2 the closed text profile | Not extended; this uses `prismpm/browser-application/2` |
| B3 §12.9 ignored | Rebased on it |
| B5 unreachable theorems | Narrowed to the proved and tested table above |
| B6 a relation stated as a theorem | Now a validation rule |
| Should fix | |
| S1 #283's rule | The per-resource rule is stated as new |
| S2 entry grammar | Defined per adapter as typed fields, not strings |
| S3 #631 | Not relied on; effects run through DK-20 |
| S4 new intents | None are added |
| S5 two records | One rule for both hosts |
| S6 the gate's one bit | A kernel change is named |
| S7 contradictions | Removed |
| S9 networking in `run` | `Fetch` in Node is a network client by grant; refusal is exit 2 |
| Missing registrations | Listed above |

## Open questions for the owner

1. **A server adapter.** May an app ever reach a server? None is proposed. Server-side AI generation, as in Frontiers and Foundations, waits on an in-browser model or shipped content.
2. **A domain for one origin per holospace.** `Sign`, `Verify`, `Peer` and app-to-app calls wait on it.
3. **Peer discovery.** May the host's transport use a discovery server, such as ntfy.sh today, if it is shown to the person?
4. **Order.** Phase 1 means finishing a track the spec marks private and refused today. Should it come before any new adapter (proposed)?
