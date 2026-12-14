import assert from 'node:assert/strict';
import test from 'node:test';
import {
  createBuildingDamageVisualSnapshot,
  hasBuildingDefenseCapability,
  shouldUpdateBuildingDamageVisual,
} from './buildingRuntimeWork';

test('building defense work: skips buildings without intrinsic or garrison attack', () => {
  assert.equal(hasBuildingDefenseCapability({ attack: 0 }), false);
  assert.equal(hasBuildingDefenseCapability({ attack: undefined }), false);
  assert.equal(hasBuildingDefenseCapability({}), false);
  assert.equal(hasBuildingDefenseCapability(null), false);
});

test('building defense work: keeps towers, castles and garrison-only attackers eligible', () => {
  assert.equal(hasBuildingDefenseCapability({ attack: 12 }), true);
  assert.equal(hasBuildingDefenseCapability({ attack: 0, canGarrisonAttack: true }), true);
  assert.equal(hasBuildingDefenseCapability({ attack: 1, canGarrisonAttack: false }), true);
  assert.equal(hasBuildingDefenseCapability({ attack: -2, canGarrisonAttack: false }), false);
});

test('building damage visual cache: initializes once then skips unchanged intact buildings', () => {
  const snapshot = createBuildingDamageVisualSnapshot();
  assert.equal(shouldUpdateBuildingDamageVisual(snapshot, 0, false, 0, 0), true);
  assert.equal(shouldUpdateBuildingDamageVisual(snapshot, 0, false, 0, 0.05), false);
  assert.equal(shouldUpdateBuildingDamageVisual(snapshot, 0, false, 0, 30), false);
});

test('building damage visual cache: refreshes when damage, flash or sag state changes', () => {
  const snapshot = createBuildingDamageVisualSnapshot();
  shouldUpdateBuildingDamageVisual(snapshot, 0.2, false, 0.03, 1);
  assert.equal(shouldUpdateBuildingDamageVisual(snapshot, 0.25, false, 0.04, 1), true);
  assert.equal(shouldUpdateBuildingDamageVisual(snapshot, 0.25, true, 0.04, 1), true);
  assert.equal(shouldUpdateBuildingDamageVisual(snapshot, 0.25, false, 0.04, 1), true);
});

test('building damage visual cache: severe ember pulse remains animated at 20 Hz, not every substep', () => {
  const snapshot = createBuildingDamageVisualSnapshot();
  assert.equal(shouldUpdateBuildingDamageVisual(snapshot, 0.8, false, 0.1, 2), true);
  assert.equal(shouldUpdateBuildingDamageVisual(snapshot, 0.8, false, 0.1, 2.01), false);
  assert.equal(shouldUpdateBuildingDamageVisual(snapshot, 0.8, false, 0.1, 2.05), true);
  assert.equal(shouldUpdateBuildingDamageVisual(snapshot, 0.8, true, 0.1, 2.06), true);
  assert.equal(shouldUpdateBuildingDamageVisual(snapshot, 0.8, true, 0.1, 2.07), false);
});


import {
  createBuildingVisualInputSnapshot,
  updateBuildingVisualInputSnapshot,
} from './buildingRuntimeWork';

test('building visual state cache: unchanged complete building skips repeated state allocation', () => {
  const snapshot = createBuildingVisualInputSnapshot();
  assert.equal(updateBuildingVisualInputSnapshot(snapshot, true, 1, 1000, 1000), true);
  assert.equal(updateBuildingVisualInputSnapshot(snapshot, true, 1, 1000, 1000), false);
});

test('building visual state cache: HP, construction progress and completion invalidate cached state', () => {
  const snapshot = createBuildingVisualInputSnapshot();
  updateBuildingVisualInputSnapshot(snapshot, false, 0.4, 120, 300);
  assert.equal(updateBuildingVisualInputSnapshot(snapshot, false, 0.4, 119, 300), true);
  assert.equal(updateBuildingVisualInputSnapshot(snapshot, false, 0.45, 119, 300), true);
  assert.equal(updateBuildingVisualInputSnapshot(snapshot, true, 1, 119, 300), true);
  assert.equal(updateBuildingVisualInputSnapshot(snapshot, true, 1, 119, 300), false);
});


import {
  createConstructionActionLabelCache,
  updateConstructionActionLabel,
} from './buildingRuntimeWork';

test('construction action label cache preserves the same displayed text while inputs are unchanged', () => {
  const cache = createConstructionActionLabelCache();
  const first = updateConstructionActionLabel(cache, 'building_alpha', '城鎮中心 Town Center', 'build', 42);
  const cachedLabel = cache.label;
  assert.equal(first, '🔨 建造城鎮中心 (42%)');
  assert.equal(updateConstructionActionLabel(cache, 'building_alpha', '城鎮中心 Town Center', 'build', 42), first);
  assert.equal(cache.label, cachedLabel);
});

test('construction action label cache invalidates on progress, target and work-mode changes', () => {
  const cache = createConstructionActionLabelCache();
  assert.equal(updateConstructionActionLabel(cache, 'wall_a', '石牆 Wall', 'wall-repair', 8), '🧱 修復城牆 (8%)');
  assert.equal(updateConstructionActionLabel(cache, 'wall_a', '石牆 Wall', 'wall-repair', 9), '🧱 修復城牆 (9%)');
  assert.equal(updateConstructionActionLabel(cache, 'building_a', '箭塔 Archer Tower', 'repair', 9), '🔧 修復箭塔 (9%)');
  assert.equal(updateConstructionActionLabel(cache, 'building_b', '箭塔 Archer Tower', 'build', 9), '🔨 建造箭塔 (9%)');
});
