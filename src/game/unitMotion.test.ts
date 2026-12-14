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

test('movement goal unchanged-coordinate fast path preserves ordinary threshold semantics', () => {
  for (const threshold of [0, 0.0001, 1.8, Number.POSITIVE_INFINITY]) {
    assert.equal(hasMovementGoalShifted(12.5, -4.25, 12.5, -4.25, threshold), false);
    assert.equal(hasMovementGoalShifted(-0, 0, 0, -0, threshold), false);
  }

  // Negative thresholds retain the legacy distance > threshold behavior.
  assert.equal(hasMovementGoalShifted(12.5, -4.25, 12.5, -4.25, -1), true);
});

test('movement goal threshold: invalid coordinates and unusual thresholds preserve Math.hypot semantics', () => {
  assert.equal(hasMovementGoalShifted(Number.NaN, 0, 0, 0), false);
  assert.equal(hasMovementGoalShifted(1, 0, 0, 0, -1), true);
  assert.equal(hasMovementGoalShifted(1, 0, 0, 0, Number.NaN), false);
  assert.equal(hasMovementGoalShifted(1, 0, 0, 0, Infinity), false);
});


import { isWithinRadius2D, isBeyondRadius2D } from './unitMotion';

test('squared distance thresholds preserve within-radius inclusive boundary', () => {
  const cases = [
    { x: 7.499, z: 0, radius: 7.5, expected: true },
    { x: 7.5, z: 0, radius: 7.5, expected: true },
    { x: 7.501, z: 0, radius: 7.5, expected: false },
    { x: 0.9, z: 0, radius: 0.9, expected: true },
    { x: 0.9001, z: 0, radius: 0.9, expected: false },
    { x: 0.75, z: 0, radius: 0.75, expected: true },
    { x: 0.7501, z: 0, radius: 0.75, expected: false },
  ];
  for (const item of cases) {
    assert.equal(isWithinRadius2D(0, 0, item.x, item.z, item.radius), Math.hypot(item.x, item.z) <= item.radius);
    assert.equal(isWithinRadius2D(0, 0, item.x, item.z, item.radius), item.expected);
  }
});

test('squared distance thresholds preserve beyond-radius strict boundary and edge inputs', () => {
  const cases = [
    { x: 7.499, z: 0, radius: 7.5, expected: false },
    { x: 7.5, z: 0, radius: 7.5, expected: false },
    { x: 7.501, z: 0, radius: 7.5, expected: true },
    { x: 1.08, z: 1.44, radius: 1.8, expected: false },
    { x: 1.0801, z: 1.44, radius: 1.8, expected: true },
  ];
  for (const item of cases) {
    assert.equal(isBeyondRadius2D(0, 0, item.x, item.z, item.radius), Math.hypot(item.x, item.z) > item.radius);
    assert.equal(isBeyondRadius2D(0, 0, item.x, item.z, item.radius), item.expected);
  }
  assert.equal(isWithinRadius2D(Number.NaN, 0, 0, 0, 1), false);
  assert.equal(isBeyondRadius2D(Number.NaN, 0, 0, 0, 1), false);
  assert.equal(isWithinRadius2D(0, 0, 0, 0, -1), false);
  assert.equal(isBeyondRadius2D(0, 0, 0, 0, -1), true);
});


test('animation movement threshold: squared-distance path preserves the strict 0.18 speed cutoff', () => {
  const stepDurations = [0.001, 0.016, 0.05, 0.2];
  for (const dt of stepDurations) {
    const threshold = dt * 0.18;
    for (const distance of [threshold - 1e-7, threshold, threshold + 1e-7, threshold * 2]) {
      const oldResult = Math.hypot(distance, 0) / dt > 0.18;
      const fastResult = dt > 0.0001 && isBeyondRadius2D(distance, 0, 0, 0, threshold);
      assert.equal(fastResult, oldResult, `dt=${dt} distance=${distance}`);
    }
  }
  const tinyDt = 0.0001;
  const oldTinyDtResult = (tinyDt > 0.0001 ? Math.hypot(1, 0) / tinyDt : 0) > 0.18;
  const fastTinyDtResult = tinyDt > 0.0001 && isBeyondRadius2D(1, 0, 0, 0, tinyDt * 0.18);
  assert.equal(fastTinyDtResult, oldTinyDtResult);
});


import { isInsideRadius2D, isAtLeastRadius2D } from './unitMotion';

test('strict squared-distance comparisons preserve strict boundaries', () => {
  const cases = [
    { distance: 7.499, radius: 7.5, inside: true, atLeast: false },
    { distance: 7.5, radius: 7.5, inside: false, atLeast: true },
    { distance: 7.501, radius: 7.5, inside: false, atLeast: true },
    { distance: 1.7999, radius: 1.8, inside: true, atLeast: false },
    { distance: 1.8, radius: 1.8, inside: false, atLeast: true },
    { distance: 1.8001, radius: 1.8, inside: false, atLeast: true },
  ];
  for (const item of cases) {
    assert.equal(
      isInsideRadius2D(0, 0, item.distance, 0, item.radius),
      Math.hypot(item.distance, 0) < item.radius,
    );
    assert.equal(isInsideRadius2D(0, 0, item.distance, 0, item.radius), item.inside);
    assert.equal(
      isAtLeastRadius2D(0, 0, item.distance, 0, item.radius),
      Math.hypot(item.distance, 0) >= item.radius,
    );
    assert.equal(isAtLeastRadius2D(0, 0, item.distance, 0, item.radius), item.atLeast);
  }
});

test('strict squared-distance comparisons preserve diagonal and non-finite semantics', () => {
  assert.equal(isInsideRadius2D(0, 0, 1.08, 1.44, 1.8), true);
  assert.equal(isInsideRadius2D(0, 0, 1.0801, 1.44, 1.8), false);
  assert.equal(isAtLeastRadius2D(0, 0, 1.08, 1.44, 1.8), false);
  assert.equal(isAtLeastRadius2D(0, 0, 1.0799, 1.44, 1.8), false);
  assert.equal(isInsideRadius2D(Number.NaN, 0, 0, 0, 1), false);
  assert.equal(isAtLeastRadius2D(Number.NaN, 0, 0, 0, 1), false);
  assert.equal(isInsideRadius2D(0, 0, 0, 0, 0), false);
  assert.equal(isAtLeastRadius2D(0, 0, 0, 0, 0), true);
  assert.equal(isInsideRadius2D(0, 0, 0, 0, Number.NaN), false);
  assert.equal(isAtLeastRadius2D(0, 0, 0, 0, Number.NaN), false);
  assert.equal(isInsideRadius2D(0, 0, 0, 0, -1), false);
  assert.equal(isAtLeastRadius2D(0, 0, 0, 0, -1), true);
});


import { compareDistance2D } from './unitMotion';

test('distance comparator matches Math.hypot ordering, including near-ties', () => {
  const cases = [
    { first: [3, 4], second: [0, 5], origin: [0, 0] },
    { first: [1.08, 1.44], second: [0, 1.8], origin: [0, 0] },
    { first: [3, 4.0001], second: [3, 4], origin: [0, 0] },
    { first: [-7.499, 0], second: [7.5, 0], origin: [0, 0] },
    { first: [1e150, 1e150], second: [1e150, 1e150 + 1e135], origin: [0, 0] },
    { first: [Number.NaN, 0], second: [1, 0], origin: [0, 0] },
    { first: [Number.POSITIVE_INFINITY, 0], second: [1, 0], origin: [0, 0] },
  ] as const;

  for (const item of cases) {
    const firstDistance = Math.hypot(
      item.first[0] - item.origin[0],
      item.first[1] - item.origin[1],
    );
    const secondDistance = Math.hypot(
      item.second[0] - item.origin[0],
      item.second[1] - item.origin[1],
    );
    const expected = firstDistance < secondDistance ? -1 : firstDistance > secondDistance ? 1 : 0;
    assert.equal(
      compareDistance2D(
        item.first[0], item.first[1],
        item.second[0], item.second[1],
        item.origin[0], item.origin[1],
      ),
      expected,
    );
  }
});
