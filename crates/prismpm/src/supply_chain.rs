//! Release-graph SBOM, provenance-policy, vulnerability, and secret evidence.

use crate::error::PrismError;
use crate::holo::canonical::encode_value;
use crate::oci;
use crate::sdk::{fix_state, ExceptionList};
pub use crate::sdk::{validate_advisory_coverage, AdvisoryPolicy, AdvisoryScanFact};
use base64::Engine as _;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use std::collections::{BTreeMap, BTreeSet};
use std::path::{Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};
use x509_parser::prelude::parse_x509_certificate;

const SPDX: &str = "application/spdx+json;version=3.0.1";
const POLICY: &str = "application/vnd.prismpm.supply-chain.v1+json";
const OSV_INPUTS: &[u8] = include_bytes!("../model/osv-databases.json");
const OSV_MAX_AGE_SECONDS: u64 = 7 * 24 * 60 * 60;
const OSV_ECOSYSTEMS: [&str; 5] = ["crates.io", "Debian", "Go", "npm", "Ubuntu"];
const IMAGE_PLATFORMS: [(&str, &str); 2] = [("linux/amd64", "amd64"), ("linux/arm64", "arm64")];
const IMAGE_SCAN_SCHEMA: &str = "prismpm/image-advisory-scan/2";
const IMAGE_SCAN_POLICY: &str = "reject-vendor-high-or-critical; except-only-sdk-image-findings-named-by-the-publisher; retain all rated and unrated findings";
/// What OSV-Scanner may print for one image platform. Its result repeats every
/// advisory record in full for each installed package the record matches, and
/// one Ubuntu record can enumerate the binary packages of every release.
const IMAGE_SCAN_OUTPUT_LIMIT: usize = 1024 * 1024 * 1024;
const INTOTO_STATEMENT_V1: &str = "https://in-toto.io/Statement/v1";
const GITHUB_ACTIONS_ISSUER: &str = "https://token.actions.githubusercontent.com";
const SIGSTORE_TRUSTED_ROOT: &[u8] =
    include_bytes!("../standards/trust/sigstore-trusted-root-cosign-3.1.3.json");
const SLSA_PROVENANCE_V1: &str = "https://slsa.dev/provenance/v1";
/// Canonical SLSA build type for PrismPM builds.
pub const PRISM_BUILD_TYPE: &str = "https://uor.foundation/prismpm/build/v1";
const GENERATED_ARTIFACT_LICENSE: &str = "MIT OR Apache-2.0";
const SIGSTORE_BUNDLE_V03: &str = "application/vnd.dev.sigstore.bundle.v0.3+json";
const FULCIO_ISSUER: &str = "1.3.6.1.4.1.57264.1.8";
const FULCIO_RUNNER_ENVIRONMENT: &str = "1.3.6.1.4.1.57264.1.11";
const FULCIO_DEPLOYMENT_ENVIRONMENT: &str = "1.3.6.1.4.1.57264.1.23";
const COSIGN_AMD64_SHA256: &str =
    "51c91de4d1a42872db0067b48518175e8cb08f6c1d53c21bdc8cb1c552f53afe";
const COSIGN_ARM64_SHA256: &str =
    "c84ae4e7cf6e53144927a255cc74f160d737d916332d2e78eec681ec33b90977";
// sigstore/cosign v3.1.7 release 486746755, assets 896918533/896919532;
// published asset SHA-256 values equal the independently retained signed checksums.
const COSIGN_AMD64_BYTES: usize = 147_611_357;
const COSIGN_ARM64_BYTES: usize = 138_265_318;

fn sha(bytes: &[u8]) -> String {
    format!("sha256:{:x}", Sha256::digest(bytes))
}

fn creation_info() -> Value {
    json!({
        "comment":"Reproducible-build epoch; wall-clock observations are excluded from deterministic artifacts",
        "created":"1970-01-01T00:00:00Z",
        "createdBy":["urn:spdx:prismpm:tool"],
        "specVersion":"3.0.1",
        "type":"CreationInfo"
    })
}

fn verified_sha256(digest: &str) -> Value {
    json!([{
        "algorithm":"sha256",
        "hashValue":digest.trim_start_matches("sha256:"),
        "type":"Hash"
    }])
}

fn license_id(expression: &str) -> String {
    format!("urn:spdx:prismpm:license:{:x}", Sha256::digest(expression))
}

fn push_relationship(graph: &mut Vec<Value>, from: &str, relationship_type: &str, to: &[String]) {
    let identity = format!("{from}:{relationship_type}:{}", to.join(","));
    graph.push(json!({
        "creationInfo":creation_info(),
        "from":from,
        "relationshipType":relationship_type,
        "spdxId":format!("urn:spdx:prismpm:relationship:{:x}",Sha256::digest(identity)),
        "to":to,
        "type":"Relationship"
    }));
}

fn digest_hex(value: &str) -> Option<&str> {
    value.strip_prefix("sha256:").filter(|digest| {
        digest.len() == 64
            && digest
                .bytes()
                .all(|byte| byte.is_ascii_digit() || (b'a'..=b'f').contains(&byte))
    })
}

fn bare_digest_hex(value: &str) -> Option<&str> {
    (value.len() == 64
        && value
            .bytes()
            .all(|byte| byte.is_ascii_digit() || (b'a'..=b'f').contains(&byte)))
    .then_some(value)
}

fn git_commit_hex(value: &str) -> Option<&str> {
    (value.len() == 40
        && value
            .bytes()
            .all(|byte| byte.is_ascii_digit() || (b'a'..=b'f').contains(&byte)))
    .then_some(value)
}

fn secret_marker(bytes: &[u8]) -> Option<&'static str> {
    let text = String::from_utf8_lossy(bytes).to_ascii_lowercase();
    [
        ("-----begin private key", "private-key"),
        ("-----begin openssh private key", "ssh-private-key"),
        ("authorization: bearer ", "bearer-token"),
        ("\"authorization\":\"bearer ", "bearer-token"),
        ("github_pat_", "github-token"),
        ("ghp_", "github-token"),
        ("client_secret=", "client-secret"),
        ("password=", "password"),
        ("aws_secret_access_key=", "cloud-credential"),
    ]
    .into_iter()
    .find_map(|(needle, name)| text.contains(needle).then_some(name))
}

fn sensitive_key(key: &str) -> bool {
    let key = key.to_ascii_lowercase().replace(['-', '_'], "");
    [
        "authorization",
        "token",
        "accesstoken",
        "refreshtoken",
        "idtoken",
        "credential",
        "credentials",
        "clientsecret",
        "secret",
        "password",
        "operand",
        "operands",
        "history",
        "label",
        "labels",
        "clientlabel",
        "secretvalue",
    ]
    .contains(&key.as_str())
}

fn redact_value(value: &Value) -> Value {
    match value {
        Value::Object(object) => Value::Object(
            object
                .iter()
                .map(|(key, value)| {
                    (
                        key.clone(),
                        if sensitive_key(key) {
                            Value::String("[REDACTED]".to_owned())
                        } else {
                            redact_value(value)
                        },
                    )
                })
                .collect(),
        ),
        Value::Array(array) => Value::Array(array.iter().map(redact_value).collect()),
        _ => value.clone(),
    }
}

/// Canonical summary of build-time supply-chain evidence.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct SupplyChainResult {
    /// Result contract.
    pub schema: String,
    /// Subject release digest.
    pub release_digest: String,
    /// SPDX referrer manifest digest.
    pub sbom_referrer: String,
    /// Policy referrer manifest digest.
    pub policy_referrer: String,
    /// Number of graph artifacts checked for secret material.
    pub scanned_artifacts: u64,
    /// Number of dependencies checked against the locked advisory input.
    pub scanned_dependencies: u64,
    /// Whether external CI identity and signature policy permits promotion.
    pub promotion_eligible: bool,
    /// Vulnerability fact boundary; this is never silently upgraded to current.
    pub vulnerability_scope: String,
}

#[derive(Debug, Clone)]
struct InventoryComponent {
    id: String,
    name: String,
    version: String,
    kind: String,
    digest: String,
    license: String,
    source: String,
    external_reference: String,
}

type CargoInventory = (Vec<InventoryComponent>, Vec<(String, String)>, Vec<String>);

fn cargo_manifest_source_root(root: &Path, manifest_path: &str) -> Result<PathBuf, PrismError> {
    let invalid = || {
        PrismError::new(
            "PP7801",
            "Cargo package manifest is not a regular confined source path",
        )
    };
    let project_relative = manifest_path.strip_prefix("$PROJECT/");
    let project_root = root.canonicalize().map_err(|_| invalid())?;
    let manifest = if let Some(relative) = project_relative {
        if relative
            .split('/')
            .any(|part| matches!(part, "" | "." | ".."))
            || Path::new(relative)
                .components()
                .any(|part| !matches!(part, std::path::Component::Normal(_)))
        {
            return Err(invalid());
        }
        project_root.join(relative)
    } else {
        // Cargo can select a genuine local dependency outside this project.
        // Only its absolute, unmodified metadata path has that authority;
        // malformed normalization tokens cannot introduce such a path.
        PathBuf::from(manifest_path)
    };
    if !manifest.is_absolute()
        || manifest.file_name().and_then(|name| name.to_str()) != Some("Cargo.toml")
        || manifest.components().any(|part| {
            !matches!(
                part,
                std::path::Component::Prefix(_)
                    | std::path::Component::RootDir
                    | std::path::Component::Normal(_)
            )
        })
    {
        return Err(invalid());
    }
    let mut current = PathBuf::new();
    for part in manifest.components() {
        current.push(part.as_os_str());
        let metadata = std::fs::symlink_metadata(&current).map_err(|_| invalid())?;
        if metadata.file_type().is_symlink()
            || (current != manifest && !metadata.is_dir())
            || (current == manifest && !metadata.is_file())
        {
            return Err(invalid());
        }
    }
    let manifest = manifest.canonicalize().map_err(|_| invalid())?;
    if project_relative.is_some() && !manifest.starts_with(&project_root) {
        return Err(invalid());
    }
    manifest.parent().map(Path::to_owned).ok_or_else(invalid)
}

fn source_tree_digest(root: &Path) -> Result<String, PrismError> {
    let mut rows = Vec::new();
    for entry in walkdir::WalkDir::new(root).follow_links(false) {
        let entry =
            entry.map_err(|error| PrismError::new("PP7801", format!("package source: {error}")))?;
        let relative = entry
            .path()
            .strip_prefix(root)
            .map_err(|_| PrismError::new("PP7801", "package source path escaped"))?;
        if relative.components().any(|component| {
            matches!(
                component.as_os_str().to_str(),
                Some(".git" | ".prism" | "target")
            )
        }) {
            continue;
        }
        if entry.file_type().is_symlink() {
            return Err(PrismError::new(
                "PP7801",
                "package source contains a symlink",
            ));
        }
        if entry.file_type().is_file() {
            let bytes = std::fs::read(entry.path()).map_err(|error| {
                PrismError::new("PP7801", format!("package source checksum: {error}"))
            })?;
            rows.push((relative.to_string_lossy().replace('\\', "/"), sha(&bytes)));
        }
    }
    rows.sort();
    let value = serde_json::to_value(rows)
        .map_err(|error| PrismError::new("PP7801", format!("package source checksum: {error}")))?;
    Ok(sha(&encode_value(&value)?))
}

#[derive(Debug)]
pub(crate) struct VulnerabilityScan {
    database_edition: String,
    database_expires_unix: u64,
    database_source: Value,
    result: Value,
    result_digest: String,
    package_count: u64,
    inventory: Vec<InventoryComponent>,
    dependency_relationships: Vec<(String, String)>,
    unresolved_licenses: Vec<String>,
    source_secret_scan: Vec<Value>,
    image_scans: Vec<Value>,
    image_package_count: u64,
    image_finding_count: u64,
    image_rejected_count: u64,
    image_excepted_count: u64,
    image_exception_list: Value,
    image_exception_list_digest: String,
}

#[derive(Debug, Clone, PartialEq, Eq, PartialOrd, Ord)]
struct ImageInput {
    reference: String,
    digest: String,
    kind: String,
    /// Whether this is the SDK image `prismpm.lock` names. A system model
    /// chooses the kind of its own images, so the kind cannot decide this.
    locked_sdk: bool,
}

fn source_secret_scan(root: &Path) -> Result<Vec<Value>, PrismError> {
    let project_bytes = std::fs::read(root.join("lexlean.toml"))
        .map_err(|_| PrismError::new("PP7801", "lexlean.toml is absent for source scan"))?;
    let project_text = std::str::from_utf8(&project_bytes)
        .map_err(|error| PrismError::new("PP7801", format!("lexlean.toml: {error}")))?;
    let project: toml::Value = toml::from_str(project_text)
        .map_err(|error| PrismError::new("PP7801", format!("lexlean.toml: {error}")))?;
    let mut paths = [
        "Cargo.lock",
        "lexlean.toml",
        "prismpm.lock",
        "standards.lock",
    ]
    .into_iter()
    .map(str::to_owned)
    .collect::<Vec<_>>();
    for entrypoint in project
        .get("entrypoints")
        .and_then(toml::Value::as_array)
        .into_iter()
        .flatten()
    {
        let path = entrypoint
            .as_str()
            .ok_or_else(|| PrismError::new("PP7801", "LexLean entrypoint is malformed"))?;
        let relative = Path::new(path);
        if relative.is_absolute()
            || relative.components().any(|component| {
                !matches!(
                    component,
                    std::path::Component::Normal(_) | std::path::Component::CurDir
                )
            })
        {
            return Err(PrismError::new(
                "PP7801",
                "LexLean entrypoint escapes the project",
            ));
        }
        paths.push(path.to_owned());
    }
    paths.sort();
    paths.dedup();
    let mut facts = Vec::new();
    for path in paths {
        let full = root.join(&path);
        if std::fs::symlink_metadata(&full)
            .map(|metadata| metadata.file_type().is_symlink())
            .unwrap_or(false)
        {
            return Err(PrismError::new("PP7801", "source scan input is a symlink"));
        }
        let bytes = std::fs::read(&full)
            .map_err(|error| PrismError::new("PP7801", format!("source scan {path}: {error}")))?;
        if let Some(kind) = secret_marker(&bytes) {
            return Err(PrismError::new(
                "PP7801",
                format!("source or lock {path} contains probable {kind}"),
            ));
        }
        facts.push(json!({
            "byte_count":bytes.len(),
            "digest":sha(&bytes),
            "finding_count":0,
            "subject":path
        }));
    }
    Ok(facts)
}

fn cargo_lock_checksums(root: &Path) -> Result<BTreeMap<(String, String), String>, PrismError> {
    let bytes = std::fs::read(root.join("Cargo.lock"))
        .map_err(|_| PrismError::new("PP7801", "production scan requires Cargo.lock"))?;
    let text = std::str::from_utf8(&bytes)
        .map_err(|error| PrismError::new("PP7801", format!("Cargo.lock: {error}")))?;
    let lock: toml::Value = toml::from_str(text)
        .map_err(|error| PrismError::new("PP7801", format!("Cargo.lock: {error}")))?;
    let mut checksums = BTreeMap::new();
    for package in lock
        .get("package")
        .and_then(toml::Value::as_array)
        .into_iter()
        .flatten()
    {
        let Some(name) = package.get("name").and_then(toml::Value::as_str) else {
            continue;
        };
        let Some(version) = package.get("version").and_then(toml::Value::as_str) else {
            continue;
        };
        if let Some(checksum) = package.get("checksum").and_then(toml::Value::as_str) {
            checksums.insert((name.to_owned(), version.to_owned()), checksum.to_owned());
        }
    }
    Ok(checksums)
}

fn cargo_inventory(root: &Path) -> Result<CargoInventory, PrismError> {
    let checksums = cargo_lock_checksums(root)?;
    let cargo = crate::sdk::executable("cargo")?;
    let record = crate::verification::run_process_limited(
        "cargo-metadata",
        &cargo,
        &[
            "metadata".to_owned(),
            "--locked".to_owned(),
            "--offline".to_owned(),
            "--format-version".to_owned(),
            "1".to_owned(),
        ],
        root,
        &BTreeMap::new(),
        &[(root, "$PROJECT")],
        "PP7801",
        "60s",
        32 * 1024 * 1024,
    )?;
    let metadata: Value = serde_json::from_str(&record.stdout)
        .map_err(|error| PrismError::new("PP7801", format!("cargo metadata: {error}")))?;
    let packages = metadata["packages"]
        .as_array()
        .ok_or_else(|| PrismError::new("PP7801", "cargo metadata packages are absent"))?;
    let mut package_ids = BTreeMap::new();
    let mut inventory = Vec::new();
    let mut unresolved = Vec::new();
    for package in packages {
        let package_id = package["id"]
            .as_str()
            .ok_or_else(|| PrismError::new("PP7801", "cargo package id is absent"))?;
        let name = package["name"]
            .as_str()
            .ok_or_else(|| PrismError::new("PP7801", "cargo package name is absent"))?;
        let version = package["version"]
            .as_str()
            .ok_or_else(|| PrismError::new("PP7801", "cargo package version is absent"))?;
        let source = package["source"].as_str().unwrap_or("workspace").to_owned();
        let identity = format!("{name}@{version}@{source}");
        let id = format!("urn:spdx:prismpm:cargo:{:x}", Sha256::digest(identity));
        package_ids.insert(package_id.to_owned(), id.clone());
        let license = package["license"]
            .as_str()
            .unwrap_or("NOASSERTION")
            .to_owned();
        if license == "NOASSERTION" {
            unresolved.push(format!("cargo:{name}@{version}"));
        }
        let manifest_path = package["manifest_path"].as_str().unwrap_or_default();
        let digest = checksums
            .get(&(name.to_owned(), version.to_owned()))
            .map(|checksum| format!("sha256:{checksum}"))
            .map(Ok)
            .unwrap_or_else(|| {
                let parent = cargo_manifest_source_root(root, manifest_path)?;
                source_tree_digest(&parent)
            })?;
        inventory.push(InventoryComponent {
            id,
            name: name.to_owned(),
            version: version.to_owned(),
            kind: "cargo-package".to_owned(),
            digest,
            license,
            source,
            external_reference: format!("pkg:cargo/{name}@{version}"),
        });
    }
    let mut relationships = Vec::new();
    for node in metadata
        .pointer("/resolve/nodes")
        .and_then(Value::as_array)
        .into_iter()
        .flatten()
    {
        let Some(from) = node["id"].as_str().and_then(|id| package_ids.get(id)) else {
            continue;
        };
        for dependency in node["dependencies"].as_array().into_iter().flatten() {
            if let Some(to) = dependency.as_str().and_then(|id| package_ids.get(id)) {
                relationships.push((from.clone(), to.clone()));
            }
        }
    }
    inventory.sort_by(|left, right| left.id.cmp(&right.id));
    relationships.sort();
    relationships.dedup();
    unresolved.sort();
    unresolved.dedup();
    Ok((inventory, relationships, unresolved))
}

fn locked_inventory(
    root: &Path,
    mut inventory: Vec<InventoryComponent>,
    unresolved: &mut Vec<String>,
) -> Result<Vec<InventoryComponent>, PrismError> {
    let sdk_lock = crate::sdk::execution_lock(root)?;
    let sdk = sdk_lock.value();
    let cargo_licenses = inventory
        .iter()
        .map(|item| {
            (
                (item.name.clone(), item.version.clone()),
                item.license.clone(),
            )
        })
        .collect::<BTreeMap<_, _>>();
    let mut sdk_inventory = Vec::new();
    if sdk_lock.schema() == "prismpm/sdk-lock/1" {
        for item in sdk["inventory"].as_array().into_iter().flatten() {
            sdk_inventory.push((
                String::new(),
                sdk["sdk_image"].as_str().unwrap_or_default().to_owned(),
                item.clone(),
            ));
        }
    } else {
        let reference = sdk["sdk_image"].as_str().expect("validated SDK image");
        let (repository, digest) = reference.rsplit_once('@').expect("validated SDK reference");
        sdk_inventory.push((
            String::new(),
            reference.to_owned(),
            json!({"id":"sdk-manifest", "kind":"image", "version":"0.3.0", "digest":digest}),
        ));
        for platform in sdk["platforms"]
            .as_array()
            .expect("validated SDK platforms")
        {
            let name = platform["platform"]
                .as_str()
                .expect("validated SDK platform");
            let source = format!(
                "{repository}@{}",
                platform["manifest_digest"]
                    .as_str()
                    .expect("validated SDK manifest")
            );
            for item in platform["inventory"]
                .as_array()
                .expect("validated SDK inventory")
            {
                sdk_inventory.push((format!("/{name}"), source.clone(), item.clone()));
            }
        }
    }
    for (platform, source, item) in sdk_inventory {
        let name = item["id"].as_str().unwrap_or_default();
        let version = item["version"].as_str().unwrap_or_default();
        let digest = item["digest"].as_str().unwrap_or_default();
        if name.is_empty() || version.is_empty() || digest_hex(digest).is_none() {
            return Err(PrismError::new(
                "PP5401",
                "SDK inventory entry is malformed",
            ));
        }
        let license = cargo_licenses
            .get(&(name.to_owned(), version.to_owned()))
            .cloned()
            .unwrap_or_else(|| "NOASSERTION".to_owned());
        if license == "NOASSERTION" {
            unresolved.push(format!("sdk:{name}@{version}"));
        }
        let kind = item["kind"].as_str().unwrap_or("dependency");
        let identity = format!("{kind}:{name}@{version}{platform}");
        inventory.push(InventoryComponent {
            id: format!("urn:spdx:prismpm:sdk:{:x}", Sha256::digest(identity)),
            name: name.to_owned(),
            version: version.to_owned(),
            kind: format!("sdk-{kind}"),
            digest: digest.to_owned(),
            license,
            source,
            external_reference: format!("urn:prismpm:sdk:{name}:{version}{platform}"),
        });
    }
    let standards_bytes = std::fs::read(root.join("standards.lock"))
        .map_err(|_| PrismError::new("PP1101", "standards.lock is absent"))?;
    let standards: Value = serde_json::from_slice(&standards_bytes)
        .map_err(|error| PrismError::new("PP1101", format!("standards.lock: {error}")))?;
    for authority in standards["authorities"].as_array().into_iter().flatten() {
        let Some(digest) = authority.pointer("/source/sha256").and_then(Value::as_str) else {
            continue;
        };
        let id = authority["id"].as_str().unwrap_or_default();
        let edition = authority["edition"].as_str().unwrap_or_default();
        let license = authority
            .pointer("/source/license")
            .and_then(Value::as_str)
            .unwrap_or("NOASSERTION");
        if license == "NOASSERTION" {
            unresolved.push(format!("authority:{id}@{edition}"));
        }
        inventory.push(InventoryComponent {
            id: format!("urn:spdx:prismpm:authority:{:x}", Sha256::digest(id)),
            name: id.to_owned(),
            version: edition.to_owned(),
            kind: "validation-authority".to_owned(),
            digest: format!("sha256:{digest}"),
            license: license.to_owned(),
            source: authority
                .pointer("/source/url")
                .and_then(Value::as_str)
                .unwrap_or_default()
                .to_owned(),
            external_reference: authority["canonical_id"].as_str().unwrap_or(id).to_owned(),
        });
    }
    inventory.sort_by(|left, right| left.id.cmp(&right.id));
    inventory.dedup_by(|left, right| left.id == right.id && left.digest == right.digest);
    unresolved.sort();
    unresolved.dedup();
    Ok(inventory)
}

fn osv_input_expiry(lock: &Value, manifest: &Value, now: u64) -> Result<u64, PrismError> {
    let invalid = || {
        PrismError::new(
            "PP7801",
            "locked OSV database identity or source time changed",
        )
    };
    if manifest["schema"] != "prismpm/osv-inputs/1"
        || manifest["freshness_policy_seconds"] != OSV_MAX_AGE_SECONDS
    {
        return Err(invalid());
    }
    let inputs = manifest["databases"].as_array().ok_or_else(invalid)?;
    let authorities = lock["authorities"].as_array().ok_or_else(invalid)?;
    let databases = authorities
        .iter()
        .filter(|row| {
            row["canonical_id"]
                .as_str()
                .is_some_and(|id| id.starts_with("gs://osv-vulnerabilities/"))
        })
        .collect::<Vec<_>>();
    if inputs.len() != OSV_ECOSYSTEMS.len() || databases.len() != OSV_ECOSYSTEMS.len() {
        return Err(invalid());
    }
    let mut oldest = u64::MAX;
    for (input, ecosystem) in inputs.iter().zip(OSV_ECOSYSTEMS) {
        let created = input["source_created_unix"].as_u64().ok_or_else(invalid)?;
        let time = x509_parser::time::ASN1Time::from_timestamp(
            i64::try_from(created).map_err(|_| invalid())?,
        )
        .map_err(|_| invalid())?
        .to_datetime();
        let prefix = format!(
            "{:04}-{:02}-{:02}T{:02}:{:02}:{:02}.",
            time.year(),
            u8::from(time.month()),
            time.day(),
            time.hour(),
            time.minute(),
            time.second()
        );
        let source_time = input["source_created"].as_str().ok_or_else(invalid)?;
        let generation = input["generation"].as_str().ok_or_else(invalid)?;
        let digest = input["sha256"]
            .as_str()
            .and_then(bare_digest_hex)
            .ok_or_else(invalid)?;
        let expected_url = format!("https://osv-vulnerabilities.storage.googleapis.com/{ecosystem}/all.zip?generation={generation}");
        let matches = databases
            .iter()
            .filter(|row| {
                row["canonical_id"] == format!("gs://osv-vulnerabilities/{ecosystem}/all.zip")
            })
            .collect::<Vec<_>>();
        if input["ecosystem"] != ecosystem
            || generation.len() != 16
            || !generation.bytes().all(|byte| byte.is_ascii_digit())
            || source_time.len() != 24
            || !source_time.starts_with(&prefix)
            || !source_time.as_bytes()[20..23]
                .iter()
                .all(u8::is_ascii_digit)
            || !source_time.ends_with('Z')
            || input["url"] != expected_url
            || created > now
            || matches.len() != 1
        {
            return Err(invalid());
        }
        let row = matches[0];
        if row["id"] != input["id"]
            || row["edition"] != format!("gcs-generation-{generation}")
            || row["source"]["sha256"] != digest
            || row["source"]["revision"] != generation
            || row["source"]["url"] != expected_url
            || row["source"]["redistribution"] != "citation-only"
            || row["source"]["signature"] != "gcs-generation-and-acquired-sha256"
        {
            return Err(invalid());
        }
        oldest = oldest.min(created);
    }
    let expires = oldest
        .checked_add(OSV_MAX_AGE_SECONDS)
        .ok_or_else(invalid)?;
    if now >= expires {
        return Err(PrismError::new(
            "PP7801",
            "locked OSV database is stale for the seven-day production policy",
        ));
    }
    Ok(expires)
}

/// The one clock of the advisory gate: database freshness and exception expiry.
fn unix_now() -> Result<u64, PrismError> {
    Ok(SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_err(|error| PrismError::new("PP7801", format!("system clock: {error}")))?
        .as_secs())
}

fn checked_osv_expiry(lock: &Value) -> Result<u64, PrismError> {
    let now = unix_now()?;
    let manifest: Value = serde_json::from_slice(OSV_INPUTS)
        .map_err(|error| PrismError::new("PP7801", format!("OSV input manifest: {error}")))?;
    osv_input_expiry(lock, &manifest, now)
}

fn osv_databases(root: &Path, lock: &Value) -> Result<(Vec<(String, PathBuf)>, Value), PrismError> {
    checked_osv_expiry(lock)?;
    let mut files = Vec::new();
    let mut facts = Vec::new();
    for database in lock["authorities"].as_array().into_iter().flatten() {
        let Some(canonical_id) = database["canonical_id"].as_str() else {
            continue;
        };
        let Some(ecosystem) = canonical_id
            .strip_prefix("gs://osv-vulnerabilities/")
            .and_then(|value| value.strip_suffix("/all.zip"))
        else {
            continue;
        };
        let id = database["id"]
            .as_str()
            .ok_or_else(|| PrismError::new("PP7801", "OSV database ID is absent"))?;
        let edition = database["edition"]
            .as_str()
            .ok_or_else(|| PrismError::new("PP7801", "OSV database edition is absent"))?;
        let digest = database
            .pointer("/source/sha256")
            .and_then(Value::as_str)
            .and_then(bare_digest_hex)
            .ok_or_else(|| PrismError::new("PP7801", "OSV database digest is absent"))?;
        let acquired = root.join(".prism/cache/authorities/sha256").join(digest);
        let bytes = std::fs::read(&acquired).map_err(|_| {
            PrismError::new(
                "PP7801",
                format!("verified {ecosystem} OSV database cache is absent"),
            )
        })?;
        if sha(&bytes) != format!("sha256:{digest}") {
            return Err(PrismError::new(
                "PP7801",
                format!("cached {ecosystem} OSV database digest changed"),
            ));
        }
        files.push((ecosystem.to_owned(), acquired));
        facts.push(json!({
            "digest":format!("sha256:{digest}"),
            "ecosystem":ecosystem,
            "edition":edition,
            "id":id,
            "source":database["source"]
        }));
    }
    files.sort_by(|left, right| left.0.cmp(&right.0));
    facts.sort_by(|left, right| left["ecosystem"].as_str().cmp(&right["ecosystem"].as_str()));
    if files.is_empty()
        || !files.iter().any(|(ecosystem, _)| ecosystem == "crates.io")
        || files.windows(2).any(|rows| rows[0].0 == rows[1].0)
    {
        return Err(PrismError::new(
            "PP7801",
            "locked OSV database set is absent, duplicated, or omits crates.io",
        ));
    }
    Ok((files, Value::Array(facts)))
}

struct OsvScanWorkspace {
    home: tempfile::TempDir,
    scratch: PathBuf,
    environment: BTreeMap<String, String>,
}

impl OsvScanWorkspace {
    fn new(root: &Path) -> Result<Self, PrismError> {
        let root = root
            .canonicalize()
            .map_err(|error| PrismError::new("PP7801", format!("OSV scan project: {error}")))?;
        let parent = root.join(".prism/cache/scanner-workspaces");
        for path in [
            root.join(".prism"),
            root.join(".prism/cache"),
            parent.clone(),
        ] {
            match std::fs::symlink_metadata(path) {
                Ok(metadata) if metadata.file_type().is_symlink() => {
                    return Err(PrismError::new(
                        "PP7801",
                        "OSV scan workspace cache contains a symlink",
                    ));
                }
                Ok(_) => {}
                Err(error) if error.kind() == std::io::ErrorKind::NotFound => {}
                Err(error) => {
                    return Err(PrismError::new(
                        "PP7801",
                        format!("OSV scan workspace: {error}"),
                    ))
                }
            }
        }
        std::fs::create_dir_all(&parent)
            .map_err(|error| PrismError::new("PP7801", format!("OSV scan workspace: {error}")))?;
        if parent
            .canonicalize()
            .map_err(|error| PrismError::new("PP7801", format!("OSV scan workspace: {error}")))?
            != parent
        {
            return Err(PrismError::new(
                "PP7801",
                "OSV scan workspace escapes its project cache through a symlink",
            ));
        }
        let mut builder = tempfile::Builder::new();
        builder.prefix("scan-");
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            builder.permissions(std::fs::Permissions::from_mode(0o700));
        }
        let home = builder
            .tempdir_in(parent)
            .map_err(|error| PrismError::new("PP7801", format!("OSV scan home: {error}")))?;
        let scratch = home.path().join("tmp");
        std::fs::create_dir(&scratch)
            .map_err(|error| PrismError::new("PP7801", format!("OSV scan scratch: {error}")))?;
        let environment = BTreeMap::from([
            (
                "HOME".to_owned(),
                home.path().to_string_lossy().into_owned(),
            ),
            (
                "XDG_CACHE_HOME".to_owned(),
                home.path().join(".cache").to_string_lossy().into_owned(),
            ),
            ("TMPDIR".to_owned(), scratch.to_string_lossy().into_owned()),
        ]);
        Ok(Self {
            home,
            scratch,
            environment,
        })
    }

    fn replacements<'a>(
        &'a self,
        root: &'a Path,
        archive: Option<&'a Path>,
    ) -> Vec<(&'a Path, &'static str)> {
        let mut paths = Vec::new();
        if let Some(archive) = archive {
            paths.push((archive, "$IMAGE_ARCHIVE"));
        }
        paths.push((self.scratch.as_path(), "$SCAN_TEMP"));
        paths.push((self.home.path(), "$SCAN_HOME"));
        paths.push((root, "$PROJECT"));
        paths
    }
}

fn stage_osv_databases(home: &Path, databases: &[(String, PathBuf)]) -> Result<(), PrismError> {
    for (ecosystem, source) in databases {
        let directory = home.join(".cache/osv-scalibr").join(ecosystem);
        std::fs::create_dir_all(&directory)
            .map_err(|error| PrismError::new("PP7801", format!("OSV scan cache: {error}")))?;
        let destination = directory.join("all.zip");
        std::fs::hard_link(source, &destination)
            .or_else(|_| std::fs::copy(source, &destination).map(|_| ()))
            .map_err(|error| PrismError::new("PP7801", format!("OSV scan cache: {error}")))?;
    }
    Ok(())
}

fn required_image_inputs(root: &Path, systems: &[Value]) -> Result<Vec<ImageInput>, PrismError> {
    let sdk_bytes = std::fs::read(root.join("prismpm.lock"))
        .map_err(|_| PrismError::new("PP5401", "prismpm.lock is absent"))?;
    let sdk = crate::sdk::parse_lock(&sdk_bytes)?;
    let sdk_reference = sdk.value()["sdk_image"]
        .as_str()
        .expect("schema-validated SDK image");
    let sdk_digest = oci::validate_reference(sdk_reference, true)?;
    let mut images = BTreeSet::from([ImageInput {
        reference: sdk_reference.to_owned(),
        digest: sdk_digest.to_owned(),
        kind: "sdk-image".to_owned(),
        locked_sdk: true,
    }]);
    for system in systems {
        for artifact in system["artifacts"].as_array().into_iter().flatten() {
            if !matches!(
                artifact["media_type"].as_str(),
                Some(
                    oci::OCI_INDEX
                        | oci::OCI_MANIFEST
                        | oci::DOCKER_MANIFEST
                        | oci::DOCKER_MANIFEST_LIST
                )
            ) {
                continue;
            }
            let path = artifact["path"]
                .as_str()
                .expect("schema-validated artifact path");
            let digest = artifact["digest"]
                .as_str()
                .expect("schema-validated artifact digest");
            let reference = format!("{path}@{digest}");
            if oci::validate_reference(&reference, true)? != digest {
                return Err(PrismError::new(
                    "PP7801",
                    "runtime image reference does not select its modeled digest",
                ));
            }
            images.insert(ImageInput {
                reference,
                digest: digest.to_owned(),
                kind: artifact["role"]
                    .as_str()
                    .unwrap_or("component-image")
                    .to_owned(),
                locked_sdk: false,
            });
        }
    }
    Ok(images.into_iter().collect())
}

fn image_scan_path(root: &Path, image: &ImageInput, architecture: &str) -> PathBuf {
    root.join(".prism/cache/advisory-scans/sha256")
        .join(image.digest.trim_start_matches("sha256:"))
        .join(format!("linux-{architecture}.json"))
}

fn selected_platform_descriptor(index: &Value, platform: &str) -> Option<Value> {
    let (os, architecture) = platform.split_once('/')?;
    index["manifests"]
        .as_array()?
        .iter()
        .find(|descriptor| {
            descriptor.pointer("/platform/os").and_then(Value::as_str) == Some(os)
                && descriptor
                    .pointer("/platform/architecture")
                    .and_then(Value::as_str)
                    == Some(architecture)
                && descriptor
                    .pointer("/platform/variant")
                    .and_then(Value::as_str)
                    .is_none_or(|variant| variant.is_empty())
        })
        .cloned()
}

/// A rating's value is the text after its last colon: a vendor's word, or the
/// CVSS base score OSV-Scanner computes for `max_severity`. CVSS rates a score
/// of 7.0 or above high or critical.
fn rating_is_rejected(rating: &str) -> bool {
    let value = rating
        .rsplit_once(':')
        .map_or(rating, |(_, value)| value)
        .to_ascii_lowercase();
    matches!(value.as_str(), "high" | "critical")
        || value
            .parse::<f64>()
            .is_ok_and(|score| score.is_finite() && score >= 7.0)
}

/// Every rating an OSV record states: its severities, as `type:score`, and its
/// vendor's words.
fn vulnerability_ratings(vulnerability: &Value) -> Vec<String> {
    let mut ratings = vulnerability["severity"]
        .as_array()
        .into_iter()
        .flatten()
        .filter_map(|severity| {
            Some(format!(
                "{}:{}",
                severity["type"].as_str()?,
                severity["score"].as_str()?
            ))
        })
        .collect::<Vec<_>>();
    ratings.extend(
        vulnerability["affected"]
            .as_array()
            .into_iter()
            .flatten()
            .filter_map(|affected| {
                affected
                    .pointer("/ecosystem_specific/urgency")
                    .and_then(Value::as_str)
                    .map(|urgency| format!("vendor:{urgency}"))
            }),
    );
    if let Some(severity) = vulnerability
        .pointer("/database_specific/severity")
        .and_then(Value::as_str)
        .filter(|severity| !severity.is_empty())
    {
        ratings.push(format!("vendor:{severity}"));
    }
    ratings
}

/// Remove from a scan result the two enumerations no rule of this gate reads:
/// the `versions` of each `affected` entry and the `binaries` of its
/// `ecosystem_specific`. They are most of what a large result holds. Every
/// package, group, identifier, alias, rating and version range stays as the
/// scanner wrote it, so the findings derived from the result are the same.
fn drop_unread_enumerations(result: &mut Value) {
    let Some(sources) = result.get_mut("results").and_then(Value::as_array_mut) else {
        return;
    };
    for source in sources {
        let Some(packages) = source.get_mut("packages").and_then(Value::as_array_mut) else {
            continue;
        };
        for package in packages {
            let Some(records) = package
                .get_mut("vulnerabilities")
                .and_then(Value::as_array_mut)
            else {
                continue;
            };
            for record in records {
                let Some(entries) = record.get_mut("affected").and_then(Value::as_array_mut) else {
                    continue;
                };
                for entry in entries {
                    let Some(entry) = entry.as_object_mut() else {
                        continue;
                    };
                    entry.remove("versions");
                    if let Some(specific) = entry
                        .get_mut("ecosystem_specific")
                        .and_then(Value::as_object_mut)
                    {
                        specific.remove("binaries");
                    }
                }
            }
        }
    }
}

fn finding_rows(result: &Value) -> (Vec<Value>, u64, u64) {
    let mut findings = Vec::new();
    let mut package_count = 0_u64;
    for row in result["results"].as_array().into_iter().flatten() {
        // Where OSV-Scanner found the package: a package database, a lockfile,
        // or the file a module is linked into.
        let location = row
            .pointer("/source/path")
            .and_then(Value::as_str)
            .unwrap_or_default();
        let source_type = row
            .pointer("/source/type")
            .and_then(Value::as_str)
            .unwrap_or_default();
        for package in row["packages"].as_array().into_iter().flatten() {
            package_count += 1;
            let name = package
                .pointer("/package/name")
                .and_then(Value::as_str)
                .unwrap_or_default();
            let version = package
                .pointer("/package/version")
                .and_then(Value::as_str)
                .unwrap_or_default();
            let ecosystem = package
                .pointer("/package/ecosystem")
                .and_then(Value::as_str)
                .unwrap_or_default();
            let grouped = package["groups"]
                .as_array()
                .is_some_and(|groups| !groups.is_empty());
            for vulnerability in package["vulnerabilities"]
                .as_array()
                .into_iter()
                .flatten()
                .filter(|_| !grouped)
            {
                let mut ratings = vulnerability_ratings(vulnerability);
                ratings.sort();
                ratings.dedup();
                let rejected = ratings.iter().any(|rating| rating_is_rejected(rating));
                let ids = vulnerability["id"]
                    .as_str()
                    .map(str::to_owned)
                    .into_iter()
                    .collect::<Vec<_>>();
                findings.push(json!({
                    "disposition":if rejected { "rejected" } else { "accepted" },
                    "ecosystem":ecosystem,
                    "fix_state":fix_state(package, &ids),
                    "id":vulnerability["id"],
                    "location":location,
                    "package":name,
                    "ratings":ratings,
                    "rejected":rejected,
                    "source_type":source_type,
                    "version":version
                }));
            }
            // OSV-Scanner groups aliases and computes each group's maximum CVSS
            // score. Treating only `vulnerabilities` as findings would silently
            // report every scanned image as clean. Retain every group, including
            // unrated groups, and apply policy to that score and to the vendor
            // ratings of the group's own records, which a score can disagree with.
            for group in package["groups"].as_array().into_iter().flatten() {
                let ids = group["ids"]
                    .as_array()
                    .into_iter()
                    .flatten()
                    .filter_map(Value::as_str)
                    .map(str::to_owned)
                    .collect::<Vec<_>>();
                let aliases = group["aliases"]
                    .as_array()
                    .into_iter()
                    .flatten()
                    .filter_map(Value::as_str)
                    .map(str::to_owned)
                    .collect::<Vec<_>>();
                let mut ratings = group["max_severity"]
                    .as_str()
                    .filter(|severity| !severity.is_empty())
                    .map(|severity| vec![format!("scanner:{severity}")])
                    .unwrap_or_default();
                ratings.extend(
                    package["vulnerabilities"]
                        .as_array()
                        .into_iter()
                        .flatten()
                        .filter(|vulnerability| {
                            vulnerability["id"]
                                .as_str()
                                .is_some_and(|id| ids.iter().any(|group_id| group_id == id))
                        })
                        .flat_map(vulnerability_ratings),
                );
                ratings.sort();
                ratings.dedup();
                let rejected = ratings.iter().any(|rating| rating_is_rejected(rating));
                findings.push(json!({
                    "aliases":aliases,
                    "disposition":if rejected { "rejected" } else { "accepted" },
                    "ecosystem":ecosystem,
                    "fix_state":fix_state(package, &ids),
                    "id":ids.first().cloned().unwrap_or_default(),
                    "ids":ids,
                    "location":location,
                    "package":name,
                    "ratings":ratings,
                    "rejected":rejected,
                    "source_type":source_type,
                    "version":version
                }));
            }
        }
    }
    // The whole row is the last key, so equal rows are adjacent and one remains.
    findings.sort_by_cached_key(|finding| {
        let text = |key: &str| finding[key].as_str().unwrap_or_default().to_owned();
        (
            text("ecosystem"),
            text("package"),
            text("version"),
            text("location"),
            text("id"),
            finding.to_string(),
        )
    });
    findings.dedup();
    let rejected = findings
        .iter()
        .filter(|finding| finding["rejected"] == true)
        .count() as u64;
    (findings, package_count, rejected)
}

/// One scan as the gate judges it.
struct JudgedFindings {
    findings: Vec<Value>,
    package_count: u64,
    rejected: u64,
    excepted: u64,
}

/// Derive the findings of a scan result, then apply the publisher's named
/// exceptions. Only the SDK image `prismpm.lock` names can be excepted; a
/// list that does not describe that image's scan exactly is refused.
fn judged_findings(
    result: &Value,
    image: &ImageInput,
    platform: &str,
    exceptions: &ExceptionList,
    now_unix: u64,
) -> Result<JudgedFindings, PrismError> {
    let (mut findings, package_count, _) = finding_rows(result);
    let excepted = exceptions.apply(
        &mut findings,
        image.locked_sdk.then_some(platform),
        now_unix,
    )?;
    let rejected = findings
        .iter()
        .filter(|finding| finding["rejected"] == true)
        .count() as u64;
    Ok(JudgedFindings {
        findings,
        package_count,
        rejected,
        excepted,
    })
}

fn verify_image_scan(
    bytes: &[u8],
    image: &ImageInput,
    platform: &str,
    database_set_digest: &str,
    exceptions: &ExceptionList,
    now_unix: u64,
) -> Result<Value, PrismError> {
    let value: Value = serde_json::from_slice(bytes)
        .map_err(|error| PrismError::new("PP7801", format!("image scan: {error}")))?;
    let result_bytes = encode_value(&value["result"])?;
    let findings = value["findings"]
        .as_array()
        .ok_or_else(|| PrismError::new("PP7801", "cached image scan findings are absent"))?;
    if value["schema"] != IMAGE_SCAN_SCHEMA {
        return Err(PrismError::new(
            "PP7801",
            "cached image advisory scan has another record schema and must be scanned again",
        ));
    }
    if value["exception_list_digest"] != exceptions.digest()
        || value["exception_list"] != *exceptions.value()
    {
        return Err(PrismError::new(
            "PP7801",
            "cached image advisory scan was judged under another exception list and must be scanned again",
        ));
    }
    // The record's own flags decide nothing: only `result` is bound by a digest,
    // so the findings are derived from it again under today's rules, today's
    // exception list and today's date.
    let judged = judged_findings(&value["result"], image, platform, exceptions, now_unix)?;
    let index_manifest = value["index_manifest"]
        .as_str()
        .ok_or_else(|| PrismError::new("PP7801", "cached image index is absent"))?;
    if sha(index_manifest.as_bytes()) != image.digest {
        return Err(PrismError::new(
            "PP7801",
            "cached image index bytes disagree with the modeled root digest",
        ));
    }
    let index: Value = serde_json::from_str(index_manifest)
        .map_err(|error| PrismError::new("PP7801", format!("cached image index: {error}")))?;
    if !matches!(
        index["mediaType"].as_str(),
        Some(oci::OCI_INDEX | oci::DOCKER_MANIFEST_LIST)
    ) {
        return Err(PrismError::new(
            "PP7801",
            "modeled multi-platform image is not an OCI or Docker manifest index",
        ));
    }
    let selected = selected_platform_descriptor(&index, platform).ok_or_else(|| {
        PrismError::new(
            "PP7801",
            "cached image index omits the required platform descriptor",
        )
    })?;
    if value["platform_descriptor"] != selected
        || selected["digest"]
            .as_str()
            .is_none_or(|digest| digest_hex(digest).is_none())
    {
        return Err(PrismError::new(
            "PP7801",
            "cached image platform descriptor disagrees with the root index",
        ));
    }
    if value["policy"] != IMAGE_SCAN_POLICY
        || value["subject"] != image.digest
        || value["reference"] != image.reference
        || value["subject_kind"] != image.kind
        || value["platform"] != platform
        || value["database_set_digest"] != database_set_digest
        || value["result_digest"] != sha(&result_bytes)
        || *findings != judged.findings
        || value["finding_count"].as_u64() != Some(findings.len() as u64)
        || value["package_count"].as_u64() != Some(judged.package_count)
        || value["rejected_count"].as_u64() != Some(judged.rejected)
        || value["excepted_count"].as_u64() != Some(judged.excepted)
        || value["scanner_digest"]
            .as_str()
            .is_none_or(|digest| digest_hex(digest).is_none())
    {
        return Err(PrismError::new(
            "PP7801",
            "cached image advisory scan is stale, malformed, or bound to another subject",
        ));
    }
    Ok(value)
}

fn advisory_docker_environment() -> BTreeMap<String, String> {
    ["DOCKER_CONFIG", "BUILDX_CONFIG"]
        .into_iter()
        .filter_map(|name| {
            std::env::var_os(name)
                .map(|value| (name.to_owned(), value.to_string_lossy().into_owned()))
        })
        .collect()
}

fn run_advisory_docker(
    root: &Path,
    tool: &str,
    arguments: &[String],
    replacements: &[(&Path, &str)],
    timeout_seconds: &str,
    output_limit: usize,
) -> Result<crate::verification::ProcessRecord, PrismError> {
    let docker = crate::sdk::executable("docker")?;
    crate::verification::run_process_limited(
        tool,
        &docker,
        arguments,
        root,
        &advisory_docker_environment(),
        replacements,
        "PP7801",
        timeout_seconds,
        output_limit,
    )
}

/// Acquire and scan every modeled component and SDK image during the explicit online phase.
pub(crate) fn fetch_image_advisories(
    root: &Path,
    systems: &[Value],
) -> Result<Vec<Value>, PrismError> {
    let lock: Value = serde_json::from_slice(
        &std::fs::read(root.join("standards.lock"))
            .map_err(|_| PrismError::new("PP1101", "standards.lock is absent"))?,
    )
    .map_err(|error| PrismError::new("PP1101", format!("standards.lock: {error}")))?;
    let (databases, database_facts) = osv_databases(root, &lock)?;
    for required in ["Debian", "Go", "Ubuntu", "npm"] {
        if !databases.iter().any(|(ecosystem, _)| ecosystem == required) {
            return Err(PrismError::new(
                "PP7801",
                format!("locked OSV database set omits required {required} coverage"),
            ));
        }
    }
    let database_set_digest = sha(&encode_value(&database_facts)?);
    let exceptions = ExceptionList::shipped()?;
    let now_unix = unix_now()?;
    let images = required_image_inputs(root, systems)?;
    let scanner = crate::sdk::executable("osv-scanner")?;
    let scan_workspace = OsvScanWorkspace::new(root)?;
    stage_osv_databases(scan_workspace.home.path(), &databases)?;
    let mut scan_env = scan_workspace.environment.clone();
    if let Some(value) = std::env::var_os("DOCKER_CONFIG") {
        scan_env.insert(
            "DOCKER_CONFIG".to_owned(),
            value.to_string_lossy().into_owned(),
        );
    }
    let mut records = Vec::new();
    for image in images {
        let index_record = run_advisory_docker(
            root,
            "docker-image-index",
            &[
                "buildx".to_owned(),
                "imagetools".to_owned(),
                "inspect".to_owned(),
                "--raw".to_owned(),
                image.reference.clone(),
            ],
            &[(root, "$PROJECT")],
            "120s",
            16 * 1024 * 1024,
        )?;
        if sha(index_record.stdout.as_bytes()) != image.digest {
            return Err(PrismError::new(
                "PP7801",
                "remote image index bytes disagree with the modeled root digest",
            ));
        }
        let index: Value = serde_json::from_str(&index_record.stdout)
            .map_err(|error| PrismError::new("PP7801", format!("image index: {error}")))?;
        if !matches!(
            index["mediaType"].as_str(),
            Some(oci::OCI_INDEX | oci::DOCKER_MANIFEST_LIST)
        ) {
            return Err(PrismError::new(
                "PP7801",
                "required image is not a multi-platform manifest index",
            ));
        }
        let repository = image
            .reference
            .rsplit_once('@')
            .map(|(repository, _)| repository)
            .ok_or_else(|| PrismError::new("PP7801", "image reference omits its root digest"))?;
        for (platform, architecture) in IMAGE_PLATFORMS {
            let platform_descriptor =
                selected_platform_descriptor(&index, platform).ok_or_else(|| {
                    PrismError::new(
                        "PP7801",
                        format!("image index omits required {platform} descriptor"),
                    )
                })?;
            let platform_digest = platform_descriptor["digest"]
                .as_str()
                .filter(|digest| digest_hex(digest).is_some())
                .ok_or_else(|| PrismError::new("PP7801", "platform digest is malformed"))?;
            let platform_reference = format!("{repository}@{platform_digest}");
            let destination = image_scan_path(root, &image, architecture);
            if destination.is_file() {
                let bytes = std::fs::read(&destination)
                    .map_err(|error| PrismError::new("PP7801", format!("image scan: {error}")))?;
                records.push(verify_image_scan(
                    &bytes,
                    &image,
                    platform,
                    &database_set_digest,
                    &exceptions,
                    now_unix,
                )?);
                continue;
            }
            std::fs::create_dir_all(destination.parent().expect("scan cache parent"))
                .map_err(|error| PrismError::new("PP7801", format!("image scan cache: {error}")))?;
            run_advisory_docker(
                root,
                "docker-pull-advisory-subject",
                &[
                    "image".to_owned(),
                    "pull".to_owned(),
                    "--platform".to_owned(),
                    platform.to_owned(),
                    platform_reference.clone(),
                ],
                &[(root, "$PROJECT")],
                "900s",
                4 * 1024 * 1024,
            )?;
            let inspected = run_advisory_docker(
                root,
                "docker-inspect-advisory-subject",
                &[
                    "image".to_owned(),
                    "inspect".to_owned(),
                    platform_reference.clone(),
                ],
                &[(root, "$PROJECT")],
                "60s",
                4 * 1024 * 1024,
            )?;
            let inspected: Value = serde_json::from_str(&inspected.stdout)
                .map_err(|error| PrismError::new("PP7801", format!("image inspect: {error}")))?;
            let inspected = inspected
                .as_array()
                .and_then(|rows| rows.first())
                .ok_or_else(|| {
                    PrismError::new("PP7801", "image inspect did not return one subject")
                })?;
            if inspected["Architecture"] != architecture
                || inspected["RepoDigests"].as_array().is_none_or(|digests| {
                    !digests.iter().any(|digest| digest == &platform_reference)
                })
            {
                return Err(PrismError::new(
                    "PP7801",
                    "pulled image platform or root digest disagrees with the lock",
                ));
            }
            let archive = tempfile::Builder::new()
                .suffix(".tar")
                .tempfile_in(destination.parent().expect("scan cache parent"))
                .map_err(|error| PrismError::new("PP7801", format!("image archive: {error}")))?;
            let archive_path = archive.path().to_path_buf();
            run_advisory_docker(
                root,
                "docker-save-advisory-subject",
                &[
                    "image".to_owned(),
                    "save".to_owned(),
                    "--output".to_owned(),
                    archive_path.to_string_lossy().into_owned(),
                    platform_reference,
                ],
                &[(&archive_path, "$IMAGE_ARCHIVE"), (root, "$PROJECT")],
                "900s",
                4 * 1024 * 1024,
            )?;
            let scan = crate::verification::run_process_limited_allowed(
                "osv-image-scan",
                &scanner,
                &[
                    "scan".to_owned(),
                    "image".to_owned(),
                    "--archive".to_owned(),
                    archive_path.to_string_lossy().into_owned(),
                    "--offline".to_owned(),
                    "--offline-vulnerabilities".to_owned(),
                    "--format".to_owned(),
                    "json".to_owned(),
                    "--all-packages".to_owned(),
                    "--verbosity".to_owned(),
                    "error".to_owned(),
                ],
                root,
                &scan_env,
                &scan_workspace.replacements(root, Some(&archive_path)),
                "PP7801",
                "900s",
                IMAGE_SCAN_OUTPUT_LIMIT,
                &[0, 1],
            )?;
            let mut result: Value = serde_json::from_str(&scan.stdout)
                .map_err(|error| PrismError::new("PP7801", format!("OSV image result: {error}")))?;
            // The record binds the result as it is kept, which is what every
            // later judgement reads.
            drop_unread_enumerations(&mut result);
            let judged = judged_findings(&result, &image, platform, &exceptions, now_unix)?;
            if judged.package_count == 0 {
                return Err(PrismError::new(
                    "PP7801",
                    "OSV image scan found no packages and cannot establish coverage",
                ));
            }
            let result_digest = sha(&encode_value(&result)?);
            let value = json!({
                "database_set":database_facts,
                "database_set_digest":database_set_digest,
                "excepted_count":judged.excepted,
                "exception_list":exceptions.value(),
                "exception_list_digest":exceptions.digest(),
                "finding_count":judged.findings.len(),
                "findings":judged.findings,
                "index_manifest":index_record.stdout.clone(),
                "package_count":judged.package_count,
                "platform":platform,
                "platform_descriptor":platform_descriptor,
                "policy":IMAGE_SCAN_POLICY,
                "reference":image.reference,
                "rejected_count":judged.rejected,
                "result":result,
                "result_digest":result_digest,
                "scanner_digest":format!("sha256:{}",scan.executable_sha256),
                "schema":IMAGE_SCAN_SCHEMA,
                "subject":image.digest,
                "subject_kind":image.kind
            });
            let bytes = encode_value(&value)?;
            let mut staging = tempfile::Builder::new()
                .prefix("scan-")
                .tempfile_in(destination.parent().expect("scan cache parent"))
                .map_err(|error| PrismError::new("PP7801", format!("image scan cache: {error}")))?;
            use std::io::Write as _;
            staging
                .write_all(&bytes)
                .and_then(|()| staging.as_file().sync_all())
                .map_err(|error| PrismError::new("PP7801", format!("image scan cache: {error}")))?;
            staging
                .persist(&destination)
                .map_err(|error| PrismError::new("PP7801", format!("image scan cache: {error}")))?;
            records.push(verify_image_scan(
                &bytes,
                &image,
                platform,
                &database_set_digest,
                &exceptions,
                now_unix,
            )?);
        }
    }
    records.sort_by(|left, right| {
        (left["reference"].as_str(), left["platform"].as_str())
            .cmp(&(right["reference"].as_str(), right["platform"].as_str()))
    });
    Ok(records)
}

pub(crate) fn scan_vulnerabilities(
    root: &Path,
    systems: &[Value],
) -> Result<VulnerabilityScan, PrismError> {
    let lock: Value = serde_json::from_slice(
        &std::fs::read(root.join("standards.lock"))
            .map_err(|_| PrismError::new("PP1101", "standards.lock is absent"))?,
    )
    .map_err(|error| PrismError::new("PP1101", format!("standards.lock: {error}")))?;
    let database_expires_unix = checked_osv_expiry(&lock)?;
    let database = lock["authorities"]
        .as_array()
        .into_iter()
        .flatten()
        .find(|row| row["canonical_id"] == "gs://osv-vulnerabilities/crates.io/all.zip")
        .ok_or_else(|| PrismError::new("PP7801", "locked OSV database is absent"))?;
    let (databases, database_facts) = osv_databases(root, &lock)?;
    let database_set_digest = sha(&encode_value(&database_facts)?);
    let (cargo, dependency_relationships, mut unresolved_licenses) = cargo_inventory(root)?;
    let inventory = locked_inventory(root, cargo, &mut unresolved_licenses)?;
    let source_secret_scan = source_secret_scan(root)?;
    let package_count = inventory
        .iter()
        .filter(|item| item.kind == "cargo-package")
        .count() as u64;
    let lockfile = root.join("Cargo.lock");
    let workspace = OsvScanWorkspace::new(root)?;
    stage_osv_databases(workspace.home.path(), &databases)?;
    let scanner = crate::sdk::executable("osv-scanner")?;
    let record = crate::verification::run_process_limited(
        "osv-scanner",
        &scanner,
        &[
            "scan".to_owned(),
            "source".to_owned(),
            "--lockfile".to_owned(),
            lockfile.to_string_lossy().into_owned(),
            "--offline".to_owned(),
            "--offline-vulnerabilities".to_owned(),
            "--format".to_owned(),
            "json".to_owned(),
            "--all-packages".to_owned(),
            "--verbosity".to_owned(),
            "error".to_owned(),
        ],
        root,
        &workspace.environment,
        &workspace.replacements(root, None),
        "PP7801",
        "120s",
        16 * 1024 * 1024,
    )?;
    let mut result: Value = serde_json::from_str(&record.stdout)
        .map_err(|error| PrismError::new("PP7801", format!("OSV result: {error}")))?;
    for row in result["results"].as_array_mut().into_iter().flatten() {
        if row["source"]["path"].is_string() {
            row["source"]["path"] = Value::String("Cargo.lock".to_owned());
        }
    }
    let vulnerability_count = result["results"]
        .as_array()
        .into_iter()
        .flatten()
        .flat_map(|row| row["packages"].as_array().into_iter().flatten())
        .flat_map(|row| row["vulnerabilities"].as_array().into_iter().flatten())
        .count();
    if vulnerability_count != 0 {
        return Err(PrismError::new(
            "PP7801",
            format!("OSV policy rejected {vulnerability_count} known vulnerabilities"),
        ));
    }
    let result_bytes = encode_value(&result)?;
    let mut image_scans = Vec::new();
    let mut image_package_count = 0_u64;
    let mut image_finding_count = 0_u64;
    let mut image_rejected_count = 0_u64;
    let mut image_excepted_count = 0_u64;
    let exceptions = ExceptionList::shipped()?;
    let now_unix = unix_now()?;
    for image in required_image_inputs(root, systems)? {
        for (platform, architecture) in IMAGE_PLATFORMS {
            let path = image_scan_path(root, &image, architecture);
            let bytes = std::fs::read(&path).map_err(|_| {
                PrismError::new(
                    "PP7801",
                    format!(
                        "locked advisory scan is absent for {} {platform}",
                        image.reference
                    ),
                )
            })?;
            let scan = verify_image_scan(
                &bytes,
                &image,
                platform,
                &database_set_digest,
                &exceptions,
                now_unix,
            )?;
            let rejected = scan["rejected_count"].as_u64().unwrap_or(u64::MAX);
            image_excepted_count = image_excepted_count
                .saturating_add(scan["excepted_count"].as_u64().unwrap_or_default());
            image_package_count = image_package_count
                .saturating_add(scan["package_count"].as_u64().unwrap_or_default());
            image_finding_count = image_finding_count
                .saturating_add(scan["finding_count"].as_u64().unwrap_or_default());
            image_rejected_count = image_rejected_count.saturating_add(rejected);
            image_scans.push(json!({
                "database_set_digest":scan["database_set_digest"],
                "excepted_count":scan["excepted_count"],
                "exception_list_digest":scan["exception_list_digest"],
                "finding_count":scan["finding_count"],
                "findings":scan["findings"],
                "package_count":scan["package_count"],
                "platform":scan["platform"],
                "policy":scan["policy"],
                "reference":scan["reference"],
                "rejected_count":scan["rejected_count"],
                "result_digest":scan["result_digest"],
                "scanner_digest":scan["scanner_digest"],
                "subject":scan["subject"],
                "subject_kind":scan["subject_kind"]
            }));
        }
    }
    if image_rejected_count != 0 {
        return Err(PrismError::new(
            "PP7801",
            format!(
                "image advisory policy rejected {image_rejected_count} high or critical findings"
            ),
        ));
    }
    image_scans.sort_by(|left, right| {
        (left["reference"].as_str(), left["platform"].as_str())
            .cmp(&(right["reference"].as_str(), right["platform"].as_str()))
    });
    Ok(VulnerabilityScan {
        database_expires_unix,
        database_edition: format!(
            "{} databases through {}",
            database_facts.as_array().map_or(0, Vec::len),
            database["edition"].as_str().unwrap_or_default()
        ),
        database_source: database_facts,
        result,
        result_digest: sha(&result_bytes),
        package_count,
        inventory,
        dependency_relationships,
        unresolved_licenses,
        source_secret_scan,
        image_scans,
        image_package_count,
        image_finding_count,
        image_rejected_count,
        image_excepted_count,
        image_exception_list: exceptions.value().clone(),
        image_exception_list_digest: exceptions.digest().to_owned(),
    })
}

/// Inputs objectively known by the build platform for SLSA provenance.
#[derive(Debug, Clone)]
pub struct ProvenanceInputs {
    /// Stable artifact name placed in the in-toto subject.
    pub subject_name: String,
    /// Exact `sha256:` OCI subject digest.
    pub subject_digest: String,
    /// URI identifying the builder implementation.
    pub builder_id: String,
    /// Build-platform invocation identifier.
    pub invocation_id: String,
    /// Canonical source-repository URI.
    pub source_uri: String,
    /// Exact source revision supplied to the builder.
    pub source_revision: String,
    /// Public, canonical build parameters; secrets must not appear here.
    pub external_parameters: Value,
    /// Resolved dependency URI and `sha256:` digest pairs.
    pub dependencies: Vec<(String, String)>,
}

/// Build a canonical in-toto Statement v1 with a SLSA provenance v1 predicate.
pub fn provenance_statement(inputs: &ProvenanceInputs) -> Result<Vec<u8>, PrismError> {
    let subject = digest_hex(&inputs.subject_digest)
        .ok_or_else(|| PrismError::new("PP7401", "provenance subject digest is malformed"))?;
    if inputs.subject_name.is_empty()
        || inputs.builder_id.is_empty()
        || inputs.source_uri.is_empty()
        || inputs.source_revision.is_empty()
        || !inputs.external_parameters.is_object()
        || inputs.dependencies.is_empty()
    {
        return Err(PrismError::new(
            "PP7401",
            "provenance omits subject, builder, source, parameters, or dependencies",
        ));
    }
    let mut dependencies = inputs
        .dependencies
        .iter()
        .map(|(uri, digest)| {
            let digest = digest_hex(digest).ok_or_else(|| {
                PrismError::new("PP7401", "provenance dependency digest is malformed")
            })?;
            Ok(json!({"digest":{"sha256":digest},"uri":uri}))
        })
        .collect::<Result<Vec<_>, PrismError>>()?;
    dependencies.push(json!({
        "digest":{"gitCommit":inputs.source_revision},
        "uri":inputs.source_uri
    }));
    dependencies.sort_by_key(|left| left.to_string());
    dependencies.dedup();
    encode_value(&json!({
        "_type":INTOTO_STATEMENT_V1,
        "predicate":{
            "buildDefinition":{
                "buildType":PRISM_BUILD_TYPE,
                "externalParameters":inputs.external_parameters,
                "internalParameters":{},
                "resolvedDependencies":dependencies
            },
            "runDetails":{
                "builder":{"id":inputs.builder_id},
                "metadata":{"invocationId":inputs.invocation_id}
            }
        },
        "predicateType":SLSA_PROVENANCE_V1,
        "subject":[{"digest":{"sha256":subject},"name":inputs.subject_name}]
    }))
}

/// Closed production promotion policy evaluated after external signature verification.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct PromotionPolicy {
    /// Policy contract identifier.
    pub schema: String,
    /// Exact release subject name.
    pub subject_name: String,
    /// Exact release `sha256:` digest.
    pub release_digest: String,
    /// Trusted SLSA builder URI.
    pub builder_id: String,
    /// Trusted source repository URI.
    pub source_uri: String,
    /// Exact accepted source revision.
    pub source_revision: String,
    /// Exact external build parameters.
    pub external_parameters: Value,
    /// Required resolved dependency URI and `sha256:` digest pairs.
    pub required_dependencies: Vec<(String, String)>,
    /// Trusted OIDC issuer.
    pub issuer: String,
    /// Trusted certificate identity subject.
    pub identity_subject: String,
    /// Trusted repository claim.
    pub repository: String,
    /// Trusted workflow claim.
    pub workflow: String,
    /// Trusted Git ref claim.
    pub git_ref: String,
    /// Trusted deployment environment claim.
    pub environment: String,
    /// Whether the verifier must prove transparency-log inclusion.
    pub require_transparency_log: bool,
    /// Whether local/unhosted provenance must be rejected.
    pub require_hosted_build: bool,
    /// Exact digest of the canonical Sigstore trusted-root JSON.
    pub trusted_root_digest: String,
}

fn github_environment(name: &str) -> Result<(), PrismError> {
    if name.is_empty()
        || name.len() > 255
        || name.chars().any(char::is_control)
        || name.trim() != name
    {
        return Err(PrismError::new(
            "PP7401",
            "production promotion environment is empty or malformed",
        ));
    }
    Ok(())
}

fn github_identity(name: &str) -> Result<String, PrismError> {
    std::env::var(name).map_err(|_| {
        PrismError::new(
            "PP7401",
            format!("prepare-promotion requires the GitHub Actions {name} identity fact"),
        )
    })
}

fn exact_sha256(value: &str) -> bool {
    digest_hex(value).is_some_and(|hex| {
        hex.len() == 64
            && hex
                .bytes()
                .all(|byte| byte.is_ascii_digit() || (b'a'..=b'f').contains(&byte))
    })
}

fn existing_promotion_materialization(
    destination: &Path,
    policy_bytes: &[u8],
    trusted_root_bytes: &[u8],
) -> Result<bool, PrismError> {
    let Ok(metadata) = std::fs::symlink_metadata(destination) else {
        return Ok(false);
    };
    if !metadata.is_dir() || metadata.file_type().is_symlink() {
        return Err(PrismError::new(
            "PP7401",
            "promotion materialization destination is not a real directory",
        ));
    }
    let mut names = std::fs::read_dir(destination)
        .map_err(|error| PrismError::new("PP7401", format!("promotion materialization: {error}")))?
        .map(|entry| {
            entry.map(|entry| entry.file_name()).map_err(|error| {
                PrismError::new("PP7401", format!("promotion materialization: {error}"))
            })
        })
        .collect::<Result<Vec<_>, _>>()?;
    names.sort();
    let expected_names = vec![
        std::ffi::OsString::from("policy.json"),
        std::ffi::OsString::from("trusted-root.json"),
    ];
    if names != expected_names {
        return Err(PrismError::new(
            "PP7401",
            "existing promotion materialization has unexpected content",
        ));
    }
    for (name, expected) in [
        ("policy.json", policy_bytes),
        ("trusted-root.json", trusted_root_bytes),
    ] {
        let path = destination.join(name);
        let metadata = std::fs::symlink_metadata(&path).map_err(|error| {
            PrismError::new("PP7401", format!("promotion materialization: {error}"))
        })?;
        if !metadata.is_file()
            || metadata.file_type().is_symlink()
            || std::fs::read(&path).map_err(|error| {
                PrismError::new("PP7401", format!("promotion materialization: {error}"))
            })? != expected
        {
            return Err(PrismError::new(
                "PP7401",
                "existing promotion materialization differs from authoritative evidence",
            ));
        }
    }
    Ok(true)
}

/// Derive and atomically materialize the closed production policy from the
/// verified release provenance and ambient GitHub Actions identity. Consumers
/// do not author or vendor either trust material or release policy.
pub fn prepare_promotion(
    root: &Path,
    release_digest: &str,
    environment: &str,
) -> Result<PromotionPolicy, PrismError> {
    if !exact_sha256(release_digest) {
        return Err(PrismError::new("PP7401", "release digest is malformed"));
    }
    github_environment(environment)?;
    if github_identity("GITHUB_ACTIONS")?.as_str() != "true"
        || github_identity("RUNNER_ENVIRONMENT")?.as_str() != "github-hosted"
    {
        return Err(PrismError::new(
            "PP7401",
            "production promotion policy may be prepared only by a GitHub-hosted Actions job",
        ));
    }
    let repository = github_identity("GITHUB_REPOSITORY")?;
    let workflow = github_identity("GITHUB_WORKFLOW")?;
    let workflow_ref = github_identity("GITHUB_WORKFLOW_REF")?;
    let git_ref = github_identity("GITHUB_REF")?;
    let source_revision = github_identity("GITHUB_SHA")?;
    if repository.split('/').count() != 2
        || repository.split('/').any(str::is_empty)
        || repository.chars().any(char::is_whitespace)
        || workflow.is_empty()
        || workflow.chars().any(char::is_control)
        || !matches!(source_revision.len(), 40 | 64)
        || !source_revision
            .bytes()
            .all(|byte| byte.is_ascii_digit() || (b'a'..=b'f').contains(&byte))
        || !(git_ref.starts_with("refs/heads/") || git_ref.starts_with("refs/tags/"))
    {
        return Err(PrismError::new(
            "PP7401",
            "GitHub repository, workflow, ref, or source revision identity is malformed",
        ));
    }
    let expected_workflow_prefix = format!("{repository}/.github/workflows/");
    let expected_workflow_suffix = format!("@{git_ref}");
    if !workflow_ref.starts_with(&expected_workflow_prefix)
        || !workflow_ref.ends_with(&expected_workflow_suffix)
        || workflow_ref
            [expected_workflow_prefix.len()..workflow_ref.len() - expected_workflow_suffix.len()]
            .is_empty()
    {
        return Err(PrismError::new(
            "PP7401",
            "GITHUB_WORKFLOW_REF is not the current repository workflow at GITHUB_REF",
        ));
    }

    let statement = oci::singleton_referrer_evidence(root, release_digest, oci::INTOTO)?;
    if statement["_type"] != INTOTO_STATEMENT_V1
        || statement["predicateType"] != SLSA_PROVENANCE_V1
        || statement.pointer("/predicate/buildDefinition/buildType")
            != Some(&json!(PRISM_BUILD_TYPE))
    {
        return Err(PrismError::new(
            "PP7401",
            "release provenance is not the supported in-toto/SLSA build statement",
        ));
    }
    let subjects = statement["subject"]
        .as_array()
        .ok_or_else(|| PrismError::new("PP7401", "release provenance subject is absent"))?;
    if subjects.len() != 1
        || subjects[0]
            .pointer("/digest/sha256")
            .and_then(Value::as_str)
            != digest_hex(release_digest)
    {
        return Err(PrismError::new(
            "PP7401",
            "release provenance is not bound to the one requested subject",
        ));
    }
    let subject_name = subjects[0]["name"]
        .as_str()
        .filter(|value| !value.is_empty())
        .ok_or_else(|| PrismError::new("PP7401", "release provenance subject name is absent"))?
        .to_owned();
    let builder_id = statement
        .pointer("/predicate/runDetails/builder/id")
        .and_then(Value::as_str)
        .filter(|value| !value.is_empty())
        .ok_or_else(|| PrismError::new("PP7401", "release provenance builder is absent"))?
        .to_owned();
    let external_parameters = statement
        .pointer("/predicate/buildDefinition/externalParameters")
        .filter(|value| value.is_object())
        .ok_or_else(|| PrismError::new("PP7401", "release provenance parameters are absent"))?
        .clone();
    let dependencies = statement
        .pointer("/predicate/buildDefinition/resolvedDependencies")
        .and_then(Value::as_array)
        .filter(|values| !values.is_empty())
        .ok_or_else(|| PrismError::new("PP7401", "release provenance dependencies are absent"))?;
    let mut source = None;
    let mut required_dependencies = Vec::new();
    for dependency in dependencies {
        let uri = dependency["uri"]
            .as_str()
            .filter(|value| !value.is_empty())
            .ok_or_else(|| PrismError::new("PP7401", "provenance dependency URI is absent"))?;
        let digest = dependency["digest"]
            .as_object()
            .ok_or_else(|| PrismError::new("PP7401", "provenance dependency digest is absent"))?;
        if digest.len() != 1 {
            return Err(PrismError::new(
                "PP7401",
                "provenance dependencies must have exactly one supported digest",
            ));
        }
        if let Some(revision) = digest.get("gitCommit").and_then(Value::as_str) {
            if source
                .replace((uri.to_owned(), revision.to_owned()))
                .is_some()
            {
                return Err(PrismError::new(
                    "PP7401",
                    "release provenance has more than one source dependency",
                ));
            }
        } else if let Some(hex) = digest.get("sha256").and_then(Value::as_str) {
            let value = format!("sha256:{hex}");
            if !exact_sha256(&value) {
                return Err(PrismError::new(
                    "PP7401",
                    "provenance dependency sha256 is malformed",
                ));
            }
            required_dependencies.push((uri.to_owned(), value));
        } else {
            return Err(PrismError::new(
                "PP7401",
                "release provenance uses an unsupported dependency digest",
            ));
        }
    }
    let (source_uri, provenance_revision) = source.ok_or_else(|| {
        PrismError::new(
            "PP7401",
            "release provenance has no exact source dependency",
        )
    })?;
    let expected_source_uri = format!("https://github.com/{repository}");
    if source_uri != expected_source_uri || provenance_revision != source_revision {
        return Err(PrismError::new(
            "PP7401",
            "release provenance source does not match the current GitHub repository and revision",
        ));
    }
    required_dependencies.sort();
    if required_dependencies.is_empty()
        || required_dependencies
            .windows(2)
            .any(|rows| rows[0] == rows[1])
    {
        return Err(PrismError::new(
            "PP7401",
            "release provenance dependency closure is empty or ambiguous",
        ));
    }

    let trusted_root: Value = serde_json::from_slice(SIGSTORE_TRUSTED_ROOT).map_err(|error| {
        PrismError::new("PP7401", format!("embedded Sigstore trusted root: {error}"))
    })?;
    let trusted_root_bytes = encode_value(&trusted_root)?;
    if trusted_root_bytes != SIGSTORE_TRUSTED_ROOT {
        return Err(PrismError::new(
            "PP7401",
            "embedded Sigstore trusted root is not canonical JSON",
        ));
    }
    let policy = PromotionPolicy {
        schema: "prismpm/promotion-policy/1".to_owned(),
        subject_name,
        release_digest: release_digest.to_owned(),
        builder_id,
        source_uri,
        source_revision,
        external_parameters,
        required_dependencies,
        issuer: GITHUB_ACTIONS_ISSUER.to_owned(),
        identity_subject: format!("https://github.com/{workflow_ref}"),
        repository,
        workflow,
        git_ref,
        environment: environment.to_owned(),
        require_transparency_log: true,
        require_hosted_build: true,
        trusted_root_digest: sha(&trusted_root_bytes),
    };
    validate_provenance_policy(&statement, None, &policy).or_else(|error| {
        // The policy must close over provenance before signature material exists.
        if error.message == "unsigned development evidence cannot be promoted" {
            Ok(json!({}))
        } else {
            Err(error)
        }
    })?;
    let policy_bytes = encode_value(
        &serde_json::to_value(&policy)
            .map_err(|error| PrismError::new("PP9001", format!("promotion policy: {error}")))?,
    )?;
    let promotion_root = root.join(".prism/promotion");
    if let Ok(metadata) = std::fs::symlink_metadata(&promotion_root) {
        if !metadata.is_dir() || metadata.file_type().is_symlink() {
            return Err(PrismError::new(
                "PP7401",
                "promotion materialization root is not a real directory",
            ));
        }
    } else {
        std::fs::create_dir_all(&promotion_root).map_err(|error| {
            PrismError::new("PP7401", format!("promotion materialization: {error}"))
        })?;
    }
    let destination =
        promotion_root.join(digest_hex(release_digest).expect("validated release digest"));
    if !existing_promotion_materialization(&destination, &policy_bytes, &trusted_root_bytes)? {
        let staging = tempfile::Builder::new()
            .prefix(".promotion-")
            .tempdir_in(&promotion_root)
            .map_err(|error| {
                PrismError::new("PP7401", format!("promotion materialization: {error}"))
            })?;
        std::fs::write(staging.path().join("policy.json"), &policy_bytes)
            .and_then(|()| {
                std::fs::write(
                    staging.path().join("trusted-root.json"),
                    &trusted_root_bytes,
                )
            })
            .map_err(|error| {
                PrismError::new("PP7401", format!("promotion materialization: {error}"))
            })?;
        let staged = staging.keep();
        if let Err(error) = std::fs::rename(&staged, &destination) {
            let _ = std::fs::remove_dir_all(&staged);
            if !existing_promotion_materialization(
                &destination,
                &policy_bytes,
                &trusted_root_bytes,
            )? {
                return Err(PrismError::new(
                    "PP7401",
                    format!("publish promotion materialization: {error}"),
                ));
            }
        }
    }
    Ok(policy)
}

/// Identity facts returned by an external Cosign certificate and Rekor verifier.
///
/// Constructing this value is not signature verification. Callers must populate it
/// only from successful cryptographic verification of the exact release subject.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct VerifiedSignature {
    /// Cryptographically verified artifact subject digest.
    pub subject_digest: String,
    /// Certificate OIDC issuer.
    pub issuer: String,
    /// Certificate subject/SAN identity.
    pub identity_subject: String,
    /// Signed repository workflow claim.
    pub repository: String,
    /// Signed workflow-path claim.
    pub workflow: String,
    /// Signed source-ref claim.
    pub git_ref: String,
    /// Signed protected-environment claim.
    pub environment: String,
    /// True only after transparency inclusion and consistency verification.
    pub transparency_verified: bool,
    /// True only for the accepted hosted build execution.
    pub hosted_build: bool,
}

/// Canonical outcome from exact-subject Cosign verification and OCI attachment.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct SignatureResult {
    /// Result contract identifier.
    pub schema: String,
    /// Exact signed release digest.
    pub release_digest: String,
    /// Digest of the stored Sigstore bundle document.
    pub bundle_digest: String,
    /// Same-subject OCI signature-referrer digest.
    pub signature_referrer: String,
    /// True only after Cosign and certificate policy both accepted the bundle.
    pub verified: bool,
}

/// Canonical outcome from signing one exact deployment-evidence document.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct EvidenceSignatureResult {
    /// Result contract identifier.
    pub schema: String,
    /// Exact release to which the evidence is attached.
    pub release_digest: String,
    /// Number of exact deployment-evidence referrers covered.
    pub evidence_count: usize,
    /// Digest of the canonical deployment-evidence closure that was signed.
    pub evidence_closure_digest: String,
    /// Digest of the stored Sigstore bundle document.
    pub bundle_digest: String,
    /// OCI manifest digest of the verified evidence-signature referrer.
    pub signature_referrer: String,
    /// True only after Cosign and the closed identity policy accepted the bundle.
    pub verified: bool,
}

/// Canonical outcome from one signed, immediate promotion transition.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct PromotionResult {
    /// Result contract identifier.
    pub schema: String,
    /// Exact release digest preserved by the transition.
    pub release_digest: String,
    /// Previous release status.
    pub from: String,
    /// Newly accepted release status.
    pub to: String,
    /// Same-subject OCI promotion-referrer digest.
    pub promotion_referrer: String,
    /// Digest of the signed canonical promotion statement.
    pub statement_digest: String,
    /// True only after release and transition signatures passed policy.
    pub verified: bool,
}

/// Load a canonical closed promotion policy document.
pub fn load_promotion_policy(path: &Path) -> Result<PromotionPolicy, PrismError> {
    let (value, canonical) = read_json_document(path, "promotion policy")?;
    let observed = std::fs::read(path)
        .map_err(|error| PrismError::new("PP7401", format!("promotion policy: {error}")))?;
    if observed != canonical {
        return Err(PrismError::new(
            "PP7401",
            "promotion policy must be canonical JSON",
        ));
    }
    serde_json::from_value(value)
        .map_err(|error| PrismError::new("PP7401", format!("promotion policy: {error}")))
}

fn read_json_document(path: &Path, role: &str) -> Result<(Value, Vec<u8>), PrismError> {
    let metadata = std::fs::symlink_metadata(path)
        .map_err(|error| PrismError::new("PP7401", format!("{role}: {error}")))?;
    if !metadata.file_type().is_file()
        || metadata.file_type().is_symlink()
        || metadata.len() > 16_777_216
    {
        return Err(PrismError::new(
            "PP7401",
            format!("{role} must be a regular JSON file no larger than 16 MiB"),
        ));
    }
    let bytes = std::fs::read(path)
        .map_err(|error| PrismError::new("PP7401", format!("{role}: {error}")))?;
    let value: Value = serde_json::from_slice(&bytes)
        .map_err(|error| PrismError::new("PP7401", format!("{role}: {error}")))?;
    let canonical = encode_value(&value)?;
    Ok((value, canonical))
}

fn der_utf8(value: &[u8]) -> Option<String> {
    if value.first() != Some(&0x0c) {
        return None;
    }
    let first = *value.get(1)?;
    let (length, offset) = if first & 0x80 == 0 {
        (usize::from(first), 2)
    } else {
        let count = usize::from(first & 0x7f);
        if count == 0 || count > std::mem::size_of::<usize>() || value.len() < 2 + count {
            return None;
        }
        let mut length = 0_usize;
        for byte in &value[2..2 + count] {
            length = length.checked_mul(256)?.checked_add(usize::from(*byte))?;
        }
        (length, 2 + count)
    };
    let bytes = value.get(offset..offset.checked_add(length)?)?;
    (offset + length == value.len())
        .then(|| std::str::from_utf8(bytes).ok().map(str::to_owned))
        .flatten()
}

fn bundle_certificate_claims(bundle: &Value) -> Result<BTreeMap<String, String>, PrismError> {
    if bundle["mediaType"] != SIGSTORE_BUNDLE_V03
        || bundle
            .pointer("/verificationMaterial/tlogEntries")
            .and_then(Value::as_array)
            .is_none_or(Vec::is_empty)
    {
        return Err(PrismError::new(
            "PP7401",
            "Cosign requires a standard v0.3 bundle with transparency-log evidence",
        ));
    }
    let encoded = bundle
        .pointer("/verificationMaterial/certificate/rawBytes")
        .and_then(Value::as_str)
        .ok_or_else(|| PrismError::new("PP7401", "Sigstore bundle certificate is absent"))?;
    let der = base64::engine::general_purpose::STANDARD
        .decode(encoded)
        .map_err(|_| PrismError::new("PP7401", "Sigstore bundle certificate is malformed"))?;
    let (remaining, certificate) = parse_x509_certificate(&der)
        .map_err(|_| PrismError::new("PP7401", "Sigstore bundle X.509 certificate is malformed"))?;
    if !remaining.is_empty() {
        return Err(PrismError::new(
            "PP7401",
            "Sigstore bundle certificate has trailing bytes",
        ));
    }
    let mut claims = BTreeMap::new();
    for extension in certificate.extensions() {
        let oid = extension.oid.to_id_string();
        if [
            FULCIO_ISSUER,
            FULCIO_RUNNER_ENVIRONMENT,
            FULCIO_DEPLOYMENT_ENVIRONMENT,
        ]
        .contains(&oid.as_str())
        {
            let value = der_utf8(extension.value).ok_or_else(|| {
                PrismError::new(
                    "PP7401",
                    format!("Fulcio certificate extension {oid} is malformed"),
                )
            })?;
            if claims.insert(oid, value).is_some() {
                return Err(PrismError::new(
                    "PP7401",
                    "Fulcio certificate contains a duplicate policy extension",
                ));
            }
        }
    }
    Ok(claims)
}

fn checked_cosign() -> Result<PathBuf, PrismError> {
    captured_cosign().map(|(path, _)| path)
}

fn cosign_pin(size: u64) -> Result<(usize, &'static str), PrismError> {
    match size {
        size if size == COSIGN_AMD64_BYTES as u64 => Ok((COSIGN_AMD64_BYTES, COSIGN_AMD64_SHA256)),
        size if size == COSIGN_ARM64_BYTES as u64 => Ok((COSIGN_ARM64_BYTES, COSIGN_ARM64_SHA256)),
        _ => Err(PrismError::new(
            "PP7401",
            "SDK Cosign executable size is not the pinned 3.1.7 release",
        )),
    }
}

fn captured_cosign() -> Result<(PathBuf, Vec<u8>), PrismError> {
    let executable = crate::sdk::executable("cosign").map_err(|error| {
        PrismError::new(
            "PP7401",
            format!("Cosign 3.1.7 is unavailable: {}", error.message),
        )
    })?;
    let resolved = executable
        .canonicalize()
        .map_err(|error| PrismError::new("PP7401", format!("resolve Cosign 3.1.7: {error}")))?;
    let failure = |error| PrismError::new("PP7401", format!("read Cosign 3.1.7: {error}"));
    let mut file = crate::sdk::ExecutableFile::open(&resolved).map_err(failure)?;
    let (length, expected) = cosign_pin(file.len())?;
    let bytes = file.read_exact_bytes(length).map_err(failure)?;
    if format!("{:x}", Sha256::digest(&bytes)) != expected {
        return Err(PrismError::new(
            "PP7401",
            "SDK Cosign executable is not the pinned 3.1.7 release",
        ));
    }
    file.verify_reference(&executable).map_err(failure)?;
    Ok((executable, bytes))
}

fn verification_arguments(
    bundle: &Path,
    trusted_root: &Path,
    subject: &Path,
    policy: &PromotionPolicy,
) -> Vec<String> {
    vec![
        "verify-blob".to_owned(),
        "--bundle".to_owned(),
        bundle.display().to_string(),
        "--trusted-root".to_owned(),
        trusted_root.display().to_string(),
        "--certificate-identity".to_owned(),
        policy.identity_subject.clone(),
        "--certificate-oidc-issuer".to_owned(),
        policy.issuer.clone(),
        "--certificate-github-workflow-repository".to_owned(),
        policy.repository.clone(),
        "--certificate-github-workflow-name".to_owned(),
        policy.workflow.clone(),
        "--certificate-github-workflow-ref".to_owned(),
        policy.git_ref.clone(),
        "--certificate-github-workflow-sha".to_owned(),
        policy.source_revision.clone(),
        subject.display().to_string(),
    ]
}

#[allow(clippy::too_many_arguments)]
fn verify_blob(
    root: &Path,
    release_digest: &str,
    signed_blob_digest: &str,
    subject: &[u8],
    bundle: &Value,
    bundle_bytes: &[u8],
    trusted_root_bytes: &[u8],
    policy: &PromotionPolicy,
) -> Result<(VerifiedSignature, Value), PrismError> {
    if policy.schema != "prismpm/promotion-policy/1"
        || policy.release_digest != release_digest
        || digest_hex(release_digest).is_none()
        || sha(subject) != signed_blob_digest
        || sha(trusted_root_bytes) != policy.trusted_root_digest
        || policy.issuer.is_empty()
        || policy.identity_subject.is_empty()
        || policy.repository.is_empty()
        || policy.workflow.is_empty()
        || policy.git_ref.is_empty()
        || policy.environment.is_empty()
        || !policy.require_transparency_log
        || !policy.require_hosted_build
    {
        return Err(PrismError::new(
            "PP7401",
            "production signature policy is incomplete or bound to another subject/trusted root",
        ));
    }
    let claims = bundle_certificate_claims(bundle)?;
    if claims.get(FULCIO_ISSUER) != Some(&policy.issuer)
        || claims.get(FULCIO_DEPLOYMENT_ENVIRONMENT) != Some(&policy.environment)
        || claims.get(FULCIO_RUNNER_ENVIRONMENT).map(String::as_str) != Some("github-hosted")
    {
        return Err(PrismError::new(
            "PP7401",
            "Fulcio issuer, deployment environment, or hosted runner claim is not trusted",
        ));
    }
    let output = root.join(".prism");
    std::fs::create_dir_all(&output)
        .map_err(|error| PrismError::new("PP7401", format!("signature staging: {error}")))?;
    let staging = tempfile::Builder::new()
        .prefix("cosign-verify-")
        .tempdir_in(&output)
        .map_err(|error| PrismError::new("PP7401", format!("signature staging: {error}")))?;
    let subject_path = staging.path().join("subject");
    let bundle_path = staging.path().join("bundle.json");
    let trusted_root_path = staging.path().join("trusted-root.json");
    std::fs::write(&subject_path, subject)
        .and_then(|()| std::fs::write(&bundle_path, bundle_bytes))
        .and_then(|()| std::fs::write(&trusted_root_path, trusted_root_bytes))
        .map_err(|error| PrismError::new("PP7401", format!("signature staging: {error}")))?;
    let executable = checked_cosign()?;
    let arguments = verification_arguments(&bundle_path, &trusted_root_path, &subject_path, policy);
    let record = crate::verification::run_process_limited(
        "cosign-3.1.7-verify-blob",
        &executable,
        &arguments,
        root,
        &BTreeMap::new(),
        &[(root, "$PROJECT"), (staging.path(), "$SIGNATURE")],
        "PP7401",
        "300",
        1_048_576,
    )?;
    let verified = VerifiedSignature {
        subject_digest: release_digest.to_owned(),
        issuer: policy.issuer.clone(),
        identity_subject: policy.identity_subject.clone(),
        repository: policy.repository.clone(),
        workflow: policy.workflow.clone(),
        git_ref: policy.git_ref.clone(),
        environment: policy.environment.clone(),
        transparency_verified: true,
        hosted_build: true,
    };
    let evidence = json!({
        "bundle":bundle,
        "bundle_digest":sha(bundle_bytes),
        "claims":verified,
        "cosign":{"argv":record.argv,"executable_sha256":record.executable_sha256,"version":"3.1.7"},
        "schema":"prismpm/cosign-verification/1",
        "signed_blob_digest":signed_blob_digest,
        "subject":release_digest,
        "transparency_log_verified":true,
        "trusted_root_digest":sha(trusted_root_bytes),
        "verified":true
    });
    Ok((verified, evidence))
}

fn sign_and_verify_blob(
    root: &Path,
    release_digest: &str,
    signed_blob_digest: &str,
    subject: &[u8],
    trusted_root_path: &Path,
    policy: &PromotionPolicy,
    role: &str,
) -> Result<(String, Value), PrismError> {
    if sha(subject) != signed_blob_digest {
        return Err(PrismError::new(
            "PP7401",
            "signed evidence bytes disagree with the requested digest",
        ));
    }
    let (_trusted_root, trusted_root_bytes) =
        read_json_document(trusted_root_path, "Sigstore trusted root")?;
    if sha(&trusted_root_bytes) != policy.trusted_root_digest {
        return Err(PrismError::new(
            "PP7401",
            "Sigstore trusted root does not match the promotion policy",
        ));
    }
    let token = std::env::var("ACTIONS_ID_TOKEN_REQUEST_TOKEN").map_err(|_| {
        PrismError::new(
            "PP7401",
            format!("{role} signing requires GitHub Actions id-token: write credentials"),
        )
    })?;
    let token_url = std::env::var("ACTIONS_ID_TOKEN_REQUEST_URL").map_err(|_| {
        PrismError::new(
            "PP7401",
            format!("{role} signing requires GitHub Actions id-token: write credentials"),
        )
    })?;
    if token.is_empty() || token_url.is_empty() {
        return Err(PrismError::new(
            "PP7401",
            format!("{role} signing received empty GitHub Actions OIDC credentials"),
        ));
    }
    let output = root.join(".prism");
    std::fs::create_dir_all(&output)
        .map_err(|error| PrismError::new("PP7401", format!("signature staging: {error}")))?;
    let staging = tempfile::Builder::new()
        .prefix("cosign-evidence-")
        .tempdir_in(&output)
        .map_err(|error| PrismError::new("PP7401", format!("signature staging: {error}")))?;
    let subject_path = staging.path().join("subject.json");
    let bundle_path = staging.path().join("signature.sigstore.json");
    let trusted_root_staged = staging.path().join("trusted-root.json");
    std::fs::write(&subject_path, subject)
        .and_then(|()| std::fs::write(&trusted_root_staged, &trusted_root_bytes))
        .map_err(|error| PrismError::new("PP7401", format!("signature staging: {error}")))?;
    let executable = checked_cosign()?;
    let signing_arguments = vec![
        "sign-blob".to_owned(),
        "--yes".to_owned(),
        "--oidc-provider".to_owned(),
        "github-actions".to_owned(),
        "--bundle".to_owned(),
        bundle_path.display().to_string(),
        "--trusted-root".to_owned(),
        trusted_root_staged.display().to_string(),
        subject_path.display().to_string(),
    ];
    let signing_env = BTreeMap::from([
        ("ACTIONS_ID_TOKEN_REQUEST_TOKEN".to_owned(), token),
        ("ACTIONS_ID_TOKEN_REQUEST_URL".to_owned(), token_url),
    ]);
    crate::verification::run_process_limited(
        &format!("cosign-3.1.7-sign-{role}"),
        &executable,
        &signing_arguments,
        root,
        &signing_env,
        &[(root, "$PROJECT"), (staging.path(), "$SIGNATURE")],
        "PP7401",
        "300",
        1_048_576,
    )?;
    let (bundle, bundle_bytes) = read_json_document(&bundle_path, "Sigstore bundle")?;
    let (claims, evidence) = verify_blob(
        root,
        release_digest,
        signed_blob_digest,
        subject,
        &bundle,
        &bundle_bytes,
        &trusted_root_bytes,
        policy,
    )?;
    let provenance = oci::singleton_referrer_evidence(root, release_digest, oci::INTOTO)?;
    validate_provenance_policy(&provenance, Some(&claims), policy)?;
    Ok((sha(&bundle_bytes), evidence))
}

fn replay_signature_document(
    root: &Path,
    release_digest: &str,
    signed_bytes: &[u8],
    document: &Value,
    trusted_root_bytes: &[u8],
    policy: &PromotionPolicy,
) -> Result<VerifiedSignature, PrismError> {
    let signed_blob_digest = sha(signed_bytes);
    if document["schema"] != "prismpm/cosign-verification/1"
        || document["subject"].as_str() != Some(release_digest)
        || document["signed_blob_digest"].as_str() != Some(signed_blob_digest.as_str())
    {
        return Err(PrismError::new(
            "PP7401",
            "stored signature is malformed or bound to different bytes",
        ));
    }
    let bundle = document["bundle"].clone();
    let bundle_bytes = encode_value(&bundle)?;
    if document["bundle_digest"].as_str() != Some(sha(&bundle_bytes).as_str())
        || document["trusted_root_digest"].as_str() != Some(sha(trusted_root_bytes).as_str())
    {
        return Err(PrismError::new(
            "PP7401",
            "stored signature bundle or trusted-root digest changed",
        ));
    }
    let (claims, _) = verify_blob(
        root,
        release_digest,
        &signed_blob_digest,
        signed_bytes,
        &bundle,
        &bundle_bytes,
        trusted_root_bytes,
        policy,
    )?;
    let expected_claims = serde_json::to_value(&claims)
        .map_err(|error| PrismError::new("PP9001", format!("signature claims: {error}")))?;
    if document["claims"] != expected_claims
        || document["verified"] != true
        || document["transparency_log_verified"] != true
    {
        return Err(PrismError::new(
            "PP7401",
            "stored signature claims disagree with cryptographic verification",
        ));
    }
    Ok(claims)
}

/// Independently replay every signature and promotion decision for one local
/// release using only the policy carried by its OCI graph and the SDK's
/// embedded trusted root. No serialized `verified` field is a trust input.
pub fn verify_release_trust(root: &Path, release_digest: &str) -> Result<Value, PrismError> {
    let store = oci::Store::open(root)?;
    verify_release_trust_in_store(root, &store, release_digest)
}

pub(crate) fn verify_release_transfer_in_store(
    root: &Path,
    store: &oci::Store,
    release_digest: &str,
) -> Result<(), PrismError> {
    let status = oci::verified_store_promotion_status(store, release_digest)?;
    let policy_count =
        oci::verified_referrer_evidence_rows(store, release_digest, oci::PRISM_PROMOTION_POLICY)?
            .len();
    let signature_count =
        oci::verified_referrer_evidence_rows(store, release_digest, oci::COSIGN_SIGNATURE)?.len();
    let promotion_count =
        oci::verified_referrer_evidence_rows(store, release_digest, oci::PRISM_PROMOTION)?.len();
    let evidence_signature_count =
        oci::verified_referrer_evidence_rows(store, release_digest, oci::PRISM_EVIDENCE_SIGNATURE)?
            .len();
    if status == "development"
        && policy_count == 0
        && signature_count == 0
        && promotion_count == 0
        && evidence_signature_count == 0
    {
        return Ok(());
    }
    verify_release_trust_in_store(root, store, release_digest).map(|_| ())
}

/// Verify that a local release graph is safe to consume in development.
///
/// A development graph is accepted only while it is complete, unsigned, and
/// carries no partial trust material. Any graph with trust attachments must
/// instead pass the same cryptographic replay required for transfer.
pub(crate) fn verify_release_for_development(
    root: &Path,
    release_digest: &str,
) -> Result<(), PrismError> {
    let store = oci::Store::open(root)?;
    verify_release_transfer_in_store(root, &store, release_digest)
}

pub(crate) fn verify_release_trust_in_store(
    root: &Path,
    store: &oci::Store,
    release_digest: &str,
) -> Result<Value, PrismError> {
    verify_release_trust_in_store_mode(root, store, release_digest, true)
}

fn verify_release_trust_for_evidence_signing(
    root: &Path,
    release_digest: &str,
) -> Result<Value, PrismError> {
    let store = oci::Store::open(root)?;
    verify_release_trust_in_store_mode(root, &store, release_digest, false)
}

fn verify_release_trust_in_store_mode(
    root: &Path,
    store: &oci::Store,
    release_digest: &str,
    require_current_accepted_evidence: bool,
) -> Result<Value, PrismError> {
    let policy_value = oci::verified_singleton_referrer_evidence(
        store,
        release_digest,
        oci::PRISM_PROMOTION_POLICY,
    )?;
    let policy_bytes = encode_value(&policy_value)?;
    let policy: PromotionPolicy = serde_json::from_value(policy_value)
        .map_err(|error| PrismError::new("PP7401", format!("promotion policy: {error}")))?;
    if policy.schema != "prismpm/promotion-policy/1"
        || policy.release_digest != release_digest
        || sha(SIGSTORE_TRUSTED_ROOT) != policy.trusted_root_digest
    {
        return Err(PrismError::new(
            "PP7401",
            "attached promotion policy is incomplete, untrusted, or bound to another release",
        ));
    }
    let provenance = oci::verified_singleton_referrer_evidence(store, release_digest, oci::INTOTO)?;
    let root_manifest = oci::verified_root_manifest(store, release_digest)?;
    let release_signature =
        oci::verified_singleton_referrer_evidence(store, release_digest, oci::COSIGN_SIGNATURE)?;
    let root_claims = replay_signature_document(
        root,
        release_digest,
        &root_manifest,
        &release_signature,
        SIGSTORE_TRUSTED_ROOT,
        &policy,
    )?;
    validate_provenance_policy(&provenance, Some(&root_claims), &policy)?;

    let promotion_rows =
        oci::verified_referrer_evidence_rows(store, release_digest, oci::PRISM_PROMOTION)?;
    for promotion in &promotion_rows {
        let statement_bytes = encode_value(&promotion["statement"])?;
        if promotion["statement"]["policy_digest"].as_str() != Some(sha(&policy_bytes).as_str())
            || promotion["statement_digest"].as_str() != Some(sha(&statement_bytes).as_str())
        {
            return Err(PrismError::new(
                "PP7401",
                "promotion statement does not bind the attached exact policy",
            ));
        }
        let claims = replay_signature_document(
            root,
            release_digest,
            &statement_bytes,
            &promotion["signature"],
            SIGSTORE_TRUSTED_ROOT,
            &policy,
        )?;
        let expected_policy_result =
            validate_provenance_policy(&provenance, Some(&claims), &policy)?;
        if promotion["statement"]["policy_result"] != expected_policy_result {
            return Err(PrismError::new(
                "PP7401",
                "promotion statement's policy result cannot be reproduced",
            ));
        }
    }

    let evidence_signatures =
        oci::verified_referrer_evidence_rows(store, release_digest, oci::PRISM_EVIDENCE_SIGNATURE)?;
    for evidence_signature in &evidence_signatures {
        let closure_bytes = encode_value(&evidence_signature["evidence_closure"])?;
        if evidence_signature["evidence_closure_digest"].as_str()
            != Some(sha(&closure_bytes).as_str())
        {
            return Err(PrismError::new(
                "PP7401",
                "deployment-evidence closure digest cannot be reproduced",
            ));
        }
        replay_signature_document(
            root,
            release_digest,
            &closure_bytes,
            &evidence_signature["signature"],
            SIGSTORE_TRUSTED_ROOT,
            &policy,
        )?;
    }

    let status = oci::verified_store_promotion_status(store, release_digest)?;
    if status == "accepted" && require_current_accepted_evidence {
        let acceptance = oci::verified_singleton_referrer_evidence(
            store,
            release_digest,
            oci::PRISM_PRODUCTION_ACCEPTANCE,
        )?;
        if acceptance["release_digest"].as_str() != Some(release_digest)
            || acceptance["status"] != "accepted"
        {
            return Err(PrismError::new(
                "PP7401",
                "accepted release lacks exact production acceptance evidence",
            ));
        }
        crate::acceptance::verify_closure(&acceptance)?;
        let current_closure = oci::verified_deployment_evidence_closure(store, release_digest)?;
        let current_closure_digest = sha(&current_closure);
        let current_matches = evidence_signatures
            .iter()
            .filter(|document| {
                document["evidence_closure_digest"].as_str()
                    == Some(current_closure_digest.as_str())
                    && encode_value(&document["evidence_closure"])
                        .is_ok_and(|bytes| bytes == current_closure)
            })
            .count();
        if current_matches != 1 {
            return Err(PrismError::new(
                "PP7401",
                "accepted release does not have exactly one replayed signature over its complete current deployment evidence",
            ));
        }
    }

    Ok(json!({
        "deployment_evidence_signatures":evidence_signatures.len(),
        "policy_digest":sha(&policy_bytes),
        "promotion_signatures":promotion_rows.len(),
        "release_digest":release_digest,
        "release_signatures":1,
        "schema":"prismpm/signature-closure-result/1",
        "status":status,
        "verified":true
    }))
}

/// Sign the exact local root manifest with GitHub Actions workload identity,
/// immediately verify the resulting Sigstore bundle, and attach only the
/// verified evidence to the release.
pub fn sign_release(
    root: &Path,
    release_digest: &str,
    trusted_root_path: &Path,
    policy: &PromotionPolicy,
) -> Result<SignatureResult, PrismError> {
    let subject = oci::root_manifest(root, release_digest)?;
    if sha(&subject) != release_digest {
        return Err(PrismError::new(
            "PP7401",
            "release root bytes disagree with the signing subject",
        ));
    }
    let (_trusted_root, trusted_root_bytes) =
        read_json_document(trusted_root_path, "Sigstore trusted root")?;
    if sha(&trusted_root_bytes) != policy.trusted_root_digest {
        return Err(PrismError::new(
            "PP7401",
            "Sigstore trusted root does not match the promotion policy",
        ));
    }
    let token = std::env::var("ACTIONS_ID_TOKEN_REQUEST_TOKEN").map_err(|_| {
        PrismError::new(
            "PP7401",
            "release signing requires GitHub Actions id-token: write credentials",
        )
    })?;
    let token_url = std::env::var("ACTIONS_ID_TOKEN_REQUEST_URL").map_err(|_| {
        PrismError::new(
            "PP7401",
            "release signing requires GitHub Actions id-token: write credentials",
        )
    })?;
    if token.is_empty() || token_url.is_empty() {
        return Err(PrismError::new(
            "PP7401",
            "release signing received empty GitHub Actions OIDC credentials",
        ));
    }

    let output = root.join(".prism");
    std::fs::create_dir_all(&output)
        .map_err(|error| PrismError::new("PP7401", format!("signature staging: {error}")))?;
    let staging = tempfile::Builder::new()
        .prefix("cosign-release-")
        .tempdir_in(&output)
        .map_err(|error| PrismError::new("PP7401", format!("signature staging: {error}")))?;
    let subject_path = staging.path().join("release-manifest.json");
    let bundle_path = staging.path().join("release.sigstore.json");
    let trusted_root_staged = staging.path().join("trusted-root.json");
    std::fs::write(&subject_path, &subject)
        .and_then(|()| std::fs::write(&trusted_root_staged, &trusted_root_bytes))
        .map_err(|error| PrismError::new("PP7401", format!("signature staging: {error}")))?;
    let executable = checked_cosign()?;
    let signing_arguments = vec![
        "sign-blob".to_owned(),
        "--yes".to_owned(),
        "--oidc-provider".to_owned(),
        "github-actions".to_owned(),
        "--bundle".to_owned(),
        bundle_path.display().to_string(),
        "--trusted-root".to_owned(),
        trusted_root_staged.display().to_string(),
        subject_path.display().to_string(),
    ];
    let signing_env = BTreeMap::from([
        ("ACTIONS_ID_TOKEN_REQUEST_TOKEN".to_owned(), token),
        ("ACTIONS_ID_TOKEN_REQUEST_URL".to_owned(), token_url),
    ]);
    crate::verification::run_process_limited(
        "cosign-3.1.7-sign-release",
        &executable,
        &signing_arguments,
        root,
        &signing_env,
        &[(root, "$PROJECT"), (staging.path(), "$SIGNATURE")],
        "PP7401",
        "300",
        1_048_576,
    )?;
    let (bundle, bundle_bytes) = read_json_document(&bundle_path, "release Sigstore bundle")?;
    let (_, evidence) = verify_blob(
        root,
        release_digest,
        release_digest,
        &subject,
        &bundle,
        &bundle_bytes,
        &trusted_root_bytes,
        policy,
    )?;
    let policy_bytes = encode_value(
        &serde_json::to_value(policy)
            .map_err(|error| PrismError::new("PP9001", format!("promotion policy: {error}")))?,
    )?;
    oci::attach_promotion_policy(root, release_digest, &policy_bytes)?;
    let signature_referrer =
        oci::attach_verified_signature(root, release_digest, &encode_value(&evidence)?)?;
    Ok(SignatureResult {
        schema: "prismpm/signature-result/1".to_owned(),
        release_digest: release_digest.to_owned(),
        bundle_digest: sha(&bundle_bytes),
        signature_referrer,
        verified: true,
    })
}

/// Sign one exact attached deployment-evidence document with the ambient
/// GitHub Actions workload identity, independently verify it, and attach the
/// verification bundle to the unchanged product-release subject.
pub fn sign_deployment_evidence(
    root: &Path,
    release_digest: &str,
    trusted_root_path: &Path,
    policy: &PromotionPolicy,
) -> Result<EvidenceSignatureResult, PrismError> {
    let trust = verify_release_trust_for_evidence_signing(root, release_digest)?;
    if !matches!(trust["status"].as_str(), Some("candidate" | "accepted")) {
        return Err(PrismError::new(
            "PP7401",
            "deployment evidence may be signed only for a verified candidate or accepted release",
        ));
    }
    let evidence_bytes = oci::deployment_evidence_closure(root, release_digest)?;
    let evidence_closure: Value = serde_json::from_slice(&evidence_bytes).map_err(|error| {
        PrismError::new("PP7401", format!("deployment evidence closure: {error}"))
    })?;
    let evidence_count = evidence_closure["evidence"]
        .as_array()
        .map(Vec::len)
        .unwrap_or(0);
    let signed_blob_digest = sha(&evidence_bytes);
    let (bundle_digest, signature) = sign_and_verify_blob(
        root,
        release_digest,
        &signed_blob_digest,
        &evidence_bytes,
        trusted_root_path,
        policy,
        "deployment-evidence",
    )?;
    let envelope = encode_value(&json!({
        "evidence_closure":evidence_closure,
        "evidence_closure_digest":signed_blob_digest,
        "schema":"prismpm/evidence-signature/1",
        "signature":signature,
        "subject":release_digest,
        "verified":true
    }))?;
    let signature_referrer =
        oci::attach_verified_evidence_signature(root, release_digest, &envelope)?;
    Ok(EvidenceSignatureResult {
        schema: "prismpm/evidence-signature-result/1".to_owned(),
        release_digest: release_digest.to_owned(),
        evidence_count,
        evidence_closure_digest: signed_blob_digest,
        bundle_digest,
        signature_referrer,
        verified: true,
    })
}

/// Cryptographically verify a Cosign bundle for the exact release and attach it.
pub fn verify_release_signature(
    root: &Path,
    release_digest: &str,
    bundle_path: &Path,
    trusted_root_path: &Path,
    policy: &PromotionPolicy,
) -> Result<SignatureResult, PrismError> {
    let subject = oci::root_manifest(root, release_digest)?;
    let (bundle, bundle_bytes) = read_json_document(bundle_path, "Sigstore bundle")?;
    let (_trusted_root, trusted_root_bytes) =
        read_json_document(trusted_root_path, "Sigstore trusted root")?;
    let (_, evidence) = verify_blob(
        root,
        release_digest,
        release_digest,
        &subject,
        &bundle,
        &bundle_bytes,
        &trusted_root_bytes,
        policy,
    )?;
    let policy_bytes = encode_value(
        &serde_json::to_value(policy)
            .map_err(|error| PrismError::new("PP9001", format!("promotion policy: {error}")))?,
    )?;
    oci::attach_promotion_policy(root, release_digest, &policy_bytes)?;
    let evidence_bytes = encode_value(&evidence)?;
    let signature_referrer = oci::attach_verified_signature(root, release_digest, &evidence_bytes)?;
    Ok(SignatureResult {
        schema: "prismpm/signature-result/1".to_owned(),
        release_digest: release_digest.to_owned(),
        bundle_digest: sha(&bundle_bytes),
        signature_referrer,
        verified: true,
    })
}

/// Validate provenance and externally verified signing claims against promotion policy.
pub fn validate_provenance_policy(
    statement: &Value,
    signature: Option<&VerifiedSignature>,
    policy: &PromotionPolicy,
) -> Result<Value, PrismError> {
    if statement["_type"] != INTOTO_STATEMENT_V1
        || statement["predicateType"] != SLSA_PROVENANCE_V1
        || statement.pointer("/predicate/buildDefinition/buildType")
            != Some(&json!(PRISM_BUILD_TYPE))
        || !statement
            .pointer("/predicate/buildDefinition/externalParameters")
            .is_some_and(Value::is_object)
    {
        return Err(PrismError::new(
            "PP7401",
            "provenance envelope or predicate changed",
        ));
    }
    let subjects = statement["subject"]
        .as_array()
        .ok_or_else(|| PrismError::new("PP7401", "provenance subjects are absent"))?;
    if subjects.len() != 1
        || subjects[0]["name"].as_str() != Some(policy.subject_name.as_str())
        || subjects[0]
            .pointer("/digest/sha256")
            .and_then(Value::as_str)
            != digest_hex(&policy.release_digest)
    {
        return Err(PrismError::new(
            "PP7401",
            "provenance subject is wrong or ambiguous",
        ));
    }
    if statement
        .pointer("/predicate/runDetails/builder/id")
        .and_then(Value::as_str)
        != Some(policy.builder_id.as_str())
    {
        return Err(PrismError::new(
            "PP7401",
            "provenance builder is not trusted",
        ));
    }
    if statement.pointer("/predicate/buildDefinition/externalParameters")
        != Some(&policy.external_parameters)
    {
        return Err(PrismError::new(
            "PP7401",
            "provenance external parameters do not match policy",
        ));
    }
    let dependencies = statement
        .pointer("/predicate/buildDefinition/resolvedDependencies")
        .and_then(Value::as_array)
        .ok_or_else(|| PrismError::new("PP7401", "resolved dependencies are absent"))?;
    let source_matches = dependencies
        .iter()
        .filter(|dependency| {
            dependency["uri"].as_str() == Some(policy.source_uri.as_str())
                && dependency
                    .pointer("/digest/gitCommit")
                    .and_then(Value::as_str)
                    == Some(policy.source_revision.as_str())
                && dependency["digest"]
                    .as_object()
                    .is_some_and(|digest| digest.len() == 1)
        })
        .count();
    if dependencies.is_empty() || source_matches != 1 {
        return Err(PrismError::new(
            "PP7401",
            "provenance omits the exact source revision or resolved dependencies",
        ));
    }
    let mut observed_dependencies = Vec::new();
    for dependency in dependencies {
        if dependency.pointer("/digest/gitCommit").is_some() {
            continue;
        }
        let uri = dependency["uri"]
            .as_str()
            .ok_or_else(|| PrismError::new("PP7401", "provenance dependency URI is absent"))?;
        let digest_object = dependency["digest"]
            .as_object()
            .ok_or_else(|| PrismError::new("PP7401", "provenance dependency digest is absent"))?;
        if digest_object.len() != 1 {
            return Err(PrismError::new(
                "PP7401",
                "provenance dependency digest is ambiguous",
            ));
        }
        let hex = digest_object
            .get("sha256")
            .and_then(Value::as_str)
            .ok_or_else(|| {
                PrismError::new("PP7401", "provenance dependency digest is unsupported")
            })?;
        let digest = format!("sha256:{hex}");
        if !exact_sha256(&digest) {
            return Err(PrismError::new(
                "PP7401",
                "provenance dependency digest is malformed",
            ));
        }
        observed_dependencies.push((uri.to_owned(), digest));
    }
    observed_dependencies.sort();
    if observed_dependencies != policy.required_dependencies {
        return Err(PrismError::new(
            "PP7401",
            "provenance resolved dependencies do not exactly match policy",
        ));
    }
    let signature = signature.ok_or_else(|| {
        PrismError::new("PP7401", "unsigned development evidence cannot be promoted")
    })?;
    let identity_matches = signature.subject_digest == policy.release_digest
        && signature.issuer == policy.issuer
        && signature.identity_subject == policy.identity_subject
        && signature.repository == policy.repository
        && signature.workflow == policy.workflow
        && signature.git_ref == policy.git_ref
        && signature.environment == policy.environment
        && (!policy.require_transparency_log || signature.transparency_verified)
        && (!policy.require_hosted_build || signature.hosted_build);
    if !identity_matches {
        return Err(PrismError::new(
            "PP7401",
            "signature issuer, identity, repository, workflow, ref, environment, transparency, or build level is not trusted",
        ));
    }
    Ok(json!({
        "build_level":if signature.hosted_build {"hosted-build-platform"} else {"local-development"},
        "promotion_eligible":true,
        "schema":"prismpm/provenance-policy-result/1",
        "signature_verification":"external-cosign-verification-accepted",
        "subject":policy.release_digest
    }))
}

/// Reverify the release signature, sign one immediate transition with the
/// ambient GitHub Actions workload identity, and attach the accepted evidence.
pub fn promote_release(
    root: &Path,
    release_digest: &str,
    to: &str,
    trusted_root_path: &Path,
    policy: &PromotionPolicy,
) -> Result<PromotionResult, PrismError> {
    let from = oci::verified_promotion_status(root, release_digest)?;
    let replay = verify_release_trust(root, release_digest)?;
    if replay["status"].as_str() != Some(from.as_str()) {
        return Err(PrismError::new(
            "PP7401",
            "stored promotion status disagrees with cryptographic replay",
        ));
    }
    if !matches!(
        (from.as_str(), to),
        ("development", "candidate") | ("candidate", "accepted")
    ) {
        return Err(PrismError::new(
            "PP7401",
            "promotion must be the next development-to-candidate or candidate-to-accepted transition",
        ));
    }
    if to == "accepted" {
        let acceptance = oci::singleton_referrer_evidence(
            root,
            release_digest,
            oci::PRISM_PRODUCTION_ACCEPTANCE,
        )?;
        if acceptance["release_digest"].as_str() != Some(release_digest)
            || acceptance["status"] != "accepted"
        {
            return Err(PrismError::new(
                "PP7401",
                "accepted promotion requires exact-release production acceptance evidence",
            ));
        }
        oci::require_complete_signed_deployment_evidence(root, release_digest)?;
    }
    let release_signature =
        oci::singleton_referrer_evidence(root, release_digest, oci::COSIGN_SIGNATURE)?;
    if release_signature["schema"] != "prismpm/cosign-verification/1"
        || release_signature["subject"] != release_digest
        || release_signature["signed_blob_digest"] != release_digest
        || release_signature["verified"] != true
    {
        return Err(PrismError::new(
            "PP7401",
            "release signature evidence is absent, malformed, or bound to another subject",
        ));
    }
    let release_bundle = release_signature["bundle"].clone();
    let release_bundle_bytes = encode_value(&release_bundle)?;
    if release_signature["bundle_digest"] != sha(&release_bundle_bytes) {
        return Err(PrismError::new(
            "PP7401",
            "stored release signature bundle digest changed",
        ));
    }
    let (_trusted_root, trusted_root_bytes) =
        read_json_document(trusted_root_path, "Sigstore trusted root")?;
    let root_manifest = oci::root_manifest(root, release_digest)?;
    let (release_claims, _) = verify_blob(
        root,
        release_digest,
        release_digest,
        &root_manifest,
        &release_bundle,
        &release_bundle_bytes,
        &trusted_root_bytes,
        policy,
    )?;
    let provenance = oci::singleton_referrer_evidence(root, release_digest, oci::INTOTO)?;
    let policy_result = validate_provenance_policy(&provenance, Some(&release_claims), policy)?;
    let policy_bytes = encode_value(
        &serde_json::to_value(policy)
            .map_err(|error| PrismError::new("PP9001", format!("promotion policy: {error}")))?,
    )?;
    let statement = json!({
        "from":from,
        "policy_digest":sha(&policy_bytes),
        "policy_result":policy_result,
        "schema":"prismpm/promotion-statement/1",
        "subject":release_digest,
        "to":to
    });
    let statement_bytes = encode_value(&statement)?;
    let statement_digest = sha(&statement_bytes);

    let output = root.join(".prism");
    std::fs::create_dir_all(&output)
        .map_err(|error| PrismError::new("PP7401", format!("promotion staging: {error}")))?;
    let staging = tempfile::Builder::new()
        .prefix("cosign-promote-")
        .tempdir_in(&output)
        .map_err(|error| PrismError::new("PP7401", format!("promotion staging: {error}")))?;
    let statement_path = staging.path().join("promotion.json");
    let bundle_path = staging.path().join("promotion.sigstore.json");
    let trusted_root_staged = staging.path().join("trusted-root.json");
    std::fs::write(&statement_path, &statement_bytes)
        .and_then(|()| std::fs::write(&trusted_root_staged, &trusted_root_bytes))
        .map_err(|error| PrismError::new("PP7401", format!("promotion staging: {error}")))?;
    let token = std::env::var("ACTIONS_ID_TOKEN_REQUEST_TOKEN").map_err(|_| {
        PrismError::new(
            "PP7401",
            "promotion signing requires GitHub Actions id-token: write credentials",
        )
    })?;
    let token_url = std::env::var("ACTIONS_ID_TOKEN_REQUEST_URL").map_err(|_| {
        PrismError::new(
            "PP7401",
            "promotion signing requires GitHub Actions id-token: write credentials",
        )
    })?;
    if token.is_empty() || token_url.is_empty() {
        return Err(PrismError::new(
            "PP7401",
            "promotion signing received empty GitHub Actions OIDC credentials",
        ));
    }
    let executable = checked_cosign()?;
    let signing_arguments = vec![
        "sign-blob".to_owned(),
        "--yes".to_owned(),
        "--oidc-provider".to_owned(),
        "github-actions".to_owned(),
        "--bundle".to_owned(),
        bundle_path.display().to_string(),
        "--trusted-root".to_owned(),
        trusted_root_staged.display().to_string(),
        statement_path.display().to_string(),
    ];
    let signing_env = BTreeMap::from([
        ("ACTIONS_ID_TOKEN_REQUEST_TOKEN".to_owned(), token),
        ("ACTIONS_ID_TOKEN_REQUEST_URL".to_owned(), token_url),
    ]);
    crate::verification::run_process_limited(
        "cosign-3.1.7-sign-blob",
        &executable,
        &signing_arguments,
        root,
        &signing_env,
        &[(root, "$PROJECT"), (staging.path(), "$SIGNATURE")],
        "PP7401",
        "300",
        1_048_576,
    )?;
    let (promotion_bundle, promotion_bundle_bytes) =
        read_json_document(&bundle_path, "promotion Sigstore bundle")?;
    let (_, promotion_signature) = verify_blob(
        root,
        release_digest,
        &statement_digest,
        &statement_bytes,
        &promotion_bundle,
        &promotion_bundle_bytes,
        &trusted_root_bytes,
        policy,
    )?;
    let evidence = json!({
        "from":from,
        "schema":"prismpm/promotion/1",
        "signature":promotion_signature,
        "statement":statement,
        "statement_digest":statement_digest,
        "subject":release_digest,
        "to":to,
        "verified":true
    });
    let promotion_referrer =
        oci::attach_verified_promotion(root, release_digest, &encode_value(&evidence)?)?;
    Ok(PromotionResult {
        schema: "prismpm/promotion-result/1".to_owned(),
        release_digest: release_digest.to_owned(),
        from,
        to: to.to_owned(),
        promotion_referrer,
        statement_digest,
        verified: true,
    })
}

/// Required first-party crate names in policy-compliant dependency order.
pub const REQUIRED_FIRST_PARTY_CRATES: [&str; 5] = [
    "prod-ir",
    "prod-codegen",
    "lexlean",
    "prism-stdlib",
    "prismpm",
];

/// Record of one first-party package initial upload to crates.io.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct CratesIoPackageUpload {
    /// The crate name.
    pub name: String,
    /// Semantic version string.
    pub version: String,
    /// 64-hex SHA-256 package checksum.
    pub checksum: String,
    /// SHA-256 digest of the crate archive bytes.
    pub crate_bytes_digest: String,
    /// Git commit SHA of the accepted source release.
    pub source_commit: String,
    /// Method used for the upload (must be owner-controlled, not unaided OIDC).
    pub upload_method: String,
    /// Registry owner credential identity performing the upload.
    pub uploader: String,
    /// Unix timestamp when the package was published.
    pub published_at_unix: u64,
}

/// Trusted publishing readiness configuration.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct TrustedPublishingConfig {
    /// Whether trusted publishing is enabled.
    pub enabled: bool,
    /// Identity provider (e.g., "github-actions").
    pub provider: String,
    /// Repository allowed to publish (e.g., "UOR-Foundation/PrismPM").
    pub repository: String,
    /// Pinned workflow file allowed to publish (e.g., "release.yml").
    pub workflow: String,
    /// Whether trusted publishing was configured strictly after owner bootstrap verification.
    pub configured_after_bootstrap: bool,
}

/// Binding of downstream lock consumption to published package identities.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct DownstreamLockBinding {
    /// Relative or absolute path to the consumer's lockfile.
    pub lock_path: String,
    /// Published package name expected in the lockfile.
    pub package_name: String,
    /// Published package version expected in the lockfile.
    pub version: String,
    /// 64-hex package checksum expected in the lockfile.
    pub checksum: String,
}

/// Complete first-party crates.io bootstrap identity and trusted publishing readiness.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct CratesIoBootstrap {
    /// Closed schema identifier (`prismpm/crates-io-bootstrap/1`).
    pub schema: String,
    /// Registry base URL (must be crates.io).
    pub registry: String,
    /// First-party package uploads in dependency order.
    pub packages: Vec<CratesIoPackageUpload>,
    /// Trusted publishing readiness configuration.
    pub trusted_publishing: TrustedPublishingConfig,
    /// Downstream lock consumption bindings.
    pub downstream_locks: Vec<DownstreamLockBinding>,
}

/// Validate the complete first-party crates.io bootstrap identity and trusted publishing readiness.
///
/// Enforces:
/// - Exact schema `prismpm/crates-io-bootstrap/1`.
/// - Registry must be `https://crates.io`.
/// - Exactly the five required first-party crates in dependency order:
///   `prod-ir` -> `prod-codegen` -> `lexlean` -> `prism-stdlib` -> `prismpm`.
/// - Each package has valid 64-hex checksum, 64-hex crate bytes digest,
///   and 40-hex source commit.
/// - Owner-controlled upload method (no unaided OIDC shortcuts).
/// - Trusted publishing configured strictly after owner bootstrap verification.
/// - Downstream lock bindings match published package identities.
/// - No future publication timestamps relative to `now_unix`.
pub fn validate_crates_io_bootstrap(
    bootstrap: &CratesIoBootstrap,
    now_unix: u64,
) -> Result<Value, PrismError> {
    if bootstrap.schema != "prismpm/crates-io-bootstrap/1" {
        return Err(PrismError::new(
            "PP4103",
            "crates.io bootstrap schema differs or is unsupported",
        ));
    }
    if bootstrap.registry != "https://crates.io" {
        return Err(PrismError::new(
            "PP4103",
            "crates.io bootstrap registry must be https://crates.io",
        ));
    }
    if bootstrap.packages.len() != REQUIRED_FIRST_PARTY_CRATES.len() {
        return Err(PrismError::new(
            "PP4103",
            "crates.io bootstrap must contain exactly five required first-party packages",
        ));
    }
    let mut seen = BTreeSet::new();
    for (idx, package) in bootstrap.packages.iter().enumerate() {
        if package.name != REQUIRED_FIRST_PARTY_CRATES[idx] {
            return Err(PrismError::new(
                "PP4103",
                format!(
                    "{} must precede {} (dependency order: {})",
                    REQUIRED_FIRST_PARTY_CRATES[idx],
                    package.name,
                    REQUIRED_FIRST_PARTY_CRATES.join(" -> ")
                ),
            ));
        }
        if !seen.insert(package.name.as_str()) {
            return Err(PrismError::new(
                "PP4103",
                "crates.io bootstrap contains duplicate package names",
            ));
        }
        if bare_digest_hex(&package.checksum).is_none() {
            return Err(PrismError::new(
                "PP4103",
                "crates.io bootstrap package checksum is not a valid 64-hex SHA-256 digest",
            ));
        }
        if bare_digest_hex(&package.crate_bytes_digest).is_none() {
            return Err(PrismError::new(
                "PP4103",
                "crates.io bootstrap crate bytes digest is not a valid 64-hex SHA-256 digest",
            ));
        }
        if git_commit_hex(&package.source_commit).is_none() {
            return Err(PrismError::new(
                "PP4103",
                "crates.io bootstrap source commit is not a valid 40-hex git commit SHA",
            ));
        }
        if package.upload_method == "unaided-oidc" {
            return Err(PrismError::new(
                "PP4103",
                "crates.io bootstrap unaided OIDC bootstrap shortcut prohibited",
            ));
        }
        if package.uploader.trim().is_empty() {
            return Err(PrismError::new(
                "PP4103",
                "crates.io bootstrap uploader identity is required",
            ));
        }
        if package.published_at_unix > now_unix {
            return Err(PrismError::new(
                "PP4103",
                "crates.io bootstrap publication timestamp is in the future",
            ));
        }
    }
    if bootstrap.trusted_publishing.enabled {
        if !bootstrap.trusted_publishing.configured_after_bootstrap {
            return Err(PrismError::new(
                "PP4103",
                "trusted publishing configured before owner bootstrap validation",
            ));
        }
        if bootstrap.trusted_publishing.repository.trim().is_empty() {
            return Err(PrismError::new(
                "PP4103",
                "trusted publishing repository is required",
            ));
        }
    }
    if bootstrap.downstream_locks.is_empty() {
        return Err(PrismError::new(
            "PP4103",
            "crates.io bootstrap must verify at least one downstream lock binding",
        ));
    }
    let mut known_packages = BTreeMap::new();
    for package in &bootstrap.packages {
        known_packages.insert(
            package.name.clone(),
            (package.version.clone(), package.checksum.clone()),
        );
    }
    for lock in &bootstrap.downstream_locks {
        let Some((expected_version, expected_checksum)) = known_packages.get(&lock.package_name)
        else {
            return Err(PrismError::new(
                "PP4103",
                format!(
                    "downstream lock references unknown package {}",
                    lock.package_name
                ),
            ));
        };
        if lock.version != *expected_version {
            return Err(PrismError::new(
                "PP4103",
                format!(
                    "downstream lock version mismatch for {}: expected {}, got {}",
                    lock.package_name, expected_version, lock.version
                ),
            ));
        }
        if lock.checksum != *expected_checksum {
            return Err(PrismError::new(
                "PP4103",
                format!(
                    "downstream lock checksum mismatch for {}: expected {}, got {}",
                    lock.package_name, expected_checksum, lock.checksum
                ),
            ));
        }
    }

    Ok(json!({
        "downstream_locks_verified": bootstrap.downstream_locks.len(),
        "package_count": bootstrap.packages.len(),
        "registry": bootstrap.registry,
        "result": "verified",
        "schema": "prismpm/crates-io-bootstrap-receipt/1",
        "status": "passed",
        "trusted_publishing_ready": bootstrap.trusted_publishing.enabled,
        "verified_at_unix": now_unix
    }))
}

fn component_element(component: &InventoryComponent) -> Value {
    json!({
        "creationInfo":creation_info(),
        "externalIdentifier":[{"externalIdentifierType":"other","identifier":component.external_reference,"type":"ExternalIdentifier"}],
        "name":component.name,
        "software_downloadLocation":component.source,
        "software_packageVersion":component.version,
        "spdxId":component.id,
        "summary":component.kind,
        "type":"software_Package",
        "verifiedUsing":verified_sha256(&component.digest)
    })
}

/// Validate the complete SPDX 3.0.1 graph closure against OCI descriptors and external artifacts.
pub fn validate_sbom_closure(
    spdx: &Value,
    layers: &[oci::Descriptor],
    external_artifacts: &[Value],
) -> Result<(), PrismError> {
    let elements = spdx["@graph"]
        .as_array()
        .ok_or_else(|| PrismError::new("PP7801", "SPDX graph is absent"))?;
    let relationships = elements
        .iter()
        .filter(|element| element["type"] == "Relationship")
        .collect::<Vec<_>>();
    let ids = elements
        .iter()
        .filter_map(|element| element["spdxId"].as_str())
        .collect::<BTreeSet<_>>();
    if ids.len() != elements.len() {
        return Err(PrismError::new(
            "PP7801",
            "SPDX element identities are duplicated",
        ));
    }
    for relationship in &relationships {
        let from = relationship["from"].as_str().unwrap_or_default();
        let targets = relationship["to"].as_array().into_iter().flatten();
        if !ids.contains(from)
            || targets.into_iter().any(|target| {
                !target.as_str().is_some_and(|id| {
                    ids.contains(id) || id == "expandedlicensing_NoAssertionLicense"
                })
            })
        {
            return Err(PrismError::new("PP7801", "SPDX relationship is dangling"));
        }
    }
    let artifact_digests = elements
        .iter()
        .filter(|element| {
            matches!(
                element["summary"].as_str(),
                Some("release-artifact" | "external-runtime-artifact")
            )
        })
        .filter_map(|element| {
            element
                .pointer("/verifiedUsing/0/hashValue")
                .and_then(Value::as_str)
        })
        .map(|digest| format!("sha256:{digest}"))
        .collect::<BTreeSet<_>>();
    let mut layer_digests = layers
        .iter()
        .map(|descriptor| descriptor.digest.clone())
        .collect::<BTreeSet<_>>();
    layer_digests.extend(
        external_artifacts
            .iter()
            .filter_map(|artifact| artifact["digest"].as_str().map(str::to_owned)),
    );
    if artifact_digests != layer_digests {
        return Err(PrismError::new(
            "PP7801",
            "SPDX release-artifact closure disagrees with OCI layer closure",
        ));
    }
    Ok(())
}

/// Generate graph inventory and fail closed on known secret-value forms.
pub(crate) fn attach_build_evidence(
    root: &Path,
    release_digest: &str,
    vulnerability: &VulnerabilityScan,
) -> Result<SupplyChainResult, PrismError> {
    let layers = oci::layers(root, release_digest)?;
    let store = oci::Store::open(root)?;
    let external_artifacts = oci::release_external_artifacts(&store, release_digest)?;
    let mut graph = vec![
        json!({
            "creationInfo":creation_info(),
            "name":"PrismPM 0.3.0",
            "spdxId":"urn:spdx:prismpm:tool",
            "type":"Tool"
        }),
        json!({
            "creationInfo":creation_info(),
            "name":"PrismPM product release",
            "software_downloadLocation":format!("urn:oci:{release_digest}"),
            "software_packageVersion":release_digest.trim_start_matches("sha256:"),
            "spdxId":"urn:spdx:prismpm:release",
            "summary":"product-release",
            "type":"software_Package",
            "verifiedUsing":verified_sha256(release_digest)
        }),
    ];
    let mut artifact_ids = Vec::new();
    let mut secret_scan = Vec::new();
    for (index, descriptor) in layers.iter().enumerate() {
        let bytes = oci::read_descriptor(root, descriptor)?;
        if let Some(kind) = secret_marker(&bytes) {
            return Err(PrismError::new(
                "PP7801",
                format!("release artifact contains probable {kind}"),
            ));
        }
        let id = format!("urn:spdx:prismpm:artifact:{index}");
        let name = descriptor
            .annotations
            .as_ref()
            .and_then(|rows| rows.get("org.opencontainers.image.title"))
            .cloned()
            .unwrap_or_else(|| descriptor.digest.clone());
        graph.push(json!({
            "creationInfo":creation_info(),
            "name":name,
            "spdxId":id,
            "summary":"release-artifact",
            "type":"software_File",
            "verifiedUsing":verified_sha256(&descriptor.digest)
        }));
        push_relationship(
            &mut graph,
            "urn:spdx:prismpm:release",
            "contains",
            std::slice::from_ref(&id),
        );
        artifact_ids.push(id);
        secret_scan.push(json!({
            "byte_count":bytes.len(),
            "digest":descriptor.digest,
            "finding_count":0,
            "media_type":descriptor.media_type,
            "subject":name
        }));
    }
    let mut external_ids = Vec::new();
    for artifact in &external_artifacts {
        let reference = artifact["reference"]
            .as_str()
            .expect("schema-validated external reference");
        let digest = artifact["digest"]
            .as_str()
            .expect("schema-validated external digest");
        let license = artifact["license_expression"]
            .as_str()
            .expect("schema-validated external license expression");
        let id = format!(
            "urn:spdx:prismpm:external-runtime:{:x}",
            Sha256::digest(reference)
        );
        graph.push(json!({
            "creationInfo":creation_info(),
            "externalIdentifier":[{"externalIdentifierType":"other","identifier":reference,"type":"ExternalIdentifier"}],
            "name":reference.split('@').next().unwrap_or(reference),
            "software_downloadLocation":reference,
            "software_packageVersion":digest.trim_start_matches("sha256:"),
            "spdxId":id,
            "summary":"external-runtime-artifact",
            "type":"software_Package",
            "verifiedUsing":verified_sha256(digest)
        }));
        push_relationship(
            &mut graph,
            "urn:spdx:prismpm:release",
            "dependsOn",
            std::slice::from_ref(&id),
        );
        external_ids.push((id, license.to_owned()));
    }
    let mut license_ids = BTreeMap::from([(
        GENERATED_ARTIFACT_LICENSE.to_owned(),
        license_id(GENERATED_ARTIFACT_LICENSE),
    )]);
    for component in &vulnerability.inventory {
        graph.push(component_element(component));
        push_relationship(
            &mut graph,
            "urn:spdx:prismpm:release",
            "dependsOn",
            std::slice::from_ref(&component.id),
        );
        if component.license != "NOASSERTION" {
            let id = license_id(&component.license);
            license_ids.insert(component.license.clone(), id);
        }
    }
    for (_, expression) in &external_ids {
        license_ids.insert(expression.clone(), license_id(expression));
    }
    for (from, to) in &vulnerability.dependency_relationships {
        push_relationship(&mut graph, from, "dependsOn", std::slice::from_ref(to));
    }
    for (expression, id) in &license_ids {
        graph.push(json!({
            "creationInfo":creation_info(),
            "simplelicensing_licenseExpression":expression,
            "spdxId":id,
            "type":"simplelicensing_LicenseExpression"
        }));
    }
    let mut licensed_artifacts = vec![(
        "urn:spdx:prismpm:release".to_owned(),
        GENERATED_ARTIFACT_LICENSE.to_owned(),
    )];
    licensed_artifacts.extend(
        artifact_ids
            .iter()
            .cloned()
            .map(|id| (id, GENERATED_ARTIFACT_LICENSE.to_owned())),
    );
    licensed_artifacts.extend(
        vulnerability
            .inventory
            .iter()
            .map(|item| (item.id.clone(), item.license.clone())),
    );
    licensed_artifacts.extend(external_ids);
    for (artifact, license) in licensed_artifacts {
        let target = if license == "NOASSERTION" {
            "expandedlicensing_NoAssertionLicense".to_owned()
        } else {
            license_ids[&license].clone()
        };
        push_relationship(
            &mut graph,
            &artifact,
            "hasDeclaredLicense",
            std::slice::from_ref(&target),
        );
        push_relationship(
            &mut graph,
            &artifact,
            "hasConcludedLicense",
            std::slice::from_ref(&target),
        );
    }
    let mut element_ids = graph
        .iter()
        .filter_map(|element| element["spdxId"].as_str().map(str::to_owned))
        .collect::<Vec<_>>();
    element_ids.sort();
    graph.push(json!({
        "creationInfo":creation_info(),
        "element":element_ids,
        "profileConformance":["core","software","simpleLicensing"],
        "rootElement":["urn:spdx:prismpm:release"],
        "software_sbomType":["build","design","runtime"],
        "spdxId":"urn:spdx:prismpm:sbom",
        "type":"software_Sbom"
    }));
    graph.push(json!({
        "creationInfo":creation_info(),
        "element":["urn:spdx:prismpm:sbom"],
        "name":"PrismPM release SPDX 3.0.1 document",
        "profileConformance":["core","software","simpleLicensing"],
        "rootElement":["urn:spdx:prismpm:sbom"],
        "spdxId":"urn:spdx:prismpm:document",
        "type":"SpdxDocument"
    }));
    graph.sort_by(|left, right| left["spdxId"].as_str().cmp(&right["spdxId"].as_str()));
    let spdx_value = json!({
        "@context":"https://spdx.org/rdf/3.0.1/spdx-context.jsonld",
        "@graph":graph
    });
    validate_sbom_closure(&spdx_value, &layers, &external_artifacts)?;
    let spdx = encode_value(&spdx_value)?;
    let sbom_referrer = oci::attach_referrer(root, release_digest, SPDX, &spdx)?;
    let license_complete = vulnerability.unresolved_licenses.is_empty();
    // Local assembly cannot manufacture CI OIDC or transparency evidence.
    let promotion_eligible = false;
    let vulnerability_result = redact_value(&vulnerability.result);
    let policy = encode_value(&json!({
        "checks":[
            {"id":"oci-spdx-closure","result":"passed"},
            {"id":"secret-exclusion","result":"passed"},
            {"id":"license-inventory","result":if license_complete {"passed"} else {"incomplete"}},
            {"id":"vulnerability-scan","result":"passed"},
            {"id":"signed-promotion","result":"external-verification-required"}
        ],
        "license_inventory":{
            "component_count":vulnerability.inventory.len() + external_artifacts.len(),
            "complete":license_complete,
            "unresolved":vulnerability.unresolved_licenses
        },
        "promotion":{
            "eligible":promotion_eligible,
            "reason":"local assembly is unsigned development evidence; CI Cosign/OIDC verification is required"
        },
        "release_digest":release_digest,
        "schema":"prismpm/supply-chain-evidence/1",
        "secret_scan":{
            "finding_count":0,
            "redaction_policy":["authorization","tokens","credentials","operands","history","labels","secret-values"],
            "results":{"release_artifacts":secret_scan,"source_and_locks":vulnerability.source_secret_scan},
            "scanner":"prismpm/secret-pattern-profile/1"
        },
        "spdx":{
            "closure_matches_oci":true,
            "digest":sha(&spdx),
            "profile":"SPDX-3.0.1-software-system"
        },
        "vulnerability_input":{
            "edition":vulnerability.database_edition,
            "expires_unix":vulnerability.database_expires_unix,
            "freshness_policy_days":7,
            "source":vulnerability.database_source,
            "status":"within-production-policy"
        },
        "vulnerability_result":{
            "dependency_classes":["cargo-package","component-image","sdk-image"],
            "digest":vulnerability.result_digest,
            "image_excepted_count":vulnerability.image_excepted_count,
            "image_exception_list":vulnerability.image_exception_list,
            "image_exception_list_digest":vulnerability.image_exception_list_digest,
            "image_finding_count":vulnerability.image_finding_count,
            "image_rejected_count":vulnerability.image_rejected_count,
            "image_scans":vulnerability.image_scans,
            "package_count":vulnerability.package_count + vulnerability.image_package_count,
            "result":vulnerability_result,
            "cargo_vulnerability_count":0,
            "image_vulnerability_finding_count":vulnerability.image_finding_count
        }
    }))?;
    if secret_marker(&policy).is_some() || secret_marker(&spdx).is_some() {
        return Err(PrismError::new(
            "PP7801",
            "generated supply-chain evidence contains a secret",
        ));
    }
    let policy_referrer = oci::attach_referrer(root, release_digest, POLICY, &policy)?;
    Ok(SupplyChainResult {
        schema: "prismpm/supply-chain-result/1".to_owned(),
        release_digest: release_digest.to_owned(),
        sbom_referrer,
        policy_referrer,
        scanned_artifacts: (layers.len() + external_artifacts.len()) as u64,
        scanned_dependencies: vulnerability.package_count + vulnerability.image_package_count,
        promotion_eligible,
        vulnerability_scope: format!(
            "{} through unix {}; zero Cargo findings in {} packages; {} retained, {} excepted by name and {} rejected image findings across {} image-package observations",
            vulnerability.database_edition,
            vulnerability.database_expires_unix,
            vulnerability.package_count,
            vulnerability.image_finding_count,
            vulnerability.image_excepted_count,
            vulnerability.image_rejected_count,
            vulnerability.image_package_count
        ),
    })
}

#[cfg(test)]
mod tests {
    #[cfg(unix)]
    #[test]
    fn image_scan_workspace_docker_children_preserve_private_configuration() {
        use std::os::unix::fs::PermissionsExt;
        use std::path::PathBuf;
        const CHILD: &str = "PRISMPM_DOCKER_CONFIG_TEST_CHILD";
        const FIXTURE: &str = "PRISMPM_DOCKER_CONFIG_TEST_FIXTURE";
        if std::env::var_os(CHILD).is_some() {
            let root = PathBuf::from(std::env::var_os(FIXTURE).expect("private fixture root"));
            let credentials = root.join("home/.docker");
            assert!(
                std::fs::write(credentials.join("must-not-write"), b"refuse").is_err(),
                "the genuine Docker child must receive read-only credentials"
            );
            let before = std::fs::read(credentials.join("config.json")).unwrap();
            let record = super::run_advisory_docker(
                &root,
                "docker-buildx-private-config",
                &[
                    "buildx".to_owned(),
                    "ls".to_owned(),
                    "--format".to_owned(),
                    "json".to_owned(),
                ],
                &[(&root, "$DOCKER_FIXTURE")],
                "30s",
                4 * 1024 * 1024,
            )
            .expect("pinned Buildx uses writable private state beside read-only credentials");
            let rows = record
                .stdout
                .lines()
                .map(|line| serde_json::from_str::<serde_json::Value>(line).unwrap())
                .collect::<Vec<_>>();
            assert!(
                !rows.is_empty(),
                "real Buildx must list its daemon-backed builder"
            );
            assert!(rows.iter().any(|row| row["Driver"] == "docker"));
            let environment = super::advisory_docker_environment();
            assert_eq!(
                environment.keys().map(String::as_str).collect::<Vec<_>>(),
                ["BUILDX_CONFIG", "DOCKER_CONFIG"]
            );
            assert_eq!(environment["DOCKER_CONFIG"], credentials.to_str().unwrap());
            assert_eq!(
                environment["BUILDX_CONFIG"],
                root.join("buildx").to_str().unwrap()
            );
            assert_eq!(
                std::fs::read(credentials.join("config.json")).unwrap(),
                before
            );
            assert!(!credentials.join("buildx").exists());
            assert!(
                std::fs::read_dir(root.join("buildx"))
                    .unwrap()
                    .next()
                    .is_some(),
                "real Buildx must write its private configuration"
            );
            return;
        }
        let owned = tempfile::tempdir().unwrap();
        let external = std::env::var_os(FIXTURE);
        let root = external
            .as_ref()
            .map(PathBuf::from)
            .unwrap_or_else(|| owned.path().to_owned());
        let credentials = root.join("home/.docker");
        if external.is_none() {
            std::fs::create_dir_all(&credentials).unwrap();
            std::fs::create_dir(root.join("buildx")).unwrap();
            std::fs::write(credentials.join("config.json"), b"{}\n").unwrap();
            std::fs::set_permissions(&credentials, std::fs::Permissions::from_mode(0o555)).unwrap();
        }
        // A fresh process gives this fixture private HOME/credential/builder
        // variables without mutating the parallel Rust test environment. Its
        // HOME is never rewritten by a devcontainer initialization wrapper.
        let output = std::process::Command::new(std::env::current_exe().unwrap())
            .args(["--exact", "supply_chain::tests::image_scan_workspace_docker_children_preserve_private_configuration", "--nocapture"])
            .env(CHILD, "1").env(FIXTURE, &root)
            .env("HOME", root.join("home"))
            .env("DOCKER_CONFIG", &credentials)
            .env("BUILDX_CONFIG", root.join("buildx"))
            .output().unwrap();
        if external.is_none() {
            std::fs::set_permissions(&credentials, std::fs::Permissions::from_mode(0o700)).unwrap();
        }
        assert!(
            output.status.success(),
            "actual private Docker child: {}\n{}",
            String::from_utf8_lossy(&output.stdout),
            String::from_utf8_lossy(&output.stderr)
        );
    }

    fn cargo_inventory_fixture() -> (tempfile::TempDir, std::path::PathBuf) {
        let fixture = tempfile::tempdir().unwrap();
        let root = fixture.path().join("project with spaces");
        for directory in ["crates/app/src", "crates/model/src"] {
            std::fs::create_dir_all(root.join(directory)).unwrap();
        }
        std::fs::create_dir_all(fixture.path().join("external/src")).unwrap();
        for (file, text) in [
            ("Cargo.toml", "[workspace]\nresolver = \"2\"\nmembers = [\"crates/app\", \"crates/model\"]\n"),
            ("crates/app/Cargo.toml", "[package]\nname = \"inventory-app\"\nversion = \"1.0.0\"\nedition = \"2021\"\nlicense = \"MIT\"\n[dependencies]\ninventory-model = { version = \"1.0.0\", path = \"../model\" }\ninventory-external = { version = \"1.0.0\", path = \"../../../external\" }\n"),
            ("crates/app/src/lib.rs", "pub fn value() -> u32 { inventory_model::value() + inventory_external::value() }\n"),
            ("crates/model/Cargo.toml", "[package]\nname = \"inventory-model\"\nversion = \"1.0.0\"\nedition = \"2021\"\nlicense = \"Apache-2.0\"\n"),
            ("crates/model/src/lib.rs", "pub fn value() -> u32 { 1 }\n"),
        ] {
            std::fs::write(root.join(file), text).unwrap();
        }
        std::fs::write(fixture.path().join("external/Cargo.toml"), "[package]\nname = \"inventory-external\"\nversion = \"1.0.0\"\nedition = \"2021\"\nlicense = \"MIT\"\n[workspace]\n").unwrap();
        std::fs::write(
            fixture.path().join("external/src/lib.rs"),
            "pub fn value() -> u32 { 2 }\n",
        )
        .unwrap();
        let cargo = crate::sdk::executable("cargo").unwrap();
        crate::verification::run_process_limited(
            "cargo-inventory-fixture-lock",
            &cargo,
            &["generate-lockfile".to_owned(), "--offline".to_owned()],
            &root,
            &std::collections::BTreeMap::new(),
            &[],
            "PP7801",
            "60s",
            1_048_576,
        )
        .unwrap();
        (fixture, root)
    }

    #[test]
    fn cargo_inventory_local_workspace_paths_bind_source_and_are_root_independent() {
        let (_first, first) = cargo_inventory_fixture();
        let (_second, second) = cargo_inventory_fixture();
        let summarize = |root: &std::path::Path| {
            let (inventory, relationships, unresolved) = super::cargo_inventory(root).unwrap();
            assert!(unresolved.is_empty());
            let rows = inventory
                .into_iter()
                .map(|item| {
                    assert_eq!(item.kind, "cargo-package");
                    assert_eq!(item.source, "workspace");
                    assert!(super::digest_hex(&item.digest).is_some());
                    (item.name, (item.id, item.digest, item.license))
                })
                .collect::<std::collections::BTreeMap<_, _>>();
            assert_eq!(
                rows.keys().map(String::as_str).collect::<Vec<_>>(),
                ["inventory-app", "inventory-external", "inventory-model"]
            );
            assert_eq!(relationships.len(), 2);
            for dependency in ["inventory-model", "inventory-external"] {
                assert!(relationships
                    .contains(&(rows["inventory-app"].0.clone(), rows[dependency].0.clone())));
            }
            (rows, relationships)
        };
        let original = summarize(&first);
        assert_eq!(
            original,
            summarize(&second),
            "local source checksums must not contain build-root paths"
        );
        std::fs::write(
            first.join("crates/app/src/lib.rs"),
            "pub fn value() -> u32 { 7 }\n",
        )
        .unwrap();
        let changed = summarize(&first);
        assert_ne!(original.0["inventory-app"].1, changed.0["inventory-app"].1);
        assert_eq!(original.0["inventory-model"], changed.0["inventory-model"]);
        assert_eq!(
            original.0["inventory-external"],
            changed.0["inventory-external"]
        );
        assert_eq!(original.1, changed.1);
    }

    #[test]
    fn cargo_inventory_manifest_refuses_escapes_nonregular_and_symlink_inputs() {
        let (fixture, root) = cargo_inventory_fixture();
        let resolve = |manifest: &str| super::cargo_manifest_source_root(&root, manifest);
        assert_eq!(
            resolve("$PROJECT/crates/app/Cargo.toml").unwrap(),
            root.join("crates/app")
        );
        let external = fixture.path().join("external/Cargo.toml");
        assert_eq!(
            resolve(external.to_str().unwrap()).unwrap(),
            fixture.path().join("external")
        );
        for invalid in [
            "",
            "$PROJECT",
            "$PROJECTevil/crates/app/Cargo.toml",
            "$PROJECT//Cargo.toml",
            "$PROJECT/../external/Cargo.toml",
            "$PROJECT/crates/app/../../../external/Cargo.toml",
            "$PROJECT/./Cargo.toml",
            "$PROJECT/crates/./app/Cargo.toml",
            "crates/app/Cargo.toml",
            "$PROJECT/crates/app/not-Cargo.toml",
            "$PROJECT/missing/Cargo.toml",
        ] {
            assert_eq!(resolve(invalid).unwrap_err().code, "PP7801", "{invalid}");
        }
        std::fs::create_dir(root.join("directory")).unwrap();
        std::fs::create_dir(root.join("directory/Cargo.toml")).unwrap();
        assert_eq!(
            resolve("$PROJECT/directory/Cargo.toml").unwrap_err().code,
            "PP7801"
        );
        std::fs::write(root.join("plain-file"), b"not a directory").unwrap();
        assert_eq!(
            resolve("$PROJECT/plain-file/Cargo.toml").unwrap_err().code,
            "PP7801"
        );
        #[cfg(unix)]
        {
            use std::os::unix::fs::symlink;
            for (alias, target) in [
                ("outside-link", fixture.path().join("external")),
                ("inside-link", root.join("crates/app")),
            ] {
                symlink(target, root.join(alias)).unwrap();
                let manifest = format!("$PROJECT/{alias}/Cargo.toml");
                assert_eq!(resolve(&manifest).unwrap_err().code, "PP7801");
            }
            std::fs::create_dir(root.join("manifest-link")).unwrap();
            symlink(
                root.join("crates/app/Cargo.toml"),
                root.join("manifest-link/Cargo.toml"),
            )
            .unwrap();
            assert_eq!(
                resolve("$PROJECT/manifest-link/Cargo.toml")
                    .unwrap_err()
                    .code,
                "PP7801"
            );
            symlink(
                fixture.path().join("external"),
                fixture.path().join("external-link"),
            )
            .unwrap();
            let external_link = fixture.path().join("external-link/Cargo.toml");
            assert_eq!(
                resolve(external_link.to_str().unwrap()).unwrap_err().code,
                "PP7801"
            );
            symlink(
                root.join("crates/app/src/lib.rs"),
                root.join("crates/app/src/alias.rs"),
            )
            .unwrap();
            assert_eq!(
                super::source_tree_digest(&root.join("crates/app"))
                    .unwrap_err()
                    .code,
                "PP7801"
            );
        }
        // The existing process normalizer replaces matching root strings.
        // A real sibling-prefix dependency is therefore ambiguous, and cannot
        // authorize treating a malformed project token as an external path.
        let (alias_fixture, alias_root) = cargo_inventory_fixture();
        std::fs::rename(
            alias_fixture.path().join("external"),
            alias_fixture.path().join("project with spaces-external"),
        )
        .unwrap();
        let manifest = alias_root.join("crates/app/Cargo.toml");
        let text = std::fs::read_to_string(&manifest).unwrap();
        std::fs::write(
            &manifest,
            text.replace("../../../external", "../../../project with spaces-external"),
        )
        .unwrap();
        let error = super::cargo_inventory(&alias_root).unwrap_err();
        assert_eq!(error.code, "PP7801");
        assert_eq!(
            error.message,
            "Cargo package manifest is not a regular confined source path"
        );
    }

    #[test]
    fn current_cosign_capture_is_pinned_or_explicitly_unavailable() {
        let installed = crate::sdk::inventory_path().is_some();
        if let Err(error) = crate::sdk::executable("cosign") {
            assert!(
                !installed,
                "an installed SDK cannot omit its pinned verifier"
            );
            assert_eq!(error.code, "PP5401");
            assert!(error.message.contains("SDK command cosign is absent"));
            let refusal = super::captured_cosign().unwrap_err();
            assert_eq!(refusal.code, "PP7401");
            assert!(refusal.message.contains("SDK command cosign is absent"));
            eprintln!("source-bootstrap Cosign absence refused; cryptography was not executed");
            return;
        }
        let (executable, bytes) = super::captured_cosign().unwrap();
        let (size, expected) = super::cosign_pin(bytes.len() as u64).unwrap();
        assert_eq!(size, bytes.len());
        assert_eq!(super::sha(&bytes), format!("sha256:{expected}"));
        let root = tempfile::tempdir().unwrap();
        let subject = root.path().join("subject");
        let bundle = root.path().join("bundle");
        let trusted = root.path().join("root");
        std::fs::write(
            &subject,
            include_bytes!("../standards/corpora/cosign-3.1.7/cosign_checksums.txt"),
        )
        .unwrap();
        std::fs::write(
            &bundle,
            include_bytes!("../standards/corpora/cosign-3.1.7/cosign_checksums.txt.sigstore.json"),
        )
        .unwrap();
        std::fs::write(&trusted, super::SIGSTORE_TRUSTED_ROOT).unwrap();
        // Genuine upstream signature evidence tests this verifier capture only;
        // it is neither Prism producer evidence nor publication authorization.
        let arguments = vec![
            "verify-blob".to_owned(),
            "--offline".to_owned(),
            "--bundle".to_owned(),
            bundle.display().to_string(),
            "--trusted-root".to_owned(),
            trusted.display().to_string(),
            "--certificate-identity".to_owned(),
            "keyless@projectsigstore.iam.gserviceaccount.com".to_owned(),
            "--certificate-oidc-issuer".to_owned(),
            "https://accounts.google.com".to_owned(),
            subject.display().to_string(),
        ];
        let run = || {
            crate::verification::run_process_limited(
                "cosign-3.1.7-bounded-capture-test",
                &executable,
                &arguments,
                root.path(),
                &std::collections::BTreeMap::new(),
                &[],
                "PP7401",
                "300",
                1_048_576,
            )
        };
        let verified = run().unwrap();
        assert_eq!(verified.exit_code, 0);
        assert_eq!(verified.executable_sha256, expected);
        std::fs::write(&subject, b"changed signed subject").unwrap();
        assert_eq!(run().unwrap_err().code, "PP7401");
        eprintln!("pinned Cosign capture and real offline signature/changed-subject checks passed; installed={installed}");
    }

    #[test]
    fn cosign_asset_lengths_bind_existing_signed_architecture_checksums() {
        let checksums = include_str!("../standards/corpora/cosign-3.1.7/cosign_checksums.txt");
        for (size, architecture, expected) in [
            (147_611_357u64, "amd64", super::COSIGN_AMD64_SHA256),
            (138_265_318u64, "arm64", super::COSIGN_ARM64_SHA256),
        ] {
            assert_eq!(super::cosign_pin(size).unwrap(), (size as usize, expected));
            assert!(checksums
                .lines()
                .any(|line| line == format!("{expected}  cosign-linux-{architecture}")));
            for invalid in [size - 1, size + 1] {
                assert_eq!(super::cosign_pin(invalid).unwrap_err().code, "PP7401");
            }
        }
        for invalid in [0, 128 * 1024 * 1024, u64::MAX] {
            assert_eq!(super::cosign_pin(invalid).unwrap_err().code, "PP7401");
        }
    }

    #[test]
    fn image_scan_workspace_uses_private_project_cache_and_explicit_tempdir() {
        let fixture = tempfile::tempdir().unwrap();
        let root = fixture.path().join("project with spaces");
        std::fs::create_dir(&root).unwrap();
        let workspace = super::OsvScanWorkspace::new(&root).unwrap();
        let expected = root
            .join(".prism/cache/scanner-workspaces")
            .canonicalize()
            .unwrap();
        assert!(workspace.home.path().starts_with(expected));
        assert!(workspace.scratch.is_dir());
        assert_eq!(
            workspace.environment["TMPDIR"],
            workspace.scratch.to_str().unwrap()
        );
        assert_eq!(
            workspace.environment["HOME"],
            workspace.home.path().to_str().unwrap()
        );
        assert_eq!(
            workspace.environment["XDG_CACHE_HOME"],
            workspace.home.path().join(".cache").to_str().unwrap()
        );
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            assert_eq!(
                std::fs::metadata(workspace.home.path())
                    .unwrap()
                    .permissions()
                    .mode()
                    & 0o777,
                0o700
            );
        }
        let home = workspace.home.path().to_path_buf();
        drop(workspace);
        assert!(!home.exists());
    }

    #[test]
    fn image_scan_workspace_real_child_owns_tempfiles_outside_repository_cwd() {
        let fixture = tempfile::tempdir().unwrap();
        let unrelated = tempfile::tempdir().unwrap();
        let python = crate::sdk::executable("python3").unwrap();
        let mut observed = Vec::new();
        for name in ["first project", "second project"] {
            let root = fixture.path().join(name);
            std::fs::create_dir(&root).unwrap();
            let workspace = super::OsvScanWorkspace::new(&root).unwrap();
            let archive = workspace.home.path().join("subject.tar");
            let script = "import os,pathlib,tempfile\np=tempfile.NamedTemporaryFile(delete=False)\np.write(b'owned scanner bytes')\np.close()\nassert pathlib.Path(p.name).parent==pathlib.Path(os.environ['TMPDIR'])\nprint(os.environ['HOME'])\nprint(os.environ['XDG_CACHE_HOME'])\nprint(tempfile.gettempdir())\nprint(os.environ['SUBJECT'])\nos.unlink(p.name)";
            let mut environment = workspace.environment.clone();
            environment.insert("SUBJECT".to_owned(), archive.to_str().unwrap().to_owned());
            let record = crate::verification::run_process_limited(
                "image-scan-workspace-tempfile-probe",
                &python,
                &["-c".to_owned(), script.to_owned()],
                unrelated.path(),
                &environment,
                &workspace.replacements(&root, Some(&archive)),
                "PP7801",
                "30s",
                16384,
            )
            .unwrap();
            assert_eq!(
                record.stdout,
                "$SCAN_HOME\n$SCAN_HOME/.cache\n$SCAN_TEMP\n$IMAGE_ARCHIVE\n"
            );
            observed.push(record.stdout);
        }
        assert_eq!(observed[0], observed[1]);
    }

    #[test]
    fn image_scan_workspace_cleans_failures_and_preserves_database_sources() {
        let root = tempfile::tempdir().unwrap();
        let database = root.path().join("locked-database.zip");
        let bytes = b"immutable locked authority bytes";
        std::fs::write(&database, bytes).unwrap();
        let home;
        {
            let workspace = super::OsvScanWorkspace::new(root.path()).unwrap();
            home = workspace.home.path().to_path_buf();
            super::stage_osv_databases(&home, &[("Debian".to_owned(), database.clone())]).unwrap();
            assert_eq!(
                std::fs::read(home.join(".cache/osv-scalibr/Debian/all.zip")).unwrap(),
                bytes
            );
            let python = crate::sdk::executable("python3").unwrap();
            let script = "import pathlib,tempfile,sys\np=tempfile.NamedTemporaryFile(delete=False)\np.write(b'failed scanner scratch')\np.close()\nassert pathlib.Path(p.name).parent==pathlib.Path(tempfile.gettempdir())\nsys.exit(7)";
            let error = crate::verification::run_process_limited(
                "image-scan-workspace-failure-probe",
                &python,
                &["-c".to_owned(), script.to_owned()],
                root.path(),
                &workspace.environment,
                &workspace.replacements(root.path(), None),
                "PP7801",
                "30s",
                16384,
            )
            .unwrap_err();
            assert_eq!(error.code, "PP7801");
            assert!(home.exists());
        }
        assert!(!home.exists());
        assert_eq!(std::fs::read(database).unwrap(), bytes);
        assert_eq!(
            std::fs::read_dir(root.path().join(".prism/cache/scanner-workspaces"))
                .unwrap()
                .count(),
            0
        );
    }

    #[test]
    fn image_scan_workspace_rejects_unwritable_cache_without_system_temp_fallback() {
        let root = tempfile::tempdir().unwrap();
        std::fs::create_dir_all(root.path().join(".prism/cache")).unwrap();
        std::fs::write(
            root.path().join(".prism/cache/scanner-workspaces"),
            b"not a directory",
        )
        .unwrap();
        let error = match super::OsvScanWorkspace::new(root.path()) {
            Ok(_) => panic!("an unusable project cache must not fall back to system temp"),
            Err(error) => error,
        };
        assert_eq!(error.code, "PP7801");
    }

    #[cfg(unix)]
    #[test]
    fn image_scan_workspace_rejects_cache_symlink_escape() {
        for relative in [".prism", ".prism/cache", ".prism/cache/scanner-workspaces"] {
            let root = tempfile::tempdir().unwrap();
            let outside = tempfile::tempdir().unwrap();
            let link = root.path().join(relative);
            std::fs::create_dir_all(link.parent().unwrap()).unwrap();
            std::os::unix::fs::symlink(outside.path(), link).unwrap();
            let error = match super::OsvScanWorkspace::new(root.path()) {
                Ok(_) => panic!("scan scratch must remain in the project's ignored cache"),
                Err(error) => error,
            };
            assert_eq!(error.code, "PP7801");
            assert_eq!(std::fs::read_dir(outside.path()).unwrap().count(), 0);
        }
    }

    fn osv_policy_fixture() -> (tempfile::TempDir, serde_json::Value, serde_json::Value) {
        let root = tempfile::tempdir().unwrap();
        crate::authority::resolve(root.path(), false).unwrap();
        let lock =
            serde_json::from_slice(&std::fs::read(root.path().join("standards.lock")).unwrap())
                .unwrap();
        let inputs = serde_json::from_slice(super::OSV_INPUTS).unwrap();
        (root, lock, inputs)
    }

    #[test]
    fn osv_policy_binds_oldest_of_all_five_source_times_and_exact_expiry_boundary() {
        let (_, lock, inputs) = osv_policy_fixture();
        let times = inputs["databases"]
            .as_array()
            .unwrap()
            .iter()
            .map(|row| row["source_created_unix"].as_u64().unwrap())
            .collect::<Vec<_>>();
        let expiry = times.iter().min().unwrap() + 604800;
        assert_eq!(
            super::osv_input_expiry(&lock, &inputs, expiry - 1).unwrap(),
            expiry
        );
        assert!(super::osv_input_expiry(&lock, &inputs, expiry)
            .unwrap_err()
            .to_string()
            .contains("stale"));
        assert!(super::osv_input_expiry(&lock, &inputs, times.iter().max().unwrap() - 1).is_err());

        // Make each ecosystem the oldest in turn: crates.io is not a privileged clock.
        let earlier = times.iter().min().unwrap() - 86400;
        let earlier_time = x509_parser::time::ASN1Time::from_timestamp(earlier as i64)
            .unwrap()
            .to_datetime();
        let earlier_source = format!(
            "{:04}-{:02}-{:02}T{:02}:{:02}:{:02}.000Z",
            earlier_time.year(),
            u8::from(earlier_time.month()),
            earlier_time.day(),
            earlier_time.hour(),
            earlier_time.minute(),
            earlier_time.second()
        );
        for index in 0..5 {
            let mut changed = inputs.clone();
            changed["databases"][index]["source_created_unix"] = serde_json::json!(earlier);
            changed["databases"][index]["source_created"] = serde_json::json!(earlier_source);
            let expected = earlier + 604800;
            assert_eq!(
                super::osv_input_expiry(&lock, &changed, expected - 1).unwrap(),
                expected
            );
            assert!(super::osv_input_expiry(&lock, &changed, expected).is_err());
        }
    }

    #[test]
    fn osv_policy_rejects_every_missing_duplicated_or_substituted_database() {
        let (_, lock, inputs) = osv_policy_fixture();
        let now = inputs["databases"]
            .as_array()
            .unwrap()
            .iter()
            .map(|row| row["source_created_unix"].as_u64().unwrap())
            .max()
            .unwrap();
        for ecosystem in super::OSV_ECOSYSTEMS {
            let index = lock["authorities"]
                .as_array()
                .unwrap()
                .iter()
                .position(|row| {
                    row["canonical_id"] == format!("gs://osv-vulnerabilities/{ecosystem}/all.zip")
                })
                .unwrap();
            for field in ["sha256", "revision", "url", "redistribution", "signature"] {
                let mut changed = lock.clone();
                changed["authorities"][index]["source"][field] = serde_json::json!("substituted");
                assert!(
                    super::osv_input_expiry(&changed, &inputs, now).is_err(),
                    "{ecosystem}: {field}"
                );
            }
            let mut missing = lock.clone();
            missing["authorities"].as_array_mut().unwrap().remove(index);
            assert!(super::osv_input_expiry(&missing, &inputs, now).is_err());
            let mut duplicate = lock.clone();
            duplicate["authorities"]
                .as_array_mut()
                .unwrap()
                .push(lock["authorities"][index].clone());
            assert!(super::osv_input_expiry(&duplicate, &inputs, now).is_err());
        }
        for field in ["source_created", "source_created_unix", "generation", "url"] {
            let mut changed = inputs.clone();
            changed["databases"][0][field] = serde_json::json!("substituted");
            assert!(super::osv_input_expiry(&lock, &changed, now).is_err());
        }
        let mut relaxed = inputs.clone();
        relaxed["freshness_policy_seconds"] = serde_json::json!(604801);
        assert!(super::osv_input_expiry(&lock, &relaxed, now).is_err());
    }

    #[test]
    fn osv_scan_and_image_acquisition_enforce_reviewed_identity_before_execution() {
        let (root, mut lock, _) = osv_policy_fixture();
        let row = lock["authorities"]
            .as_array_mut()
            .unwrap()
            .iter_mut()
            .find(|row| row["canonical_id"] == "gs://osv-vulnerabilities/npm/all.zip")
            .unwrap();
        row["source"]["sha256"] = serde_json::json!("0".repeat(64));
        std::fs::write(
            root.path().join("standards.lock"),
            serde_json::to_vec(&lock).unwrap(),
        )
        .unwrap();
        let scan = super::scan_vulnerabilities(root.path(), &[]).unwrap_err();
        assert!(
            scan.to_string()
                .contains("locked OSV database identity or source time changed"),
            "{scan}"
        );
        let acquisition = super::osv_databases(root.path(), &lock).unwrap_err();
        assert!(
            acquisition
                .to_string()
                .contains("locked OSV database identity or source time changed"),
            "{acquisition}"
        );
    }

    #[test]
    fn execution_boundary_rejects_wrong_native_inventory() {
        crate::sdk::execution_binding_regression(
            "supply_chain::tests::execution_boundary_rejects_wrong_native_inventory",
            |root| super::locked_inventory(root, Vec::new(), &mut Vec::new()).map(|_| ()),
        );
    }

    use super::{
        bare_digest_hex, bundle_certificate_claims, finding_rows, judged_findings,
        provenance_statement, rating_is_rejected, redact_value, secret_marker, sha,
        validate_advisory_coverage, validate_provenance_policy, validate_sbom_closure,
        verification_arguments, verify_image_scan, AdvisoryPolicy, AdvisoryScanFact, ExceptionList,
        ImageInput, PromotionPolicy, ProvenanceInputs, VerifiedSignature, IMAGE_SCAN_POLICY,
        IMAGE_SCAN_SCHEMA,
    };
    use crate::oci::Descriptor;
    use serde_json::{json, Value};
    use std::collections::BTreeMap;

    fn digest(byte: char) -> String {
        format!("sha256:{}", byte.to_string().repeat(64))
    }

    #[test]
    fn authority_source_digest_accepts_only_canonical_bare_sha256() {
        let canonical = "a".repeat(64);
        assert_eq!(bare_digest_hex(&canonical), Some(canonical.as_str()));
        for rejected in [
            format!("sha256:{canonical}"),
            "A".repeat(64),
            "a".repeat(63),
            "a".repeat(65),
            format!("{}g", "a".repeat(63)),
        ] {
            assert_eq!(bare_digest_hex(&rejected), None);
        }
    }

    #[test]
    fn planted_secret_forms_are_rejected_without_echoing_values() {
        assert_eq!(
            secret_marker(b"Authorization: Bearer planted"),
            Some("bearer-token")
        );
        assert_eq!(secret_marker(b"not a secret reference"), None);
    }

    #[test]
    fn structured_evidence_redacts_sensitive_fields_recursively() {
        let redacted = redact_value(&json!({
            "authorization":"Bearer planted",
            "nested":{"history":[1,2],"safe":"visible"},
            "token_reference":"vault://token"
        }));
        assert_eq!(redacted["authorization"], "[REDACTED]");
        assert_eq!(
            redacted.pointer("/nested/history"),
            Some(&json!("[REDACTED]"))
        );
        assert_eq!(redacted.pointer("/nested/safe"), Some(&json!("visible")));
        assert_eq!(redacted["token_reference"], "vault://token");
    }

    fn provenance() -> (Value, PromotionPolicy, VerifiedSignature) {
        let release = digest('a');
        let bytes = provenance_statement(&ProvenanceInputs {
            subject_name: "example".to_owned(),
            subject_digest: release.clone(),
            builder_id: "https://github.com/actions/runner".to_owned(),
            invocation_id: "run-1".to_owned(),
            source_uri: "git+https://github.com/UOR-Foundation/example".to_owned(),
            source_revision: "0123456789abcdef".to_owned(),
            external_parameters: json!({"target":"release"}),
            dependencies: vec![("pkg:cargo/example@1.0.0".to_owned(), digest('b'))],
        })
        .unwrap();
        let statement = serde_json::from_slice(&bytes).unwrap();
        let policy = PromotionPolicy {
            schema: "prismpm/promotion-policy/1".to_owned(),
            subject_name: "example".to_owned(),
            release_digest: release.clone(),
            builder_id: "https://github.com/actions/runner".to_owned(),
            source_uri: "git+https://github.com/UOR-Foundation/example".to_owned(),
            source_revision: "0123456789abcdef".to_owned(),
            external_parameters: json!({"target":"release"}),
            required_dependencies: vec![("pkg:cargo/example@1.0.0".to_owned(), digest('b'))],
            issuer: "https://token.actions.githubusercontent.com".to_owned(),
            identity_subject: "repo:UOR-Foundation/example:environment:release".to_owned(),
            repository: "UOR-Foundation/example".to_owned(),
            workflow: ".github/workflows/release.yml".to_owned(),
            git_ref: "refs/tags/v1.0.0".to_owned(),
            environment: "release".to_owned(),
            require_transparency_log: true,
            require_hosted_build: true,
            trusted_root_digest: digest('f'),
        };
        let signature = VerifiedSignature {
            subject_digest: release,
            issuer: policy.issuer.clone(),
            identity_subject: policy.identity_subject.clone(),
            repository: policy.repository.clone(),
            workflow: policy.workflow.clone(),
            git_ref: policy.git_ref.clone(),
            environment: policy.environment.clone(),
            transparency_verified: true,
            hosted_build: true,
        };
        (statement, policy, signature)
    }

    #[test]
    fn provenance_binds_subject_source_builder_dependencies_and_identity() {
        let (statement, policy, signature) = provenance();
        let result = validate_provenance_policy(&statement, Some(&signature), &policy).unwrap();
        assert_eq!(result["promotion_eligible"], true);
        assert_eq!(result["build_level"], "hosted-build-platform");
    }

    #[test]
    fn promotion_rejects_unsigned_wrong_subject_builder_and_identity() {
        let (statement, policy, signature) = provenance();
        assert!(validate_provenance_policy(&statement, None, &policy).is_err());
        let mut wrong_subject = statement.clone();
        wrong_subject["subject"][0]["digest"]["sha256"] = json!("0".repeat(64));
        assert!(validate_provenance_policy(&wrong_subject, Some(&signature), &policy).is_err());
        let mut wrong_builder = statement.clone();
        wrong_builder["predicate"]["runDetails"]["builder"]["id"] = json!("untrusted");
        assert!(validate_provenance_policy(&wrong_builder, Some(&signature), &policy).is_err());
        let mut wrong_identity = signature;
        wrong_identity.transparency_verified = false;
        assert!(validate_provenance_policy(&statement, Some(&wrong_identity), &policy).is_err());
    }

    #[test]
    fn cosign_argv_closes_identity_claims_without_insecure_bypasses() {
        let (_, policy, _) = provenance();
        let arguments = verification_arguments(
            std::path::Path::new("bundle.json"),
            std::path::Path::new("trusted-root.json"),
            std::path::Path::new("subject"),
            &policy,
        );
        assert_eq!(arguments.first().map(String::as_str), Some("verify-blob"));
        for required in [
            "--bundle",
            "--trusted-root",
            "--certificate-identity",
            "--certificate-oidc-issuer",
            "--certificate-github-workflow-repository",
            "--certificate-github-workflow-name",
            "--certificate-github-workflow-ref",
            "--certificate-github-workflow-sha",
        ] {
            assert!(arguments.iter().any(|argument| argument == required));
        }
        assert!(!arguments.iter().any(|argument| {
            matches!(
                argument.as_str(),
                "--insecure-ignore-tlog" | "--insecure-ignore-sct" | "--check-claims=false"
            )
        }));
    }

    #[test]
    fn nonempty_or_legacy_bundle_is_never_verification() {
        for bundle in [
            json!({"bundle":"nonempty"}),
            json!({
                "mediaType":"application/vnd.dev.sigstore.bundle.v0.3+json",
                "verificationMaterial":{"tlogEntries":[]}
            }),
            json!({
                "mediaType":"application/vnd.dev.sigstore.bundle.v0.2+json",
                "verificationMaterial":{"certificate":{"rawBytes":"AA=="},"tlogEntries":[{}]}
            }),
        ] {
            let error = bundle_certificate_claims(&bundle).unwrap_err();
            assert_eq!(error.code, "PP7401");
        }
    }

    #[test]
    fn spdx_closure_rejects_missing_and_dangling_edges() {
        let descriptor = Descriptor {
            media_type: "application/octet-stream".to_owned(),
            digest: digest('c'),
            size: 1,
            artifact_type: None,
            annotations: Some(BTreeMap::new()),
        };
        let valid = json!({
            "@graph":[
                {"spdxId":"release","summary":"product-release"},
                {"spdxId":"artifact","summary":"release-artifact","verifiedUsing":[{"hashValue":"c".repeat(64)}]},
                {"spdxId":"relationship","type":"Relationship","from":"release","to":["artifact"]}
            ]
        });
        validate_sbom_closure(&valid, std::slice::from_ref(&descriptor), &[]).unwrap();
        let mut missing = valid.clone();
        missing["@graph"].as_array_mut().unwrap().remove(1);
        assert!(validate_sbom_closure(&missing, std::slice::from_ref(&descriptor), &[]).is_err());
        let mut dangling = valid;
        dangling["@graph"][2]["to"] = json!(["absent"]);
        assert!(validate_sbom_closure(&dangling, &[descriptor], &[]).is_err());
    }

    #[test]
    fn advisory_policy_requires_fresh_exact_complete_scan_coverage() {
        let subjects = vec![digest('d'), digest('e')];
        let policy = AdvisoryPolicy {
            required_subjects: subjects.clone(),
            database_id: "osv-locked".to_owned(),
            database_digest: digest('f'),
            max_age_seconds: 600,
        };
        let facts = subjects
            .iter()
            .map(|subject| AdvisoryScanFact {
                subject_digest: subject.clone(),
                subject_kind: "component-image".to_owned(),
                database_id: policy.database_id.clone(),
                database_digest: policy.database_digest.clone(),
                scanned_at_unix: 900,
                database_expires_unix: 2_000,
                rejected_findings: 0,
                result_digest: digest('1'),
            })
            .collect::<Vec<_>>();
        assert!(validate_advisory_coverage(&facts, &policy, 1_000).is_ok());
        assert!(validate_advisory_coverage(&facts[..1], &policy, 1_000).is_err());
        assert!(validate_advisory_coverage(&facts, &policy, 2_000).is_err());
        let mut wrong_database = facts;
        wrong_database[0].database_id = "floating-current".to_owned();
        assert!(validate_advisory_coverage(&wrong_database, &policy, 1_000).is_err());
    }

    #[test]
    fn image_scan_groups_are_retained_and_high_ratings_fail_closed() {
        let result = json!({
            "results":[{
                "packages":[{
                    "package":{"ecosystem":"Ubuntu","name":"libc6","version":"1"},
                    "groups":[
                        {"aliases":["CVE-1"],"ids":["USN-1"],"max_severity":"HIGH"},
                        {"aliases":["CVE-2"],"ids":["GO-2"],"max_severity":""}
                    ]
                }]
            }]
        });
        let (findings, package_count, rejected_count) = finding_rows(&result);
        assert_eq!(package_count, 1);
        assert_eq!(findings.len(), 2);
        assert_eq!(rejected_count, 1);
        assert!(findings.iter().any(|finding| finding["id"] == "GO-2"
            && finding["ratings"].as_array().is_some_and(Vec::is_empty)));
    }

    /// The shape that outgrew the scanner's output allowance: one Ubuntu record
    /// repeated for each binary package of a source, enumerating versions and
    /// binary packages of every release.
    #[test]
    fn scan_result_drops_only_the_enumerations_no_rule_reads() {
        let package = |binary: &str| {
            json!({
                "package":{"ecosystem":"Ubuntu:24.04","name":"gcc-14","os_package_name":binary,"version":"14.2.0-4ubuntu2~24.04"},
                "vulnerabilities":[{
                    "id":"UBUNTU-CVE-0000-0001",
                    "severity":[{"type":"Ubuntu","score":"medium"}],
                    "affected":[
                        {
                            "package":{"ecosystem":"Ubuntu:24.04:LTS","name":"gcc-14"},
                            "ranges":[{"type":"ECOSYSTEM","events":[{"introduced":"0"}]}],
                            "versions":["14.2.0-4ubuntu2~24.04"],
                            "ecosystem_specific":{
                                "binaries":[{"binary_name":binary,"binary_version":"14.2.0-4ubuntu2~24.04"}],
                                "urgency":"high"
                            }
                        },
                        {
                            "package":{"ecosystem":"Ubuntu:22.04:LTS","name":"gcc-12"},
                            "versions":["12.3.0-1ubuntu1~22.04"],
                            "ecosystem_specific":{
                                "binaries":[{"binary_name":"cpp-12","binary_version":"12.3.0-1ubuntu1~22.04"}]
                            }
                        }
                    ]
                }],
                "groups":[{"aliases":["CVE-0000-0001"],"ids":["UBUNTU-CVE-0000-0001"],"max_severity":"5.5"}]
            })
        };
        let mut result = json!({
            "results":[{
                "source":{"path":"/var/lib/dpkg/status","type":"os"},
                "packages":[package("cpp-14"),package("libstdc++6")]
            }]
        });
        let judged = finding_rows(&result);
        assert_eq!((judged.0.len(), judged.1, judged.2), (1, 2, 1));
        assert_eq!(judged.0[0]["fix_state"], "no-fixed-version");
        super::drop_unread_enumerations(&mut result);
        assert_eq!(finding_rows(&result), judged);
        let record = &result["results"][0]["packages"][1]["vulnerabilities"][0];
        for entry in record["affected"].as_array().expect("affected entries") {
            assert!(entry.get("versions").is_none());
            assert!(entry.pointer("/ecosystem_specific/binaries").is_none());
        }
        assert_eq!(
            record["affected"][0]["ecosystem_specific"]["urgency"],
            "high"
        );
        assert_eq!(
            record["affected"][0]["ranges"][0]["events"][0]["introduced"],
            "0"
        );
        assert_eq!(record["affected"][1]["ecosystem_specific"], json!({}));
        // A result of another shape is left as it is.
        let mut other = json!({
            "results":[{"packages":[{"vulnerabilities":[{"affected":["x"]}]}]},7]
        });
        let before = other.clone();
        super::drop_unread_enumerations(&mut other);
        assert_eq!(other, before);
    }

    /// One package in the shape OSV-Scanner 2.4.0 writes: `max_severity` is the
    /// `%.1f` of the highest CVSS score of the group, or empty when none is known.
    fn grouped_result(max_severity: &str) -> Value {
        json!({
            "results":[{
                "packages":[{
                    "package":{"ecosystem":"Debian","name":"libc6","version":"1"},
                    "vulnerabilities":[{"id":"CVE-1"}],
                    "groups":[{"aliases":["CVE-1"],"ids":["CVE-1"],"max_severity":max_severity}]
                }]
            }]
        })
    }

    #[test]
    fn image_scan_rejects_numeric_scores_from_high_upward() {
        for (max_severity, expected) in [
            ("10.0", 1),
            ("9.8", 1),
            ("7.0", 1),
            ("6.9", 0),
            ("0.0", 0),
            ("", 0),
        ] {
            let (findings, package_count, rejected) = finding_rows(&grouped_result(max_severity));
            assert_eq!(rejected, expected, "max_severity {max_severity:?}");
            assert_eq!((findings.len(), package_count), (1, 1));
        }
    }

    /// The shape of a real `osv-scanner` 2.4.0 scan of `ubuntu:18.04`: the score is
    /// below high, and Ubuntu's own rating of the same record is not.
    #[test]
    fn image_scan_applies_vendor_ratings_of_the_records_in_a_group() {
        let result = |word: &str, max_severity: &str| {
            json!({"results":[{"packages":[{
                "package":{"ecosystem":"Ubuntu:18.04","name":"glibc","version":"2.27"},
                "vulnerabilities":[
                    {"id":"UBUNTU-CVE-1","severity":[
                        {"type":"CVSS_V3","score":"CVSS:3.1/AV:L/AC:L/PR:L/UI:N/S:U/C:N/I:L/A:N"},
                        {"type":"Ubuntu","score":word}
                    ]},
                    {"id":"UBUNTU-CVE-2","severity":[{"type":"Ubuntu","score":"critical"}]}
                ],
                "groups":[
                    {"aliases":["CVE-1","UBUNTU-CVE-1"],"ids":["UBUNTU-CVE-1"],"max_severity":max_severity}
                ]
            }]}]})
        };
        for (word, max_severity, expected) in [
            ("high", "3.3", 1),
            ("high", "", 1),
            ("medium", "3.3", 0),
            ("medium", "", 0),
            ("medium", "7.5", 1),
        ] {
            let (findings, _, rejected) = finding_rows(&result(word, max_severity));
            assert_eq!(rejected, expected, "{word} {max_severity:?}");
            assert_eq!(
                findings.len(),
                1,
                "another group's record is not this group's"
            );
        }
    }

    #[test]
    fn rating_values_are_vendor_words_or_finite_scores() {
        for rejected in [
            "vendor:HIGH",
            "vendor:critical",
            "scanner:7.0",
            "scanner:9.8",
            "9.8",
        ] {
            assert!(rating_is_rejected(rejected), "{rejected}");
        }
        for accepted in [
            "vendor:medium",
            "scanner:6.9",
            "scanner:",
            "scanner:NaN",
            "scanner:inf",
            "CVSS_V3:CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:H/I:H/A:H",
        ] {
            assert!(!rating_is_rejected(accepted), "{accepted}");
        }
    }

    /// 2026-12-23T00:00:00Z, the day the fixture entries are approved.
    const TODAY: u64 = 20_810 * 86_400;
    const DAY: u64 = 86_400;

    fn exception_bytes(entries: Value) -> Vec<u8> {
        crate::holo::canonical::encode_value(&json!({
            "exceptions":entries,
            "schema":"prismpm/image-advisory-exceptions/1"
        }))
        .unwrap()
    }

    fn exceptions(entries: Value) -> ExceptionList {
        ExceptionList::parse(&exception_bytes(entries)).unwrap()
    }

    fn list_error(entries: Value) -> String {
        let error = ExceptionList::parse(&exception_bytes(entries)).unwrap_err();
        assert_eq!(error.code, "PP7801");
        error.message
    }

    fn cached_scan_of(
        result: Value,
        kind: &str,
        locked_sdk: bool,
        list: &ExceptionList,
    ) -> (Value, ImageInput) {
        let descriptor = json!({
            "digest":format!("sha256:{}", "a".repeat(64)),
            "platform":{"architecture":"amd64","os":"linux"}
        });
        let index = json!({
            "mediaType":crate::oci::OCI_INDEX,
            "manifests":[descriptor.clone()]
        })
        .to_string();
        let image = ImageInput {
            reference: format!("registry.test/app@{}", sha(index.as_bytes())),
            digest: sha(index.as_bytes()),
            kind: kind.to_owned(),
            locked_sdk,
        };
        let judged = judged_findings(&result, &image, "linux/amd64", list, TODAY).unwrap();
        let scan = json!({
            "database_set_digest":"databases",
            "excepted_count":judged.excepted,
            "exception_list":list.value(),
            "exception_list_digest":list.digest(),
            "finding_count":judged.findings.len(),
            "findings":judged.findings,
            "index_manifest":index,
            "package_count":judged.package_count,
            "platform":"linux/amd64",
            "platform_descriptor":descriptor,
            "policy":IMAGE_SCAN_POLICY,
            "reference":image.reference,
            "rejected_count":judged.rejected,
            "result_digest":sha(&crate::holo::canonical::encode_value(&result).unwrap()),
            "result":result,
            "scanner_digest":format!("sha256:{}", "b".repeat(64)),
            "schema":IMAGE_SCAN_SCHEMA,
            "subject":image.digest,
            "subject_kind":image.kind
        });
        (scan, image)
    }

    fn cached_scan(result: Value) -> (Value, ImageInput) {
        cached_scan_of(result, "runtime", false, &exceptions(json!([])))
    }

    fn read_cached_under(
        scan: &Value,
        image: &ImageInput,
        list: &ExceptionList,
        now_unix: u64,
    ) -> Result<Value, crate::error::PrismError> {
        verify_image_scan(
            &serde_json::to_vec(scan).unwrap(),
            image,
            "linux/amd64",
            "databases",
            list,
            now_unix,
        )
    }

    fn read_cached(scan: &Value, image: &ImageInput) -> Result<Value, crate::error::PrismError> {
        read_cached_under(scan, image, &exceptions(json!([])), TODAY)
    }

    #[test]
    fn cached_image_scan_is_judged_again_from_its_bound_result() {
        let (scan, image) = cached_scan(grouped_result("9.8"));
        assert_eq!(read_cached(&scan, &image).unwrap()["rejected_count"], 1);

        // Edited to read clean, with counts that agree. A record written before
        // numeric scores were rejected looks the same, so it must be scanned again.
        let mut edited = scan.clone();
        edited["findings"][0]["rejected"] = json!(false);
        edited["rejected_count"] = json!(0);
        assert_eq!(read_cached(&edited, &image).unwrap_err().code, "PP7801");

        let mut emptied = scan.clone();
        emptied["findings"] = json!([]);
        emptied["finding_count"] = json!(0);
        emptied["rejected_count"] = json!(0);
        assert_eq!(read_cached(&emptied, &image).unwrap_err().code, "PP7801");

        let mut recounted = scan;
        recounted["package_count"] = json!(9);
        assert_eq!(read_cached(&recounted, &image).unwrap_err().code, "PP7801");
    }

    const ADVISORY: &str = "GHSA-aaaa-bbbb-cccc";
    const BINARY: &str = "/usr/local/bin/slsa-verifier";

    /// One module linked into one shipped file, in the shape OSV-Scanner 2.4.0
    /// writes for an image: a result per source, whose path is the file the
    /// packages were read from, and the full advisory records of each package.
    fn linked_module(location: &str, events: Value, max_severity: &str) -> Value {
        json!({
            "source":{"path":location,"type":"artifact"},
            "packages":[{
                "package":{"ecosystem":"Go","name":"github.com/docker/docker","version":"28.5.2"},
                "vulnerabilities":[{
                    "id":ADVISORY,
                    "aliases":["CVE-2026-1"],
                    "affected":[{
                        "package":{"ecosystem":"Go","name":"github.com/docker/docker"},
                        "ranges":[{"type":"SEMVER","events":events}]
                    }]
                }],
                "groups":[{"aliases":["CVE-2026-1",ADVISORY],"ids":[ADVISORY],"max_severity":max_severity}]
            }]
        })
    }

    fn unfixed() -> Value {
        json!({"results":[linked_module(BINARY, json!([{"introduced":"0"}]), "9.8")]})
    }

    fn fixed_upstream() -> Value {
        json!({"results":[linked_module(
            BINARY,
            json!([{"introduced":"0"},{"fixed":"29.0.0"}]),
            "9.8"
        )]})
    }

    /// The module of `fixed_upstream` in a file that does not state its
    /// version: the scanner cannot compare `(devel)` with the fixed version.
    fn devel() -> Value {
        let mut result = fixed_upstream();
        result["results"][0]["packages"][0]["package"]["version"] = json!("(devel)");
        result
    }

    fn devel_entry() -> Value {
        changed(entry("version-not-stated"), "version", json!("(devel)"))
    }

    /// An entry valid for the longest time `no-upstream-release` allows.
    fn entry(reason: &str) -> Value {
        json!({
            "advisory":ADVISORY,
            "approved":"2026-12-23",
            "approver":"owner",
            "ecosystem":"Go",
            "evidence":"https://github.com/advisories/GHSA-aaaa-bbbb-cccc",
            "expires":"2027-01-22",
            "location":BINARY,
            "package":"github.com/docker/docker",
            "platforms":["linux/amd64"],
            "reason":reason,
            "subject_kind":"sdk-image",
            "tracking":"https://github.com/UOR-Foundation/prismpm/issues/1",
            "version":"28.5.2"
        })
    }

    fn changed(mut entry: Value, key: &str, value: Value) -> Value {
        entry[key] = value;
        entry
    }

    fn sdk_image() -> ImageInput {
        ImageInput {
            reference: "registry.test/sdk@sha256:0".to_owned(),
            digest: "sha256:0".to_owned(),
            kind: "sdk-image".to_owned(),
            locked_sdk: true,
        }
    }

    /// Judge the SDK image's amd64 scan and return (rejected, excepted).
    fn judge(result: &Value, entries: Value) -> Result<(u64, u64), String> {
        judged_findings(
            result,
            &sdk_image(),
            "linux/amd64",
            &exceptions(entries),
            TODAY,
        )
        .map(|judged| (judged.rejected, judged.excepted))
        .map_err(|error| {
            assert_eq!(error.code, "PP7801");
            error.message
        })
    }

    #[test]
    fn named_exception_clears_exactly_the_finding_it_names() {
        let (plain, package_count, rejected) = finding_rows(&unfixed());
        assert_eq!((plain.len(), package_count, rejected), (1, 1, 1));
        assert_eq!(plain[0]["fix_state"], "no-fixed-version");
        assert_eq!(plain[0]["location"], BINARY);
        assert_eq!(plain[0]["disposition"], "rejected");

        let named = entry("no-fixed-version");
        let list = exceptions(json!([named.clone()]));
        let judged =
            judged_findings(&unfixed(), &sdk_image(), "linux/amd64", &list, TODAY).unwrap();
        assert_eq!((judged.rejected, judged.excepted), (0, 1));
        assert_eq!(judged.findings[0]["rejected"], false);
        assert_eq!(judged.findings[0]["disposition"], "excepted");
        assert_eq!(judged.findings[0]["exception"], named);
        // Nothing else about the finding changes.
        for key in [
            "ratings",
            "ids",
            "aliases",
            "fix_state",
            "location",
            "version",
        ] {
            assert_eq!(judged.findings[0][key], plain[0][key], "{key}");
        }

        // An alias of the group names it as well as one of its identifiers.
        let alias = changed(entry("no-fixed-version"), "advisory", json!("CVE-2026-1"));
        assert_eq!(judge(&unfixed(), json!([alias])), Ok((0, 1)));

        // The attested reason, for a module whose record states a fix.
        assert_eq!(
            judge(&fixed_upstream(), json!([entry("no-upstream-release")])),
            Ok((0, 1))
        );

        // The other attested reason, for a file that does not state the
        // module's version.
        assert_eq!(judge(&devel(), json!([devel_entry()])), Ok((0, 1)));

        // The same module in a second file is a second finding and stays rejected.
        let other = "/usr/local/libexec/docker/cli-plugins/docker-buildx";
        let two = json!({"results":[
            linked_module(BINARY, json!([{"introduced":"0"}]), "9.8"),
            linked_module(other, json!([{"introduced":"0"}]), "9.8")
        ]});
        assert_eq!(judge(&two, json!([entry("no-fixed-version")])), Ok((1, 1)));
    }

    #[test]
    fn empty_exception_list_changes_no_judgement() {
        let empty = exceptions(json!([]));
        for result in [
            unfixed(),
            fixed_upstream(),
            grouped_result("9.8"),
            grouped_result("6.9"),
            grouped_result(""),
            json!({"results":[]}),
        ] {
            let (findings, package_count, rejected) = finding_rows(&result);
            for (image, platform) in [
                (sdk_image(), "linux/amd64"),
                (sdk_image(), "linux/arm64"),
                (cached_scan(json!({})).1, "linux/amd64"),
            ] {
                let judged = judged_findings(&result, &image, platform, &empty, TODAY).unwrap();
                assert_eq!(judged.findings, findings);
                assert_eq!(
                    (judged.package_count, judged.rejected, judged.excepted),
                    (package_count, rejected, 0)
                );
            }
        }
    }

    #[test]
    fn unrated_and_accepted_findings_cannot_be_excepted_and_are_unchanged() {
        for max_severity in ["6.9", ""] {
            let result = json!({"results":[
                linked_module(BINARY, json!([{"introduced":"0"}]), max_severity)
            ]});
            let (findings, _, rejected) = finding_rows(&result);
            assert_eq!(rejected, 0);
            assert_eq!(findings[0]["disposition"], "accepted");
            assert!(findings[0].get("exception").is_none());
            let error = judge(&result, json!([entry("no-fixed-version")])).unwrap_err();
            assert!(
                error.contains("names a finding the gate does not reject"),
                "{error}"
            );
        }
    }

    #[test]
    fn no_fixed_version_is_void_once_a_record_states_a_fix() {
        for events in [
            json!([{"introduced":"0"},{"fixed":"29.0.0"}]),
            json!([{"introduced":"0"},{"last_affected":"28.5.2"}]),
            json!([{"introduced":"0"},{"limit":"29.0.0"}]),
        ] {
            let result = json!({"results":[linked_module(BINARY, events, "9.8")]});
            assert_eq!(finding_rows(&result).2, 1, "the finding is rejected again");
            let error = judge(&result, json!([entry("no-fixed-version")])).unwrap_err();
            assert!(error.contains("is void"), "{error}");
            assert!(error.contains("fix-stated"), "{error}");
        }
        // A record this gate cannot read as an open range is no proof either.
        let mut unreadable = unfixed();
        unreadable["results"][0]["packages"][0]["vulnerabilities"][0]["affected"][0]["ranges"] =
            json!([]);
        let error = judge(&unreadable, json!([entry("no-fixed-version")])).unwrap_err();
        assert!(error.contains("unverifiable"), "{error}");
        // The attested reason is not a way around the machine check.
        let error = judge(&unfixed(), json!([entry("no-upstream-release")])).unwrap_err();
        assert!(
            error.contains("`no-upstream-release` does not hold"),
            "{error}"
        );
        // Nor is the other one: it holds only for a Go module of unstated
        // version, linked into a shipped file, whose record states a fix.
        let stated = entry("version-not-stated");
        let mut open = unfixed();
        open["results"][0]["packages"][0]["package"]["version"] = json!("(devel)");
        let mut from_os = devel();
        from_os["results"][0]["source"]["type"] = json!("os");
        for (result, named) in [
            (fixed_upstream(), stated),
            (open, devel_entry()),
            (from_os, devel_entry()),
        ] {
            let error = judge(&result, json!([named])).unwrap_err();
            assert!(
                error.contains("`version-not-stated` does not hold"),
                "{error}"
            );
        }
    }

    #[test]
    fn no_upstream_release_is_only_for_a_module_linked_into_a_shipped_file() {
        let mut os_package = fixed_upstream();
        os_package["results"][0]["source"] = json!({"path":BINARY,"type":"os"});
        let error = judge(&os_package, json!([entry("no-upstream-release")])).unwrap_err();
        assert!(
            error.contains("`no-upstream-release` does not hold"),
            "{error}"
        );

        let mut npm = fixed_upstream();
        npm["results"][0]["packages"][0]["package"]["ecosystem"] = json!("npm");
        npm["results"][0]["packages"][0]["vulnerabilities"][0]["affected"][0]["package"]
            ["ecosystem"] = json!("npm");
        let named = changed(entry("no-upstream-release"), "ecosystem", json!("npm"));
        let error = judge(&npm, json!([named])).unwrap_err();
        assert!(
            error.contains("`no-upstream-release` does not hold"),
            "{error}"
        );
    }

    const DPKG: &str = "/var/lib/dpkg/status";

    /// One Ubuntu source package as OSV-Scanner reports it from the dpkg
    /// database, with the `affected` entries of its one advisory record.
    fn os_package(affected: Value) -> Value {
        json!({"results":[{
            "source":{"path":DPKG,"type":"os"},
            "packages":[{
                "package":{"ecosystem":"Ubuntu:24.04","name":"cjson","version":"1.7.17-1"},
                "vulnerabilities":[{"id":"UBUNTU-CVE-2026-1","affected":affected}],
                "groups":[{
                    "aliases":["CVE-2026-1","UBUNTU-CVE-2026-1"],
                    "ids":["UBUNTU-CVE-2026-1"],
                    "max_severity":"9.8"
                }]
            }]
        }]})
    }

    fn ubuntu(ecosystem: &str, events: Value) -> Value {
        json!({
            "package":{"ecosystem":ecosystem,"name":"cjson"},
            "ranges":[{"type":"ECOSYSTEM","events":events}]
        })
    }

    fn archive_entry(reason: &str) -> Value {
        let mut named = entry(reason);
        for (key, value) in [
            ("advisory", "UBUNTU-CVE-2026-1"),
            ("ecosystem", "Ubuntu:24.04"),
            ("location", DPKG),
            ("package", "cjson"),
            ("version", "1.7.17-1"),
        ] {
            named[key] = json!(value);
        }
        named
    }

    #[test]
    fn no_fix_in_archive_holds_only_while_ubuntu_pro_alone_states_the_fix() {
        let pro = || {
            ubuntu(
                "Ubuntu:Pro:24.04:LTS",
                json!([{"introduced":"0"},{"fixed":"1.7.17-1ubuntu0.1~esm3"}]),
            )
        };
        let archive = || {
            ubuntu(
                "Ubuntu:24.04:LTS",
                json!([{"introduced":"0"},{"fixed":"1.7.17-1ubuntu0.1"}]),
            )
        };
        let result = os_package(json!([pro()]));
        let (plain, _, rejected) = finding_rows(&result);
        assert_eq!(rejected, 1);
        assert_eq!(plain[0]["fix_state"], "pro-only-fix");
        assert_eq!(plain[0]["source_type"], "os");
        assert_eq!(
            judge(&result, json!([archive_entry("no-fix-in-archive")])),
            Ok((0, 1))
        );

        // The record states a fix, so neither other reason covers it.
        for reason in ["no-fixed-version", "no-upstream-release"] {
            let error = judge(&result, json!([archive_entry(reason)])).unwrap_err();
            assert!(
                error.contains(&format!("`{reason}` does not hold")),
                "{error}"
            );
            assert!(error.contains("pro-only-fix"), "{error}");
        }

        // Void once the ordinary archive states a fix, once nothing states
        // one, or when the Pro fix does not carry the Pro version marker.
        for (affected, state) in [
            (json!([archive()]), "fix-stated"),
            (json!([archive(), pro()]), "fix-stated"),
            (
                json!([ubuntu("Ubuntu:Pro:24.04:LTS", json!([{"introduced":"0"}]))]),
                "no-fixed-version",
            ),
            (
                json!([ubuntu(
                    "Ubuntu:Pro:24.04:LTS",
                    json!([{"introduced":"0"},{"fixed":"1.7.17-1ubuntu0.1"}])
                )]),
                "fix-stated",
            ),
            (
                json!([ubuntu(
                    "Ubuntu:Pro:22.04:LTS",
                    json!([{"introduced":"0"},{"fixed":"1.7.15-1ubuntu0.1~esm3"}])
                )]),
                "unverifiable",
            ),
        ] {
            let error = judge(
                &os_package(affected),
                json!([archive_entry("no-fix-in-archive")]),
            )
            .unwrap_err();
            assert!(
                error.contains("`no-fix-in-archive` does not hold"),
                "{error}"
            );
            assert!(error.contains(state), "{state}: {error}");
        }

        // An operating-system package only, whatever a module's record says.
        let mut linked = result;
        linked["results"][0]["source"]["type"] = json!("artifact");
        let error = judge(&linked, json!([archive_entry("no-fix-in-archive")])).unwrap_err();
        assert!(
            error.contains("`no-fix-in-archive` does not hold"),
            "{error}"
        );

        // 90 days, as for the other reason the scan result re-checks.
        let until = |expires: &str| {
            changed(
                archive_entry("no-fix-in-archive"),
                "expires",
                json!(expires),
            )
        };
        exceptions(json!([until("2027-03-23")]));
        assert!(list_error(json!([until("2027-03-24")])).contains("1 to 90 days"));
    }

    #[test]
    fn an_exception_that_does_not_name_one_rejected_finding_fails_closed() {
        for (key, value) in [
            ("advisory", json!("GHSA-xxxx-yyyy-zzzz")),
            ("ecosystem", json!("npm")),
            ("package", json!("github.com/docker/cli")),
            ("version", json!("28.5.1")),
            ("location", json!("/usr/local/bin/cosign")),
        ] {
            let stale = changed(entry("no-fixed-version"), key, value);
            let error = judge(&unfixed(), json!([stale])).unwrap_err();
            assert!(error.contains("names no finding"), "{key}: {error}");
        }
        // A list for a clean image is as stale as a list for another image.
        let error = judge(&json!({"results":[]}), json!([entry("no-fixed-version")])).unwrap_err();
        assert!(error.contains("names no finding"), "{error}");

        // Two entries, by identifier and by alias, cover one finding.
        let alias = changed(entry("no-fixed-version"), "advisory", json!("CVE-2026-1"));
        let error = judge(&unfixed(), json!([alias, entry("no-fixed-version")])).unwrap_err();
        assert!(error.contains("another entry already covers"), "{error}");

        // One entry names two findings that share an alias.
        let mut twice = unfixed();
        let mut second = twice["results"][0]["packages"][0].clone();
        second["groups"][0]["ids"] = json!(["GO-2026-0001"]);
        second["vulnerabilities"][0]["id"] = json!("GO-2026-0001");
        twice["results"][0]["packages"]
            .as_array_mut()
            .unwrap()
            .push(second);
        let alias = changed(entry("no-fixed-version"), "advisory", json!("CVE-2026-1"));
        let error = judge(&twice, json!([alias])).unwrap_err();
        assert!(error.contains("names more than one finding"), "{error}");
    }

    #[test]
    fn exception_dates_are_bounded_and_read_from_the_gate_clock() {
        let list = exceptions(json!([entry("no-fixed-version")]));
        let judge_at = |now_unix: u64| {
            judged_findings(&unfixed(), &sdk_image(), "linux/amd64", &list, now_unix)
                .map(|judged| judged.excepted)
                .map_err(|error| {
                    assert_eq!(error.code, "PP7801");
                    error.message
                })
        };
        assert_eq!(judge_at(TODAY), Ok(1));
        // The last second of the day before `expires`.
        assert_eq!(judge_at(TODAY + 30 * DAY - 1), Ok(1));
        assert!(judge_at(TODAY + 30 * DAY)
            .unwrap_err()
            .contains("expired on 2027-01-22"));
        assert!(judge_at(TODAY - 1)
            .unwrap_err()
            .contains("approved on a future date"));

        // An expired entry refuses every image, not only the one it names.
        let component = cached_scan(json!({})).1;
        let error = judged_findings(
            &unfixed(),
            &component,
            "linux/amd64",
            &list,
            TODAY + 30 * DAY,
        )
        .err()
        .unwrap();
        assert_eq!(error.code, "PP7801");

        // 90 days for the checked reason, 30 for each attested one.
        let until = |reason: &str, expires: &str| changed(entry(reason), "expires", json!(expires));
        exceptions(json!([until("no-fixed-version", "2027-03-23")]));
        assert!(
            list_error(json!([until("no-fixed-version", "2027-03-24")])).contains("1 to 90 days")
        );
        for attested in ["no-upstream-release", "version-not-stated"] {
            exceptions(json!([until(attested, "2027-01-22")]));
            assert!(list_error(json!([until(attested, "2027-01-23")])).contains("1 to 30 days"));
        }
        for expires in ["2026-12-23", "2026-12-22"] {
            assert!(
                list_error(json!([until("no-fixed-version", expires)])).contains("1 to 90 days")
            );
        }
        for (key, value) in [("expires", "2027-02-30"), ("approved", "23-12-2026")] {
            let malformed = changed(entry("no-fixed-version"), key, json!(value));
            assert!(
                list_error(json!([malformed])).contains("YYYY-MM-DD"),
                "{key}"
            );
        }
    }

    #[test]
    fn malformed_or_duplicated_exception_lists_fail_closed() {
        for (key, value, expected) in [
            (
                "subject_kind",
                json!("component-image"),
                "other than the SDK image",
            ),
            ("subject_kind", json!("runtime"), "other than the SDK image"),
            (
                "location",
                json!("usr/local/bin/slsa-verifier"),
                "absolute path",
            ),
            (
                "reason",
                json!("accepted-risk"),
                "not one of the four allowed",
            ),
            ("platforms", json!([]), "platforms"),
            (
                "platforms",
                json!(["linux/arm64", "linux/amd64"]),
                "platforms",
            ),
            (
                "platforms",
                json!(["linux/amd64", "linux/amd64"]),
                "platforms",
            ),
            ("platforms", json!(["linux/riscv64"]), "platforms"),
            ("platforms", json!(["linux/amd64", 1]), "platforms"),
            ("platforms", json!("linux/amd64"), "platforms"),
            ("approver", json!("the owner"), "not printable text"),
            ("approver", json!("-owner"), "not an account name"),
            (
                "approver",
                json!("owner@example.test"),
                "not an account name",
            ),
            (
                "evidence",
                json!("http://example.test/advisory"),
                "not an https URL",
            ),
            (
                "tracking",
                json!("https://github.com/UOR-Foundation/prismpm/pull/1"),
                "not an issue",
            ),
            (
                "tracking",
                json!("https://github.com/other/prismpm/issues/1"),
                "not an issue",
            ),
            (
                "tracking",
                json!("https://github.com/UOR-Foundation/prismpm/issues/"),
                "not an issue",
            ),
            (
                "tracking",
                json!("https://github.com/UOR-Foundation/a/b/issues/1"),
                "not an issue",
            ),
            ("version", json!(""), "not printable text"),
            ("package", json!(7), "not printable text"),
            ("advisory", json!("GHSA aaaa"), "not printable text"),
        ] {
            let error = list_error(json!([changed(entry("no-fixed-version"), key, value)]));
            assert!(error.contains(expected), "{key}: {error}");
        }
        let mut missing = entry("no-fixed-version");
        missing.as_object_mut().unwrap().remove("tracking");
        assert!(list_error(json!([missing])).contains("exactly the required members"));
        let extra = changed(entry("no-fixed-version"), "note", json!("temporary"));
        assert!(list_error(json!([extra])).contains("exactly the required members"));
        assert!(list_error(json!(["GHSA-aaaa-bbbb-cccc"])).contains("is not an object"));

        // The same finding twice, or entries out of their order.
        let first = entry("no-fixed-version");
        let later = changed(entry("no-fixed-version"), "version", json!("28.5.3"));
        exceptions(json!([first.clone(), later.clone()]));
        for entries in [
            json!([first.clone(), first.clone()]),
            json!([later, first.clone()]),
            json!([
                first.clone(),
                changed(first.clone(), "platforms", json!(["linux/arm64"]))
            ]),
        ] {
            assert!(list_error(entries).contains("duplicate or out of order"));
        }

        // The file itself: another schema, extra members, or bytes a reviewer
        // could read differently from this parser.
        for bytes in [
            &br#"{"exceptions":[],"schema":"prismpm/image-advisory-exceptions/2"}"#[..],
            br#"{"exceptions":[],"note":"x","schema":"prismpm/image-advisory-exceptions/1"}"#,
            br#"{"exceptions":{},"schema":"prismpm/image-advisory-exceptions/1"}"#,
            br#"{"schema":"prismpm/image-advisory-exceptions/1"}"#,
            br#"{"schema":"prismpm/image-advisory-exceptions/1","exceptions":[]}"#,
            br#"{"exceptions":[],"exceptions":[],"schema":"prismpm/image-advisory-exceptions/1"}"#,
            br#"{"exceptions":[],"schema":"other","schema":"prismpm/image-advisory-exceptions/1"}"#,
            br#"{"exceptions":[],"schema":"prismpm/image-advisory-exceptions/1"} trailing"#,
            b"[]",
            b"",
        ] {
            let error = ExceptionList::parse(bytes).unwrap_err();
            assert_eq!(error.code, "PP7801", "{}", String::from_utf8_lossy(bytes));
        }
        // Layout is free: the reviewed file is indented.
        ExceptionList::parse(
            b"{\r\n  \"exceptions\": [],\r\n  \"schema\": \"prismpm/image-advisory-exceptions/1\"\r\n}\r\n",
        )
        .unwrap();
    }

    #[test]
    fn only_the_locked_sdk_image_and_the_named_platform_are_excepted() {
        let list = exceptions(json!([entry("no-fixed-version")]));
        // A system model may give its own image any kind, including this one.
        let mut imitation = sdk_image();
        imitation.locked_sdk = false;
        let component = cached_scan(json!({})).1;
        for image in [imitation, component] {
            let judged = judged_findings(&unfixed(), &image, "linux/amd64", &list, TODAY).unwrap();
            assert_eq!((judged.rejected, judged.excepted), (1, 0));
            assert_eq!(judged.findings, finding_rows(&unfixed()).0);
        }
        // The entry names linux/amd64 only, so the other platform's scan is
        // neither excepted nor required to hold the finding.
        let other = judged_findings(&unfixed(), &sdk_image(), "linux/arm64", &list, TODAY).unwrap();
        assert_eq!((other.rejected, other.excepted), (1, 0));
        let clean = judged_findings(
            &json!({"results":[]}),
            &sdk_image(),
            "linux/arm64",
            &list,
            TODAY,
        )
        .unwrap();
        assert_eq!((clean.rejected, clean.excepted), (0, 0));
        // Named for both platforms, it must hold on both.
        let both = exceptions(json!([changed(
            entry("no-fixed-version"),
            "platforms",
            json!(["linux/amd64", "linux/arm64"])
        )]));
        let judged =
            judged_findings(&unfixed(), &sdk_image(), "linux/arm64", &both, TODAY).unwrap();
        assert_eq!((judged.rejected, judged.excepted), (0, 1));
        assert!(judged_findings(
            &json!({"results":[]}),
            &sdk_image(),
            "linux/arm64",
            &both,
            TODAY
        )
        .is_err());
    }

    #[test]
    fn cached_scan_is_bound_to_the_record_schema_and_the_exception_list() {
        let list = exceptions(json!([entry("no-fixed-version")]));
        let (scan, image) = cached_scan_of(unfixed(), "sdk-image", true, &list);
        let read = read_cached_under(&scan, &image, &list, TODAY).unwrap();
        assert_eq!(read["rejected_count"], 0);
        assert_eq!(read["excepted_count"], 1);
        assert_eq!(read["exception_list_digest"], list.digest());
        assert_eq!(read["findings"][0]["exception"], entry("no-fixed-version"));

        // The record of the earlier schema, as that version wrote it.
        let mut earlier = scan.clone();
        earlier["schema"] = json!("prismpm/image-advisory-scan/1");
        for key in ["excepted_count", "exception_list", "exception_list_digest"] {
            earlier.as_object_mut().unwrap().remove(key);
        }
        let error = read_cached_under(&earlier, &image, &list, TODAY).unwrap_err();
        assert_eq!(error.code, "PP7801");
        assert!(error.message.contains("another record schema"));

        // Judged under the empty list, read under this one, and the reverse.
        let empty = exceptions(json!([]));
        let (unexcepted, _) = cached_scan_of(unfixed(), "sdk-image", true, &empty);
        for (record, reader) in [(&unexcepted, &list), (&scan, &empty)] {
            let error = read_cached_under(record, &image, reader, TODAY).unwrap_err();
            assert_eq!(error.code, "PP7801");
            assert!(error.message.contains("another exception list"));
        }

        // A record that carries this list's digest but not its judgement.
        let mut relabelled = unexcepted;
        relabelled["exception_list"] = list.value().clone();
        relabelled["exception_list_digest"] = json!(list.digest());
        assert_eq!(
            read_cached_under(&relabelled, &image, &list, TODAY)
                .unwrap_err()
                .code,
            "PP7801"
        );
        // A record that claims an exception the list does not hold.
        let mut claimed = cached_scan_of(unfixed(), "sdk-image", true, &empty).0;
        claimed["findings"][0]["rejected"] = json!(false);
        claimed["findings"][0]["disposition"] = json!("excepted");
        claimed["findings"][0]["exception"] = entry("no-fixed-version");
        claimed["rejected_count"] = json!(0);
        claimed["excepted_count"] = json!(1);
        assert_eq!(
            read_cached_under(&claimed, &image, &empty, TODAY)
                .unwrap_err()
                .code,
            "PP7801"
        );
        // The same record read for an image that is not the locked SDK image.
        let mut component = image.clone();
        component.locked_sdk = false;
        assert_eq!(
            read_cached_under(&scan, &component, &list, TODAY)
                .unwrap_err()
                .code,
            "PP7801"
        );
        // A cached exception does not outlive its entry.
        let error = read_cached_under(&scan, &image, &list, TODAY + 30 * DAY).unwrap_err();
        assert!(error.message.contains("expired on"));
        let mut repoliced = scan;
        repoliced["policy"] =
            json!("reject-vendor-high-or-critical; retain all rated and unrated findings");
        assert_eq!(
            read_cached_under(&repoliced, &image, &list, TODAY)
                .unwrap_err()
                .code,
            "PP7801"
        );
    }

    /// `scripts/image-advisory-exceptions.mjs` derives findings from a scan
    /// result as this gate does. Both are held to one checked-in record: the
    /// script's own test requires it to derive exactly these findings.
    #[test]
    fn checked_in_scan_record_is_what_this_gate_derives() {
        let bytes = include_bytes!("../../../tests/data/image-advisory-scan.json");
        let scan: Value = serde_json::from_slice(bytes).unwrap();
        let image = ImageInput {
            reference: scan["reference"].as_str().unwrap().to_owned(),
            digest: scan["subject"].as_str().unwrap().to_owned(),
            kind: "sdk-image".to_owned(),
            locked_sdk: true,
        };
        let read = verify_image_scan(
            bytes,
            &image,
            "linux/amd64",
            scan["database_set_digest"].as_str().unwrap(),
            // The record was judged under the empty list. The shipped list
            // names findings of the released SDK image, which this is not.
            &exceptions(json!([])),
            TODAY,
        )
        .unwrap();
        assert_eq!(read, scan);
        let count = |state: &str| {
            read["findings"]
                .as_array()
                .unwrap()
                .iter()
                .filter(|finding| finding["fix_state"] == state)
                .count()
        };
        assert_eq!(
            (
                count("no-fixed-version"),
                count("pro-only-fix"),
                count("fix-stated"),
                count("unverifiable")
            ),
            (6, 1, 4, 2)
        );
        assert_eq!(read["rejected_count"], 11);
    }

    #[test]
    fn scan_record_satisfies_the_published_fetch_result_contract() {
        let schema: Value =
            serde_json::from_slice(include_bytes!("../schemas/fetch-result.schema.json")).unwrap();
        let validator = jsonschema::validator_for(&json!({
            "$defs":schema["$defs"],
            "$ref":"#/$defs/imageAdvisory",
            "$schema":schema["$schema"]
        }))
        .unwrap();
        let list = exceptions(json!([entry("no-fixed-version")]));
        let unstated = exceptions(json!([devel_entry()]));
        for (result, list) in [
            (unfixed(), &list),
            (unfixed(), &exceptions(json!([]))),
            (devel(), &unstated),
            (
                fixed_upstream(),
                &exceptions(json!([entry("no-upstream-release")])),
            ),
            (
                os_package(json!([ubuntu(
                    "Ubuntu:Pro:24.04:LTS",
                    json!([{"introduced":"0"},{"fixed":"1.7.17-1ubuntu0.1~esm3"}])
                )])),
                &exceptions(json!([archive_entry("no-fix-in-archive")])),
            ),
            (grouped_result(""), &exceptions(json!([]))),
        ] {
            let (mut scan, _) = cached_scan_of(result, "sdk-image", true, list);
            // The fixture stands in for the fields the scan itself supplies.
            scan["database_set"] = json!([]);
            scan["database_set_digest"] = json!(digest('d'));
            let errors = validator
                .iter_errors(&scan)
                .map(|error| error.to_string())
                .collect::<Vec<_>>();
            assert!(errors.is_empty(), "{errors:?}");
        }
        let exception_schema: Value = serde_json::from_slice(include_bytes!(
            "../schemas/image-advisory-exceptions.schema.json"
        ))
        .unwrap();
        assert_eq!(
            exception_schema["$defs"]["exception"], schema["$defs"]["exception"],
            "one definition of an entry"
        );
        let list_validator = jsonschema::validator_for(&exception_schema).unwrap();
        assert!(list_validator.is_valid(list.value()));
        assert!(list_validator.is_valid(ExceptionList::shipped().unwrap().value()));
        assert!(!list_validator.is_valid(&json!({
            "exceptions":[changed(entry("no-fixed-version"), "reason", json!("accepted-risk"))],
            "schema":"prismpm/image-advisory-exceptions/1"
        })));
    }
}
