# Proposal: one canonical API endpoint for every Prism app

> **Historical proposal — non-normative; not adopted.** This is revision 2 from 2026-11-24, retained for review, not an approved implementation or policy. The current [SPEC.md](../../SPEC.md) and accepted decisions take precedence. [#886](https://github.com/UOR-Foundation/prismpm/issues/886) subsequently landed as DK-52 (`2a210230`); authored Views and their existing `prism.js` contract remain supported. Current DK-52 through DK-57 already have assignments. All identifiers, proof claims, routes, grants, hosting, pricing and delivery phases below are historical proposals or proposed acceptance obligations, not new assignments, proven implementation, release admission or owner decisions. Any future implementation requires a fresh conforming design, qualification and separate approval.

| | |
| --- | --- |
| Status | Historical draft, revision 2; non-normative reference only. Holospace, IDE and Solitaire review and owner decisions remain outstanding |
| Builds on | `app-capabilities.md` revision 2 (this folder); SPEC.md §12.9 to §12.11 (DK-20 to DK-38); `prism-code generate`; `POST /_hologram/intent` |
| Revision 2 | Rebased after an independent conformance review of revision 1. Revision 1 put `openapi.json` in the holo with the holo's own address, a closed set of roles and a circular digest. It claimed theorems the provers cannot reach, left caller identity undefined, and overlapped the capability draft. Each finding is answered in "Conformance" |

The owner's words, which this proposal answers (2026-11-24):
- "shall we give every prism app OpenAPI compatible single API endpoint? to make it seamless, canonical and secure to connect with other apps or services"
- "make sure its single canonical API endpoint for every prism app. Open API compatible"
- "this will also be used for prism app monetisation, if the creator chooses to do so"
- "as always we aim to abstract complexity and deliver simplicity"
- "make sure its written in lexlean, making it formally verified"

On the interface, the owner chose "Spec track, in LexLean". Callers named: other Prism apps, outside services, AI agents.

## Summary

Every Prism app has exactly one API endpoint, and it is the same for every app:

```
POST /api    { "operation": "<name>", "input": { ... } }  ->  { "output": { ... } }  or  { "error": { "code": "...", "message": "..." } }
GET  /api    the OpenAPI 3.1 description of that one endpoint
```

- **The creator writes only their model:** its operations and, optionally, a price per operation. Everything else is a LexLean foundation package, used by every app and checked once.
- **What is proved by Lean's kernel:** who may call which operation, and whether a paid call may be answered. Each theorem's statement and proof kind is in "What is proved".
- **What is tested, honestly marked:** the JSON encoding and the metering. LexLean's provers cannot yet prove them as stated.
- **The host carries bytes and checks grants.** The model decides every answer.
- **The description is never a hand-written file and never a holo object.** It is the output of a LexLean root, evaluated at serve time.

## The model's side, in LexLean

A foundation package, `Foundation.Api.V1`, used by every app:

| Module | Contents |
| --- | --- |
| `Model` | `Operation` (a name, a summary, the request and response fields, the refusals), `Call` and `Answer` (the one envelope), and `Price` |
| `Json` | A deterministic, bounded JSON encoding of `Call` and `Answer`: field names, Nat, Int, Bool, String, Bytes as base64, lists and nested records, with explicit byte and depth limits. Malformed input is a typed refusal |
| `Access` | Who may call each operation: the app's own presentation (DK-23 intents), other apps by address, outside callers. A finite table |
| `Pricing` | Optional. Free, a price per call, or plans with a quota. A paid call carries an entitlement, checked through the DK-21 `Verify` adapter against the payment provider's public key, which the app declares |
| `Describe` | A root, `describe : Bytes -> Bytes`, that writes the OpenAPI 3.1 document from the app's operations, prices and acceptance vectors |

The app declares `operations`, `access` and `prices` as values in its model. The endpoint is one LexLean function wrapping the app's own operations:

```
endpoint = decode, then access, then entitlement (through Verify), then the operation, then encode
```

Its primary entry stays the `Bytes -> Bytes` root the spec requires. No hand-written code sits between the host and the model.

**Old apps.** An app built without `Foundation.Api.V1` has no proved endpoint. For it, the host synthesises `POST /api` with one operation, `invoke`, with a text body, mapped to `application.invoke`. That wrapper is the host's own code, unproved, and the description says so (`x-prism-proved: false`). Revision 1 wrongly said every existing app gets the proved endpoint unchanged.

## The description

- **Where it comes from.** `GET /api` returns the output of the app's `describe` root, so the description cannot drift from the operations it describes. The host adds two members after evaluation, because the document cannot contain its own holo's hash:
  - `x-prism-address`, the holo's BLAKE3 address;
  - `x-prism-proved`.
- **What it contains:**
  - one path, with a request body of `oneOf` the operations, discriminated by `operation`;
  - each refusal as a typed error;
  - the acceptance vectors as examples;
  - the price per operation, when set;
  - `x-prism-guarantees`, the proved theorems in plain words;
  - `x-prism-tested`, what the examples cover.
- **Not a holo object.** The holo v6 roles are closed (`src/archive.mjs:39,112`), so adding one would need an ADR. `prism-code generate --lang openapi <app.holo>` evaluates the same root offline. Being a new generator input, it extends `prism-generate.json`'s record of inputs.
- **The paths are reserved.** `/api` is reserved for the endpoint, as the build reserves its own files, so a page asset can never shadow it (`src/node.mjs:226-228` serves any file today).

## Who calls, and how they are known

| Caller | Route | Caller identity | State |
| --- | --- | --- | --- |
| The app's own interface | DK-23 intents to the model | Same app; no network | With the browser track |
| Another Prism app | DK-21 `Guest` effect naming the callee's address, routed by the holospace into the callee's sandbox | The caller's origin, which no page can forge | Waits for one origin per holospace (owner's domain) |
| A process on the same machine | `prism-code run`, `POST /api` on localhost | None beyond the machine; `run` binds to 127.0.0.1 only, and serves only operations the model's `Access` marks local | Phase 1 |
| An outside service | A host the creator runs, `POST /api` | A signed caller token, checked through `Verify` by the model; no token means only operations open to everyone | Phase 3 |
| An AI agent | The hosted route only, until a browser channel is designed | As an outside service | Phase 4 |

A call into an app that keeps a session changes that app's state. The callee's journal records the call, and the caller's grant names the callee's address, so a rebuilt callee needs the grant again.

## Monetisation, if the creator chooses

- **The price is declared in the model,** so it is part of the app's address and in the description.
- **A paid call carries an entitlement:** a statement signed by the payment provider naming the app's address, the plan and the quota. The model checks it through the `Verify` adapter against the provider's key, which the app declares. The host performs the signature check, and the model decides on its result.
- **Taking the money needs a payment provider outside every app.** The owner has not chosen one (open question 1). Until then, monetisation can verify and meter but cannot charge.

## Proposed proof and test obligations (not completed evidence)

| Claim | Status | How |
| --- | --- | --- |
| An operation not open to a caller is never answered for it | Proved | `Access.breaksAccess op caller = false` over Nat codes, by `linear_arithmetic`, as chess's `never_captures_own_piece` |
| A paid operation is never answered unless the `Verify` result is valid and the quota remains | Proved, given the host's `Verify` | `Pricing.breaksEntitlement` over the verify outcome, plan and quota as Nat, by `linear_arithmetic`. The theorem holds of the model; that `Verify` is correct is the host's, tested by DK-20 |
| A refused call is never charged | Proved within the model | The charge is a function of the answer kind, so a `breaks` theorem over the codes |
| Each answered call is metered exactly once | Tested | Metering is the host's journal write (§12.12); tested by replay |
| JSON decoding gives back what encoding wrote | Tested | Vectors and bounded exhaustive tests. A proof needs structural induction over lists and bytes, which none of LexLean's proof kinds (`linear_arithmetic`, `decide`, `reflexivity`, `simplify`) provides. Marked "tested" until a prover does |
| The description matches the operations | By construction | It is the output of `describe` over the same values, not a second source |

## Template contract: what an implementation registers

| Item | Proposed |
| --- | --- |
| IDs | Historical candidates DK-55 through DK-57 covered the endpoint, description, and pricing/entitlements. These IDs are occupied in current SPEC; fresh IDs must be allocated if this proposal is separately accepted |
| Scenarios | One per ID in `features/suites/sdk.feature`, refusals `@rejects` |
| Theorems | `Api.access_only_if_open`, `Api.paid_only_if_entitled`, `Api.refused_never_charged` |
| Refusals with vectors | `api.malformed`, `api.unknown-operation`, `api.not-open`, `api.unpaid`, `api.quota`, `api.too-large`. Each is a typed error with a negative acceptance vector, registered in `model/sdk-diagnostics.toml`, and in `ERRORS.md` where public |
| Conformance | Cases in `crates/conformance` for the envelope and the served paths |

## Phases

| Phase | Delivers |
| --- | --- |
| 1 | `Foundation.Api.V1` Model, Json and Access; the local route in `prism-code run`; `GET /api` from `describe`; `generate --lang openapi` |
| 2 | Pricing and entitlements through `Verify` |
| 3 | The hosted route with signed caller tokens |
| 4 | App-to-app calls through `Guest`, after one origin per holospace; agent tool descriptions from the same document |

## Conformance (review of revision 1, answered)

| Finding | Answer |
| --- | --- |
| B4 `openapi.json` in the holo | It is not a holo object; it comes from `describe` at serve time; the host adds the address |
| B5 unreachable theorems | Restated with their proof kinds; codec and metering are "tested" |
| S3 #631 | Not relied on; DK-20 effects |
| S4 new intents | None are added |
| S7 overlap with the capability draft | `expose` and `call` withdrawn; access is the model's `Access` table, and calls are DK-21 `Guest` effects |
| S8 caller identity | Defined per route; old apps get an unproved host wrapper, said so |
| `/api` shadowing a page file | Reserved |
| MCP | Only a static tool description derived from the OpenAPI document; the skill names no server tool, so the skill gate's rule holds |

## Open questions for the owner

1. **The payment provider,** and whether it may be a server outside every app.
2. **Default access.** Should a new app's operations default to its own interface only (proposed), or also be open to the local route?
3. **Hosting.** Who runs the hosted route for outside services: each creator, or a Prism host?
