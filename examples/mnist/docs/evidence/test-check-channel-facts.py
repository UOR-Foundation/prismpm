"""Negative controls for the review-only MN-07 diagnostic; not a product gate."""
import argparse
from hashlib import sha256
from pathlib import Path
import re
import shutil
import subprocess
import sys
import tempfile

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
CHECKER = HERE / "check-channel-facts.py"


def replace_once(source, old, new):
    if old not in source:
        raise AssertionError(f"Mutation target absent: {old}")
    return source.replace(old, new, 1)


def run(checker, source, expected=None, name="positive"):
    command = [sys.executable, str(checker)]
    if source is not None:
        command += ["--scenario-source", str(source)]
    result = subprocess.run(command, text=True, capture_output=True, check=False)
    if expected is None:
        ok = result.returncode == 0 and "34 positive multipliers, 10 distinct FC multipliers" in result.stdout
    else:
        ok = result.returncode != 0 and expected in result.stderr
    if not ok:
        raise AssertionError(f"{name}: {result.returncode}\n{result.stdout}\n{result.stderr}")
    print(f"PASS {name}")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--scenario-source", type=Path, required=True)
    args = parser.parse_args()
    candidate = args.scenario_source.resolve()
    source = candidate.read_text()
    run(CHECKER, candidate, name="candidate")
    run(CHECKER, None, "required: --scenario-source", "explicit input required")
    with tempfile.TemporaryDirectory() as directory:
        temp = Path(directory)
        case = temp / "case.lex.tex"
        block = re.search(r"^theorem\{\n  name: conv1_box_0,\n.*?^\}\n", source, re.M | re.S)
        if block is None:
            raise AssertionError("Missing candidate theorem")
        variants = [
            ("absent theorem", replace_once(source, block.group(), ""), "conv1_box_0 missing or duplicated"),
            ("duplicate theorem", replace_once(source, block.group(), block.group() * 2), "conv1_box_0 missing or duplicated"),
            ("wrong endpoint", replace_once(source, block.group(),
                 re.sub(r"\((-?\d+) : Int\)", lambda m: f"({int(m[1])+1} : Int)", block.group(), count=1)),
                "conv1_box_0 declaration mismatch"),
        ]
        match = re.search(r"(^definition\{\n  name: conv1_pairing_0Order,\n.*?  body: )(.*?)(,\n  axioms:)", source, re.M | re.S)
        if match is None:
            raise AssertionError("Missing order witness")
        order = match[2]
        indices = re.findall(r"\(cons (\d+) ", order)
        if len(indices) < 2 or indices[0] == indices[1]:
            raise AssertionError("Cannot plant duplicate witness index")
        broken_order = replace_once(order, "(cons " + indices[0] + " ", "(cons " + indices[1] + " ")
        variants.append(("duplicate witness index", source[:match.start(2)] + broken_order + source[match.end(2):],
                         "conv1_pairing_0 order permutation"))
        for name, modified, diagnostic in variants:
            case.write_text(modified)
            run(CHECKER, case, diagnostic, name)
        # Mutate actual bytes, first with original authority then with a rebound hash.
        root = temp / "copy"
        shutil.copytree(ROOT / "artifacts", root / "artifacts")
        (root / "model").mkdir()
        shutil.copy2(ROOT / "model/authorities.toml", root / "model/authorities.toml")
        checker = root / "docs/evidence/check-channel-facts.py"
        checker.parent.mkdir(parents=True)
        shutil.copy2(CHECKER, checker)
        weights = root / "artifacts/conv1-weights.bin"
        original = weights.read_bytes()
        mutated = bytes([original[0] ^ 1]) + original[1:]
        weights.write_bytes(mutated)
        run(checker, candidate, "ValueError: conv1-weights", "authority hash mismatch")
        register = root / "model/authorities.toml"
        register.write_text(replace_once(register.read_text(), sha256(original).hexdigest(),
                                         sha256(mutated).hexdigest()))
        run(checker, candidate, "conv1_box_0 declaration mismatch", "rebound authority still fails numeric check")
    print("8/8 review-only diagnostic controls passed")


if __name__ == "__main__":
    main()
