import assert from 'node:assert/strict';
import test from 'node:test';
import { isGateDoorRotationSettled } from './gateDoorAnimation';

test('gate door animation: skips settled leaves and retains a small convergence tolerance', () => {
  assert.equal(isGateDoorRotationSettled(0, 0), true);
  assert.equal(isGateDoorRotationSettled(0.0004, 0, 0.0005), true);
  assert.equal(isGateDoorRotationSettled(0.001, 0, 0.0005), false);
  assert.equal(isGateDoorRotationSettled(Number.NaN, 0), false);
});
