import test from 'node:test';
import assert from 'node:assert/strict';
import { getLodFocalPixels, getMaxWorldScaleFromMatrixElements } from './unitVisualLodTransform';

const matrix = (
  xAxis: readonly [number, number, number],
  yAxis: readonly [number, number, number],
  zAxis: readonly [number, number, number],
): number[] => [
  ...xAxis, 0,
  ...yAxis, 0,
  ...zAxis, 0,
  0, 0, 0, 1,
];

test('unit visual LOD world scale: identity and uniform scale', () => {
  assert.equal(
    getMaxWorldScaleFromMatrixElements(matrix([1, 0, 0], [0, 1, 0], [0, 0, 1])),
    1,
  );
  assert.equal(
    getMaxWorldScaleFromMatrixElements(matrix([2, 0, 0], [0, 2, 0], [0, 0, 2])),
    2,
  );
});

test('unit visual LOD world scale: non-uniform and mirrored scale uses the largest axis magnitude', () => {
  assert.equal(
    getMaxWorldScaleFromMatrixElements(matrix([-2, 0, 0], [0, 3, 0], [0, 0, -4])),
    4,
  );
});

test('unit visual LOD world scale: rotated axes retain their scale magnitudes', () => {
  assert.equal(
    getMaxWorldScaleFromMatrixElements(matrix([0, -3, 0], [2, 0, 0], [0, 0, 4])),
    4,
  );
});

test('unit visual LOD world scale: sheared basis uses the longest matrix column', () => {
  assert.equal(
    getMaxWorldScaleFromMatrixElements(matrix([2, 0, 0], [1, 3, 0], [0, 0, 3])),
    Math.sqrt(10),
  );
});

test('unit visual LOD world scale: malformed matrices preserve NaN propagation', () => {
  const malformed = matrix([1, 0, 0], [0, 1, 0], [0, 0, 1]);
  malformed[8] = Number.NaN;
  assert.equal(
    Number.isNaN(getMaxWorldScaleFromMatrixElements(malformed)),
    true,
  );
});


test('unit visual LOD focal pixels match the vertical-FOV projection formula', () => {
  const expected = 800 / (2 * Math.tan((60 * Math.PI / 180) * 0.5));
  assert.ok(Math.abs(getLodFocalPixels(800, 60) - expected) < 1e-10);
});

test('unit visual LOD focal pixels retain minimum viewport and invalid-FOV behavior', () => {
  assert.equal(
    getLodFocalPixels(-10, 60),
    1 / (2 * Math.tan((60 * Math.PI / 180) * 0.5)),
  );
  assert.equal(Number.isNaN(getLodFocalPixels(800, Number.NaN)), true);
});
