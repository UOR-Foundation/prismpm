# Contributing

Read [AGENTS.md](AGENTS.md), [GOVERNANCE.md](GOVERNANCE.md), and [ARCHITECTURE_INDEX.md](ARCHITECTURE_INDEX.md) before editing.

1. Identify the authoritative Prism model, subject pin or builder source for the change.
2. Add or update its registered scenario, negative test and verification evidence where applicable.
3. Preserve generated ownership; regenerate through the documented writers instead of hand-editing generated outputs.
4. Run `just vv` in the exact SDK image pinned by `prismpm.lock`, or rely on the repository's full native PR bootstrap only while honestly marking local execution NOT_RUN.
5. Submit a pull request with the exact evidence and remaining limitations. CI passing alone is not an appointment, review approval or proof of runtime behavior.

Before using the prompt builder with `prism-code@0.11.x`, review [compatibility issue #27](https://github.com/UOR-Foundation/prism-devrel/issues/27).

For security matters, [SECURITY.md](SECURITY.md) has no verified private intake yet. Never submit sensitive vulnerability details in public.
