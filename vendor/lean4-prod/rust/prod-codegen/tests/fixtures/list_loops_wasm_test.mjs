import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
assert.equal(process.argv.length, 3);
const module = new WebAssembly.Module(readFileSync(process.argv[2]));
assert.deepEqual(WebAssembly.Module.imports(module), []);
// The guest builds n = 1000 * length elements, sums them through a loop
// consumer, then counts the n + n appended list; it echoes the input when
// both totals are right.
for (const length of [4, 200, 1000]) {
  const input = Uint8Array.from({length}, (_, i) => i % 251);
  const instance = new WebAssembly.Instance(module, {});
  const at = instance.exports.holo_alloc(input.length);
  new Uint8Array(instance.exports.memory.buffer, at, input.length).set(input);
  const result = BigInt.asUintN(64, instance.exports.holo_run(at, input.length));
  const pointer = Number(result >> 32n), size = Number(result & 0xffffffffn);
  assert.equal(size, input.length, `n = ${length * 1000}`);
  assert.deepEqual(new Uint8Array(instance.exports.memory.buffer, pointer, size), input);
}
console.log('list loops: 4,000, 200,000 and 1,000,000 elements ran in the 64 KiB guest stack');
