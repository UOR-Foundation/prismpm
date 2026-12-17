# Changelog

## [0.1.1](https://github.com/UOR-Foundation/prismpm/compare/prism-code-conformance-v0.1.0...prism-code-conformance-v0.1.1) (2026-12-17)

### Features Added

* **holo:** a holo v6 is read, verified, signed, pushed and pulled (ADR-018) ([ce0b6fd](https://github.com/UOR-Foundation/prismpm/commit/ce0b6fdf4d039fd3d8e60a020cc3a222ad7d22b8))
* **holo:** builds write a holo v6, sealed and named by BLAKE3 (ADR-018 step 5) ([a6f12a5](https://github.com/UOR-Foundation/prismpm/commit/a6f12a5806bd6a4d7a931dbc3d8dccdd68309eff))
* **holo:** builds write a holo v6, sealed and named by BLAKE3 (ADR-018 step 5) ([a839904](https://github.com/UOR-Foundation/prismpm/commit/a839904bc2ee53f11a0030461cc69d9419233c22))
* **holo:** name an application by its AppManifest κ in every container ([7246ad3](https://github.com/UOR-Foundation/prismpm/commit/7246ad391a9db8e6f5619c375f6ef38da3d51380))
* **holo:** re-emit a holo v5 or v6 as canonical v4, and read it back ([b6157d7](https://github.com/UOR-Foundation/prismpm/commit/b6157d743644a844ab480ae86f12998fbebd80e5))
* **holo:** sign a canonical v4 holo, with its attestation in key order ([5136d97](https://github.com/UOR-Foundation/prismpm/commit/5136d979c2a6e7025d07a081692136aebb5dae41))
* **holo:** sign a canonical v4 holo, with its attestation in key order ([47cd4ed](https://github.com/UOR-Foundation/prismpm/commit/47cd4ed4e8e18aad1c50eec5bcae4f490a484b04))
* **holo:** v6 carries its proof record and sources; reproved and sources claims ([bb70b8f](https://github.com/UOR-Foundation/prismpm/commit/bb70b8f8551f0b6660bbfa1235e5535eb530d88a))
* **holo:** v6 carries its snapshot and sources; reproved and sources claims are run again by the verifier ([b58fd12](https://github.com/UOR-Foundation/prismpm/commit/b58fd12ca745417a380f4173d5f60a49389bfbab))
* **prism-code:** a built holo carries its proof record, and verify proves it again from the holo alone ([cfdfac2](https://github.com/UOR-Foundation/prismpm/commit/cfdfac22cf5fb0d2525c63295573a0452aa21d7e))
* **prism-code:** the browser store keeps bytes under their BLAKE3 label ([a5d4b6e](https://github.com/UOR-Foundation/prismpm/commit/a5d4b6ec90008e76c434a1620c1ea7e136ea687b))
* **prismpm:** Rust reads, verifies and upgrades to a holo v6; v6 in the live OCI run (ADR-018) ([ee71335](https://github.com/UOR-Foundation/prismpm/commit/ee7133541db34739f1398992660c091018d7438f))

### Breaking Changes

None.

### Bugs Fixed

* **conformance:** derive the canonical v4 reference instead of shipping it, and size the package for it ([064b057](https://github.com/UOR-Foundation/prismpm/commit/064b057c7a834b748a9805f3a45ef1631971fdaf))
* **holo:** refresh the generator goldens and record the format-gate exemption for ADR-019 step 1 ([b0f88ba](https://github.com/UOR-Foundation/prismpm/commit/b0f88ba9a8fe34a0921e10d702ea6be926b5d05e))

### Other Changes

* **conformance:** a holo v6 built with nothing compiled loads and verifies ([06545f3](https://github.com/UOR-Foundation/prismpm/commit/06545f3e48ef848affee6121c6f972256684ce4b))
* **conformance:** a holo v6 opens, gets the v5 verdict, and fails a broken BLAKE3 seal ([9024cb4](https://github.com/UOR-Foundation/prismpm/commit/9024cb42b74140319e1e9d74d401ad8703d518a5))
* **conformance:** the Rust v6 reader is held by the existing v6 scenarios ([30379da](https://github.com/UOR-Foundation/prismpm/commit/30379da93c867ecfdd9a422b6ead70e2c6985ed1))
* **holo:** the canonical v4 reference in the conformance corpus, and the Rust reader's blob count ([6a47221](https://github.com/UOR-Foundation/prismpm/commit/6a472211e7424ae87b3b537da4be68773b912c3c))
* **prism-code:** carry the faster BLAKE3 into every copy of it ([576b17e](https://github.com/UOR-Foundation/prismpm/commit/576b17eef4d5e9ce2df204255a57b861470b739b))
* **prism-code:** the archive reader hashes each byte once, and loadArchive takes only its own parses ([#932](https://github.com/UOR-Foundation/prismpm/issues/932)) ([642257c](https://github.com/UOR-Foundation/prismpm/commit/642257cc85e6d5d5b20dc98b435c4caf0322c543))
