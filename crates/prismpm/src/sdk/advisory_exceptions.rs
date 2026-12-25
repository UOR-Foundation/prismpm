//! Named exceptions to the image advisory gate.
//!
//! The gate rejects every image finding rated high or critical. The publisher
//! may name, in `model/image-advisory-exceptions.json`, a rejected finding of
//! the SDK image that no image change can clear yet. That file is compiled into
//! the product, so a project cannot add to it, and it applies to the SDK image
//! of `prismpm.lock` only: a project's own component images are never excepted.
//!
//! An entry names one finding exactly (advisory, ecosystem, package, version,
//! the location the scanner reports, and the platforms) and gives one of four
//! reasons.
//!
//! `no-fixed-version` is **checked here on every judgement**, from the scan
//! result the record binds by digest: every advisory record of the finding
//! must state, for this package in this ecosystem and release, only open
//! ranges. A `fixed`, `last_affected` or `limit` event voids the entry, and so
//! does a record this code cannot read that way.
//!
//! `no-fix-in-archive` is **checked in part**. Checked on every judgement,
//! from the same bound result: the finding is an operating-system package, and
//! its records state a fix only for Ubuntu Pro, that is, only in an `affected`
//! entry whose ecosystem carries the `Pro` component and whose every fixed
//! version carries the `esm` marker, while every other entry for the package
//! is open. A fix stated for the ordinary archive voids the entry. **Attested**:
//! that no archive the image build can reach serves that version.
//!
//! `no-upstream-release` is **attested by the approver and not checked**: the
//! module has a fix, and no release of the upstream binary that links it
//! contains that fix. No offline input can show which releases exist. This code
//! checks only what it can: the finding is a module linked into a file
//! (`artifact` source, Go or crates.io), and its record does state a fix, so
//! the stronger reason is not available. The entry's shorter expiry bounds the
//! rest.
//!
//! `version-not-stated` is **attested by the approver, with its condition
//! checked**: the file that links the module does not state the module's
//! version, and the release of that file contains the fix. Checked on every
//! judgement, from the bound result: the finding is a Go module read from an
//! `artifact` source, its recorded version is exactly `(devel)`, which the
//! scanner cannot compare with any range, and its record states a fix. A
//! stated version voids the entry. Its validity is as short as the other
//! attested reason's.
//!
//! Also attested, for every reason: the approver's identity, the evidence and
//! tracking links, and the judgement that the finding is tolerable until the
//! expiry date.
//!
//! A list that does not describe the scan exactly is an error and not noise.
//! An entry that is malformed, duplicated, out of order, expired, dated in the
//! future, valid for longer than its reason allows, unused, ambiguous, void, or
//! naming a finding the gate does not reject refuses the whole scan with
//! `PP7801`.

use crate::error::PrismError;
use crate::holo::canonical::encode_value;
use serde_json::Value;
use sha2::{Digest, Sha256};

const SHIPPED: &[u8] = include_bytes!("../../model/image-advisory-exceptions.json");
const SCHEMA: &str = "prismpm/image-advisory-exceptions/1";
const SUBJECT_KIND: &str = "sdk-image";
const PLATFORMS: [&str; 2] = ["linux/amd64", "linux/arm64"];
const NO_FIXED_VERSION: &str = "no-fixed-version";
const NO_FIX_IN_ARCHIVE: &str = "no-fix-in-archive";
const NO_UPSTREAM_RELEASE: &str = "no-upstream-release";
const VERSION_NOT_STATED: &str = "version-not-stated";
/// Longest validity, in days from approval, of an entry whose reason the gate
/// checks again from the scan result at every judgement.
const CHECKED_MAX_DAYS: i64 = 90;
/// Longest validity of an attested entry. Nothing re-checks it, so a person must.
const ATTESTED_MAX_DAYS: i64 = 30;
/// The ecosystem whose records separate a subscription archive by a component.
const UBUNTU: &str = "Ubuntu";
const UBUNTU_PRO: &str = "Pro";
/// Every Ubuntu Pro version observed in OSV's Ubuntu records carries this.
const UBUNTU_PRO_VERSION_MARKER: &str = "esm";
/// Ecosystems whose image findings come from the build information of a linked file.
const LINKED_MODULE_ECOSYSTEMS: [&str; 2] = ["Go", "crates.io"];
/// The ecosystem whose linked files may leave a module's version unstated.
const GO: &str = "Go";
/// What a Go file records for a module it was built with from its own tree.
const UNSTATED_VERSION: &str = "(devel)";
const TRACKING_PREFIX: &str = "https://github.com/UOR-Foundation/";
const MAX_ENTRIES: usize = 512;
const MAX_TEXT: usize = 512;
const SECONDS_PER_DAY: u64 = 86_400;
const ENTRY_KEYS: [&str; 13] = [
    "advisory",
    "approved",
    "approver",
    "ecosystem",
    "evidence",
    "expires",
    "location",
    "package",
    "platforms",
    "reason",
    "subject_kind",
    "tracking",
    "version",
];

/// Every applicable range of every record of the finding is open.
pub(crate) const FIX_NONE_STATED: &str = NO_FIXED_VERSION;
/// A record of the finding states a fixed, last affected or limit version.
pub(crate) const FIX_STATED: &str = "fix-stated";
/// The records state fixed versions for Ubuntu Pro alone, and are otherwise open.
pub(crate) const FIX_PRO_ONLY: &str = "pro-only-fix";
/// A record is absent, names no applicable package, or has no version range.
pub(crate) const FIX_UNVERIFIABLE: &str = "unverifiable";

fn refuse(message: impl Into<String>) -> PrismError {
    PrismError::new("PP7801", message)
}

fn printable(text: &str) -> bool {
    !text.is_empty() && text.len() <= MAX_TEXT && text.bytes().all(|byte| byte.is_ascii_graphic())
}

/// Days from 1970-01-01 to a `YYYY-MM-DD` date of the proleptic Gregorian calendar.
fn civil_day(text: &str) -> Option<i64> {
    let bytes = text.as_bytes();
    if bytes.len() != 10 || bytes[4] != b'-' || bytes[7] != b'-' {
        return None;
    }
    let number = |range: std::ops::Range<usize>| {
        bytes[range.clone()]
            .iter()
            .all(u8::is_ascii_digit)
            .then(|| text[range].parse::<i64>().ok())
            .flatten()
    };
    let (year, month, day) = (number(0..4)?, number(5..7)?, number(8..10)?);
    let leap = year % 4 == 0 && (year % 100 != 0 || year % 400 == 0);
    let length = match month {
        1 | 3 | 5 | 7 | 8 | 10 | 12 => 31,
        4 | 6 | 9 | 11 => 30,
        2 if leap => 29,
        2 => 28,
        _ => return None,
    };
    if year < 1970 || day < 1 || day > length {
        return None;
    }
    // Days from civil, with the year starting in March so the leap day is last.
    let shifted_year = if month <= 2 { year - 1 } else { year };
    let era = shifted_year.div_euclid(400);
    let year_of_era = shifted_year.rem_euclid(400);
    let day_of_year = (153 * ((month + 9) % 12) + 2) / 5 + day - 1;
    let day_of_era = year_of_era * 365 + year_of_era / 4 - year_of_era / 100 + day_of_year;
    Some(era * 146_097 + day_of_era - 719_468)
}

/// The file with every byte of whitespace outside a string removed.
fn without_layout(bytes: &[u8]) -> Vec<u8> {
    let mut out = Vec::with_capacity(bytes.len());
    let (mut in_string, mut escaped) = (false, false);
    for &byte in bytes {
        if in_string {
            out.push(byte);
            if escaped {
                escaped = false;
            } else if byte == b'\\' {
                escaped = true;
            } else if byte == b'"' {
                in_string = false;
            }
        } else if !matches!(byte, b' ' | b'\t' | b'\r' | b'\n') {
            in_string = byte == b'"';
            out.push(byte);
        }
    }
    out
}

/// A scanner ecosystem names a record's ecosystem when their names agree and
/// their releases do not disagree. `:Pro` and `:LTS` are not part of a release.
/// This accepts every pair OSV-Scanner itself matches, so a fix stated for a
/// spelling the scanner would match is never overlooked.
fn ecosystem_matches(scanned: &str, recorded: &str) -> bool {
    let parts = |text: &str| {
        let mut parts = text.split(':');
        let name = parts.next().unwrap_or_default().to_owned();
        let release = parts
            .filter(|part| !matches!(*part, "Pro" | "LTS"))
            .map(str::to_owned)
            .collect::<Vec<_>>();
        (name, release)
    };
    let (scanned_name, scanned_release) = parts(scanned);
    let (recorded_name, recorded_release) = parts(recorded);
    scanned_name == recorded_name
        && (scanned_release.is_empty()
            || recorded_release.is_empty()
            || scanned_release == recorded_release)
}

/// Whether the records of one finding state a fixed version for its package.
///
/// `package` is one OSV-Scanner package row and `ids` the identifiers of one of
/// its groups. The answer is [`FIX_NONE_STATED`] only when each identifier has
/// exactly one record, each record names the package at least once, and every
/// such `affected` entry carries version ranges whose events are `introduced`
/// alone. It is [`FIX_PRO_ONLY`] when the same holds except that entries for
/// Ubuntu Pro also state `fixed` versions, each with the Pro version marker.
pub(crate) fn fix_state(package: &Value, ids: &[String]) -> &'static str {
    let name = package.pointer("/package/name").and_then(Value::as_str);
    let ecosystem = package
        .pointer("/package/ecosystem")
        .and_then(Value::as_str);
    let (Some(name), Some(ecosystem)) = (name, ecosystem) else {
        return FIX_UNVERIFIABLE;
    };
    let mut stated = false;
    let mut stated_for_pro = false;
    let mut unverifiable = ids.is_empty();
    for id in ids {
        let records = package["vulnerabilities"]
            .as_array()
            .into_iter()
            .flatten()
            .filter(|record| record["id"].as_str() == Some(id))
            .collect::<Vec<_>>();
        let [record] = records.as_slice() else {
            unverifiable = true;
            continue;
        };
        let mut applicable = 0_usize;
        for affected in record["affected"].as_array().into_iter().flatten() {
            let names_package = affected.pointer("/package/name").and_then(Value::as_str)
                == Some(name)
                && affected
                    .pointer("/package/ecosystem")
                    .and_then(Value::as_str)
                    .is_some_and(|recorded| ecosystem_matches(ecosystem, recorded));
            if !names_package {
                continue;
            }
            applicable += 1;
            let mut recorded = affected
                .pointer("/package/ecosystem")
                .and_then(Value::as_str)
                .unwrap_or_default()
                .split(':');
            let pro = recorded.next() == Some(UBUNTU) && recorded.any(|part| part == UBUNTU_PRO);
            let ranges = affected["ranges"].as_array().map_or(&[][..], Vec::as_slice);
            unverifiable |= ranges.is_empty();
            for range in ranges {
                let events = range["events"].as_array().map_or(&[][..], Vec::as_slice);
                unverifiable |= events.is_empty()
                    || !matches!(range["type"].as_str(), Some("ECOSYSTEM" | "SEMVER"));
                for event in events {
                    let keys = event
                        .as_object()
                        .map(|event| event.keys().map(String::as_str).collect::<Vec<_>>())
                        .unwrap_or_default();
                    if pro
                        && keys == ["fixed"]
                        && event["fixed"]
                            .as_str()
                            .is_some_and(|fixed| fixed.contains(UBUNTU_PRO_VERSION_MARKER))
                    {
                        stated_for_pro = true;
                    } else if keys
                        .iter()
                        .any(|key| matches!(*key, "fixed" | "last_affected" | "limit"))
                    {
                        stated = true;
                    } else if keys != ["introduced"] || !event["introduced"].is_string() {
                        unverifiable = true;
                    }
                }
            }
        }
        unverifiable |= applicable == 0;
    }
    if stated || (stated_for_pro && unverifiable) {
        FIX_STATED
    } else if stated_for_pro {
        FIX_PRO_ONLY
    } else if unverifiable {
        FIX_UNVERIFIABLE
    } else {
        FIX_NONE_STATED
    }
}

#[derive(Debug, Clone)]
struct Entry {
    value: Value,
    advisory: String,
    ecosystem: String,
    package: String,
    version: String,
    location: String,
    platforms: Vec<String>,
    reason: String,
    approved: String,
    approved_day: i64,
    expires: String,
    expires_day: i64,
}

impl Entry {
    fn parse(value: &Value) -> Result<Self, PrismError> {
        let malformed = |what: &str| refuse(format!("image advisory exception entry: {what}"));
        let object = value
            .as_object()
            .ok_or_else(|| malformed("is not an object"))?;
        if !object.keys().map(String::as_str).eq(ENTRY_KEYS) {
            return Err(malformed("does not have exactly the required members"));
        }
        let text = |key: &str| {
            object[key]
                .as_str()
                .filter(|text| printable(text))
                .map(str::to_owned)
                .ok_or_else(|| {
                    refuse(format!(
                        "image advisory exception entry: `{key}` is not printable text"
                    ))
                })
        };
        let entry = Self {
            value: value.clone(),
            advisory: text("advisory")?,
            ecosystem: text("ecosystem")?,
            package: text("package")?,
            version: text("version")?,
            location: text("location")?,
            platforms: object["platforms"]
                .as_array()
                .into_iter()
                .flatten()
                .filter_map(Value::as_str)
                .map(str::to_owned)
                .collect(),
            reason: text("reason")?,
            approved: text("approved")?,
            approved_day: 0,
            expires: text("expires")?,
            expires_day: 0,
        };
        let name = entry.name();
        let invalid = |what: &str| refuse(format!("image advisory exception {name}: {what}"));
        if text("subject_kind")? != SUBJECT_KIND {
            return Err(invalid("applies to something other than the SDK image"));
        }
        if !entry.location.starts_with('/') {
            return Err(invalid("location is not an absolute path in the image"));
        }
        let listed = object["platforms"].as_array().map_or(0, Vec::len);
        if entry.platforms.is_empty()
            || entry.platforms.len() != listed
            || !entry.platforms.windows(2).all(|pair| pair[0] < pair[1])
            || !entry
                .platforms
                .iter()
                .all(|platform| PLATFORMS.contains(&platform.as_str()))
        {
            return Err(invalid(
                "platforms are not a sorted, non-empty set of the scanned platforms",
            ));
        }
        let max_days = match entry.reason.as_str() {
            NO_FIXED_VERSION | NO_FIX_IN_ARCHIVE => CHECKED_MAX_DAYS,
            NO_UPSTREAM_RELEASE | VERSION_NOT_STATED => ATTESTED_MAX_DAYS,
            _ => return Err(invalid("reason is not one of the four allowed")),
        };
        let approver = text("approver")?;
        if approver.len() > 39
            || approver.starts_with('-')
            || !approver
                .bytes()
                .all(|byte| byte.is_ascii_alphanumeric() || byte == b'-')
        {
            return Err(invalid("approver is not an account name"));
        }
        if !text("evidence")?
            .strip_prefix("https://")
            .is_some_and(|rest| !rest.is_empty())
        {
            return Err(invalid("evidence is not an https URL"));
        }
        let tracking = text("tracking")?;
        let issue = tracking
            .strip_prefix(TRACKING_PREFIX)
            .and_then(|rest| rest.split_once("/issues/"));
        if !issue.is_some_and(|(repository, number)| {
            !repository.is_empty()
                && !repository.contains('/')
                && !number.is_empty()
                && !number.starts_with('0')
                && number.bytes().all(|byte| byte.is_ascii_digit())
        }) {
            return Err(invalid("tracking is not an issue of the publisher"));
        }
        let (Some(approved_day), Some(expires_day)) =
            (civil_day(&entry.approved), civil_day(&entry.expires))
        else {
            return Err(invalid("approved or expires is not a YYYY-MM-DD date"));
        };
        if expires_day <= approved_day || expires_day - approved_day > max_days {
            return Err(invalid(&format!(
                "expires must fall 1 to {max_days} days after approval for {}",
                entry.reason
            )));
        }
        Ok(Self {
            approved_day,
            expires_day,
            ..entry
        })
    }

    fn name(&self) -> String {
        format!(
            "{} for {} {}@{} at {}",
            self.advisory, self.ecosystem, self.package, self.version, self.location
        )
    }

    fn order(&self) -> (&str, &str, &str, &str, &str) {
        (
            &self.ecosystem,
            &self.package,
            &self.version,
            &self.location,
            &self.advisory,
        )
    }

    fn names(&self, finding: &Value) -> bool {
        let listed = |key: &str| {
            finding[key]
                .as_array()
                .into_iter()
                .flatten()
                .any(|id| id.as_str() == Some(&self.advisory))
        };
        finding["location"].as_str() == Some(&self.location)
            && finding["ecosystem"].as_str() == Some(&self.ecosystem)
            && finding["package"].as_str() == Some(&self.package)
            && finding["version"].as_str() == Some(&self.version)
            && (finding["id"].as_str() == Some(&self.advisory)
                || listed("ids")
                || listed("aliases"))
    }
}

/// The publisher's list of named exceptions, validated and bound by digest.
#[derive(Debug, Clone)]
pub(crate) struct ExceptionList {
    value: Value,
    digest: String,
    entries: Vec<Entry>,
}

impl ExceptionList {
    /// The list compiled into this product.
    pub(crate) fn shipped() -> Result<Self, PrismError> {
        Self::parse(SHIPPED)
    }

    /// Read a list and check everything about it that does not depend on the
    /// clock or on a scan.
    pub(crate) fn parse(bytes: &[u8]) -> Result<Self, PrismError> {
        let value: Value = serde_json::from_slice(bytes)
            .map_err(|error| refuse(format!("image advisory exception list: {error}")))?;
        let canonical = encode_value(&value)?;
        // A duplicate or unsorted member would let a reviewer read one value
        // while this code reads another.
        if without_layout(bytes) != canonical {
            return Err(refuse(
                "image advisory exception list has duplicate or unsorted members",
            ));
        }
        let rows = value["exceptions"].as_array();
        if value.as_object().map(serde_json::Map::len) != Some(2) || value["schema"] != SCHEMA {
            return Err(refuse("image advisory exception list is malformed"));
        }
        let rows = rows
            .filter(|rows| rows.len() <= MAX_ENTRIES)
            .ok_or_else(|| refuse("image advisory exception list is malformed"))?;
        let entries = rows
            .iter()
            .map(Entry::parse)
            .collect::<Result<Vec<_>, _>>()?;
        if let Some(pair) = entries
            .windows(2)
            .find(|pair| pair[0].order() >= pair[1].order())
        {
            return Err(refuse(format!(
                "image advisory exception {} is a duplicate or out of order",
                pair[1].name()
            )));
        }
        Ok(Self {
            digest: format!("sha256:{:x}", Sha256::digest(&canonical)),
            value,
            entries,
        })
    }

    /// The list as written, for the scan record.
    pub(crate) fn value(&self) -> &Value {
        &self.value
    }

    /// `sha256:` digest of the list's canonical JSON.
    pub(crate) fn digest(&self) -> &str {
        &self.digest
    }

    /// Judge the findings of one scan against the list and return how many it
    /// excepts.
    ///
    /// `sdk_platform` is the scanned platform when the subject is the SDK image
    /// of `prismpm.lock`, and `None` for every other image, which no entry can
    /// except. Every entry must be in date at `now_unix`, whichever image is
    /// being judged.
    pub(crate) fn apply(
        &self,
        findings: &mut [Value],
        sdk_platform: Option<&str>,
        now_unix: u64,
    ) -> Result<u64, PrismError> {
        let today = i64::try_from(now_unix / SECONDS_PER_DAY)
            .map_err(|_| refuse("system clock is out of range"))?;
        for entry in &self.entries {
            let name = entry.name();
            if today < entry.approved_day {
                return Err(refuse(format!(
                    "image advisory exception {name} is approved on a future date {}",
                    entry.approved
                )));
            }
            if today >= entry.expires_day {
                return Err(refuse(format!(
                    "image advisory exception {name} expired on {}",
                    entry.expires
                )));
            }
        }
        let Some(platform) = sdk_platform else {
            return Ok(0);
        };
        let mut excepted = 0_u64;
        for entry in self
            .entries
            .iter()
            .filter(|entry| entry.platforms.iter().any(|listed| listed == platform))
        {
            let name = entry.name();
            let stale = |what: &str| {
                refuse(format!(
                    "image advisory exception {name} {what} on {platform}"
                ))
            };
            let mut named = findings.iter_mut().filter(|finding| entry.names(finding));
            let finding = named
                .next()
                .ok_or_else(|| stale("names no finding of the SDK image"))?;
            if named.next().is_some() {
                return Err(stale("names more than one finding"));
            }
            if finding["exception"].is_object() {
                return Err(stale("names a finding another entry already covers"));
            }
            if finding["rejected"] != true {
                return Err(stale("names a finding the gate does not reject"));
            }
            let fix = finding["fix_state"].as_str().unwrap_or(FIX_UNVERIFIABLE);
            let source = finding["source_type"].as_str().unwrap_or_default();
            // What the scan result itself shows for each reason. The rest of
            // `no-fix-in-archive`, and all else of `no-upstream-release` and
            // of `version-not-stated`, is the approver's statement.
            let module = fix == FIX_STATED && source == "artifact";
            let listed = LINKED_MODULE_ECOSYSTEMS.contains(&entry.ecosystem.as_str());
            let unstated = entry.ecosystem == GO && entry.version == UNSTATED_VERSION;
            let holds = match entry.reason.as_str() {
                NO_FIXED_VERSION => fix == FIX_NONE_STATED,
                NO_FIX_IN_ARCHIVE => fix == FIX_PRO_ONLY && source == "os",
                NO_UPSTREAM_RELEASE => module && listed,
                _ => module && unstated,
            };
            if !holds {
                return Err(stale(&format!(
                    "is void: `{}` does not hold for a finding from an `{source}` source whose advisory records read `{fix}`,",
                    entry.reason
                )));
            }
            finding["disposition"] = Value::from("excepted");
            finding["exception"] = entry.value.clone();
            finding["rejected"] = Value::from(false);
            excepted += 1;
        }
        Ok(excepted)
    }
}

#[cfg(test)]
mod tests {
    use super::{
        civil_day, ecosystem_matches, fix_state, without_layout, ExceptionList, FIX_NONE_STATED,
        FIX_PRO_ONLY, FIX_STATED, FIX_UNVERIFIABLE,
    };
    use serde_json::{json, Value};

    #[test]
    fn shipped_exception_list_is_well_formed() {
        let list = ExceptionList::shipped().unwrap();
        assert_eq!(list.value()["schema"], super::SCHEMA);
        assert!(list.digest().starts_with("sha256:"));
    }

    #[test]
    fn civil_dates_are_exact_days_since_the_epoch() {
        for (text, day) in [
            ("1970-01-01", 0),
            ("1970-01-02", 1),
            ("2000-02-29", 11_016),
            ("2000-03-01", 11_017),
            ("2026-12-23", 20_810),
            ("2027-01-01", 20_819),
            ("2028-02-29", 21_243),
        ] {
            assert_eq!(civil_day(text), Some(day), "{text}");
        }
        for malformed in [
            "2027-02-29",
            "2100-02-29",
            "2026-13-01",
            "2026-00-10",
            "2026-04-31",
            "2026-1-01",
            "2026/01/01",
            "1969-12-31",
            "+026-01-01",
            "2026-01-01T00:00:00Z",
            "",
        ] {
            assert_eq!(civil_day(malformed), None, "{malformed}");
        }
    }

    #[test]
    fn layout_is_removed_outside_strings_only() {
        assert_eq!(
            without_layout(b"{\r\n  \"a b\": [ \"c\\\" d\" ,\t1 ]\n}\n"),
            b"{\"a b\":[\"c\\\" d\",1]}"
        );
    }

    #[test]
    fn ecosystem_releases_match_as_the_scanner_matches_them() {
        for (scanned, recorded, expected) in [
            ("Go", "Go", true),
            ("Ubuntu:24.04", "Ubuntu:24.04:LTS", true),
            ("Ubuntu:24.04", "Ubuntu:Pro:24.04:LTS", true),
            ("Ubuntu:24.04", "Ubuntu:22.04:LTS", false),
            ("Ubuntu:24.04", "Ubuntu:Pro:FIPS-updates:24.04:LTS", false),
            ("Ubuntu:24.04", "Ubuntu", true),
            ("Debian", "Debian:12", true),
            ("Debian:12", "Debian:13", false),
            ("Debian:12", "Ubuntu:12", false),
            ("npm", "Go", false),
        ] {
            assert_eq!(
                ecosystem_matches(scanned, recorded),
                expected,
                "{scanned} {recorded}"
            );
        }
    }

    fn package(affected: Value) -> Value {
        json!({
            "package":{"ecosystem":"Ubuntu:24.04","name":"glibc","version":"2.39"},
            "vulnerabilities":[{"id":"UBUNTU-CVE-1","affected":affected}]
        })
    }

    fn affected(ecosystem: &str, events: Value) -> Value {
        json!({
            "package":{"ecosystem":ecosystem,"name":"glibc"},
            "ranges":[{"type":"ECOSYSTEM","events":events}]
        })
    }

    #[test]
    fn a_fix_is_absent_only_when_every_applicable_range_is_open() {
        let ids = ["UBUNTU-CVE-1".to_owned()];
        let open = affected("Ubuntu:24.04:LTS", json!([{"introduced":"0"}]));
        let other_release = affected(
            "Ubuntu:22.04:LTS",
            json!([{"introduced":"0"},{"fixed":"2.35-1"}]),
        );
        let other_package = json!({
            "package":{"ecosystem":"Ubuntu:24.04:LTS","name":"eglibc"},
            "ranges":[{"type":"ECOSYSTEM","events":[{"introduced":"0"},{"fixed":"9"}]}]
        });
        for (rows, expected) in [
            (json!([open]), FIX_NONE_STATED),
            (json!([open, other_release, other_package]), FIX_NONE_STATED),
            (
                json!([
                    open,
                    affected(
                        "Ubuntu:Pro:24.04:LTS",
                        json!([{"introduced":"0"},{"fixed":"2.39+esm1"}])
                    )
                ]),
                FIX_PRO_ONLY,
            ),
            (
                json!([affected(
                    "Ubuntu:Pro:24.04:LTS",
                    json!([{"introduced":"0"},{"fixed":"2.39-0ubuntu8.1~esm2"}])
                )]),
                FIX_PRO_ONLY,
            ),
            (
                json!([affected(
                    "Ubuntu:Pro:24.04:LTS",
                    json!([{"introduced":"0"}])
                )]),
                FIX_NONE_STATED,
            ),
            // A Pro entry whose fixed version is an ordinary one, or which is
            // bounded another way, is a stated fix like any other.
            (
                json!([affected(
                    "Ubuntu:Pro:24.04:LTS",
                    json!([{"introduced":"0"},{"fixed":"2.39-0ubuntu8.1"}])
                )]),
                FIX_STATED,
            ),
            (
                json!([affected(
                    "Ubuntu:Pro:24.04:LTS",
                    json!([{"introduced":"0"},{"last_affected":"2.39+esm1"}])
                )]),
                FIX_STATED,
            ),
            (
                json!([affected(
                    "Ubuntu:Pro:24.04:LTS",
                    json!([{"introduced":"0"},{"fixed":"2.39+esm1","limit":"3"}])
                )]),
                FIX_STATED,
            ),
            // The ordinary archive has a fix too.
            (
                json!([
                    affected(
                        "Ubuntu:24.04:LTS",
                        json!([{"introduced":"0"},{"fixed":"2.39-0ubuntu8.1"}])
                    ),
                    affected(
                        "Ubuntu:Pro:24.04:LTS",
                        json!([{"introduced":"0"},{"fixed":"2.39+esm1"}])
                    )
                ]),
                FIX_STATED,
            ),
            // A Pro fix beside an entry this gate cannot read proves nothing.
            (
                json!([
                    {"package":{"ecosystem":"Ubuntu:24.04:LTS","name":"glibc"},"versions":["2.39"]},
                    affected("Ubuntu:Pro:24.04:LTS", json!([{"introduced":"0"},{"fixed":"2.39+esm1"}]))
                ]),
                FIX_STATED,
            ),
            // Another release's Pro archive, and Pro's FIPS archive, are other
            // ecosystems: they neither state nor void anything here.
            (
                json!([
                    open,
                    affected(
                        "Ubuntu:Pro:22.04:LTS",
                        json!([{"introduced":"0"},{"fixed":"2.35+esm1"}])
                    )
                ]),
                FIX_NONE_STATED,
            ),
            (
                json!([
                    open,
                    affected(
                        "Ubuntu:Pro:FIPS-updates:24.04:LTS",
                        json!([{"introduced":"0"},{"fixed":"2.39-0ubuntu8.1+fips1"}])
                    )
                ]),
                FIX_NONE_STATED,
            ),
            (
                json!([affected(
                    "Ubuntu:24.04:LTS",
                    json!([{"introduced":"0"},{"last_affected":"2.39"}])
                )]),
                FIX_STATED,
            ),
            (
                json!([affected(
                    "Ubuntu:24.04:LTS",
                    json!([{"introduced":"0"},{"limit":"3"}])
                )]),
                FIX_STATED,
            ),
            (json!([other_release]), FIX_UNVERIFIABLE),
            (json!([]), FIX_UNVERIFIABLE),
            (
                json!([{"package":{"ecosystem":"Ubuntu:24.04:LTS","name":"glibc"},"versions":["2.39"]}]),
                FIX_UNVERIFIABLE,
            ),
            (
                json!([{"package":{"ecosystem":"Ubuntu:24.04:LTS","name":"glibc"},
                    "ranges":[{"type":"GIT","events":[{"introduced":"0"}]}]}]),
                FIX_UNVERIFIABLE,
            ),
            (
                json!([affected("Ubuntu:24.04:LTS", json!([]))]),
                FIX_UNVERIFIABLE,
            ),
            (
                json!([affected(
                    "Ubuntu:24.04:LTS",
                    json!([{"introduced":"0","note":"x"}])
                )]),
                FIX_UNVERIFIABLE,
            ),
        ] {
            assert_eq!(fix_state(&package(rows.clone()), &ids), expected, "{rows}");
        }
        let open_package = package(json!([open]));
        assert_eq!(fix_state(&open_package, &[]), FIX_UNVERIFIABLE);
        assert_eq!(
            fix_state(&open_package, &["CVE-ABSENT".to_owned()]),
            FIX_UNVERIFIABLE
        );
        let mut twice = open_package.clone();
        let record = twice["vulnerabilities"][0].clone();
        twice["vulnerabilities"]
            .as_array_mut()
            .unwrap()
            .push(record);
        assert_eq!(fix_state(&twice, &ids), FIX_UNVERIFIABLE);
        // One record of a group stating a fix decides for the whole group.
        let mut grouped = open_package;
        grouped["vulnerabilities"].as_array_mut().unwrap().push(json!({
            "id":"USN-1",
            "affected":[affected("Ubuntu:24.04:LTS", json!([{"introduced":"0"},{"fixed":"2.40"}]))]
        }));
        assert_eq!(
            fix_state(&grouped, &["UBUNTU-CVE-1".to_owned(), "USN-1".to_owned()]),
            FIX_STATED
        );
    }
}
