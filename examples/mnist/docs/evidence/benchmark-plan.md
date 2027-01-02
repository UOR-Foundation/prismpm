# MNIST benchmark protocol M10

This is the prospective protocol for [#1061](https://github.com/UOR-Foundation/prismpm/issues/1061).
Its seal is the first main commit containing this file and its comparison
script. Record that commit and both Git blob IDs before running a candidate.
A changed protocol needs a new seal and a separate series. The earlier
[head-to-head](head-to-head.md) remains historical. No prior timing counts.

## Inputs and agreement

Use the sealed [authority register](../../model/authorities.toml) for
ONNX-MNIST-12-INT8 and MNIST-T10K. Verify the ONNX file, compressed IDX
images and labels against its SHA-256 values before starting. Use all
10,000 test images in IDX order, batch size one, 784 raw unsigned bytes,
no normalization, augmentation or filtering. Use the smallest index for
a tie. Save one ASCII digit and LF per prediction, including the last.

Before timing, compare every implementation to the registered CPU top-1
file with Python 3.11 or later from this directory:

```sh
python3 compare-predictions.py /path/to/predictions.txt
```

Repeat this check on each timed pass. Retain all mismatch indices and
report label accuracy separately. Missing or different predictions
invalidate a speed comparison. Accuracy alone cannot establish parity.

## Implementations and machines

Run the certified export unchanged through its checked byte-to-digit
entry point. Compare with ONNX Runtime 1.29.0 CPU and XNNPACK separately,
and a hand-specialized C implementation of the identical integer graph
including saturation, rounding and bias. Record source and binary hashes,
compiler versions and flags, provider options, operator assignment and
runtime versions. Report CPU fallback explicitly as mixed execution.
Competitors are comparison oracles only.

Use the two-vCPU Linux baseline and the three targets decided in
[LexLean #109](https://github.com/UOR-Foundation/lexlean/issues/109)
for [#119](https://github.com/UOR-Foundation/lexlean/issues/119):

- x86_64-unknown-linux-gnu with AVX2
- aarch64-unknown-linux-gnu with NEON
- wasm32-unknown-unknown with SIMD128

Record host CPU, feature flags, OS, container digest, quota, memory,
clock policy and, for Wasm, engine version and flags. Record unavailable
cells and reasons. Never substitute emulation or infer a missing result.
Compare only within one machine and execution environment.

## Timing and reporting

Use one worker, one intra-op thread and one inter-op thread, sequential
execution, no concurrent benchmarks. Preload data and initialize sessions.
Warm each implementation on images 0 through 99 once. Run ten full passes,
rotating the starting implementation by one each round in the order
export, CPU, XNNPACK, C. Use a monotonic high-resolution clock around the
whole pass, from the first raw byte input through storing the last digit.
Include conversion and argmax. Exclude startup, disk I/O and comparison.
Keep all elapsed times. Report median and range of pass time divided by
10,000, in microseconds per image. Never discard slow samples.

For every attempt, including failures, append a distinct `open` claim
to [the ledger](../../model/ledger.toml) with its actual sample size
and a link to the record containing seal, run ID, UTC time, input and
output hashes, environment, configuration, timings and agreement results.
Preserve failed records. Never promote a measurement to a theorem.

M11 requires [#1063](https://github.com/UOR-Foundation/prismpm/issues/1063)
and [LexLean #121](https://github.com/UOR-Foundation/lexlean/issues/121).
Record the certificate and independent `verify-artifact` verdict before
timing that certified root. A passing prediction comparison establishes
neither certificate validity nor optimality.
