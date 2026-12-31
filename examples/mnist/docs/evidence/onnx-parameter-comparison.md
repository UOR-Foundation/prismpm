# MNIST parameter comparison

On 2026-12-31 the registered [Model Zoo input](https://github.com/onnx/models/blob/main/validated/vision/classification/mnist/model/mnist-12-int8.onnx)
matched the ONNX-MNIST-12-INT8 SHA-256 in the [authority register](../../model/authorities.toml).
The checker uses a local file, verifies its digest before decoding, and
compares all ten parameter artifacts without writing any model input.
The model is 10,969 bytes with SHA-256
`5eac0752eecf4991a5e4157cf31a186f2c61090494019e87979ac17df1dae253`.

From this directory, using Python 3.12.16, ONNX 1.20.1, NumPy 2.4.2,
protobuf 6.33.5, ml_dtypes 0.5.4 and typing_extensions 4.15.0, run

```sh
python check-onnx-parameters.py "$ONNX_MODEL"
python test-onnx-parameters.py "$ONNX_MODEL"
```

## Results

The reference decoder reproduced five initializer copies, the widened
FC bias, three multiplier arrays and the output quantization vector.
Multiplication and division each rounded to binary32, in that order.
After division, widening and scaling by 2^32 were exact. Nearest integer
rounding used ties to even. The following zero-based entries differ when
the same scale bits are interpreted as exact rational numbers throughout.

| Tensor | Index | Exact rational calculation | Binary32 intermediates and committed value |
| --- | ---: | ---: | ---: |
| conv1 multipliers | 7 | 5212495 | 5212496 |
| conv2 multipliers | 6 | 6183395 | 6183396 |
| conv2 multipliers | 8 | 6704695 | 6704696 |
| conv2 multipliers | 11 | 5922205 | 5922204 |
| output quantization | 1 | 4294987253 | 4294987264 |

The second convolution feeds DequantizeLinear and the 3×3 MaxPool.
The scalar `Convolution110_scale` was `0x411e2d9a` (5183181/524288)
with zero point 0. Requantization after the reshape used identical
values. All 256 uint8 codes round-tripped, dequantized values increased
strictly, and all 65,536 ordered pairs preserved maximum selection.

The negative controls rejected a modified ONNX file, one changed byte in
each of the ten tensors, an unrelated positive scale on the pooling edge,
and zero, negative, NaN and infinite scales. The restored inputs passed.

This is an independent comparison for [#1065](https://github.com/UOR-Foundation/prismpm/issues/1065)
and [#1067](https://github.com/UOR-Foundation/prismpm/issues/1067).
The kernel still has to bind the initializers and scale derivations to
the ONNX bytes through [#1058](https://github.com/UOR-Foundation/prismpm/issues/1058).
Production replay and the MN-05 prediction gate remain separate.
