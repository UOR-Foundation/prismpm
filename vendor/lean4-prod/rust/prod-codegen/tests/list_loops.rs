//! List builders whose self-calls are cons tails render as loops, and so do
//! self-tail consumers that walk a list parameter's tail. Stack use no longer
//! grows with the list. A materialized list calls its builder's Vec-writing
//! twin exactly once. Every other shape keeps its recursive rendering.
use prod_codegen::{generate_core_wasm_package, generate_module, CoreWasmSpec};
use prod_ir::parser::parse_module;
use sha2::{Digest, Sha256};
use std::{path::PathBuf, process::Command};

const IR: &str = r#"(module ListLoops
  (def build ((n Nat)) (List Nat)
    (cases n (alt "Nat.zero" () (ctor "List.nil"))
      (alt "Nat.succ" (k) (ctor "List.cons" k (call build k)))))
  (def digits ((n Nat)) (List Nat)
    (if (lt n 8) (ctor "List.cons" n (ctor "List.nil"))
      (ctor "List.cons" (mod n 8) (call digits (div n 8)))))
  (def appN ((xs (List Nat)) (ys (List Nat))) (List Nat)
    (cases xs (alt "List.nil" () ys)
      (alt "List.cons" (h t) (ctor "List.cons" h (call appN t ys)))))
  (def pairs ((n Nat)) (List Nat)
    (cases n (alt "Nat.zero" () (ctor "List.nil"))
      (alt "Nat.succ" (k) (ctor "List.cons" k (ctor "List.cons" k (call pairs k))))))
  (def anf ((n Nat)) (List Nat)
    (cases n (alt "Nat.zero" () (let a (ctor "List.nil") a))
      (alt "Nat.succ" (k) (let t (call anf k) (let c (ctor "List.cons" k t) c)))))
  (def branchy ((n Nat)) (List Nat)
    (cases n (alt "Nat.zero" () (ctor "List.nil"))
      (alt "Nat.succ" (k)
        (if (eq (mod k 2) 0) (ctor "List.cons" k (call branchy k)) (call branchy k)))))
  (def mirror ((n Nat)) (List Nat)
    (cases n (alt "Nat.zero" () (ctor "List.nil"))
      (alt "Nat.succ" (k) (call appN (call mirror k) (ctor "List.cons" k (ctor "List.nil"))))))
  (def viaOther ((n Nat)) (List Nat)
    (cases n (alt "Nat.zero" () (ctor "List.nil"))
      (alt "Nat.succ" (k) (ctor "List.cons" k (call build k)))))
  (def swap ((xs (List Nat)) (ys (List Nat))) (List Nat)
    (cases xs (alt "List.nil" () (ctor "List.nil"))
      (alt "List.cons" (h t) (ctor "List.cons" h (call swap ys t)))))
  (def sumAcc ((xs (List Nat)) (acc Nat)) Nat
    (cases xs (alt "List.nil" () acc) (alt "List.cons" (h t) (call sumAcc t (add acc h)))))
  (def countAcc ((xs (List Nat)) (acc Nat)) Nat
    (cases xs (alt "List.nil" () acc) (alt "List.cons" (h t) (call countAcc t (add acc 1)))))
  (def total ((n Nat)) Nat (call sumAcc (call build n) 0))
  (def doubled ((n Nat)) Nat (call countAcc (call appN (call build n) (call build n)) 0))
  (def run ((input Bytes)) Bytes
    (let n (mul (length input) 1000)
      (if (eq (call total n) (div (mul n (sub n 1)) 2))
        (if (eq (call doubled n) (mul n 2)) input (bytes))
        (bytes))))
)"#;

fn module() -> prod_ir::Module {
    let (remaining, module) = parse_module(IR).unwrap();
    assert!(remaining.trim().is_empty());
    module
}

/// The text of one generated function, from its signature to the next.
fn function<'a>(source: &'a str, signature: &str) -> &'a str {
    let start = source
        .find(signature)
        .unwrap_or_else(|| panic!("{signature}\n{source}"));
    let rest = &source[start..];
    &rest[..rest.find("\n}\n").map_or(rest.len(), |end| end + 3)]
}

#[test]
fn eligible_builders_and_consumers_are_loops_and_other_shapes_recurse() {
    let source = generate_module(&module()).unwrap();
    for name in ["build", "digits", "appN", "pairs", "anf", "branchy"] {
        let text = function(&source, &format!("pub fn {name}("));
        assert!(
            text.contains("let mut __prod_written = 0usize; loop {"),
            "{name} is not a loop\n{text}"
        );
        assert_eq!(
            text.matches(&format!("{name}(")).count(),
            1,
            "{name} still calls itself\n{text}"
        );
    }
    // A self-call in value position, a tail that is another builder, and a
    // borrowed formal rebound to something other than its own tail keep the
    // recursive rendering into the remaining buffer.
    for (name, call) in [
        ("mirror", "__prod_push_6_mirror(k, &mut __prod_list)?"),
        ("viaOther", "build(k, __rest0)?"),
        ("swap", "swap(&(ys), &(t), __rest0)?"),
    ] {
        let text = function(&source, &format!("pub fn {name}("));
        assert!(!text.contains("__prod_written"), "{name}\n{text}");
        assert!(text.contains(call), "{name}\n{text}");
    }
    for name in ["sumAcc", "countAcc"] {
        let text = function(&source, &format!("pub fn {name}("));
        assert!(
            text.contains(&format!("pub fn {name}(mut xs: &[u64], mut acc: u64)")),
            "{text}"
        );
        assert!(text.contains("(xs, acc,) = (t, "), "{text}");
    }
    // The twins of materialized builders are loops too.
    for twin in ["__prod_push_5_build(", "__prod_push_4_appN("] {
        let text = function(&source, &format!("fn {twin}"));
        assert!(text.contains("loop { return "), "{text}");
    }
}

const DIFFERENTIAL_MAIN: &str = r#"
const SENTINEL: u64 = 0xDEAD;
// The write sequence the recursive rendering performs: single elements in
// order, each needing one free slot, and all-or-nothing copies.
enum Piece { One(u64), Copy(Vec<u64>) }
fn expected(pieces: &[Piece], capacity: usize) -> (Result<usize, ComputeError>, Vec<u64>) {
    let mut buffer = vec![SENTINEL; capacity];
    let mut at = 0;
    for piece in pieces {
        match piece {
            Piece::One(value) => {
                if at >= capacity { return (Err(ComputeError::OutputTooSmall), buffer); }
                buffer[at] = *value; at += 1;
            }
            Piece::Copy(values) => {
                if values.len() > capacity - at { return (Err(ComputeError::OutputTooSmall), buffer); }
                buffer[at..at + values.len()].copy_from_slice(values); at += values.len();
            }
        }
    }
    (Ok(at), buffer)
}
fn check(label: &str, pieces: Vec<Piece>, run: impl Fn(&mut [u64]) -> Result<usize, ComputeError>) -> usize {
    let length: usize = pieces.iter().map(|piece| match piece { Piece::One(_) => 1, Piece::Copy(values) => values.len() }).sum();
    for capacity in 0..=length + 1 {
        let mut buffer = vec![SENTINEL; capacity];
        let result = run(&mut buffer);
        assert_eq!((result, buffer), expected(&pieces, capacity), "{label} capacity {capacity}");
    }
    length + 2
}
fn ones(values: impl IntoIterator<Item = u64>) -> Vec<Piece> { values.into_iter().map(Piece::One).collect() }
fn main() {
    let mut cases = 0;
    for n in 0u64..=40 {
        let down: Vec<u64> = (0..n).rev().collect();
        cases += check("build", ones(down.clone()), |out| build(n, out));
        let mut digits_of = Vec::new(); let mut rest = n;
        loop { digits_of.push(rest % 8); if rest < 8 { break; } rest /= 8; }
        cases += check("digits", ones(digits_of), |out| digits(n, out));
        cases += check("pairs", ones(down.iter().flat_map(|k| [*k, *k])), |out| pairs(n, out));
        cases += check("anf", ones(down.clone()), |out| anf(n, out));
        cases += check("branchy", ones(down.iter().copied().filter(|k| k % 2 == 0)), |out| branchy(n, out));
        cases += check("viaOther", ones(down.clone()), |out| viaOther(n, out));
        let mut mirrored = ones((0..n.saturating_sub(1)).collect::<Vec<_>>());
        if n > 0 { mirrored.push(Piece::Copy(vec![n - 1])); }
        cases += check("mirror", mirrored, |out| mirror(n, out));
        for m in [0u64, 1, 3] {
            let xs: Vec<u64> = (100..100 + n).collect();
            let ys: Vec<u64> = (200..200 + m).collect();
            let mut pieces = ones(xs.clone());
            pieces.push(Piece::Copy(ys.clone()));
            cases += check("appN", pieces, |out| appN(&xs, &ys, out));
            let mut alternating = Vec::new();
            let (mut a, mut b) = (&xs[..], &ys[..]);
            while let Some((head, tail)) = a.split_first() { alternating.push(*head); a = b; b = tail; }
            cases += check("swap", ones(alternating), |out| swap(&xs, &ys, out));
        }
        assert_eq!(sumAcc(&down, 0), Ok(down.iter().sum()));
        assert_eq!(countAcc(&down, 0), Ok(n));
    }
    assert_eq!(sumAcc(&[u64::MAX, 1], 0), Err(ComputeError::AddOverflow));
    println!("list loops: {cases} buffer cases match the recursive write sequence");
}
"#;

const COUNT_MAIN: &str = r#"
fn main() {
    assert_eq!(total(200_000), Ok(19_999_900_000));
    assert_eq!(TWIN.load(core::sync::atomic::Ordering::SeqCst), 1);
    assert_eq!(BUILDER.load(core::sync::atomic::Ordering::SeqCst), 0);
    assert_eq!(doubled(200_000), Ok(400_000));
    assert_eq!(TWIN.load(core::sync::atomic::Ordering::SeqCst), 3);
    assert_eq!(BUILDER.load(core::sync::atomic::Ordering::SeqCst), 0);
    println!("twin calls: one per materialization, none of the slice builder");
}
"#;

struct Scratch(PathBuf);
impl Scratch {
    fn new(label: &str) -> Self {
        let nonce = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        let path = std::env::temp_dir().join(format!(
            "prod-list-loops-{label}-{}-{nonce}",
            std::process::id()
        ));
        std::fs::create_dir(&path).unwrap();
        Self(path)
    }
}
impl Drop for Scratch {
    fn drop(&mut self) {
        if std::thread::panicking() {
            eprintln!("retained failing fixture: {}", self.0.display());
        } else {
            std::fs::remove_dir_all(&self.0).unwrap();
        }
    }
}

fn succeeds(command: &mut Command) -> String {
    let result = command.output().unwrap();
    assert!(
        result.status.success(),
        "{command:?}\n{}\n{}",
        String::from_utf8_lossy(&result.stdout),
        String::from_utf8_lossy(&result.stderr)
    );
    String::from_utf8(result.stdout).unwrap()
}

const PRELUDE: &str = "#![allow(dead_code, non_snake_case, unused_parens, unused_variables)]\nextern crate alloc;\n#[derive(Debug, Clone, Copy, PartialEq, Eq)]\npub enum ComputeError { AddOverflow, MulOverflow, ShiftExponentTooLarge, ShiftOverflow, PowExponentTooLarge, PowOverflow, OutputTooSmall }\n";

fn run_native(label: &str, source: &str) -> String {
    let scratch = Scratch::new(label);
    let file = scratch.0.join("main.rs");
    let executable = scratch.0.join("probe");
    std::fs::write(&file, source).unwrap();
    for optimize in ["0", "3"] {
        succeeds(
            Command::new("rustc")
                .args(["--edition", "2021", "-C", "overflow-checks=yes", "-C"])
                .arg(format!("opt-level={optimize}"))
                .arg(&file)
                .arg("-o")
                .arg(&executable),
        );
    }
    succeeds(&mut Command::new(&executable))
}

#[test]
fn loops_write_exactly_what_the_recursion_wrote_at_every_buffer_size() {
    let generated = generate_module(&module()).unwrap();
    let output = run_native(
        "differential",
        &format!("{PRELUDE}{generated}{DIFFERENTIAL_MAIN}"),
    );
    assert!(
        output.starts_with("list loops: ")
            && output.ends_with(" buffer cases match the recursive write sequence\n"),
        "{output}"
    );
}

#[test]
fn a_materialized_list_calls_its_twin_once() {
    let generated = generate_module(&module()).unwrap();
    let count = |source: String, signature: &str, counter: &str| {
        let start = source
            .find(signature)
            .unwrap_or_else(|| panic!("{signature}"));
        let body = start + source[start..].find("{\n").unwrap() + 2;
        format!(
            "{}    {counter}.fetch_add(1, core::sync::atomic::Ordering::SeqCst);\n{}",
            &source[..body],
            &source[body..]
        )
    };
    let instrumented = count(
        count(generated, "fn __prod_push_5_build(", "TWIN"),
        "pub fn build(",
        "BUILDER",
    );
    let counters = "static TWIN: core::sync::atomic::AtomicUsize = core::sync::atomic::AtomicUsize::new(0);\nstatic BUILDER: core::sync::atomic::AtomicUsize = core::sync::atomic::AtomicUsize::new(0);\n";
    assert_eq!(
        run_native(
            "twin-count",
            &format!("{PRELUDE}{counters}{instrumented}{COUNT_MAIN}")
        ),
        "twin calls: one per materialization, none of the slice builder\n"
    );
}

#[test]
fn a_200k_and_a_million_element_pipeline_run_in_the_default_64k_guest_stack() {
    let spec = CoreWasmSpec {
        crate_name: "list-loops-guest".into(),
        entry: "run".into(),
        export_name: "holo_run".into(),
        input_allocation_cap: 65536,
        output_allocation_cap: 65536,
        maximum_pages: 4096,
        input_ir_sha256: format!("{:x}", Sha256::digest(IR.as_bytes())),
    };
    let package = generate_core_wasm_package(&module(), &spec).unwrap();
    let scratch = Scratch::new("wasm");
    for file in package.files {
        let path = scratch.0.join(file.path);
        std::fs::create_dir_all(path.parent().unwrap()).unwrap();
        std::fs::write(path, file.bytes).unwrap();
    }
    assert!(
        std::fs::read_to_string(scratch.0.join(".cargo/config.toml"))
            .unwrap()
            .contains("-zstack-size=65536")
    );
    for release in [false, true] {
        let mut compiler = Command::new("cargo");
        compiler.arg("build");
        if release {
            compiler.arg("--release");
        }
        succeeds(
            compiler
                .current_dir(&scratch.0)
                .args(["--locked", "--offline"])
                .env_remove("RUSTC_WRAPPER")
                .env("CARGO_TARGET_DIR", scratch.0.join("target")),
        );
        assert_eq!(
            succeeds(
                Command::new("node")
                    .arg(
                        PathBuf::from(env!("CARGO_MANIFEST_DIR"))
                            .join("tests/fixtures/list_loops_wasm_test.mjs")
                    )
                    .arg(scratch.0.join(format!(
                        "target/wasm32-unknown-unknown/{}/list_loops_guest.wasm",
                        if release { "release" } else { "debug" }
                    )))
            ),
            "list loops: 4,000, 200,000 and 1,000,000 elements ran in the 64 KiB guest stack\n"
        );
    }
}
