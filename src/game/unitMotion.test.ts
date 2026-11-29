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
