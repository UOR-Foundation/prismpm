//! Which archives the harness's own UORC reader opens, checked through the
//! built harness: a holo v6 (UORC profile 2, ADR-018) as builds write it, a
//! holo v5 (profile 1, ADR-017) as before, and no other bytes (#972). Every
//! case runs the real binary, so it holds for the reader that
//! `prismpm verify` executes, not for a copy of it.
//!
//! No browser is involved. A refused archive stops in the reader, before any
//! guest runs. An accepted archive is read, projected to the upstream v4
//! frame, attached, and executed through every modeled vector by the pinned
//! Hologram Live; the run then stops at the browser step, because these tests
//! hand the harness no Node or browser executable. Browser acceptance stays
//! with `prismpm verify` and the `hologram_interop` owner.
//!
//! Seals of the variants built here are computed on the pinned Hologram axes,
//! as the harness computes them. Nothing here uses PrismPM's reader or writer.
//! The two committed archives are read from
//! `sdk/npm/conformance/corpus`, or from `PRISMPM_ORACLE_FIXTURES` when the
//! harness is staged outside the repository.

use std::path::{Path, PathBuf};
use std::process::Command;

/// Bytes that are not a holo v5 or v6: another magic, UORC format or profile,
/// or too few bytes for a header and a seal.
const NOT_A_HOLO: &str = "archive is not a UORC format 2 archive of profile 1 or 2";
const V5_SEAL: &str = "UORC-SHA256-CHAIN-v1 seal does not match the archive";
const V6_SEAL: &str = "BLAKE3 seal does not match the archive";
const NOT_RAW: &str = "UORC archive is not self-contained and raw";
const NO_COUNT: &str = "UORC object count";
const NOT_THE_ROLES: &str = "holo does not hold the application roles";
/// The manifest of one format inside the frame of the other.
const OTHER_MANIFEST: &str = "holo manifest does not name this application";
const OTHER_AXIS: &str = "holo manifest disagrees with its source-manifest object";
/// Where a run stops once the archive was accepted and every modeled vector
/// passed: these tests supply no browser.
const NO_BROWSER: &str = "controller must supply verified absolute Node and browser executables";
/// What `uorc inspect` reports as the digest of `Calculator.v5.holo`
/// (`tests/data/holo-v5-uorc-oracle.json`).
const V5_UORC_DIGEST: &str = "4e06fe6eb1449244d1c3228cdb45ce1a3c0c03b650c3a0f539abf7d6bee0448e";

fn fixture(name: &str) -> Vec<u8> {
    let directory = std::env::var_os("PRISMPM_ORACLE_FIXTURES").map_or_else(
        || Path::new(env!("CARGO_MANIFEST_DIR")).join("../../sdk/npm/conformance/corpus"),
        PathBuf::from,
    );
    let path = directory.join(name);
    std::fs::read(&path).unwrap_or_else(|error| panic!("{}: {error}", path.display()))
}

fn v5() -> Vec<u8> {
    fixture("Calculator.v5.holo")
}

fn v6() -> Vec<u8> {
    fixture("Calculator.v6.holo")
}

/// The digest of `bytes` on the pinned Hologram `axis`.
fn digest(axis: &str, bytes: &[u8]) -> [u8; 32] {
    let label = hologram::space::address_bytes_axis(axis, bytes)
        .unwrap_or_else(|error| panic!("Hologram {axis} axis: {error:?}"));
    let text = std::str::from_utf8(&label).expect("a label is text");
    let hex = text
        .strip_prefix(axis)
        .and_then(|rest| rest.strip_prefix(':'))
        .expect("a label names its axis");
    assert_eq!(hex.len(), 64, "{text}");
    let mut digest = [0u8; 32];
    for (index, byte) in digest.iter_mut().enumerate() {
        *byte = u8::from_str_radix(&hex[2 * index..2 * index + 2], 16).expect("hex digits");
    }
    digest
}

fn sha256(parts: &[&[u8]]) -> [u8; 32] {
    digest("sha256", &parts.concat())
}

/// UORC-SHA256-CHAIN-v1 over `preimage` (ADR-017 §1).
fn chain(preimage: &[u8]) -> [u8; 32] {
    const TAG: &[u8] = b"UORC-SHA256-CHAIN-v1\0";
    let mut state = sha256(&[TAG, &[0]]);
    let mut blocks = preimage.chunks_exact(64);
    for block in &mut blocks {
        state = sha256(&[TAG, &[1], &state, block]);
    }
    let tail = blocks.remainder();
    sha256(&[TAG, &[2], &state, &[tail.len() as u8], tail])
}

/// `preimage` and the profile 1 seal over it.
fn sealed_v5(mut preimage: Vec<u8>) -> Vec<u8> {
    let seal = chain(&preimage);
    preimage.extend_from_slice(&seal);
    preimage
}

/// `preimage` and the profile 2 seal over it: plain BLAKE3 (ADR-018 §2).
fn sealed_v6(mut preimage: Vec<u8>) -> Vec<u8> {
    let seal = digest("blake3", &preimage);
    preimage.extend_from_slice(&seal);
    preimage
}

fn uleb(data: &[u8], at: &mut usize) -> usize {
    let mut value = 0usize;
    let mut shift = 0u32;
    loop {
        let byte = data[*at];
        *at += 1;
        value |= usize::from(byte & 0x7f) << shift;
        shift += 7;
        if byte < 0x80 {
            return value;
        }
    }
}

fn push_uleb(out: &mut Vec<u8>, mut value: usize) {
    loop {
        let byte = (value & 0x7f) as u8;
        value >>= 7;
        if value == 0 {
            out.push(byte);
            return;
        }
        out.push(byte | 0x80);
    }
}

/// The objects of a committed archive, to build variants and inputs from.
fn objects(archive: &[u8]) -> Vec<Vec<u8>> {
    let mut at = 8;
    let count = uleb(archive, &mut at);
    let mut lengths = Vec::new();
    for _ in 0..count {
        lengths.push(uleb(archive, &mut at));
    }
    let body = uleb(archive, &mut at);
    assert_eq!(body, lengths.iter().sum::<usize>());
    assert_eq!(archive.len(), at + body + 32);
    let mut found = Vec::new();
    for length in lengths {
        found.push(archive[at..at + length].to_vec());
        at += length;
    }
    found
}

/// `objects` framed as a UORC format 2 archive of `profile`, before its seal.
fn frame(profile: u8, scope: u8, representation: u8, objects: &[Vec<u8>]) -> Vec<u8> {
    let mut out = b"UORC\x02".to_vec();
    out.extend_from_slice(&[profile, scope, representation]);
    push_uleb(&mut out, objects.len());
    for object in objects {
        push_uleb(&mut out, object.len());
    }
    let body: usize = objects.iter().map(Vec::len).sum();
    push_uleb(&mut out, body);
    for object in objects {
        out.extend_from_slice(object);
    }
    out
}

struct Run {
    code: Option<i32>,
    stdout: String,
    stderr: String,
}

/// One run of the built harness on `archive`, with the model and the guest of
/// the committed archive whose objects are `inputs`, and no browser.
fn harness(archive: &[u8], inputs: &[Vec<u8>]) -> Run {
    let work = tempfile::tempdir().expect("a work directory");
    let archive_path = work.path().join("Calculator.holo");
    let model_path = work.path().join("model.prism.json");
    let guest_path = work.path().join("guest.wasm");
    std::fs::write(&archive_path, archive).expect("the archive");
    std::fs::write(&model_path, &inputs[6]).expect("the model");
    std::fs::write(&guest_path, &inputs[4]).expect("the guest");
    let output = Command::new(env!("CARGO_BIN_EXE_prismpm-hologram-oracle"))
        .arg(&archive_path)
        .arg(&model_path)
        .arg(&guest_path)
        // A relative path is never a verified executable.
        .args(["browser.mjs", "node", "chrome-headless-shell"])
        .output()
        .expect("the harness runs");
    Run {
        code: output.status.code(),
        stdout: String::from_utf8_lossy(&output.stdout).into_owned(),
        stderr: String::from_utf8_lossy(&output.stderr).into_owned(),
    }
}

/// The harness refuses `archive` in its reader with `message`, and reports nothing.
fn refused(case: &str, archive: &[u8], inputs: &[Vec<u8>], message: &str) {
    let run = harness(archive, inputs);
    assert_eq!(run.code, Some(1), "{case}: {}", run.stderr);
    assert!(run.stdout.is_empty(), "{case}: {}", run.stdout);
    assert!(run.stderr.contains(message), "{case}: {}", run.stderr);
    assert!(!run.stderr.contains(NO_BROWSER), "{case}: {}", run.stderr);
}

/// The harness reads `archive` and executes every modeled vector, and stops
/// only where it needs the browser these tests do not supply.
fn accepted(case: &str, archive: &[u8], inputs: &[Vec<u8>]) {
    let run = harness(archive, inputs);
    assert!(run.stderr.contains(NO_BROWSER), "{case}: {}", run.stderr);
    assert_eq!(run.code, Some(1), "{case}: {}", run.stderr);
    assert!(run.stdout.is_empty(), "{case}: {}", run.stdout);
}

fn changed(archive: &[u8], at: usize, value: u8) -> Vec<u8> {
    let mut archive = archive.to_vec();
    assert_ne!(archive[at], value);
    archive[at] = value;
    archive
}

fn flipped(archive: &[u8], at: usize) -> Vec<u8> {
    changed(archive, at, archive[at] ^ 1)
}

#[test]
fn the_committed_archives_are_the_frames_these_tests_build() {
    let (v5, v6) = (v5(), v6());
    assert!(v5.starts_with(b"UORC\x02\x01\x00\x00"));
    assert!(v6.starts_with(b"UORC\x02\x02\x00\x00"));
    let (objects_v5, objects_v6) = (objects(&v5), objects(&v6));
    assert_eq!(objects_v5.len(), 7);
    assert_eq!(objects_v6.len(), 7);
    assert_eq!(sealed_v5(frame(1, 0, 0, &objects_v5)), v5);
    assert_eq!(sealed_v6(frame(2, 0, 0, &objects_v6)), v6);
    // The uorc CLI, which knows nothing of Prism, reports the same v5 seal.
    let seal = v5[v5.len() - 32..]
        .iter()
        .map(|byte| format!("{byte:02x}"))
        .collect::<String>();
    assert_eq!(seal, V5_UORC_DIGEST);
    // A v6 is a v5 with every label on the other axis: the content objects
    // (capabilities, guest, view, model) keep their bytes.
    assert_eq!(objects_v5[3..7], objects_v6[3..7]);
}

#[test]
fn a_holo_v6_is_read_and_executed_up_to_the_browser() {
    let archive = v6();
    accepted("v6", &archive, &objects(&archive));
}

#[test]
fn a_holo_v5_is_read_and_executed_up_to_the_browser() {
    let archive = v5();
    accepted("v5", &archive, &objects(&archive));
}

#[test]
fn another_magic_format_or_profile_is_refused_by_its_version() {
    for (name, archive) in [("v5", v5()), ("v6", v6())] {
        let inputs = objects(&archive);
        for profile in [0, 3, 4, 0x7f, 0xff] {
            let case = format!("{name} as profile {profile}");
            refused(&case, &changed(&archive, 5, profile), &inputs, NOT_A_HOLO);
            // A seal that matches under either rule does not admit the profile.
            let preimage = frame(profile, 0, 0, &inputs);
            refused(&case, &sealed_v5(preimage.clone()), &inputs, NOT_A_HOLO);
            refused(&case, &sealed_v6(preimage), &inputs, NOT_A_HOLO);
        }
        for format in [0, 1, 3, 0xff] {
            let case = format!("{name} as UORC format {format}");
            refused(&case, &changed(&archive, 4, format), &inputs, NOT_A_HOLO);
        }
        for at in 0..4 {
            let case = format!("{name} with magic byte {at} flipped");
            refused(&case, &flipped(&archive, at), &inputs, NOT_A_HOLO);
        }
        // The frame of a Hologram v4 archive is not a UORC archive.
        let mut v4 = archive.clone();
        v4[..8].copy_from_slice(b"HOLO\x04\x00\x00\x00");
        refused(
            &format!("{name} under a v4 header"),
            &v4,
            &inputs,
            NOT_A_HOLO,
        );
    }
}

#[test]
fn a_truncated_archive_is_refused() {
    for (name, archive, seal) in [("v5", v5(), V5_SEAL), ("v6", v6(), V6_SEAL)] {
        let inputs = objects(&archive);
        // Fewer bytes than a header and a seal.
        for length in [0, 1, 5, 6, 7, 8, 39] {
            let case = format!("{name} cut to {length} bytes");
            refused(&case, &archive[..length], &inputs, NOT_A_HOLO);
        }
        // Enough for a header and a seal, but not this archive's.
        for length in [40, archive.len() / 2, archive.len() - 32, archive.len() - 1] {
            let case = format!("{name} cut to {length} bytes");
            refused(&case, &archive[..length], &inputs, seal);
        }
        let mut longer = archive.clone();
        longer.push(0);
        refused(
            &format!("{name} with a byte appended"),
            &longer,
            &inputs,
            seal,
        );
    }
}

#[test]
fn a_changed_byte_is_refused_by_the_seal_of_its_format() {
    for (name, archive, seal) in [("v5", v5(), V5_SEAL), ("v6", v6(), V6_SEAL)] {
        let inputs = objects(&archive);
        // The scope, the representation, the count, a content byte, the seal.
        for at in [6, 7, 8, archive.len() / 2, archive.len() - 1] {
            let case = format!("{name} with byte {at} flipped");
            refused(&case, &flipped(&archive, at), &inputs, seal);
        }
    }
    // The profile byte chooses the seal, so a relabelled archive fails the
    // seal of the profile it claims.
    let (v5, v6) = (v5(), v6());
    refused(
        "v6 as profile 1",
        &changed(&v6, 5, 1),
        &objects(&v6),
        V5_SEAL,
    );
    refused(
        "v5 as profile 2",
        &changed(&v5, 5, 2),
        &objects(&v5),
        V6_SEAL,
    );
}

#[test]
fn a_frame_resealed_under_the_other_profile_is_refused_by_its_manifest() {
    let (v5, v6) = (v5(), v6());
    let (objects_v5, objects_v6) = (objects(&v5), objects(&v6));
    // A `prism/holo/6` manifest in a profile 1 frame, and the reverse.
    let v6_as_v5 = sealed_v5(frame(1, 0, 0, &objects_v6));
    refused(
        "v6 objects, profile 1",
        &v6_as_v5,
        &objects_v6,
        OTHER_MANIFEST,
    );
    let v5_as_v6 = sealed_v6(frame(2, 0, 0, &objects_v5));
    refused(
        "v5 objects, profile 2",
        &v5_as_v6,
        &objects_v5,
        OTHER_MANIFEST,
    );
    // A v6 whose manifest names its objects by `sha256:` labels, and a v5
    // whose manifest names them by `blake3:` labels.
    for (name, profile, own, other, inputs) in [
        ("v6", 2, "blake3:", "sha256:", &objects_v6),
        ("v5", 1, "sha256:", "blake3:", &objects_v5),
    ] {
        let mut relabelled = inputs.clone();
        let manifest = String::from_utf8(inputs[0].clone()).expect("a manifest is text");
        assert!(manifest.contains(own));
        relabelled[0] = manifest.replace(own, other).into_bytes();
        let preimage = frame(profile, 0, 0, &relabelled);
        let archive = if profile == 1 {
            sealed_v5(preimage)
        } else {
            sealed_v6(preimage)
        };
        let case = format!("{name} manifest with {other} labels");
        refused(&case, &archive, inputs, OTHER_AXIS);
    }
}

#[test]
fn a_resealed_frame_that_is_not_a_raw_application_is_refused() {
    for (name, archive) in [("v5", v5()), ("v6", v6())] {
        let inputs = objects(&archive);
        let profile = archive[5];
        let sealed = |preimage: Vec<u8>| {
            if profile == 1 {
                sealed_v5(preimage)
            } else {
                sealed_v6(preimage)
            }
        };
        for (scope, representation) in [(1, 0), (0, 1)] {
            let case = format!("{name} with scope {scope}, representation {representation}");
            let variant = sealed(frame(profile, scope, representation, &inputs));
            refused(&case, &variant, &inputs, NOT_RAW);
        }
        // A sealed header that declares nothing.
        let header = sealed(archive[..8].to_vec());
        refused(&format!("{name} header alone"), &header, &inputs, NO_COUNT);
        // Six objects, and nine: neither the seven roles nor those and the attestations.
        let fewer = sealed(frame(profile, 0, 0, &inputs[..6]));
        refused(
            &format!("{name} without its model"),
            &fewer,
            &inputs,
            NOT_THE_ROLES,
        );
        let mut more = inputs.clone();
        more.extend([b"{}".to_vec(), b"{}".to_vec()]);
        let more = sealed(frame(profile, 0, 0, &more));
        refused(
            &format!("{name} with two more objects"),
            &more,
            &inputs,
            NOT_THE_ROLES,
        );
    }
}
