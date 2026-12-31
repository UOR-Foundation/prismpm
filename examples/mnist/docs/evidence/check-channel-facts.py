"""Independent numeric check of MN-07 candidates. No certificate is produced."""
from hashlib import sha256
from pathlib import Path
import re
import struct
import tomllib

ROOT = Path(__file__).resolve().parents[2]


def require(ok, reason):
    if not ok:
        raise ValueError(reason)


def tensor(name, fmt, size):
    data = (ROOT / "artifacts" / (name + ".bin")).read_bytes()
    register = tomllib.loads((ROOT / "model/authorities.toml").read_text())
    source, = [a for a in register["authority"] if a["id"] == "ONNX-MNIST-12-INT8"]
    prefix = f"artifacts/{name}.bin: sha256:{sha256(data).hexdigest()}"
    require(any(row.split(" (")[0] == prefix for row in source["artifacts"]), name)
    return struct.unpack(f"<{size}{fmt}", data)


def saturates(x, y):
    # Each operand independently ranges from 0 to 255. Check the four corners.
    corners = (0, 255*x, 255*y, 255*(x+y))
    return min(corners) < -32768 or max(corners) > 32767


def channel(ws, bias):
    padded = list(ws) + [0] * (len(ws) % 2)
    order = sorted(range(len(padded)), key=padded.__getitem__)
    pairs = list(zip(order[:len(order)//2], reversed(order)))
    require(sorted(i for pair in pairs for i in pair) == list(range(len(padded))), "permutation")
    require(all(not saturates(padded[i], padded[j]) for i, j in pairs), "unsafe witness")
    stored = sum(saturates(x, y) for x, y in zip(padded[::2], padded[1::2]))
    lower = bias + 255 * sum(x for x in ws if x < 0)
    upper = bias + 255 * sum(x for x in ws if x > 0)
    return lower, upper, stored


def check_theorem(source, name, statement):
    # Match a complete canonical declaration. Only LexLean can validate semantics.
    pattern = rf"^theorem\{{\n  name: {re.escape(name)},\n"
    matches = list(re.finditer(pattern, source, re.MULTILINE))
    require(len(matches) == 1, name + " missing or duplicated")
    body = ("  parameters: [],\n"
            f"  statement: {statement},\n"
            "  proof: decide{},\n"
            "  axioms: [propext]\n}\n")
    require(source.startswith(body, matches[0].end()), name + " declaration mismatch")


def main():
    source = (ROOT / "src/Mnist/Scenarios.lex.tex").read_text()
    for layer, count, width, expected in [
        ("conv1", 8, 25, (-205015, 210788, 28)),
        ("conv2", 16, 200, (-1477999, 878711, 113)),
    ]:
        weights = tensor(layer + "-weights", "b", count * width)
        biases = tensor(layer + "-bias", "i", count)
        bounds = []
        for i, bias in enumerate(biases):
            low, high, risk = channel(weights[i*width:(i+1)*width], bias)
            taps = f"(channelTaps (Params::atVolume (Params::{layer}Weights) {i}))"
            box = f"(channelBox {taps} (Params::at (Params::{layer}Biases) {i}))"
            check_theorem(source, f"{layer}_box_{i}", f"({box} = (({low} : Int), ({high} : Int)))")
            check_theorem(source, f"{layer}_pair_risk_{i}", f"((storedPairRisk {taps}) = {risk})")
            bounds.append((low, high, risk))
        lo, hi, risks = zip(*bounds)
        require((min(lo), max(hi), sum(risks)) == expected, layer)
        print(layer, expected, count, "safe pairing witnesses")
    for layer, count in [("conv1", 8), ("conv2", 16), ("fc", 10)]:
        values = tensor(layer + "-multipliers", "q", count)
        require(min(values) > 0, layer + " positivity")
        for i in range(count):
            term = f"(Params::at (Params::{layer}Multipliers) {i})"
            check_theorem(source, f"{layer}_positive_{i}",
                          f"((prim less_than (0 : Int) {term} : Bool) = true)")
        if layer == "fc":
            require(len(set(values)) == count, "repeated FC multiplier")
            order = sorted(range(count), key=values.__getitem__)
            for i, j in zip(order, order[1:]):
                check_theorem(source, f"fc_strict_{i}_{j}",
                              f"((prim less_than (Params::at (Params::fcMultipliers) {i}) "
                              f"(Params::at (Params::fcMultipliers) {j}) : Bool) = true)")
    print("34 positive multipliers, 10 distinct FC multipliers")


if __name__ == "__main__":
    main()
