"""Falsify the independent comparison against a disposable copy of the inputs."""
from contextlib import redirect_stdout
from io import StringIO
from pathlib import Path
from runpy import run_path
import shutil
import sys
from tempfile import TemporaryDirectory

import onnx

oracle = run_path(str(Path(__file__).with_name('check-onnx-parameters.py')))


def rejected(operation, reason):
    try:
        operation()
    except ValueError as error:
        if reason not in str(error):
            raise
    else:
        raise AssertionError('accepted planted defect: ' + reason)


def main(path):
    check = oracle['check']
    check(path)
    with TemporaryDirectory() as scratch:
        root = Path(scratch)
        (root / 'model').mkdir()
        shutil.copyfile(oracle['ROOT'] / 'model/authorities.toml', root / 'model/authorities.toml')
        shutil.copytree(oracle['ROOT'] / 'artifacts', root / 'artifacts')
        bogus = root / 'mutant.onnx'
        bogus.write_bytes(path.read_bytes() + b'\0')
        rejected(lambda: check(bogus, root), 'ONNX digest mismatch')
        for artifact in sorted((root / 'artifacts').glob('*.bin')):
            raw = artifact.read_bytes()
            artifact.write_bytes(bytes([raw[0] ^ 1]) + raw[1:])
            rejected(lambda: check(path, root), artifact.name + ' differs from ONNX')
            artifact.write_bytes(raw)
        with redirect_stdout(StringIO()):
            check(path, root)
    # Bypass only the outer digest in these in-memory unit tests to isolate
    # the checks on the graph edge and scale. No modified graph is saved.
    model = onnx.load_model_from_string(path.read_bytes())
    dequant, = [n for n in model.graph.node if list(n.output) == ['Convolution110']]
    dequant.input[1] = 'Input3_scale'
    rejected(lambda: oracle['derive'](model), 'pool input')
    dequant.input[1] = 'Convolution110_scale'
    scale, = [t for t in model.graph.initializer if t.name == 'Convolution110_scale']
    for value in (0.0, -1.0, float('nan'), float('inf')):
        scale.CopyFrom(onnx.helper.make_tensor(scale.name, onnx.TensorProto.FLOAT, [], [value]))
        rejected(lambda: oracle['derive'](model), 'Convolution110_scale')
    print('rejected a changed model, ten tensor defects, a wrong pool edge and four invalid scales')


if __name__ == '__main__':
    if len(sys.argv) != 2:
        raise SystemExit('usage: test-onnx-parameters.py PATH_TO_MNIST_12_INT8_ONNX')
    main(Path(sys.argv[1]))
