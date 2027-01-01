"""Compare one MNIST pass to the registered oracle without running inference."""
import hashlib
from pathlib import Path
import re
import sys
import tomllib

ROOT = Path(__file__).resolve().parents[2]
ORACLE = "fixtures/mnist/onnxruntime-1.29.0-mnist-12-int8-top1.txt"


def compare(reference, candidate):
    for name, data in (("reference", reference), ("candidate", candidate)):
        if not re.fullmatch(rb"(?:[0-9]\n){10000}", data):
            raise ValueError(f"{name}: expected 10000 single digits with LF endings")
    return [i for i, (a, b) in enumerate(zip(reference[::2], candidate[::2])) if a != b]


def main(path):
    register = tomllib.loads((ROOT / "model/authorities.toml").read_text())
    authority, = [r for r in register["authority"] if r["id"] == "ONNX-MNIST-12-INT8"]
    expected = (ROOT / ORACLE).read_bytes()
    pin = ORACLE + ": sha256:" + hashlib.sha256(expected).hexdigest()
    if not any(row.split(" (")[0] == pin for row in authority["artifacts"]):
        raise ValueError("oracle digest differs from the authority register")
    mismatches = compare(expected, Path(path).read_bytes())
    print(f"{len(mismatches)} mismatches out of 10000 (zero-based):", *mismatches)
    return int(bool(mismatches))


if __name__ == "__main__":
    if len(sys.argv) != 2:
        sys.exit("usage: python3 compare-predictions.py PREDICTIONS")
    sys.exit(main(sys.argv[1]))
