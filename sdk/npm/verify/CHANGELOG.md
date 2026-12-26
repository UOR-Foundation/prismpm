# Changelog

## [0.1.1](https://github.com/UOR-Foundation/prismpm/compare/prism-code-verify-v0.1.0...prism-code-verify-v0.1.1) (2026-12-26)


### Features Added

* **holo:** a holo v6 is read, verified, signed, pushed and pulled (ADR-018) ([ce0b6fd](https://github.com/UOR-Foundation/prismpm/commit/ce0b6fdf4d039fd3d8e60a020cc3a222ad7d22b8))
* **holo:** v6 carries its proof record and sources; reproved and sources claims ([bb70b8f](https://github.com/UOR-Foundation/prismpm/commit/bb70b8f8551f0b6660bbfa1235e5535eb530d88a))
* **holo:** v6 carries its snapshot and sources; reproved and sources claims are run again by the verifier ([b58fd12](https://github.com/UOR-Foundation/prismpm/commit/b58fd12ca745417a380f4173d5f60a49389bfbab))
* **prism-code:** a built holo carries its proof record, and verify proves it again from the holo alone ([cfdfac2](https://github.com/UOR-Foundation/prismpm/commit/cfdfac22cf5fb0d2525c63295573a0452aa21d7e))
* **prism-code:** a built holo carries its proof record, and verify proves it again from the holo alone ([8a0af98](https://github.com/UOR-Foundation/prismpm/commit/8a0af9854a60ad74c2ac8ec3c5807e5419527c06))
* **prismpm:** Rust reads, verifies and upgrades to a holo v6; v6 in the live OCI run (ADR-018) ([ee71335](https://github.com/UOR-Foundation/prismpm/commit/ee7133541db34739f1398992660c091018d7438f))


### Bugs Fixed

* **holo:** a holo v6 keeps its basis, the SDK image's OCI digest ([009ab07](https://github.com/UOR-Foundation/prismpm/commit/009ab07e7a86ecff21520f857036e00c60d9c095))
* **holo:** the sources set includes the Lake workspace; sources are checked apart from the provenance ([bafbdb2](https://github.com/UOR-Foundation/prismpm/commit/bafbdb26066b01df26117f833d169b359dbacae1))
* **verify:** a holo whose statements are all unsigned is judged without them, by the verifier itself ([c0a4409](https://github.com/UOR-Foundation/prismpm/commit/c0a44096fd2513fea2e7ede4ef2ccc6b896b4505))


### Other Changes

* **prism-code:** the archive reader hashes each byte once, and loadArchive takes only its own parses ([#932](https://github.com/UOR-Foundation/prismpm/issues/932)) ([642257c](https://github.com/UOR-Foundation/prismpm/commit/642257cc85e6d5d5b20dc98b435c4caf0322c543))
* **release:** run CI on the release pull request ([2e01f83](https://github.com/UOR-Foundation/prismpm/commit/2e01f8308fba86aa293a587a84680e250639d04c))
* **release:** run CI on the release pull request ([3337929](https://github.com/UOR-Foundation/prismpm/commit/333792940e2a0b42e7dc18193a91e306c818231a))
