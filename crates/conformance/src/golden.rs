//! Reviewed-golden comparison; never an acceptance attestation.
//!
//! A golden record carries two kinds of identity and this reader holds each
//! to its own form. PrismPM's are SHA-256 content identities of 64 lowercase
//! hex digits. LexLean's are the vendored compiler's complete κ-label,
//! `blake3:` and 64 lowercase hex digits (LexLean 0.4.4). The attestation is
//! read with the vendored compiler's own schema and identity recipe, so a
//! record another LexLean wrote is refused by its version, never reread.

use lexlean::artifact::content_id as lex_ids;
use lexlean::artifact::snapshot::snapshot_spec;
use prismpm::holo::canonical::{content_id, decode_value, encode_value};
use serde_json::{json, Value};
use std::collections::BTreeMap;
use std::path::Path;

pub mod platform;

// The vendored compiler's attestation schemas and the versions they state.
const ATTESTATION_SCHEMA_1_1: &str =
    include_str!("../../../vendor/lexlean/schemas/attestation.schema.json");
const ATTESTATION_SCHEMA_1_2: &str =
    include_str!("../../../vendor/lexlean/schemas/attestation-v2.schema.json");
const ATTESTATION_SPEC_1_1: &str = "lexlean/attestation/3";
const ATTESTATION_SPEC_1_2: &str = "lexlean/attestation/4";

/// The explicit comparison recipe; it never authorizes a release.
pub const PROFILE: &str = "prismpm/golden-comparison/1";
/// The complete, sorted set of original reviewed files.
pub type GoldenFiles = Vec<(String, Vec<u8>)>;

fn ensure(valid: bool, message: &str) -> Result<(), String> {
    valid.then_some(()).ok_or_else(|| message.to_owned())
}

fn keys(value: &Value, expected: &[&str]) -> Result<(), String> {
    let actual = value.as_object().ok_or("golden record is not an object")?;
    ensure(
        actual.len() == expected.len() && expected.iter().all(|key| actual.contains_key(*key)),
        "golden record fields are not closed",
    )
}

fn array(value: &Value) -> Result<&[Value], String> {
    value
        .as_array()
        .map(Vec::as_slice)
        .ok_or_else(|| "golden array is absent".to_owned())
}

fn text(value: &Value) -> Result<&str, String> {
    value
        .as_str()
        .ok_or_else(|| "golden string is absent".to_owned())
}

fn digest(value: &Value) -> Result<&str, String> {
    let value = text(value)?;
    ensure(
        value.len() == 64
            && value
                .bytes()
                .all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b)),
        "golden digest must be 64 lowercase hex digits",
    )?;
    Ok(value)
}

/// A LexLean identity: the vendored compiler's complete κ-label.
fn kappa(value: &Value) -> Result<lex_ids::Kappa, String> {
    lex_ids::Kappa::parse(text(value)?).map_err(|_| {
        "golden LexLean identity must be blake3: and 64 lowercase hex digits".to_owned()
    })
}

/// LexLean's attestation identity over the canonical body without the ID.
fn attestation_id(body: &[u8]) -> Result<lex_ids::Kappa, String> {
    std::str::from_utf8(body)
        .map(lex_ids::attestation_id)
        .map_err(|error| error.to_string())
}

/// A file as LexLean describes it: its length and the κ-label of its bytes.
fn lex_descriptor(value: &Value, bytes: &[u8]) -> Result<(), String> {
    keys(value, &["byte_length", "kappa"])?;
    ensure(
        value["byte_length"].as_u64() == Some(bytes.len() as u64)
            && kappa(&value["kappa"])? == lex_ids::Kappa::of(bytes),
        "golden LexLean descriptor differs from its bytes",
    )
}

fn canonical(bytes: &[u8], framed: bool) -> Result<Value, String> {
    let bytes = if framed {
        bytes
            .strip_suffix(b"\n")
            .ok_or("golden LexLean framing is absent")?
    } else {
        bytes
    };
    decode_value(bytes, "golden record").map_err(|error| error.to_string())
}

fn encoded(value: &Value) -> Result<Vec<u8>, String> {
    encode_value(value).map_err(|error| error.to_string())
}

fn safe_path(path: &str) -> Result<(), String> {
    ensure(
        !path.is_empty()
            && !path.contains('\\')
            && !path.chars().any(char::is_control)
            && path.split('/').all(|part| !matches!(part, "" | "." | "..")),
        "golden file path is not confined",
    )
}

fn descriptor(value: &Value, bytes: Option<&[u8]>) -> Result<(), String> {
    keys(value, &["byte_length", "sha256"])?;
    let length = value["byte_length"]
        .as_u64()
        .ok_or("golden byte length is invalid")?;
    let hash = digest(&value["sha256"])?;
    if let Some(bytes) = bytes {
        ensure(
            length == bytes.len() as u64 && hash == content_id(bytes),
            "golden file descriptor differs from its bytes",
        )?;
    }
    Ok(())
}

fn exporter_role(process: &Value) -> Result<bool, String> {
    let args = array(&process["argv"])?;
    let invocation = args.first().and_then(Value::as_str) == Some("exe")
        && args.get(1).and_then(Value::as_str) == Some("prod-export");
    let role = process["tool"] == "prod-export";
    ensure(
        role == invocation,
        "golden exporter role and invocation differ",
    )?;
    Ok(role)
}

fn exporter_record(value: &Value) -> Result<(), String> {
    keys(
        value,
        &[
            "schema",
            "source_archive_sha256",
            "executable",
            "acquisition",
        ],
    )?;
    ensure(
        value["schema"] == "prismpm/exporter-execution/1",
        "golden exporter schema differs",
    )?;
    ensure(
        digest(&value["source_archive_sha256"])?
            == content_id(include_bytes!("../../../vendor/lean4-prod/lean.tar")),
        "golden exporter archive differs from compiled authority",
    )?;
    let executable = &value["executable"];
    keys(executable, &["byte_length", "mode", "sha256"])?;
    digest(&executable["sha256"])?;
    ensure(
        executable["byte_length"]
            .as_u64()
            .is_some_and(|length| (1..=256 * 1024 * 1024).contains(&length))
            && executable["mode"]
                .as_u64()
                .is_some_and(|mode| mode & !0o777 == 0 && mode & 0o111 != 0),
        "golden exporter executable measurement differs",
    )?;
    // These source-review trees have no independently retained SDK lock.
    // Warm provenance cannot be admitted by merely accepting its hashes.
    ensure(
        value["acquisition"] == json!({"schema":"prismpm/exporter-acquisition/1","mode":"cold"}),
        "golden exporter requires cold source acquisition",
    )
}

fn current_exporters(manifest: &Value) -> Result<(), String> {
    let mut count = 0;
    let mut identity = None;
    for process in array(&manifest["processes"])? {
        if exporter_role(process)? {
            exporter_record(&process["exporter"])?;
            if let Some(first) = identity {
                ensure(
                    first == &process["exporter"],
                    "golden exports disagree on measured compiler identity",
                )?;
            } else {
                identity = Some(&process["exporter"]);
            }
            count += 1;
        }
    }
    ensure(
        count == 2,
        "golden current evidence requires both measured exports",
    )
}

fn file<'a>(files: &'a BTreeMap<&str, &[u8]>, path: &str) -> Result<&'a [u8], String> {
    files
        .get(path)
        .copied()
        .ok_or_else(|| format!("golden file is absent: {path}"))
}

fn file_rows(
    value: &Value,
    files: &BTreeMap<&str, &[u8]>,
    prefix: &str,
    kind: bool,
) -> Result<Vec<String>, String> {
    let mut paths = Vec::new();
    for row in array(value)? {
        keys(
            row,
            if kind {
                &["byte_length", "kind", "path", "sha256"]
            } else {
                &["byte_length", "path", "sha256"]
            },
        )?;
        let relative = text(&row["path"])?;
        safe_path(relative)?;
        let path = format!("{prefix}{relative}");
        ensure(
            paths.last().is_none_or(|previous| previous < &path),
            "golden file order is not strict",
        )?;
        descriptor(
            &json!({"byte_length":row["byte_length"],"sha256":row["sha256"]}),
            Some(file(files, &path)?),
        )?;
        if kind {
            ensure(!text(&row["kind"])?.is_empty(), "golden file kind is empty")?;
        }
        paths.push(path);
    }
    Ok(paths)
}

/// Read a confined regular-file tree; do not follow symlinks or ignore special files.
pub fn read(root: &Path) -> Result<GoldenFiles, String> {
    let mut files = Vec::new();
    for entry in walkdir::WalkDir::new(root) {
        let entry = entry.map_err(|error| error.to_string())?;
        if entry.file_type().is_dir() {
            continue;
        }
        ensure(
            entry.file_type().is_file(),
            "golden tree contains a symlink or special file",
        )?;
        let path = entry
            .path()
            .strip_prefix(root)
            .map_err(|error| error.to_string())?
            .to_str()
            .ok_or("golden path is not UTF-8")?
            .to_owned();
        safe_path(&path)?;
        files.push((
            path,
            std::fs::read(entry.path()).map_err(|error| error.to_string())?,
        ));
    }
    files.sort_by(|left, right| left.0.cmp(&right.0));
    Ok(files)
}

fn validate(files: &[(String, Vec<u8>)]) -> Result<(Value, Value, Value), String> {
    ensure(
        files.windows(2).all(|rows| rows[0].0 < rows[1].0),
        "golden tree paths are not strict",
    )?;
    let files = files
        .iter()
        .map(|(path, bytes)| (path.as_str(), bytes.as_slice()))
        .collect::<BTreeMap<_, _>>();
    let golden = canonical(file(&files, "golden-manifest.json")?, false)?;
    keys(
        &golden,
        &[
            "attestation_id",
            "build_id",
            "comparison_profile",
            "compiler_semantics_id",
            "files",
            "generated_lean",
            "review_reason",
            "schema",
            "sources",
        ],
    )?;
    ensure(
        golden["schema"] == "prismpm/golden-manifest/2" && golden["comparison_profile"] == PROFILE,
        "unknown golden comparison profile",
    )?;
    ensure(
        !text(&golden["review_reason"])?.trim().is_empty(),
        "golden review reason is empty",
    )?;
    let declared = file_rows(&golden["files"], &files, "", false)?;
    ensure(
        declared.iter().map(String::as_str).eq(files
            .keys()
            .copied()
            .filter(|path| *path != "golden-manifest.json")),
        "golden tree closure is not exact",
    )?;
    ensure(
        declared.iter().all(|path| {
            path.starts_with("source/")
                || path.starts_with("build/")
                || path.starts_with("verified/")
        }),
        "golden tree has an unknown section",
    )?;
    let sources = array(&golden["files"])?
        .iter()
        .filter(|row| {
            row["path"]
                .as_str()
                .is_some_and(|path| path.starts_with("source/"))
        })
        .cloned()
        .collect::<Vec<_>>();
    ensure(
        golden["sources"] == json!(sources),
        "golden source descriptors differ",
    )?;
    let mut lean_paths = Vec::new();
    for row in array(&golden["generated_lean"])? {
        keys(
            row,
            &[
                "byte_length",
                "path",
                "sha256",
                "source_path",
                "source_sha256",
            ],
        )?;
        let path = text(&row["path"])?;
        let logical = path
            .strip_prefix("build/lexlean/build/modules/PrismPM/")
            .and_then(|path| path.strip_suffix(".lean"))
            .ok_or("golden Lean mapping path is invalid")?;
        let source = format!("source/{logical}.lex.tex");
        ensure(
            row["source_path"] == source
                && digest(&row["source_sha256"])? == content_id(file(&files, &source)?),
            "golden generated Lean source binding differs",
        )?;
        descriptor(
            &json!({"byte_length":row["byte_length"],"sha256":row["sha256"]}),
            Some(file(&files, path)?),
        )?;
        lean_paths.push(path);
    }
    ensure(
        !lean_paths.is_empty()
            && lean_paths.into_iter().eq(files
                .keys()
                .copied()
                .filter(|path| path.starts_with("build/") && path.ends_with(".lean"))),
        "golden generated Lean closure differs",
    )?;

    let build = canonical(file(&files, "build/manifest.json")?, false)?;
    keys(&build, &["files", "inputs", "schema"])?;
    ensure(
        build["schema"] == "prismpm/build-manifest/1"
            && digest(&golden["build_id"])? == content_id(&encoded(&build["inputs"])?),
        "golden build identity differs",
    )?;
    let paths = file_rows(&build["files"], &files, "build/", true)?;
    ensure(
        paths.iter().map(String::as_str).eq(files
            .keys()
            .copied()
            .filter(|path| path.starts_with("build/") && *path != "build/manifest.json")),
        "golden build closure differs",
    )?;
    let model_bytes = file(&files, "build/model.prism.json")?;
    let model = prismpm::holo::model_document::decode_canonical(model_bytes)
        .map_err(|error| error.to_string())?;
    ensure(
        golden["compiler_semantics_id"] == model.provenance.compiler_semantics_id
            && build["inputs"]["model_id"] == content_id(model_bytes),
        "golden model identity differs",
    )?;

    let lex_bytes = file(&files, "verified/lexlean-attestation.json")?;
    let lex = canonical(lex_bytes, true)?;
    let snapshot: Value = serde_json::from_slice(file(&files, "build/lexlean/snapshot.json")?)
        .map_err(|error| format!("golden LexLean snapshot: {error}"))?;
    let language = text(&snapshot["language"])?;
    // Each language has one snapshot schema and one attestation schema, the
    // vendored compiler's own. The versions are named here, so a LexLean that
    // changes either is a reviewed change to this reader, and the records of
    // any other LexLean are refused by version: 0.4.3 wrote snapshot /1 and
    // /2 and attestation /1 and /2, with bare SHA-256 identities.
    let (schema_text, spec) = match language {
        "1.1" => (ATTESTATION_SCHEMA_1_1, ATTESTATION_SPEC_1_1),
        "1.2" => (ATTESTATION_SCHEMA_1_2, ATTESTATION_SPEC_1_2),
        _ => return Err("golden LexLean language is unsupported".to_owned()),
    };
    ensure(
        snapshot["spec"] == snapshot_spec(language) && lex["spec"] == spec,
        "golden LexLean snapshot or attestation schema differs from its language",
    )?;
    let schema: Value = serde_json::from_str(schema_text).map_err(|error| error.to_string())?;
    jsonschema::validator_for(&schema)
        .map_err(|error| error.to_string())?
        .validate(&lex)
        .map_err(|error| format!("golden LexLean shape: {error}"))?;
    let mut body = lex.clone();
    body.as_object_mut()
        .ok_or("golden LexLean body is absent")?
        .remove("attestation_id");
    let body = encoded(&body)?;
    ensure(
        kappa(&lex["attestation_id"])? == attestation_id(&body)?,
        "golden LexLean attestation identity differs",
    )?;
    // One LexLean tuple, in one representation, names the whole record: the
    // attestation's labels are the model's, the snapshot's and the build's.
    let source_id = kappa(&lex["source_id"])?;
    let semantic_id = kappa(&lex["semantic_id"])?;
    let compiler_semantics = kappa(&lex["lexlean"]["compiler_semantics"])?;
    let lex_build_id = kappa(&lex["build_id"])?;
    kappa(&lex["lexlean"]["executable_kappa"])?;
    ensure(
        source_id.as_str() == model.provenance.source_id
            && semantic_id.as_str() == model.provenance.semantic_id
            && compiler_semantics.as_str() == model.provenance.compiler_semantics_id
            && snapshot["source_id"] == source_id.as_str()
            && snapshot["semantic_id"] == semantic_id.as_str()
            && snapshot["compiler_semantics_id"] == compiler_semantics.as_str()
            && build["inputs"]["lexlean_source_id"] == source_id.as_str()
            && build["inputs"]["lexlean_semantic_id"] == semantic_id.as_str()
            && build["inputs"]["lexlean_build_id"] == lex_build_id.as_str(),
        "golden LexLean/model identities differ",
    )?;
    lex_descriptor(
        &lex["build_manifest"],
        file(&files, "build/lexlean/build/manifest.json")?,
    )?;

    let manifest_bytes = file(&files, "verified/manifest.json")?;
    let manifest = canonical(manifest_bytes, false)?;
    keys(
        &manifest,
        &[
            "artifacts",
            "build_id",
            "execution",
            "export_roots",
            "lexlean_attestation_id",
            "package_export_roots",
            "processes",
            "runtime_roots",
            "schema",
        ],
    )?;
    ensure(
        manifest["schema"] == "prismpm/verification-manifest/2"
            && digest(&golden["attestation_id"])? == content_id(manifest_bytes)
            && manifest["build_id"] == golden["build_id"]
            && manifest["lexlean_attestation_id"] == lex["attestation_id"],
        "golden verification identity differs",
    )?;
    keys(
        &manifest["artifacts"],
        &[
            "coverage",
            "executable",
            "execution_corpus",
            "execution_evidence",
            "generated_rust",
            "kernel_ir",
            "lexlean_attestation",
            "model",
            "roots",
            "stdlib_exports",
        ],
    )?;
    for (key, path) in [
        ("coverage", "verified/coverage.json"),
        ("execution_corpus", "verified/execution-corpus.toml"),
        ("execution_evidence", "verified/execution.json"),
        ("lexlean_attestation", "verified/lexlean-attestation.json"),
        ("model", "build/model.prism.json"),
        ("roots", "verified/roots.json"),
        ("stdlib_exports", "verified/stdlib-exports.toml"),
    ] {
        descriptor(&manifest["artifacts"][key], Some(file(&files, path)?))?;
    }
    for key in ["executable", "generated_rust", "kernel_ir"] {
        descriptor(&manifest["artifacts"][key], None)?;
    }
    for process in array(&manifest["processes"])? {
        let mut fields = vec![
            "argv",
            "executable_sha256",
            "exit_code",
            "stderr",
            "stdout",
            "tool",
        ];
        let exporter = exporter_role(process)?;
        // Historical records remain inspectable, not current acceptance. Both
        // current_caller and native_records require complete measurements.
        if let Some(measurement) = process.get("exporter") {
            ensure(exporter, "golden non-export process has exporter metadata")?;
            exporter_record(measurement)?;
            fields.push("exporter");
        }
        keys(process, &fields)?;
        digest(&process["executable_sha256"])?;
        ensure(
            process["exit_code"] == 0 && !text(&process["tool"])?.is_empty(),
            "golden verification process did not pass",
        )?;
        text(&process["stderr"])?;
        text(&process["stdout"])?;
        for arg in array(&process["argv"])? {
            text(arg)?;
        }
    }
    ensure(
        manifest["execution"] == canonical(file(&files, "verified/execution.json")?, false)?
            && manifest["execution"]["status"] == "passed",
        "golden execution evidence differs",
    )?;
    Ok((golden, lex, manifest))
}

/// Compare a complete reviewed tree without modifying its raw evidence.
pub fn comparison(files: &[(String, Vec<u8>)]) -> Result<Vec<u8>, String> {
    let (mut golden, mut lex, mut manifest) = validate(files)?;
    lex.as_object_mut()
        .ok_or("golden LexLean body is absent")?
        .remove("attestation_id");
    lex["lexlean"]
        .as_object_mut()
        .ok_or("golden caller is absent")?
        .remove("executable_kappa");
    manifest
        .as_object_mut()
        .ok_or("golden verification body is absent")?
        .remove("lexlean_attestation_id");
    manifest["artifacts"]["lexlean_attestation"]
        .as_object_mut()
        .ok_or("golden LexLean descriptor is absent")?
        .remove("sha256");
    let mut rows = golden["files"].clone();
    for row in rows.as_array_mut().ok_or("golden file rows are absent")? {
        let projection = match text(&row["path"])? {
            "verified/lexlean-attestation.json" => Some(&lex),
            "verified/manifest.json" => Some(&manifest),
            _ => None,
        };
        if let Some(projection) = projection {
            let row = row.as_object_mut().ok_or("golden row is absent")?;
            row.remove("sha256");
            row.insert(
                "comparison_sha256".to_owned(),
                json!(content_id(&encoded(projection)?)),
            );
        }
    }
    let metadata = golden.as_object_mut().ok_or("golden metadata is absent")?;
    metadata.remove("attestation_id");
    metadata.remove("files");
    encoded(&json!({"schema":PROFILE,"scope":"regression-only","metadata":golden,"files":rows}))
}

/// Reject any difference beyond the declared caller-identity equivalence.
pub fn compare(expected: &[(String, Vec<u8>)], actual: &[(String, Vec<u8>)]) -> Result<(), String> {
    ensure(
        comparison(expected)? == comparison(actual)?,
        "golden artifact tree drifted outside caller identity",
    )
}

/// Check freshly produced evidence against the actual executing verifier bytes.
pub fn current_caller(files: &[(String, Vec<u8>)], executable: &[u8]) -> Result<(), String> {
    let (_, lex, manifest) = validate(files)?;
    current_exporters(&manifest)?;
    ensure(
        kappa(&lex["lexlean"]["executable_kappa"])? == lex_ids::Kappa::of(executable),
        "golden current verifier executable identity differs",
    )
}

const NATIVE_RECORDS: [&str; 3] = [
    "golden-manifest.json",
    "verified/lexlean-attestation.json",
    "verified/manifest.json",
];

/// Extract complete, unmodified native records after validating shared semantics.
/// This does not normalize evidence or accept a newly generated baseline.
pub fn native_records(
    base: &GoldenFiles,
    actual: &GoldenFiles,
    platform: platform::Platform,
) -> Result<GoldenFiles, String> {
    let (base_golden, base_lex, base_manifest) = validate(base)?;
    let (golden, lex, manifest) = validate(actual)?;
    current_exporters(&base_manifest)?;
    current_exporters(&manifest)?;
    ensure(
        lex["host"] == json!({"arch":platform.architecture(),"os":"linux"}),
        "golden raw host differs from selected process platform",
    )?;
    let shared = |files: &GoldenFiles| {
        files
            .iter()
            .filter(|(path, _)| !NATIVE_RECORDS.contains(&path.as_str()))
            .cloned()
            .collect::<GoldenFiles>()
    };
    ensure(
        shared(base) == shared(actual),
        "native golden changes platform-independent file bytes",
    )?;
    for key in [
        "build_id",
        "comparison_profile",
        "compiler_semantics_id",
        "generated_lean",
        "schema",
        "sources",
    ] {
        ensure(
            base_golden[key] == golden[key],
            "native golden changes shared model identity",
        )?;
    }
    for key in [
        "build_id",
        "build_manifest",
        "compiler_input",
        "declarations",
        "lake_workspace",
        "origins",
        "preservation",
        "semantic_id",
        "source_id",
        "spec",
        "status",
    ] {
        ensure(
            base_lex[key] == lex[key],
            "native golden changes source or declaration audit",
        )?;
    }
    for key in ["compiler_semantics", "version"] {
        ensure(
            base_lex["lexlean"][key] == lex["lexlean"][key],
            "native golden changes compiler identity",
        )?;
    }
    for key in [
        "build_id",
        "execution",
        "export_roots",
        "package_export_roots",
        "runtime_roots",
        "schema",
    ] {
        ensure(
            base_manifest[key] == manifest[key],
            "native golden changes execution or roots",
        )?;
    }
    for (key, descriptor) in base_manifest["artifacts"]
        .as_object()
        .ok_or("golden artifacts absent")?
    {
        if !matches!(key.as_str(), "executable" | "lexlean_attestation") {
            ensure(
                descriptor == &manifest["artifacts"][key],
                "native golden changes portable artifact descriptor",
            )?;
        }
    }
    // Recorded tool bytes/output may be platform-specific. Their invocation,
    // order and successful outcome remain exactly the same; a future run still
    // compares EVERY raw byte against its reviewed platform's records.
    for (base, actual) in [(&base_lex, &lex), (&base_manifest, &manifest)] {
        let before = array(&base["processes"])?;
        let after = array(&actual["processes"])?;
        ensure(
            before.len() == after.len(),
            "native golden changes process closure",
        )?;
        for (before, after) in before.iter().zip(after) {
            for key in ["argv", "exit_code", "module", "tool"] {
                ensure(
                    before[key] == after[key],
                    "native golden changes process invocation",
                )?;
            }
            if let Some(exporter) = before.get("exporter") {
                let actual = &after["exporter"];
                for key in ["schema", "source_archive_sha256", "acquisition"] {
                    ensure(
                        exporter[key] == actual[key],
                        "native golden changes exporter provenance",
                    )?;
                }
                ensure(
                    exporter["executable"]["mode"] == actual["executable"]["mode"],
                    "native golden changes exporter executable mode",
                )?;
            }
        }
    }
    Ok(actual
        .iter()
        .filter(|(path, _)| NATIVE_RECORDS.contains(&path.as_str()))
        .cloned()
        .collect())
}

/// Compose only the three closed native-record replacements with shared bytes.
pub fn compose_native_records(
    base: &GoldenFiles,
    records: &GoldenFiles,
    platform: platform::Platform,
) -> Result<GoldenFiles, String> {
    ensure(
        records
            .iter()
            .map(|(path, _)| path.as_str())
            .eq(NATIVE_RECORDS),
        "native golden record set is not exact",
    )?;
    let mut result = base
        .iter()
        .filter(|(path, _)| !NATIVE_RECORDS.contains(&path.as_str()))
        .cloned()
        .collect::<GoldenFiles>();
    result.extend(records.iter().cloned());
    result.sort_by(|left, right| left.0.cmp(&right.0));
    ensure(
        native_records(base, &result, platform)? == *records,
        "native golden records changed during composition",
    )?;
    Ok(result)
}

/// Read the selected reviewed records; never fall back to another platform.
pub fn read_platform(root: &Path, platform: platform::Platform) -> Result<GoldenFiles, String> {
    let base = read(&root.join(platform::Platform::DevelopmentAmd64.directory()))?;
    if platform == platform::Platform::DevelopmentAmd64 {
        native_records(&base, &base, platform)?;
        return Ok(base);
    }
    let records = read(&root.join(platform.directory()))?;
    compose_native_records(&base, &records, platform)
}

#[cfg(test)]
mod tests {
    use super::*;
    use prismpm::holo::canonical::content_id;
    use serde_json::Value;

    const GOLDEN: &str = "golden-manifest.json";
    const BUILD: &str = "build/manifest.json";
    const MODEL: &str = "build/model.prism.json";
    const SNAPSHOT: &str = "build/lexlean/snapshot.json";
    const LEX_BUILD: &str = "build/lexlean/build/manifest.json";
    const LEX: &str = "verified/lexlean-attestation.json";
    const MANIFEST: &str = "verified/manifest.json";

    /// The notation a retained record's LexLean identities are written in.
    #[derive(Clone, Copy, Debug, PartialEq)]
    enum Form {
        /// LexLean 0.4.3: bare SHA-256, `*_sha256` fields, attestation /1, /2.
        Sha256,
        /// LexLean 0.4.4: κ-labels, `*_kappa` fields, attestation /3, /4.
        Kappa,
    }

    impl Form {
        /// Read from the caller field the attestation carries, not from the
        /// version it states, which these tests change on purpose.
        fn of(files: &[(String, Vec<u8>)]) -> Self {
            if value(files, LEX)["lexlean"]
                .get("executable_kappa")
                .is_some()
            {
                Self::Kappa
            } else {
                Self::Sha256
            }
        }

        fn field(self) -> &'static str {
            match self {
                Self::Sha256 => "sha256",
                Self::Kappa => "kappa",
            }
        }

        fn specs(self, language: &str) -> (&'static str, &'static str) {
            match (self, language == "1.2") {
                (Self::Sha256, false) => ("lexlean/semantic-snapshot/1", "lexlean/attestation/1"),
                (Self::Sha256, true) => ("lexlean/semantic-snapshot/2", "lexlean/attestation/2"),
                (Self::Kappa, false) => ("lexlean/semantic-snapshot/3", "lexlean/attestation/3"),
                (Self::Kappa, true) => ("lexlean/semantic-snapshot/4", "lexlean/attestation/4"),
            }
        }

        /// The same 64 digits with or without the κ axis.
        fn id(self, value: &Value) -> Value {
            let text = value.as_str().expect("a LexLean identity is a string");
            let digits = text.strip_prefix("blake3:").unwrap_or(text);
            match self {
                Self::Sha256 => json!(digits),
                Self::Kappa => json!(format!("blake3:{digits}")),
            }
        }

        fn of_bytes(self, bytes: &[u8]) -> String {
            match self {
                Self::Sha256 => content_id(bytes),
                Self::Kappa => lex_ids::Kappa::of(bytes).label(),
            }
        }

        fn attestation_id(self, body: &[u8]) -> String {
            match self {
                // LexLean 0.4.3's recipe (§22.9 at 2cc88a14407a), kept only so
                // a record of that compiler can be stated and seen refused.
                Self::Sha256 => {
                    use sha2::{Digest, Sha256};
                    let mut hash = Sha256::new();
                    hash.update(b"lexlean-attestation-v1\0");
                    hash.update(16_u32.to_be_bytes());
                    hash.update(b"attestation-body");
                    hash.update((body.len() as u64).to_be_bytes());
                    hash.update(body);
                    format!("{:x}", hash.finalize())
                }
                Self::Kappa => attestation_id(body).unwrap().label(),
            }
        }
    }

    /// A well-formed κ-label of one repeated digit.
    fn label(digit: char) -> String {
        format!("blake3:{}", digit.to_string().repeat(64))
    }

    /// The committed development record, exactly as retained.
    fn committed() -> GoldenFiles {
        let root = repo_model::repo_root().join("tests/golden/stdlib");
        let mut files = walkdir::WalkDir::new(&root)
            .into_iter()
            .map(Result::unwrap)
            .filter(|entry| entry.file_type().is_file())
            .map(|entry| {
                (
                    entry
                        .path()
                        .strip_prefix(&root)
                        .unwrap()
                        .to_str()
                        .unwrap()
                        .replace('\\', "/"),
                    std::fs::read(entry.path()).unwrap(),
                )
            })
            .collect::<Vec<_>>();
        files.sort_by(|left, right| left.0.cmp(&right.0));
        files
    }

    /// The record these tests mutate: the committed one in the vendored
    /// compiler's form. Until the hosted reconciliation regenerates
    /// `tests/golden/**` the committed record is LexLean 0.4.3's, which the
    /// reader refuses, so it is restated (see `express`). Once the committed
    /// record is LexLean 0.4.4's this is that record, byte for byte.
    fn fixture() -> GoldenFiles {
        static CURRENT: std::sync::OnceLock<GoldenFiles> = std::sync::OnceLock::new();
        CURRENT
            .get_or_init(|| express(&committed(), Form::Kappa))
            .clone()
    }

    fn value(files: &[(String, Vec<u8>)], path: &str) -> Value {
        serde_json::from_slice(&files.iter().find(|(name, _)| name == path).unwrap().1).unwrap()
    }

    fn raw<'a>(files: &'a [(String, Vec<u8>)], path: &str) -> &'a [u8] {
        &files.iter().find(|(name, _)| name == path).unwrap().1
    }

    fn replace(files: &mut [(String, Vec<u8>)], path: &str, value: &Value, framed: bool) {
        let mut bytes = encode_value(value).unwrap();
        if framed {
            bytes.push(b'\n');
        }
        files.iter_mut().find(|(name, _)| name == path).unwrap().1 = bytes;
    }

    /// Write a changed record in its file's own framing and leave an unchanged
    /// one's retained bytes alone.
    fn put(files: &mut [(String, Vec<u8>)], path: &str, record: &Value) {
        if value(files, path) == *record {
            return;
        }
        if path == SNAPSHOT {
            // The reader parses the snapshot as JSON; its bytes are bound by
            // the build manifest's row, which `rebind` restates.
            files.iter_mut().find(|(name, _)| name == path).unwrap().1 =
                serde_json::to_vec(record).unwrap();
        } else {
            replace(files, path, record, path == LEX);
        }
    }

    /// Move `<stem><from>` to `<stem><to>` and restate its identity.
    fn rename(row: &mut Value, stem: &str, from: Form, to: Form) {
        let row = row.as_object_mut().expect("a LexLean row is an object");
        let old = row
            .remove(&format!("{stem}{}", from.field()))
            .expect("the row carries its form's digest field");
        row.insert(format!("{stem}{}", to.field()), to.id(&old));
    }

    /// State a record's LexLean identities in `form` and rebind it: every
    /// identity keeps its 64 digits and gains or loses the `blake3:` axis,
    /// digest fields take the form's names, the schemas take its versions,
    /// and the identities the reader recomputes are recomputed. Stating a
    /// record in the form it already has changes no byte. The result lets
    /// either compiler's notation be put to the reader whichever one is
    /// committed; it is a test input, never evidence a compiler produced.
    fn express(files: &[(String, Vec<u8>)], form: Form) -> GoldenFiles {
        let mut files = files.to_vec();
        let from = Form::of(&files);

        let mut snapshot = value(&files, SNAPSHOT);
        let language = snapshot["language"].as_str().unwrap().to_owned();
        let (snapshot_version, attestation_version) = form.specs(&language);
        snapshot["spec"] = json!(snapshot_version);
        for key in ["source_id", "semantic_id", "compiler_semantics_id"] {
            snapshot[key] = form.id(&snapshot[key]);
        }
        put(&mut files, SNAPSHOT, &snapshot);

        let mut model = value(&files, MODEL);
        let provenance = &mut model["provenance"];
        for key in [
            "source_id",
            "semantic_id",
            "compiler_semantics_id",
            "snapshot_id",
        ] {
            provenance[key] = form.id(&provenance[key]);
        }
        if let Some(packages) = provenance
            .get_mut("facet_packages")
            .and_then(Value::as_array_mut)
        {
            for package in packages {
                package["content_id"] = form.id(&package["content_id"]);
            }
        }
        put(&mut files, MODEL, &model);

        let mut build = value(&files, BUILD);
        for key in [
            "lexlean_build_id",
            "lexlean_semantic_id",
            "lexlean_source_id",
        ] {
            build["inputs"][key] = form.id(&build["inputs"][key]);
        }
        put(&mut files, BUILD, &build);

        let mut lex = value(&files, LEX);
        lex["spec"] = json!(attestation_version);
        for pointer in [
            "/build_id",
            "/source_id",
            "/semantic_id",
            "/lexlean/compiler_semantics",
        ] {
            let id = lex.pointer_mut(pointer).unwrap();
            *id = form.id(id);
        }
        rename(&mut lex["lexlean"], "executable_", from, form);
        for tool in ["lake", "lean", "leanchecker"] {
            rename(&mut lex["toolchain"][tool], "executable_", from, form);
        }
        for process in lex["processes"].as_array_mut().unwrap() {
            for stem in ["executable_", "stderr_", "stdout_"] {
                rename(process, stem, from, form);
            }
        }
        for rows in ["oleans", "lake_workspace"] {
            for row in lex[rows].as_array_mut().unwrap() {
                rename(row, "", from, form);
            }
        }
        for descriptor in ["build_manifest", "compiler_input", "preservation"] {
            if let Some(row) = lex.get_mut(descriptor) {
                rename(row, "", from, form);
            }
        }
        lex["build_manifest"][form.field()] = json!(form.of_bytes(raw(&files, LEX_BUILD)));
        put(&mut files, LEX, &lex);

        rebind(&mut files);
        files
    }

    /// Restate every identity that binds one file of the record to another,
    /// as a writer that had produced the changed files would have: the build
    /// rows and build identity, the attestation identity in the record's own
    /// form, the verification descriptors and the golden manifest's rows.
    fn rebind(files: &mut [(String, Vec<u8>)]) {
        let mut build = value(files, BUILD);
        for row in build["files"].as_array_mut().unwrap() {
            let bytes = raw(files, &format!("build/{}", row["path"].as_str().unwrap()));
            row["byte_length"] = json!(bytes.len());
            row["sha256"] = json!(content_id(bytes));
        }
        build["inputs"]["model_id"] = json!(content_id(raw(files, MODEL)));
        put(files, BUILD, &build);
        let build_id = json!(content_id(&encode_value(&build["inputs"]).unwrap()));

        let form = Form::of(files);
        let mut lex = value(files, LEX);
        lex.as_object_mut().unwrap().remove("attestation_id");
        lex["attestation_id"] = json!(form.attestation_id(&encode_value(&lex).unwrap()));
        put(files, LEX, &lex);
        let lex_bytes = raw(files, LEX);

        let mut manifest = value(files, MANIFEST);
        manifest["build_id"] = build_id.clone();
        manifest["lexlean_attestation_id"] = lex["attestation_id"].clone();
        manifest["artifacts"]["lexlean_attestation"] =
            json!({"byte_length":lex_bytes.len(),"sha256":content_id(lex_bytes)});
        let model_bytes = raw(files, MODEL);
        manifest["artifacts"]["model"] =
            json!({"byte_length":model_bytes.len(),"sha256":content_id(model_bytes)});
        put(files, MANIFEST, &manifest);

        let mut golden = value(files, GOLDEN);
        golden["build_id"] = build_id;
        golden["compiler_semantics_id"] =
            value(files, MODEL)["provenance"]["compiler_semantics_id"].clone();
        golden["attestation_id"] = json!(content_id(raw(files, MANIFEST)));
        for row in golden["files"].as_array_mut().unwrap() {
            let bytes = raw(files, row["path"].as_str().unwrap());
            row["byte_length"] = json!(bytes.len());
            row["sha256"] = json!(content_id(bytes));
        }
        golden["sources"] = json!(golden["files"]
            .as_array()
            .unwrap()
            .iter()
            .filter(|row| row["path"].as_str().unwrap().starts_with("source/"))
            .cloned()
            .collect::<Vec<_>>());
        for row in golden["generated_lean"].as_array_mut().unwrap() {
            row["source_sha256"] =
                json!(content_id(raw(files, row["source_path"].as_str().unwrap())));
        }
        put(files, GOLDEN, &golden);
    }

    /// Change one record of the fixture, rebind the rest and return the
    /// reader's refusal. The golden manifest binds nothing to itself, so its
    /// change is made after the rebinding that would otherwise restate it.
    fn refusal(path: &str, change: impl FnOnce(&mut Value)) -> String {
        let mut files = fixture();
        if path == GOLDEN {
            rebind(&mut files);
        }
        let mut record = value(&files, path);
        change(&mut record);
        put(&mut files, path, &record);
        if path != GOLDEN {
            rebind(&mut files);
        }
        validate(&files)
            .map(|_| ())
            .expect_err("the changed record must be refused")
    }

    /// Replace the value at `pointer` of one record and return the refusal.
    fn refused(path: &str, pointer: &str, replacement: Value) -> String {
        refusal(path, |record| {
            *record
                .pointer_mut(pointer)
                .unwrap_or_else(|| panic!("{path} has no {pointer}")) = replacement;
        })
    }

    #[test]
    fn current_goldens_require_closed_actual_exporter_measurements() {
        let original = fixture();
        let manifest = value(&original, "verified/manifest.json");
        current_exporters(&manifest).unwrap();
        for mutation in [
            "missing",
            "null",
            "unknown",
            "schema",
            "archive",
            "acquisition",
            "size",
            "zero",
            "mode",
            "hash",
            "role",
            "argv",
            "disagreement",
        ] {
            let mut changed = manifest.clone();
            let rows = changed["processes"].as_array_mut().unwrap();
            let index = rows
                .iter()
                .position(|row| row["tool"] == "prod-export")
                .unwrap();
            let row = &mut rows[index];
            match mutation {
                "missing" => {
                    row.as_object_mut().unwrap().remove("exporter");
                }
                "null" => row["exporter"] = Value::Null,
                "unknown" => row["exporter"]["extra"] = json!(true),
                "schema" => row["exporter"]["schema"] = json!("other"),
                "archive" => row["exporter"]["source_archive_sha256"] = json!("0".repeat(64)),
                "acquisition" => row["exporter"]["acquisition"]["mode"] = json!("sdk-seed"),
                "size" => row["exporter"]["executable"]["byte_length"] = json!(268435457_u64),
                "zero" => row["exporter"]["executable"]["byte_length"] = json!(0),
                "mode" => row["exporter"]["executable"]["mode"] = json!(0o4755),
                "hash" => row["exporter"]["executable"]["sha256"] = json!("invalid"),
                "role" => row["tool"] = json!("not-an-export"),
                "argv" => row["argv"] = json!(["--version"]),
                "disagreement" => row["exporter"]["executable"]["sha256"] = json!("0".repeat(64)),
                _ => unreachable!(),
            }
            assert!(current_exporters(&changed).is_err(), "{mutation}");
        }
        for extra in [false, true] {
            let mut changed = manifest.clone();
            let rows = changed["processes"].as_array_mut().unwrap();
            let index = rows
                .iter()
                .position(|row| row["tool"] == "prod-export")
                .unwrap();
            if extra {
                rows.push(rows[index].clone());
            } else {
                rows.remove(index);
            }
            assert!(
                current_exporters(&changed).is_err(),
                "both and only both exports required"
            );
        }
        let mut historical = original.clone();
        let mut legacy = manifest.clone();
        for row in legacy["processes"].as_array_mut().unwrap() {
            row.as_object_mut().unwrap().remove("exporter");
        }
        replace(&mut historical, "verified/manifest.json", &legacy, false);
        rebind(&mut historical);
        comparison(&historical).unwrap(); // Inspection is not current admission.
        assert!(current_caller(&historical, b"caller").is_err());
        assert!(native_records(&historical, &original, platform::Platform::SdkAmd64).is_err());
        assert!(native_records(&original, &historical, platform::Platform::SdkAmd64).is_err());

        let mut changed = original.clone();
        let mut native = manifest;
        for row in native["processes"]
            .as_array_mut()
            .unwrap()
            .iter_mut()
            .filter(|row| row["tool"] == "prod-export")
        {
            row["exporter"]["executable"]["sha256"] = json!("a".repeat(64));
            row["exporter"]["executable"]["byte_length"] = json!(1234);
        }
        replace(&mut changed, "verified/manifest.json", &native, false);
        rebind(&mut changed);
        assert!(
            compare(&original, &changed).is_err(),
            "raw measured compiler changes require review"
        );
        native_records(&original, &changed, platform::Platform::SdkAmd64).unwrap();
        for row in native["processes"]
            .as_array_mut()
            .unwrap()
            .iter_mut()
            .filter(|row| row["tool"] == "prod-export")
        {
            row["exporter"]["executable"]["mode"] = json!(0o700);
        }
        replace(&mut changed, "verified/manifest.json", &native, false);
        rebind(&mut changed);
        assert!(native_records(&original, &changed, platform::Platform::SdkAmd64).is_err());
    }

    #[test]
    fn native_records_preserve_exact_bytes_and_reject_semantic_or_closure_changes() {
        let original = fixture();
        let selected = platform::Platform::SdkAmd64;
        let records = native_records(&original, &original, selected).unwrap();
        assert_eq!(records.len(), 3);
        assert_eq!(
            compose_native_records(&original, &records, selected).unwrap(),
            original
        );
        for index in 0..records.len() {
            let mut missing = records.clone();
            missing.remove(index);
            assert!(compose_native_records(&original, &missing, selected).is_err());
        }
        let mut duplicate = records.clone();
        duplicate.push(records[0].clone());
        assert!(compose_native_records(&original, &duplicate, selected).is_err());
        assert!(native_records(&original, &original, platform::Platform::SdkArm64).is_err());
        let mut changed = original.clone();
        let mut lex = value(&changed, "verified/lexlean-attestation.json");
        lex["declarations"][0]["policy"]["axioms"] = json!(["sorryAx"]);
        replace(
            &mut changed,
            "verified/lexlean-attestation.json",
            &lex,
            true,
        );
        rebind(&mut changed);
        validate(&changed).unwrap();
        assert!(native_records(&original, &changed, selected)
            .unwrap_err()
            .contains("declaration audit"));
        for pointer in [
            "/artifacts/kernel_ir/sha256",
            "/artifacts/generated_rust/sha256",
        ] {
            let mut changed = original.clone();
            let mut manifest = value(&changed, "verified/manifest.json");
            *manifest.pointer_mut(pointer).unwrap() = json!("a".repeat(64));
            replace(&mut changed, "verified/manifest.json", &manifest, false);
            rebind(&mut changed);
            validate(&changed).unwrap();
            assert!(native_records(&original, &changed, selected)
                .unwrap_err()
                .contains("portable artifact"));
        }
        let mut changed = original.clone();
        changed
            .iter_mut()
            .find(|(path, _)| path.starts_with("source/"))
            .unwrap()
            .1
            .push(b' ');
        rebind(&mut changed);
        validate(&changed).unwrap();
        assert!(native_records(&original, &changed, selected)
            .unwrap_err()
            .contains("platform-independent"));
    }

    #[test]
    fn native_record_review_does_not_relax_later_raw_evidence_comparison() {
        let original = fixture();
        let selected = platform::Platform::SdkAmd64;
        let mut changed = original.clone();
        let mut manifest = value(&changed, "verified/manifest.json");
        manifest["processes"][0]["executable_sha256"] = json!("a".repeat(64));
        replace(&mut changed, "verified/manifest.json", &manifest, false);
        rebind(&mut changed);
        let records = native_records(&original, &changed, selected).unwrap();
        assert_eq!(
            compose_native_records(&original, &records, selected).unwrap(),
            changed
        );
        assert!(
            compare(&original, &changed).is_err(),
            "platform composition cannot normalize raw tool bytes"
        );
        assert!(compare(&changed, &original).is_err());
        assert_eq!(fixture(), original);
    }

    #[test]
    fn committed_native_profiles_preserve_the_shared_portable_outputs() {
        // Inspect retained source-review records only. Reading another native
        // profile does not execute that architecture or establish SDK acceptance.
        let root = repo_model::repo_root();
        let base = committed();
        for platform in [platform::Platform::SdkAmd64, platform::Platform::SdkArm64] {
            let records = read(&root.join(platform.directory())).unwrap();
            let composed = read_platform(&root, platform).unwrap();
            assert_eq!(composed.len(), base.len());
            assert_eq!(native_records(&base, &composed, platform).unwrap(), records);
        }
    }

    #[test]
    fn missing_native_records_never_fall_back_to_development_records() {
        let work = tempfile::tempdir().unwrap();
        let base = fixture();
        for (path, bytes) in &base {
            let path = work
                .path()
                .join(platform::Platform::DevelopmentAmd64.directory())
                .join(path);
            std::fs::create_dir_all(path.parent().unwrap()).unwrap();
            std::fs::write(path, bytes).unwrap();
        }
        assert_eq!(
            read_platform(work.path(), platform::Platform::DevelopmentAmd64).unwrap(),
            base
        );
        for platform in [platform::Platform::SdkAmd64, platform::Platform::SdkArm64] {
            assert!(
                read_platform(work.path(), platform).is_err(),
                "missing {platform:?} records accepted"
            );
        }
    }

    #[test]
    fn golden_comparison_accepts_only_coherent_caller_identity_variation() {
        let original = fixture();
        let mut changed = original.clone();
        let mut lex = value(&changed, "verified/lexlean-attestation.json");
        lex["lexlean"]["executable_kappa"] =
            json!(lex_ids::Kappa::of(b"fixture caller executable").label());
        replace(
            &mut changed,
            "verified/lexlean-attestation.json",
            &lex,
            true,
        );
        rebind(&mut changed);
        assert_ne!(
            original, changed,
            "raw evidence must remain distinguishable"
        );
        assert!(
            comparison(&original).unwrap() == comparison(&changed).unwrap(),
            "authentic caller identity is not a semantic golden difference"
        );
        assert!(current_caller(&original, b"not the verifier binary").is_err());
        current_caller(&changed, b"fixture caller executable").unwrap();
        assert_eq!(
            original,
            fixture(),
            "comparison never edits reviewed raw evidence"
        );
    }

    #[test]
    fn golden_comparison_rejects_coherently_rehashed_semantic_mutations() {
        let original = fixture();
        let baseline = comparison(&original).unwrap();
        for (pointer, replacement) in [
            ("/lexlean/compiler_semantics", json!(label('a'))),
            ("/source_id", json!(label('a'))),
            ("/declarations/0/observed", json!(["sorryAx"])),
            ("/declarations/0/policy/axioms", json!(["sorryAx"])),
            ("/processes/0/executable_kappa", json!(label('a'))),
            ("/processes/0/exit_code", json!(1)),
            ("/processes/0/stdout", json!("substituted process output")),
            ("/host/arch", json!("different-architecture")),
        ] {
            let mut changed = original.clone();
            let mut lex = value(&changed, "verified/lexlean-attestation.json");
            *lex.pointer_mut(pointer).unwrap() = replacement;
            replace(
                &mut changed,
                "verified/lexlean-attestation.json",
                &lex,
                true,
            );
            rebind(&mut changed);
            assert!(
                !comparison(&changed).is_ok_and(|value| value == baseline),
                "accepted coherent semantic mutation {pointer}"
            );
        }
        let mut changed = original.clone();
        changed
            .iter_mut()
            .find(|(path, _)| path.starts_with("source/"))
            .unwrap()
            .1
            .push(b' ');
        rebind(&mut changed);
        assert!(
            compare(&original, &changed)
                .unwrap_err()
                .contains("outside caller identity"),
            "coherently rebound source bytes still require golden review"
        );
        for (pointer, replacement) in [
            ("/processes/0/executable_sha256", json!("a".repeat(64))),
            ("/processes/0/exit_code", json!(1)),
            ("/runtime_roots", json!([])),
            ("/artifacts/executable/sha256", json!("a".repeat(64))),
            ("/artifacts/generated_rust/sha256", json!("a".repeat(64))),
            ("/artifacts/kernel_ir/sha256", json!("a".repeat(64))),
            ("/execution/status", json!("failed")),
        ] {
            let mut changed = original.clone();
            let mut manifest = value(&changed, "verified/manifest.json");
            *manifest.pointer_mut(pointer).unwrap() = replacement;
            replace(&mut changed, "verified/manifest.json", &manifest, false);
            rebind(&mut changed);
            assert!(
                !comparison(&changed).is_ok_and(|value| value == baseline),
                "accepted coherent verification mutation {pointer}"
            );
        }
    }

    #[test]
    fn golden_comparison_rejects_malformed_closures_before_projection() {
        let original = fixture();
        for path in [
            "golden-manifest.json",
            "verified/manifest.json",
            "verified/lexlean-attestation.json",
        ] {
            let mut changed = original.clone();
            let mut record = value(&changed, path);
            record["unreviewed"] = json!(true);
            replace(
                &mut changed,
                path,
                &record,
                path.ends_with("lexlean-attestation.json"),
            );
            rebind(&mut changed);
            assert!(
                comparison(&changed).is_err(),
                "accepted extra field in {path}"
            );
        }
        for mutation in 0..7 {
            let mut changed = original.clone();
            match mutation {
                0 => {
                    changed.pop();
                }
                1 => {
                    changed.push(("unreviewed.json".into(), b"{}".to_vec()));
                    changed.sort_by(|a, b| a.0.cmp(&b.0));
                }
                2 => {
                    let mut row = changed[0].clone();
                    row.0 = "../escape".into();
                    changed.insert(0, row);
                }
                3 => {
                    changed.insert(0, changed[0].clone());
                }
                4 => {
                    changed
                        .iter_mut()
                        .find(|(path, _)| path == "verified/lexlean-attestation.json")
                        .unwrap()
                        .1
                        .push(b' ');
                }
                5 => {
                    changed
                        .iter_mut()
                        .find(|(path, _)| path.starts_with("source/"))
                        .unwrap()
                        .1
                        .push(b' ');
                }
                _ => {
                    let mut lex = value(&changed, "verified/lexlean-attestation.json");
                    lex["lexlean"]["executable_kappa"] = json!("not-a-label");
                    replace(
                        &mut changed,
                        "verified/lexlean-attestation.json",
                        &lex,
                        true,
                    );
                    rebind(&mut changed);
                }
            }
            assert!(
                comparison(&changed).is_err(),
                "accepted malformed closure {mutation}"
            );
        }
        // Rehashing outer file rows cannot hide an invalid inner attestation ID.
        let mut changed = original.clone();
        let mut lex = value(&changed, "verified/lexlean-attestation.json");
        lex["attestation_id"] = json!(label('a'));
        replace(
            &mut changed,
            "verified/lexlean-attestation.json",
            &lex,
            true,
        );
        let mut golden = value(&changed, "golden-manifest.json");
        for row in golden["files"].as_array_mut().unwrap() {
            if row["path"] == "verified/lexlean-attestation.json" {
                let bytes = &changed
                    .iter()
                    .find(|(path, _)| path == "verified/lexlean-attestation.json")
                    .unwrap()
                    .1;
                row["sha256"] = json!(content_id(bytes));
            }
        }
        replace(&mut changed, "golden-manifest.json", &golden, false);
        assert!(comparison(&changed)
            .unwrap_err()
            .contains("LexLean attestation identity differs"));
    }

    #[test]
    fn the_reader_names_the_vendored_compilers_schema_versions() {
        // A LexLean that restates either schema changes these constants in
        // review; nothing here follows the vendored tree silently.
        for (schema, spec) in [
            (ATTESTATION_SCHEMA_1_1, ATTESTATION_SPEC_1_1),
            (ATTESTATION_SCHEMA_1_2, ATTESTATION_SPEC_1_2),
        ] {
            let schema: Value = serde_json::from_str(schema).unwrap();
            assert_eq!(schema["properties"]["spec"]["const"], spec);
            assert_eq!(schema["additionalProperties"], false);
            let caller = &schema["properties"]["lexlean"];
            assert_eq!(caller["additionalProperties"], false);
            assert_eq!(
                caller["required"],
                json!(["compiler_semantics", "executable_kappa", "version"])
            );
            for id in ["attestation_id", "build_id", "semantic_id", "source_id"] {
                assert_eq!(
                    schema["properties"][id]["pattern"], "^blake3:[0-9a-f]{64}$",
                    "{id}"
                );
            }
        }
        assert_eq!(snapshot_spec("1.1"), "lexlean/semantic-snapshot/3");
        assert_eq!(snapshot_spec("1.2"), "lexlean/semantic-snapshot/4");
    }

    #[test]
    fn a_record_stated_in_its_own_form_is_the_committed_record() {
        // Holds the restating helper, and with it the attestation recipe and
        // every binding it recomputes, to the bytes a compiler really wrote.
        let committed = committed();
        assert!(
            express(&committed, Form::of(&committed)) == committed,
            "restating the committed record in its own form changed its bytes"
        );
    }

    #[test]
    fn records_of_the_vendored_compiler_are_accepted() {
        let current = fixture();
        assert_eq!(Form::of(&current), Form::Kappa);
        let (golden, lex, manifest) = validate(&current).unwrap();
        // LexLean's identities are κ-labels; PrismPM's stay bare SHA-256.
        for id in [
            &lex["attestation_id"],
            &lex["build_id"],
            &lex["source_id"],
            &lex["semantic_id"],
            &lex["lexlean"]["compiler_semantics"],
            &lex["lexlean"]["executable_kappa"],
            &lex["build_manifest"]["kappa"],
            &golden["compiler_semantics_id"],
            &manifest["lexlean_attestation_id"],
        ] {
            kappa(id).unwrap();
            assert!(digest(id).is_err());
        }
        for id in [
            &golden["build_id"],
            &golden["attestation_id"],
            &manifest["build_id"],
            &manifest["artifacts"]["lexlean_attestation"]["sha256"],
            &manifest["processes"][0]["executable_sha256"],
        ] {
            digest(id).unwrap();
            assert!(kappa(id).is_err());
        }
        assert!(lex["lexlean"].get("executable_sha256").is_none());
        compare(&current, &current).unwrap();

        // The caller's identity is the κ-label of the executing bytes; a
        // SHA-256 of the same bytes is not that identity.
        let mut other = current;
        let mut attestation = value(&other, LEX);
        attestation["lexlean"]["executable_kappa"] = json!(content_id(b"another verifier"));
        put(&mut other, LEX, &attestation);
        rebind(&mut other);
        assert!(current_caller(&other, b"another verifier")
            .unwrap_err()
            .starts_with("golden LexLean shape:"));
    }

    #[test]
    fn records_of_the_earlier_compiler_are_refused_by_version() {
        let current = fixture();
        let earlier = express(&current, Form::Sha256);
        assert_eq!(Form::of(&earlier), Form::Sha256);
        let attestation = value(&earlier, LEX);
        assert!(attestation["lexlean"].get("executable_sha256").is_some());
        digest(&attestation["attestation_id"]).unwrap();
        let language = if attestation["spec"] == "lexlean/attestation/2" {
            "1.2"
        } else {
            "1.1"
        };
        // Coherent in LexLean 0.4.3's own notation, and refused in every mode
        // for the version it states, before any identity is interpreted.
        let version = "golden LexLean snapshot or attestation schema differs from its language";
        assert_eq!(validate(&earlier).map(|_| ()).unwrap_err(), version);
        assert_eq!(comparison(&earlier).unwrap_err(), version);
        assert_eq!(current_caller(&earlier, b"caller").unwrap_err(), version);
        assert_eq!(compare(&current, &earlier).unwrap_err(), version);
        assert_eq!(compare(&earlier, &current).unwrap_err(), version);
        for (base, actual) in [(&earlier, &current), (&current, &earlier)] {
            assert_eq!(
                native_records(base, actual, platform::Platform::SdkAmd64).unwrap_err(),
                version
            );
        }

        // Stating the vendored versions over that notation is refused as
        // well, by shape: its fields and identities are not LexLean 0.4.4's.
        let (snapshot_version, attestation_version) = Form::Kappa.specs(language);
        let mut claimed = earlier;
        let mut snapshot = value(&claimed, SNAPSHOT);
        snapshot["spec"] = json!(snapshot_version);
        put(&mut claimed, SNAPSHOT, &snapshot);
        let mut attestation = value(&claimed, LEX);
        attestation["spec"] = json!(attestation_version);
        put(&mut claimed, LEX, &attestation);
        rebind(&mut claimed);
        assert!(validate(&claimed)
            .map(|_| ())
            .unwrap_err()
            .starts_with("golden LexLean shape:"));

        // Each half of the version pair is held on its own, to exactly the
        // vendored version.
        let (snapshot_version, attestation_version) = Form::Sha256.specs(language);
        for (path, spec) in [
            (SNAPSHOT, snapshot_version),
            (LEX, attestation_version),
            (LEX, "lexlean/attestation/5"),
        ] {
            assert_eq!(refused(path, "/spec", json!(spec)), version, "{path}");
        }
    }

    #[test]
    fn lexlean_identities_are_complete_kappa_labels() {
        let hex = "a".repeat(64);
        let shape = "golden LexLean shape:";
        // In the attestation the vendored schema closes every identity: bare
        // SHA-256, another axis, another length and uppercase are no label.
        for (pointer, replacement) in [
            ("/source_id", hex.clone()),
            ("/semantic_id", format!("sha256:{hex}")),
            ("/build_id", format!("blake3:{}", &hex[1..])),
            ("/build_id", format!("blake3:{hex}a")),
            (
                "/lexlean/compiler_semantics",
                format!("blake3:{}", "A".repeat(64)),
            ),
            ("/lexlean/executable_kappa", hex.clone()),
            ("/lexlean/executable_kappa", format!("BLAKE3:{hex}")),
            ("/toolchain/lean/executable_kappa", format!("blake3:{hex} ")),
            ("/processes/0/stdout_kappa", hex.clone()),
            ("/oleans/0/kappa", format!("sha256:{hex}")),
            ("/build_manifest/kappa", hex.clone()),
        ] {
            let error = refused(LEX, pointer, json!(replacement));
            assert!(error.starts_with(shape), "{pointer} {replacement}: {error}");
        }
        // LexLean 0.4.3's field names are not read beside or instead of the
        // vendored compiler's.
        for keep in [false, true] {
            let error = refusal(LEX, |lex| {
                let caller = lex["lexlean"].as_object_mut().unwrap();
                let id = if keep {
                    caller["executable_kappa"].clone()
                } else {
                    caller.remove("executable_kappa").unwrap()
                };
                caller.insert("executable_sha256".to_owned(), id);
            });
            assert!(error.starts_with(shape), "{keep}: {error}");
        }
        let error = refusal(LEX, |lex| {
            let row = lex["build_manifest"].as_object_mut().unwrap();
            let digest = row.remove("kappa").unwrap();
            row.insert("sha256".to_owned(), Form::Sha256.id(&digest));
        });
        assert!(error.starts_with(shape), "{error}");
        // A well-formed label that is not the file's is not its descriptor.
        for (pointer, replacement) in [
            ("/build_manifest/kappa", json!(label('a'))),
            ("/build_manifest/byte_length", json!(1)),
        ] {
            assert_eq!(
                refused(LEX, pointer, replacement),
                "golden LexLean descriptor differs from its bytes",
                "{pointer}"
            );
        }

        // The attestation's own identity: LexLean 0.4.3's SHA-256 of the same
        // body is no label, and a label that is not the body's is not its
        // identity however the outer rows are rehashed.
        fn with_attestation_id(id: impl Fn(&[u8]) -> String) -> String {
            let mut files = fixture();
            let mut lex = value(&files, LEX);
            lex.as_object_mut().unwrap().remove("attestation_id");
            lex["attestation_id"] = json!(id(&encode_value(&lex).unwrap()));
            put(&mut files, LEX, &lex);
            let mut golden = value(&files, GOLDEN);
            for row in golden["files"].as_array_mut().unwrap() {
                if row["path"] == LEX {
                    row["byte_length"] = json!(raw(&files, LEX).len());
                    row["sha256"] = json!(content_id(raw(&files, LEX)));
                }
            }
            put(&mut files, GOLDEN, &golden);
            validate(&files).map(|_| ()).unwrap_err()
        }
        assert!(with_attestation_id(|body| Form::Sha256.attestation_id(body)).starts_with(shape));
        assert_eq!(
            with_attestation_id(|_| label('a')),
            "golden LexLean attestation identity differs"
        );
    }

    #[test]
    fn one_lexlean_tuple_in_one_representation_names_the_whole_record() {
        let differ = "golden LexLean/model identities differ";
        let bare = |value: &Value| Form::Sha256.id(value);
        // A well-formed label that is not the record's is refused wherever
        // it is written: attestation, snapshot or build inputs.
        for (path, pointer) in [
            (LEX, "/source_id"),
            (LEX, "/semantic_id"),
            (LEX, "/build_id"),
            (LEX, "/lexlean/compiler_semantics"),
            (SNAPSHOT, "/source_id"),
            (BUILD, "/inputs/lexlean_source_id"),
            (BUILD, "/inputs/lexlean_semantic_id"),
            (BUILD, "/inputs/lexlean_build_id"),
        ] {
            assert_eq!(
                refused(path, pointer, json!(label('a'))),
                differ,
                "{path}{pointer}"
            );
        }
        // Mixed tuples: the record's own digits without the axis in one
        // document, beside labels everywhere else.
        for (path, pointer) in [
            (SNAPSHOT, "/source_id"),
            (SNAPSHOT, "/semantic_id"),
            (SNAPSHOT, "/compiler_semantics_id"),
            (BUILD, "/inputs/lexlean_source_id"),
            (BUILD, "/inputs/lexlean_semantic_id"),
            (BUILD, "/inputs/lexlean_build_id"),
        ] {
            let error = refusal(path, |record| {
                let id = record.pointer_mut(pointer).unwrap();
                *id = bare(id);
            });
            assert_eq!(error, differ, "{path}{pointer}");
        }
        // The model document holds its own tuple to one representation
        // (PP4004) before the reader compares it with the attestation's.
        for (field, message) in [
            (
                "semantic_id",
                "PP4004: invalid LexLean identity for semantic_id",
            ),
            (
                "snapshot_id",
                "PP4004: invalid LexLean identity for snapshot_id",
            ),
            (
                "compiler_semantics_id",
                "PP4004: invalid LexLean identity for compiler_semantics_id",
            ),
            (
                "source_id",
                "PP4004: semantic_id is not a lowercase SHA-256 digest",
            ),
        ] {
            let error = refusal(MODEL, |model| {
                let id = &mut model["provenance"][field];
                *id = bare(id);
            });
            assert_eq!(error, message, "{field}");
        }
        // A model wholly in LexLean 0.4.3's notation is one representation,
        // and not the attestation's.
        let error = refusal(MODEL, |model| {
            let provenance = &mut model["provenance"];
            for field in [
                "source_id",
                "semantic_id",
                "compiler_semantics_id",
                "snapshot_id",
            ] {
                provenance[field] = bare(&provenance[field]);
            }
            if let Some(packages) = provenance
                .get_mut("facet_packages")
                .and_then(Value::as_array_mut)
            {
                for package in packages {
                    package["content_id"] = bare(&package["content_id"]);
                }
            }
        });
        assert_eq!(error, differ);
        // The golden manifest repeats the model's compiler identity exactly.
        for replacement in [json!(label('a')), json!("a".repeat(64))] {
            assert_eq!(
                refused(GOLDEN, "/compiler_semantics_id", replacement),
                "golden model identity differs"
            );
        }
        // The verification manifest names the attestation by its label and
        // by nothing else, however its own digest is restated.
        let mut files = fixture();
        let mut manifest = value(&files, MANIFEST);
        manifest["lexlean_attestation_id"] = bare(&manifest["lexlean_attestation_id"]);
        put(&mut files, MANIFEST, &manifest);
        let mut golden = value(&files, GOLDEN);
        golden["attestation_id"] = json!(content_id(raw(&files, MANIFEST)));
        for row in golden["files"].as_array_mut().unwrap() {
            if row["path"] == MANIFEST {
                row["byte_length"] = json!(raw(&files, MANIFEST).len());
                row["sha256"] = json!(content_id(raw(&files, MANIFEST)));
            }
        }
        put(&mut files, GOLDEN, &golden);
        assert_eq!(
            validate(&files).map(|_| ()).unwrap_err(),
            "golden verification identity differs"
        );
    }

    #[test]
    fn prismpm_identities_stay_bare_sha256() {
        let message = "golden digest must be 64 lowercase hex digits";
        let hex = "a".repeat(64);
        // A κ-label is refused wherever PrismPM's SHA-256 is required.
        for (path, pointer) in [
            (GOLDEN, "/build_id"),
            (GOLDEN, "/attestation_id"),
            (GOLDEN, "/files/0/sha256"),
            (GOLDEN, "/generated_lean/0/sha256"),
            (GOLDEN, "/generated_lean/0/source_sha256"),
            (MANIFEST, "/artifacts/kernel_ir/sha256"),
            (MANIFEST, "/artifacts/executable/sha256"),
            (MANIFEST, "/processes/0/executable_sha256"),
        ] {
            assert_eq!(
                refused(path, pointer, json!(label('a'))),
                message,
                "{path}{pointer}"
            );
        }
        // So are another prefix, uppercase and another length.
        for form in [
            format!("sha256:{hex}"),
            "A".repeat(64),
            hex[1..].to_owned(),
            format!("{hex}a"),
        ] {
            for (path, pointer) in [
                (GOLDEN, "/build_id"),
                (MANIFEST, "/processes/0/executable_sha256"),
            ] {
                assert_eq!(
                    refused(path, pointer, json!(form)),
                    message,
                    "{path}{pointer} {form}"
                );
            }
        }
        // A PrismPM row has no κ field to read instead of its SHA-256.
        for pointer in ["/processes/0", "/artifacts/kernel_ir"] {
            let error = refusal(MANIFEST, |manifest| {
                let row = manifest
                    .pointer_mut(pointer)
                    .unwrap()
                    .as_object_mut()
                    .unwrap();
                let field = if row.contains_key("sha256") {
                    "sha256"
                } else {
                    "executable_sha256"
                };
                let digest = row.remove(field).unwrap();
                row.insert(field.replace("sha256", "kappa"), Form::Kappa.id(&digest));
            });
            assert_eq!(error, "golden record fields are not closed", "{pointer}");
        }
    }
}
