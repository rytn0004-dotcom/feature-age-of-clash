import assert from 'node:assert/strict';
import test from 'node:test';
import { getResourceGatherTechMultiplier } from './civilizations';
import {
  createResourceGatherTechMultiplierCache,
  getCachedResourceGatherTechMultiplier,
  invalidateResourceGatherTechMultiplierCache,
} from './resourceGatherMultiplierCache';

test('resource gather multiplier cache matches authoritative per-resource technology effects', () => {
  const cache = createResourceGatherTechMultiplierCache();
  const researched = ['shared_double_bit_axe', 'shared_sawmill_gear', 'shared_prospecting_picks'];

  for (const resourceType of ['food', 'wood', 'gold', 'stone'] as const) {
    assert.equal(
      getCachedResourceGatherTechMultiplier(cache, 'blue', researched, resourceType),
      getResourceGatherTechMultiplier(researched, resourceType),
    );
  }

  assert.equal(getCachedResourceGatherTechMultiplier(cache, 'blue', researched, 'wood'), 1.563);
  assert.equal(getCachedResourceGatherTechMultiplier(cache, 'blue', researched, 'gold'), 1.25);
  assert.equal(getCachedResourceGatherTechMultiplier(cache, 'blue', researched, 'stone'), 1.25);
  assert.equal(getCachedResourceGatherTechMultiplier(cache, 'blue', researched, 'food'), 1);
});

test('resource gather multiplier cache is isolated by faction and resource type', () => {
  const cache = createResourceGatherTechMultiplierCache();
  const blueTechs = ['shared_double_bit_axe'];
  const redTechs = ['shared_crop_rotation'];

  assert.equal(getCachedResourceGatherTechMultiplier(cache, 'blue', blueTechs, 'wood'), 1.25);
  assert.equal(getCachedResourceGatherTechMultiplier(cache, 'blue', blueTechs, 'food'), 1);
  assert.equal(getCachedResourceGatherTechMultiplier(cache, 'red', redTechs, 'food'), 1.25);
  assert.equal(getCachedResourceGatherTechMultiplier(cache, 'red', redTechs, 'wood'), 1);
  assert.equal(cache.size, 2);
});

test('resource gather multiplier cache detects replaced and appended research rosters', () => {
  const cache = createResourceGatherTechMultiplierCache();
  const researched = ['shared_double_bit_axe'];

  assert.equal(getCachedResourceGatherTechMultiplier(cache, 'blue', researched, 'wood'), 1.25);
  researched.push('shared_sawmill_gear');
  assert.equal(getCachedResourceGatherTechMultiplier(cache, 'blue', researched, 'wood'), 1.563);

  const replacementRoster = ['shared_crop_rotation'];
  assert.equal(getCachedResourceGatherTechMultiplier(cache, 'blue', replacementRoster, 'food'), 1.25);
  assert.equal(getCachedResourceGatherTechMultiplier(cache, 'blue', replacementRoster, 'wood'), 1);
});

test('resource gather multiplier cache invalidates immediately when a technology completes', () => {
  const cache = createResourceGatherTechMultiplierCache();
  const researched = ['shared_double_bit_axe'];

  assert.equal(getCachedResourceGatherTechMultiplier(cache, 'blue', researched, 'wood'), 1.25);
  invalidateResourceGatherTechMultiplierCache(cache, 'blue');
  researched.push('shared_sawmill_gear');
  assert.equal(getCachedResourceGatherTechMultiplier(cache, 'blue', researched, 'wood'), 1.563);
  assert.equal(cache.size, 1);
});
