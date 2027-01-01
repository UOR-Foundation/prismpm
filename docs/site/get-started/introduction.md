---
title: What Prism is
description: Prism explained in Docker terms, with every noun and verb side by side.
available_in: "1.0-beta"
---
This page tells you what Prism is and maps each Prism noun and verb to the Docker one you already know. Read it once. After that, every command in these docs should feel familiar.

## Which workflow fits this project?

Start with the files in the checkout. The [quickstart](/docs/get-started/quickstart) uses the CLI starter. A guide's version label does not upgrade your project.

| Project and status | Authored input and toolchain | Acceptance |
| --- | --- | --- |
| New app, [prism-code 0.12.0](https://github.com/UOR-Foundation/prismpm/tree/prism-code-v0.12.0/sdk/npm/prism-code) | Node.js 22 or later, bundled starter, `app/src/App.lex.tex` and `model/ids.toml` | Use the same CLI version for `check`, `build` and `verify`. |
| [MNIST template instance](https://github.com/UOR-Foundation/prismpm/tree/7a6d2933b6768209643e3563371c8996c3a0e90e/examples/mnist), qualified | [Template revision 1bea460](https://github.com/UOR-Foundation/template/tree/1bea460bac6ea50bae53a7eeb674589d7900e6cb), `src/Mnist`, signed SDK v0.5.0, LexLean 0.4.4, language 1.2 | From `examples/mnist` in the locked image run `prismpm template check`, `prismpm lock check`, then `just vv`. [Both native checks passed](https://github.com/UOR-Foundation/prismpm/actions/runs/52865714530). |
| Older SDK checkout | Follow its template contract, `prismpm.lock` and version of [SPEC.md](https://github.com/UOR-Foundation/prismpm/blob/main/SPEC.md) | Keep the project's own gates. The v0.4.0 image cannot replay the MNIST language 1.2 lock. |

For an existing project, stop if the lock or CLI version differs. Do not run `init` over it or replace its model with `prism/spec.json`. The earlier JSON proposal and planned `asTool()` API are outside the CLI starter. A passing example does not establish [production release acceptance](https://github.com/UOR-Foundation/prismpm/blob/main/RELEASE-STATUS.md).

## Why

Software should prove what it does. Tests show how a program behaves on the inputs you tried. A proof shows how it behaves on every input. Prism makes the proof part of the build. You write examples and plain sentences of intent. `build` turns them into a holo: an image that carries its own proof. `check` reads that proof before anything runs. A holo whose proof is missing or wrong does not run.

That is the whole idea. Everything else is Docker with one extra verb.

## Nouns

| Prism noun | Docker noun | What it is |
|---|---|---|
| model | Dockerfile | The source of your application: examples, intent, types, and the model files that `build` generates or you write. |
| holo | image | The built, content-addressed application. One file, addressed by name or digest, with its proof inside. |
| digest | image digest | The content hash of a holo. Every digest is a sha256 and a BLAKE3 over the same bytes, so Docker tools find the sha256. |
| SDK image | base image | The pinned image the compiler and the provers run in. `build` pulls it by digest and uses nothing on your machine. |
| lockfile | pinned FROM digest | `prismpm.lock`. Pins the SDK image, the model digest and every input. |
| instance | container | A loaded, checked, running holo. |
| registry | registry | Any OCI-compatible registry. Holos push and pull like images. Attestations ride along as referrers. |
| `prism.toml` | none | The manifest: name, model source, capability set, variables. Docker splits these across the Dockerfile and run flags. |

## Verbs

| Prism verb | Docker verb | What it does |
|---|---|---|
| `prism build` | `docker build` | Compiles the model into a holo inside the SDK image. Records provenance and the proof. |
| `prism check` | none | Verifies digest, provenance, proof, lockfile pins and world against a policy. Prints the assurance level. |
| `prism run` | `docker run` | Instantiates the holo after `check` passes, with exactly its capability set. |
| `prism push` | `docker push` | Sends the holo and its attestations to a registry. |
| `prism pull` | `docker pull` | Fetches a holo and its attestations from a registry. |
| `prism deploy` | `docker compose up`, or none | Publishes the holo to a GitHub repository and GitHub Pages, with the attestations served alongside. |

## What has no Docker equivalent

Three ideas are new. Each gets one section in [Core concepts](/docs/get-started/core-concepts).

- Proof. Every intent sentence becomes a theorem. `build` proves it, or fails and names the sentence.
- Assurance level. `check` reports P0 to P3. P0 is unverified. P3 is proof plus replay plus capabilities within policy.
- Capability set. A holo touches only the hosts, stores and variables its manifest allows. Deny is the default.

## What stays the same

A holo is one file with a digest. You build it once and run the same bytes everywhere: in Node.js, in a browser, in Rust, in Python, or served by Docker. You push it to the registry you already use. You pin it in a lockfile the way you pin any dependency. Nothing about your registry, your CI or your deployment target has to change.

## Next steps

- [Quickstart](/docs/get-started/quickstart)
- [Core concepts](/docs/get-started/core-concepts)
- [Write the model](/docs/guides/write-the-model)
