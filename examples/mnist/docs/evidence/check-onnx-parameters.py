"""Independent comparison only. Read a local model and never produce model inputs.

Run with Python 3.12, onnx 1.20.1 and numpy 2.4.2. The reference decoder
does not discharge the LexLean ONNX decoding or derivation obligations.
"""
from fractions import Fraction
from hashlib import sha256
from pathlib import Path
import struct
import sys
import tomllib

import numpy as np
import onnx

ROOT = Path(__file__).resolve().parents[2]


def require(condition, message):
    if not condition:
        raise ValueError(message)


def digest(data):
    return "sha256:" + sha256(data).hexdigest()


def q32(value):
    # The registered bytes use binary32 intermediate results. Widen only
    # after the division, then scale exactly and round ties to even.
    return round(Fraction(float(value)) * (1 << 32))


def derive(model):
    onnx.checker.check_model(model)
    graph = model.graph
    tensors = {}
    for tensor in graph.initializer:
        require(tensor.name not in tensors and not tensor.external_data, tensor.name)
        tensors[tensor.name] = onnx.numpy_helper.to_array(tensor)

    def get(name, dtype, shape):
        array = tensors[name]
        require(array.dtype == np.dtype(dtype) and array.shape == shape, name)
        return array

    def scalar(name):
        value = get(name, 'float32', ()).item()
        require(np.isfinite(value) and value > 0, name)
        return np.float32(value)

    def zero(name):
        return get(name, 'uint8', ()).item()

    def multipliers(inputs, weights, outputs, count):
        source = scalar(inputs + '_scale')
        target = scalar(outputs + '_scale')
        scales = get(weights + '_scale', 'float32', (count,))
        require(np.all(np.isfinite(scales)) and np.all(scales > 0), weights)
        require(not get(weights + '_zero_point', 'int8', (count,)).any(), weights)
        products = np.multiply(source, scales, dtype=np.float32)
        values = [q32(v) for v in np.divide(products, target, dtype=np.float32)]
        return struct.pack(f'<{count}q', *values)

    # Follow the actual edge to the 3x3 pool. A positive but unrelated scale
    # elsewhere in the graph would not establish this comparison.
    producers = {name: n for n in graph.node for name in n.output}
    pool = producers['Pooling160_Output_0']
    attrs = {a.name: onnx.helper.get_attribute_value(a) for a in pool.attribute}
    require(pool.op_type == 'MaxPool' and attrs['kernel_shape'] == attrs['strides'] == [3, 3]
            and attrs['pads'] == [0] * 4 and attrs['ceil_mode'] == 0
            and attrs['auto_pad'] == b'NOTSET', 'pool geometry')
    dequant = producers[pool.input[0]]
    require(dequant.op_type == 'DequantizeLinear' and list(dequant.input[1:]) ==
            ['Convolution110_scale', 'Convolution110_zero_point'], 'pool input')
    conv = producers[dequant.input[0]]
    require(conv.op_type == 'QLinearConv' and list(conv.input[6:8]) ==
            list(dequant.input[1:]), 'conv2 output quantization')
    scale = scalar(dequant.input[1])
    require(scale == scalar('Pooling160_Output_0_reshape0_scale') and
            zero(dequant.input[2]) == zero('Pooling160_Output_0_reshape0_zero_point') == 0,
            'pool quantization')
    codes = np.arange(256, dtype=np.float32)
    real = codes * scale
    require(np.isfinite(real).all() and np.all(real[1:] > real[:-1]), 'code order')
    require(np.array_equal(np.rint(real / scale), codes), 'round trip')
    require(np.array_equal(np.maximum.outer(real, real),
                           real[np.maximum.outer(codes, codes).astype(np.uint8)]), 'max order')

    matmul = 'Plus214_Output_0_MatMul'
    output = 'Plus214_Output_0'
    artifacts = {
        'conv1-weights': get('Parameter5_quantized', 'int8', (8, 1, 5, 5)).tobytes(),
        'conv2-weights': get('Parameter87_quantized', 'int8', (16, 8, 5, 5)).tobytes(),
        'fc-weights': get('Parameter193_reshape1_quantized', 'int8', (256, 10)).tobytes(),
        'conv1-bias': get('ConvAddFusion_Add_B_Parameter6_quantized', 'int32',
                          (8,)).astype('<i4').tobytes(),
        'conv2-bias': get('ConvAddFusion_Add_B_Parameter88_quantized', 'int32',
                          (16,)).astype('<i4').tobytes(),
        'fc-bias': get('Parameter194_quantized', 'uint8', (1, 10)).astype('<i4').tobytes(),
        'conv1-multipliers': multipliers('Input3', 'Parameter5', 'Convolution28', 8),
        'conv2-multipliers': multipliers('Pooling66_Output_0', 'Parameter87', 'Convolution110', 16),
        'fc-multipliers': multipliers('Pooling160_Output_0_reshape0', 'Parameter193_reshape1', matmul, 10),
        'output-quantization': struct.pack(
            '<5q', zero(matmul + '_zero_point'), q32(scalar(matmul + '_scale') / scalar(output + '_scale')),
            q32(scalar('Parameter194_scale') / scalar(output + '_scale')),
            zero('Parameter194_zero_point'), zero(output + '_zero_point')),
    }
    return artifacts, Fraction(float(scale))


def check(path, root=ROOT):
    register = tomllib.loads((root / 'model/authorities.toml').read_text())
    authority, = [a for a in register['authority'] if a['id'] == 'ONNX-MNIST-12-INT8']
    data = path.read_bytes()
    require(digest(data) == authority['checksum'], 'ONNX digest mismatch')
    artifacts, scale = derive(onnx.load_model_from_string(data))
    names = {f'artifacts/{k}.bin' for k in artifacts}
    registered = [row.split(': ', 1)[0] for row in authority['artifacts'] if row.startswith('artifacts/')]
    require(len(registered) == len(names) == 10 and set(registered) == names, 'tensor register')
    require({str(p.relative_to(root)) for p in (root / 'artifacts').glob('*.bin')} == names,
            'tensor file set')
    for key, expected in artifacts.items():
        filename = f'artifacts/{key}.bin'
        require((root / filename).read_bytes() == expected, filename + ' differs from ONNX')
        require(any(r.split(' (')[0] == f'{filename}: {digest(expected)}'
                    for r in authority['artifacts']), filename + ' register digest')
    bits, = struct.unpack('<I', struct.pack('<f', float(scale)))
    print(f'{digest(data)} matches all ten registered artifacts')
    print(f'pool scale 0x{bits:08x} = {scale}, 256 round trips and 65536 ordered pairs passed')


if __name__ == '__main__':
    if len(sys.argv) != 2:
        raise SystemExit('usage: check-onnx-parameters.py PATH_TO_MNIST_12_INT8_ONNX')
    check(Path(sys.argv[1]))
