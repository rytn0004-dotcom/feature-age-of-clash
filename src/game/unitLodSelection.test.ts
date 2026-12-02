import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createUnitLodHighDetailSet,
  updateUnitLodHighDetailSet,
  getUnitAnimationUpdateIntervalSeconds,
  getUnitAnimationPhaseOffsetSeconds,
} from './unitLodSelection';

test('unit LOD selection: combines selected and inspected units', () => {
  const highDetailIds = createUnitLodHighDetailSet(
    ['unit-1', 'unit-2', 'unit-1'],
    'unit-3',
  );

  assert.equal(highDetailIds.size, 3);
  assert.equal(highDetailIds.has('unit-1'), true);
  assert.equal(highDetailIds.has('unit-2'), true);
  assert.equal(highDetailIds.has('unit-3'), true);
});

test('unit LOD selection: refreshes a caller-owned high-detail set without replacing it', () => {
  const scratch = new Set(['stale-unit']);
  const refreshed = updateUnitLodHighDetailSet(
    scratch,
    ['unit-1', 'unit-2', 'unit-1'],
    'unit-3',
  );

  assert.equal(refreshed, scratch);
  assert.deepEqual([...scratch], ['unit-1', 'unit-2', 'unit-3']);

  updateUnitLodHighDetailSet(scratch, ['unit-2'], null);
  assert.deepEqual([...scratch], ['unit-2']);
});

test('unit LOD selection: returns an empty set when nothing is selected or inspected', () => {
  const highDetailIds = createUnitLodHighDetailSet([], null);

  assert.equal(highDetailIds.size, 0);
  assert.equal(highDetailIds.has('unit-1'), false);
});

test('unit LOD selection: uses exact unit IDs without partial matches', () => {
  const highDetailIds = createUnitLodHighDetailSet(['unit-1'], 'unit-12');

  assert.equal(highDetailIds.has('unit-1'), true);
  assert.equal(highDetailIds.has('unit-12'), true);
  assert.equal(highDetailIds.has('unit-2'), false);
});

test('unit animation cadence preserves close and selected detail while reducing distant updates', () => {
  assert.equal(getUnitAnimationUpdateIntervalSeconds(0), 0.05);
  assert.equal(getUnitAnimationUpdateIntervalSeconds(28 * 28), 0.05);
  assert.equal(getUnitAnimationUpdateIntervalSeconds(40 * 40), 0.1);
  assert.equal(getUnitAnimationUpdateIntervalSeconds(58 * 58), 0.1);
  assert.equal(getUnitAnimationUpdateIntervalSeconds(80 * 80), 0.2);
  assert.equal(getUnitAnimationUpdateIntervalSeconds(80 * 80, true), 0.05);
  assert.equal(getUnitAnimationUpdateIntervalSeconds(Number.NaN), 0.05);
  assert.equal(getUnitAnimationUpdateIntervalSeconds(-1), 0.05);
});


test('unit animation phase: stable IDs receive deterministic, distributed idle offsets', () => {
  const first = getUnitAnimationPhaseOffsetSeconds('unit-ab');
  const repeated = getUnitAnimationPhaseOffsetSeconds('unit-ab');
  const reordered = getUnitAnimationPhaseOffsetSeconds('unit-ba');

  assert.equal(first, repeated);
  assert.ok(Number.isFinite(first) && first >= 0 && first < Math.PI * 2);
  assert.ok(Number.isFinite(reordered) && reordered >= 0 && reordered < Math.PI * 2);
  assert.notEqual(first, reordered, 'IDs with the same character sum should not share a crowd phase');
});


import {
  createResourceVisualLodCameraSnapshot,
  updateResourceVisualLodCameraSnapshot,
} from './resourceVisualLod';

test('resource visual LOD camera snapshot: first pass is dirty and a stable camera is not', () => {
  const snapshot = createResourceVisualLodCameraSnapshot();
  assert.equal(updateResourceVisualLodCameraSnapshot(snapshot, 3, 18, 22, 52, 900), true);
  assert.equal(updateResourceVisualLodCameraSnapshot(snapshot, 3, 18, 22, 52, 900), false);
});

test('resource visual LOD camera snapshot: position, FOV and viewport changes invalidate the pass', () => {
  const snapshot = createResourceVisualLodCameraSnapshot();
  updateResourceVisualLodCameraSnapshot(snapshot, 3, 18, 22, 52, 900);
  assert.equal(updateResourceVisualLodCameraSnapshot(snapshot, 3.1, 18, 22, 52, 900), true);
  assert.equal(updateResourceVisualLodCameraSnapshot(snapshot, 3.1, 18, 22, 53, 900), true);
  assert.equal(updateResourceVisualLodCameraSnapshot(snapshot, 3.1, 18, 22, 53, 920), true);
  assert.equal(updateResourceVisualLodCameraSnapshot(snapshot, 3.1, 18, 22, 53, 920), false);
});


import {
  createUnitVisualLodSnapshot,
  updateUnitVisualLodSnapshot,
} from './unitLodSelection';

test('unit visual LOD snapshot: unchanged stationary units avoid repeated projection and shadow work', () => {
  const snapshot = createUnitVisualLodSnapshot();
  const initial = updateUnitVisualLodSnapshot(snapshot, 12, -4, 1, 1, false, true, true);
  assert.equal(initial, true);
  assert.equal(updateUnitVisualLodSnapshot(snapshot, 12, -4, 1, 1, false, true, true), false);
});

test('unit visual LOD snapshot: movement, level, scale, selection and badge changes invalidate cached LOD', () => {
  const snapshot = createUnitVisualLodSnapshot();
  updateUnitVisualLodSnapshot(snapshot, 12, -4, 1, 1, false, true, true);
  assert.equal(updateUnitVisualLodSnapshot(snapshot, 12.1, -4, 1, 1, false, true, true), true);
  assert.equal(updateUnitVisualLodSnapshot(snapshot, 12.1, -4, 2, 1, false, true, true), true);
  assert.equal(updateUnitVisualLodSnapshot(snapshot, 12.1, -4, 2, 1.1, false, true, true), true);
  assert.equal(updateUnitVisualLodSnapshot(snapshot, 12.1, -4, 2, 1.1, true, true, true), true);
  assert.equal(updateUnitVisualLodSnapshot(snapshot, 12.1, -4, 2, 1.1, true, false, true), true);
});

test('unit visual LOD snapshot: garrison visibility transitions invalidate role-marker visibility', () => {
  const snapshot = createUnitVisualLodSnapshot();
  updateUnitVisualLodSnapshot(snapshot, 0, 0, 1, 1, false, true, true);
  assert.equal(updateUnitVisualLodSnapshot(snapshot, 0, 0, 1, 1, false, true, false), true);
  assert.equal(updateUnitVisualLodSnapshot(snapshot, 0, 0, 1, 1, false, true, false), false);
  assert.equal(updateUnitVisualLodSnapshot(snapshot, 0, 0, 1, 1, false, true, true), true);
});
