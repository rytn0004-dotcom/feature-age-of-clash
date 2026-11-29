import assert from 'node:assert/strict';
import test from 'node:test';
import {
  isCompletedBuildingConstructionVisualStable,
  shouldUpdateCompletedBuildingConstructionVisual,
} from './buildingConstructionVisualCache';

test('unfinished buildings keep their construction visuals live', () => {
  assert.equal(shouldUpdateCompletedBuildingConstructionVisual(false, true, 0), true);
  assert.equal(shouldUpdateCompletedBuildingConstructionVisual(false, false, 0), true);
});

test('completed building visuals receive one initial refresh, then remain cached', () => {
  assert.equal(shouldUpdateCompletedBuildingConstructionVisual(true, false, 0), true);
  assert.equal(isCompletedBuildingConstructionVisualStable(true, 0), true);
  assert.equal(shouldUpdateCompletedBuildingConstructionVisual(true, true, 0), false);
});

test('completed building visuals continue refreshing until the final hammer impulse settles', () => {
  assert.equal(shouldUpdateCompletedBuildingConstructionVisual(true, true, 0.2), true);
  assert.equal(shouldUpdateCompletedBuildingConstructionVisual(true, true, 0.005), false);
  assert.equal(isCompletedBuildingConstructionVisualStable(true, 0.004), true);
  assert.equal(isCompletedBuildingConstructionVisualStable(false, 0), false);
});
