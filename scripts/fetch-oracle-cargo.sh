#!/usr/bin/env bash
set -euo pipefail

root=$(cd "$(dirname "$0")/.." && pwd)
cd "$root"
if [ "$#" -gt 1 ] || { [ "$#" -eq 1 ] && [ "$1" != --check ]; }; then
  printf 'usage: %s [--check]\n' "$0" >&2
  exit 64
fi

# Acquisition is separate from the offline verifier and production Cargo graph.
# Browser compiler fixtures are internal gates, not external standards oracles.
# Release packaging also verifies the independently locked upstream compiler.
# Review these pins whenever an independently locked verification graph changes.
sha256sum --check --strict <<'CHECKSUMS'
ec19fdecf241b6e502726c1740bdc962dffc7fc1eaf456468ba0836b8fb2272a  tests/hologram-oracle/Cargo.toml
16e2a6e4ce47c12b3510813b605897a377981b8314d031775a4ec99e89b5c277  tests/hologram-oracle/Cargo.lock
5be0cb25a1bc7ebff4a709c6dd4c724ae787c6d97e4e9b0a9070ca2cafa71f89  tests/holo-codec-oracle/Cargo.toml
8ab0b99efa9ab6f44d9368d026aefadcefae4640cc92c814947609b41aaf0df4  tests/holo-codec-oracle/Cargo.lock
ec81bd62c5874aaea817f464a808a7c573b0333cef7366c72f2d9def2fbf17fc  tests/holo-browser-codec/Cargo.toml
0074e95dc75e42ad8f802da1b5d51aca3b212e6a6cb0970e1907ec9d040dc88c  tests/holo-browser-codec/Cargo.lock
7e6f43bcff3c9355017a6f9610919173a2fbc9e777ae17e2453732ed9f849210  tests/holo-primary-component/driver/Cargo.toml
95a10fb62197a6b9793e7a8abb1a792011f2696ddd39fcb9f38c5e0af5ca026d  tests/holo-primary-component/driver/Cargo.lock
da19c8dcaa1601f19198add7c36401087afed1527c013b22314240d7809c70a3  tests/browser-pkce/driver/Cargo.toml
d53e9df8476d603ea6b35de199095334a9cb8fb429081290a403b16a5da6b08a  tests/browser-pkce/driver/Cargo.lock
bba2345690a664642f671c6c18ea2f2224b4ee4466c486f1b167ea4f76fbd83f  tests/browser-session-operation/driver/Cargo.toml
3f9489b9a7ca93980cf732423cb65c6de3d03af7a592ba5b1b9d6c0405b58ae0  tests/browser-session-operation/driver/Cargo.lock
82b517cb664bbb4f8c2ec417fa7ae3c027a1a681c5e75939b5010bcffb86c7ee  tests/browser-signed-context/driver/Cargo.toml
14653ed49d74f03d657aea753d308558c2735c2c26aa5892c838786e85e3561c  tests/browser-signed-context/driver/Cargo.lock
b93566250a6567cc2bbd682fd94b79244591fb963f54033212513597b190ac8b  tests/browser-workspace/Cargo.toml
2be042ffc8deb64f82c62a258694ae7975b8150d02c955da8fe874a16c52f4c6  tests/browser-workspace/Cargo.lock
9a99f967f54c41e73d689ccebca173706895b699f6e1d468a5f0b71d85395783  tests/browser-envelope/driver/Cargo.toml
9c610db82a8f83d69389c19ba145120e4c680edd62bedb138ebda2b3ff29a208  tests/browser-envelope/driver/Cargo.lock
1135dee1346cc57b1e4ccce3bcfb69f88fc7022cf9c729f98288ce7889ccaa38  tests/browser-journal/driver/Cargo.toml
d9a4faffc4f13e3ec4e9ba46bc0cb77e795d68421d6d6e29ec72658e0d4ffac7  tests/browser-journal/driver/Cargo.lock
caf5c34ef2b21d58c1aa12acf81cb13ace1adaffb3c69a641f54f490ed61cf66  crates/prismpm/vendor/hologram-live.tar
88d42a8ec04b78d82d05dc4b4ccd484eeae33eb887840c0c1cb6a3d50eb3fab5  tests/browser-command/driver/Cargo.toml
38197cc39f8cf2490acfa932ab364bab1f0d9f076fa8add4bd7dc6c6a02e90db  tests/browser-command/driver/Cargo.lock
b1e495761c7a858f0f2f88015376e9e03ed9be1323d5bd77140d37514e315bfd  tests/browser-query/driver/Cargo.toml
54c5833ea60992323f6365ff845159e63ec273544300dd4d7f2527e8fdffa8d5  tests/browser-query/driver/Cargo.lock
5b6bb572c734fd63751feec4d94ec402c85dc79d027117008c08a0994cedffb2  tests/browser-view/driver/Cargo.toml
815077212b01a6b7077da4d73c3dc64e68f9f0aa7458afd389be5d96ae88a077  tests/browser-view/driver/Cargo.lock
a03b07260cd51513dfc59821f59b4641b57d670594e5c6e237082a59c980b9b4  tests/browser-effects/driver/Cargo.toml
addc3e89415eb66a23a592832818b9e59cf09d28058ce7420d6cb60ee5ba8194  tests/browser-effects/driver/Cargo.lock
276b0c9742697649045b7d4534f0baec6018bccb014627041e7bb563a1935423  tests/browser-presentation/driver/Cargo.toml
ee6cca7248dda60d230593e7dda43f788a40d0f6b367977a391282ca92b3905c  tests/browser-presentation/driver/Cargo.lock
45988f66568147a7c613de368cd9b5c272c6b162aafb21a3338be88edd6e4346  tests/browser-p256/driver/Cargo.toml
94bcef3c7352c9861f8652767bcb63551e89da0d59033b48975fc6f71dcaa6f1  tests/browser-p256/driver/Cargo.lock
6b84e05486503baea789c3d9d15f8866a3c53450f27bc2d7c0e7a7955ba9b66f  tests/browser-account-genesis/driver/Cargo.toml
7759a2bf6feb526530d544180df4e8e05c447244f8fb50f914a9dbb69de393f9  tests/browser-account-genesis/driver/Cargo.lock
66f68830447fda64002bf837aa7c828620e540335fd2b541b70254216dd486d8  tests/browser-session/driver/Cargo.toml
97402e3c7aae36084f0a9ed705aa6daa0703ad8fb14f1b0afb90203a64ba865f  tests/browser-session/driver/Cargo.lock
f5d065f285f4247e2f7b0bd419e3984b31ab1a64cb72e5da2dc0c2d79708b907  tests/browser-custody/driver/Cargo.toml
70d513e1a2464e6bdf59ff8a8cd02815f033383bc9b32257bba2e96defcd97e4  tests/browser-custody/driver/Cargo.lock
d19e485700f4b81add6fa71b57c474903f95138a2a9718e64ac5d58202ee168f  tests/browser-operation-journal/driver/Cargo.toml
002a1ae31a086abf69c63efb24a2255ef3c37c5110bb64389c2ce8300780f135  tests/browser-operation-journal/driver/Cargo.lock
a5a49d2b98f654b38086346952583c10b893d2d49b19d5ee26a11b5409151325  tests/publication-admission/driver/Cargo.toml
d3ec6ceee971b606eb5153197aca66874ea8c311039fe875b71e7e646f5c32ce  tests/publication-admission/driver/Cargo.lock
718a34bd957a4cf54fae3c7d34c76ca96b0aa92a5e004e8442a0127a1846eba0  tests/browser-budget/driver/Cargo.toml
5e2fb6525076ed5fdd399e9b03f3d2235896d3322839c4cbdf1eb7e8d134e68b  tests/browser-budget/driver/Cargo.lock
d386fe609f3f7669fdee1394172d2a3e071ba55f7f1e456a936a4b2770decfdb  tests/browser-dynamic-choice/driver/Cargo.toml
f2ce3004119463abeda3413f0be8528e2a1cde5a1cf2956bbaac2ace2c1d424a  tests/browser-dynamic-choice/driver/Cargo.lock
550f13791026faea19a18b2c9a1f6fb5f3ce22752c8e8f15f8bd9b36e84e785a  tests/browser-semantic-presentation/driver/Cargo.toml
63def431a74ab5594d451a8b420be205c78ad868c97d11e8ceb9da9a981670b9  tests/browser-semantic-presentation/driver/Cargo.lock
026dd5b0379150a5dc2e7ac7a8d6566602dd26b337cb09da829005bdea65d959  tests/browser-session-journal/driver/Cargo.toml
47f6e9c25e3063359b1e604185f1dbc91cfe59348a782ff9bf1194a3a09a41f3  tests/browser-session-journal/driver/Cargo.lock
026dd5b0379150a5dc2e7ac7a8d6566602dd26b337cb09da829005bdea65d959  tests/browser-session-journal/reservation-driver/Cargo.toml
47f6e9c25e3063359b1e604185f1dbc91cfe59348a782ff9bf1194a3a09a41f3  tests/browser-session-journal/reservation-driver/Cargo.lock
c55ec0a71a4cae50c300a6a02193cc3db90ba4ba5746cb9914a246e6d3d841b1  tests/browser-session-journal-retention/driver/Cargo.toml
3225390740d500d679f72747306b64d8715e5af9731f977790970b60bc172e08  tests/browser-session-journal-retention/driver/Cargo.lock
5b0a568cf089438217809507b493991a97e12cea2d0ed55ea9b707fa65605e12  tests/browser-session-journal-recovery/driver/Cargo.toml
c381b7ef356ec9b25f39a0490afe48f771857ff46f9f4ca4fe682bb9abab255f  tests/browser-session-journal-recovery/driver/Cargo.lock
7077aeca7064b3df0b57429b1ad54243d4aaeca0d03cd5d45997f80eef149ca5  tests/browser-session-payloads/driver/Cargo.toml
db52c38a056ac0ab6ab954a801525a3d00fbe0ce403222f5caf600e640e087a3  tests/browser-session-payloads/driver/Cargo.lock
c61d007b2bbb4123a806f25b2a3cc9470b7556d0e903a9bfde3cc668735fda3b  tests/browser-session-recovery-frames/driver/Cargo.toml
1e7372065f95c63fc0fdb1bf93f66eb2211f26777405d7a7c1bbb45b12bb4137  tests/browser-session-recovery-frames/driver/Cargo.lock
52c79ecca45a8b1128976df337dbdc4e43187de966d112d79697b949ea49a157  tests/publication-context-linkage/driver/Cargo.toml
92452f225082680bab89acf0521fc2e606b7ee6a2e5c08172fc5e5044d4961fe  tests/publication-context-linkage/driver/Cargo.lock
2fb0bb8ba645ff99e72007455fbbb9b5ee0716e2182fb061f3a84ae37ffb1379  sdk/oracles/oscal/Cargo.toml
1e33bbf4be333f4f745e976f7b8529c559aea7b7dcc5b7905ca75ce416d5d2e1  sdk/oracles/oscal/Cargo.lock
63e9f1793c48cddffd4c8378fe230ea1972a128ded41a2dda5814e841fefc2f4  vendor/lean4-prod/rust/Cargo.toml
5e16d324b08b942c476099b6c10235f4ddd58bca28aaf69514b8a88c9252c88f  vendor/lean4-prod/rust/Cargo.lock
CHECKSUMS
cmp tests/hologram-oracle/Cargo.toml crates/prismpm/src/embedded/hologram-oracle.Cargo.toml
cmp tests/hologram-oracle/Cargo.lock crates/prismpm/src/embedded/hologram-oracle.Cargo.lock
cmp tests/hologram-oracle/src/main.rs crates/prismpm/src/embedded/hologram-oracle.main.rs
if [ "${1:-}" = --check ]; then
  exit 0
fi

oracle_work=$(mktemp -d)
trap 'rm -r -- "$oracle_work"' EXIT
# The engine's former address, Hologram-Technologies/hologram, stays in the pinned manifests and lockfiles above, so
# their reviewed bytes and Cargo's source identity do not change. Only the network fetch goes to the engine's current
# name, Hologram-Technologies/hologram-compute, the same repository and revisions, because the old address stops
# redirecting there once another repository takes the name. The offline steps read Cargo's cache by the old address.
export CARGO_NET_GIT_FETCH_WITH_CLI=true
export GIT_CONFIG_COUNT=1
export GIT_CONFIG_KEY_0=url.https://github.com/Hologram-Technologies/hologram-compute.insteadOf
export GIT_CONFIG_VALUE_0=https://github.com/Hologram-Technologies/hologram
mkdir -p "$oracle_work/hologram-live" "$oracle_work/harness/src"
tar -xf crates/prismpm/vendor/hologram-live.tar -C "$oracle_work/hologram-live"
cp tests/hologram-oracle/Cargo.toml "$oracle_work/harness/Cargo.toml"
cp tests/hologram-oracle/Cargo.lock "$oracle_work/harness/Cargo.lock"
cp tests/hologram-oracle/src/main.rs "$oracle_work/harness/src/main.rs"

for manifest in "$oracle_work/harness/Cargo.toml" \
  tests/holo-codec-oracle/Cargo.toml \
  tests/holo-browser-codec/Cargo.toml \
  tests/holo-primary-component/driver/Cargo.toml \
  tests/browser-pkce/driver/Cargo.toml \
  tests/browser-session-operation/driver/Cargo.toml \
  tests/browser-signed-context/driver/Cargo.toml \
  tests/browser-workspace/Cargo.toml \
  tests/browser-envelope/driver/Cargo.toml \
  tests/browser-journal/driver/Cargo.toml \
  tests/browser-command/driver/Cargo.toml \
  tests/browser-query/driver/Cargo.toml \
  tests/browser-view/driver/Cargo.toml \
  tests/browser-effects/driver/Cargo.toml \
  tests/browser-presentation/driver/Cargo.toml \
  tests/browser-p256/driver/Cargo.toml \
  tests/browser-account-genesis/driver/Cargo.toml \
  tests/browser-session/driver/Cargo.toml \
  tests/browser-custody/driver/Cargo.toml \
  tests/browser-operation-journal/driver/Cargo.toml \
  tests/publication-admission/driver/Cargo.toml \
  tests/browser-budget/driver/Cargo.toml \
  tests/browser-dynamic-choice/driver/Cargo.toml \
  tests/browser-semantic-presentation/driver/Cargo.toml \
  tests/browser-session-journal/driver/Cargo.toml \
  tests/browser-session-journal/reservation-driver/Cargo.toml \
  tests/browser-session-journal-retention/driver/Cargo.toml \
  tests/browser-session-journal-recovery/driver/Cargo.toml \
  tests/browser-session-payloads/driver/Cargo.toml \
  tests/browser-session-recovery-frames/driver/Cargo.toml \
  tests/publication-context-linkage/driver/Cargo.toml \
  sdk/oracles/oscal/Cargo.toml \
  vendor/lean4-prod/rust/Cargo.toml; do
  cargo fetch --locked --manifest-path "$manifest"
  cargo metadata --locked --offline --format-version 1 --manifest-path "$manifest" >/dev/null
done
