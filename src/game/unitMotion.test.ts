import test from 'node:test';
import assert from 'node:assert/strict';
import { setUnitVelocity } from './unitMotion';

test('unit velocity updates in place without replacing the vector object', () => {
  const velocity = { x: 3, z: -4 };
  const unit = { velocity };

  setUnitVelocity(unit, 0, 0);
  assert.equal(unit.velocity, velocity);
  assert.deepEqual(unit.velocity, { x: 0, z: 0 });

  setUnitVelocity(unit, 1.25, -2.5);
  assert.equal(unit.velocity, velocity);
  assert.deepEqual(unit.velocity, { x: 1.25, z: -2.5 });
});

test('unit velocity keeps finite or non-finite input values unchanged', () => {
  const unit = { velocity: { x: 0, z: 0 } };
  setUnitVelocity(unit, Number.NaN, Number.POSITIVE_INFINITY);
  assert.equal(Number.isNaN(unit.velocity.x), true);
  assert.equal(unit.velocity.z, Number.POSITIVE_INFINITY);
});


import { hasMovementGoalShifted } from './unitMotion';

test('movement goal threshold: squared-distance fast path preserves exact inclusive 1.8 boundary', () => {
  assert.equal(hasMovementGoalShifted(0, 0, 1.7999, 0), false);
  assert.equal(hasMovementGoalShifted(0, 0, 1.8, 0), false);
  assert.equal(hasMovementGoalShifted(0, 0, 1.8001, 0), true);

  // A diagonal destination at the same Euclidean distance must behave identically.
  assert.equal(hasMovementGoalShifted(0, 0, 1.08, 1.44), false);
  assert.equal(hasMovementGoalShifted(0, 0, 1.0801, 1.44), true);
});

test('movement goal threshold: invalid coordinates and unusual thresholds preserve Math.hypot semantics', () => {
  assert.equal(hasMovementGoalShifted(Number.NaN, 0, 0, 0), false);
  assert.equal(hasMovementGoalShifted(1, 0, 0, 0, -1), true);
  assert.equal(hasMovementGoalShifted(1, 0, 0, 0, Number.NaN), false);
  assert.equal(hasMovementGoalShifted(1, 0, 0, 0, Infinity), false);
});
