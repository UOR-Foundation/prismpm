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


def check_theorem(source, name, statement, axioms="[propext]"):
    # Match a complete canonical declaration. Only LexLean can validate semantics.
    pattern = rf"^theorem\{{\n  name: {re.escape(name)},\n"
    matches = list(re.finditer(pattern, source, re.MULTILINE))
    require(len(matches) == 1, name + " missing or duplicated")
    body = ("  parameters: [],\n"
            f"  statement: {statement},\n"
            "  proof: decide{},\n"
            f"  axioms: {axioms}\n}}\n")
    require(source.startswith(body, matches[0].end()), name + " declaration mismatch")



def read_witness(source, name):
    pattern = rf"^definition\{{\n  name: {re.escape(name)},\n  parameters: \[\],\n  result: \(List Nat\),\n  body: (.+),\n  axioms: \[\],\n  executable: true\n\}}\n"
    bodies = re.findall(pattern, source, re.MULTILINE)
    require(len(bodies) == 1, name + " missing or duplicated")
    tokens = iter(re.findall(r"\(|\)|[^\s()]+", bodies[0]))
    def expect(value):
        require(next(tokens, None) == value, name + " list syntax")
    def read_list():
        expect("(")
        tag = next(tokens, None)
        if tag == "nil":
            expect("Nat")
            value = []
        elif tag == "cons":
            n = next(tokens, "")
            require(re.fullmatch(r"0|[1-9][0-9]*", n), name + " natural index")
            value = [int(n)] + read_list()
        else:
            require(tag == "prim", name + " list syntax")
            expect("append")
            value = read_list() + read_list()
            for token in (":", "(", "List", "Nat", ")"):
                expect(token)
        expect(")")
        return value
    value = read_list()
    require(next(tokens, None) is None, name + " trailing syntax")
    return value


def check_pairing(source, layer, i, ws, taps):
    name = f"{layer}_pairing_{i}"
    padded = list(ws) + [0] * (len(ws) % 2)
    if len(ws) % 2:
        taps = f"(prim append {taps} (cons (0 : Int) (nil Int)) : (List Int))"
    order = read_witness(source, name + "Order")
    inverse = read_witness(source, name + "Inverse")
    require(sorted(order) == list(range(len(padded))), name + " order permutation")
    require(sorted(inverse) == list(range(len(padded))), name + " inverse permutation")
    require(all(order[j] == k for k, j in enumerate(inverse)), name + " inverse relation")
    require(all(not saturates(padded[a], padded[b]) for a, b in zip(order[::2], order[1::2])),
            name + " unsafe pair")
    check_theorem(source, name + "_permutation",
                  f"((validPermutation {taps} ({name}Order) ({name}Inverse)) = true)", "[]")
    check_theorem(source, name + "_safe",
                  f"((allPairsSafe (reorderTaps {taps} ({name}Order))) = true)")


def check_pool_prefix(source):
    for name, fn, vtype, full, kept in [
        ('pool3_row_prefix', 'pool3Row', 'Int', [f'x{i}' for i in range(14)], [f'x{i}' for i in range(12)]),
        ('pool3_rows_prefix', 'pool3', '(List Int)', [f'r{i}' for i in range(14)], [f'r{i}' for i in range(12)]),
        ('pool3_plane_prefix', 'pool3', 'Int',
         [[f'x{i}_{j}' for j in range(14)] for i in range(14)],
         [[f'x{i}_{j}' for j in range(12)] for i in range(12)]),
    ]:
        rows = re.findall(r'^theorem\{\n  name: '+name+r',\n  parameters: \[(.+)\],\n  statement: (.+),\n  proof: reflexivity\{\},\n  axioms: \[propext\]\n\}$',source,re.M)
        if len(rows)!=1:
            raise ValueError(name+' absent or malformed')
        params, statement = rows[0]
        inputs = sum(full, []) if isinstance(full[0],list) else full
        if params.split(', ') != [v+' : '+vtype for v in inputs]:
            raise ValueError(name+' parameters')
        terms = iter(re.findall(r'\(|\)|[^\s()]+',statement))
        def eat(expected):
            if next(terms,None)!=expected:
                raise ValueError(name+' unexpected token')
        def read(depth):
            eat('(')
            tag=next(terms,None)
            if tag=='nil':
                if depth==2:
                    eat('('); eat('List'); eat('Int'); eat(')')
                else:
                    eat('Int')
                value=[]
            elif tag=='cons':
                head=read(1) if depth==2 and name=='pool3_plane_prefix' else next(terms,None)
                value=[head]+read(depth)
            else:
                raise ValueError(name+' invalid list')
            eat(')')
            return value
        eat('(')
        for index,expected in enumerate([full,kept]):
            if index:
                eat('=')
            eat('('); eat('Pool::'+fn)
            if read(1 if fn=='pool3Row' else 2)!=expected:
                raise ValueError(name+' wrong coordinates')
            eat(')')
        eat(')')
        if next(terms,None) is not None:
            raise ValueError(name+' trailing tokens')

def main():
    source = (ROOT / "src/Mnist/Scenarios.lex.tex").read_text()
    check_pool_prefix(source)
    print("pool3 prefix obligations present for arbitrary rows, columns and 196 cells")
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
            check_pairing(source, layer, i, weights[i*width:(i+1)*width], taps)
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
