import assert from 'node:assert/strict';
import test from 'node:test';
import {
  RETURN_DROPOFF_TARGET_REFRESH_SECONDS,
  createResourceDeliveryTargetCache,
  rememberResourceDeliveryTarget,
  resetResourceDeliveryTargetCache,
  shouldRefreshResourceDeliveryTarget,
} from './resourceDeliveryCache';

 test('delivery target cache performs an initial lookup and then reuses a valid target between refreshes', () => {
  const cache = createResourceDeliveryTargetCache();
  assert.equal(shouldRefreshResourceDeliveryTarget(cache, 1 / 60, 'food', false, false), true);
  rememberResourceDeliveryTarget(cache, 'town_center', 'food', false);

  assert.equal(shouldRefreshResourceDeliveryTarget(cache, 1 / 60, 'food', false, true), false);
  assert.ok(Math.abs(cache.refreshRemainingSeconds - (RETURN_DROPOFF_TARGET_REFRESH_SECONDS - 1 / 60)) < 1e-9);
  assert.equal(shouldRefreshResourceDeliveryTarget(cache, 0.49, 'food', false, true), true);
});

test('delivery target cache immediately refreshes when its building is no longer valid', () => {
  const cache = createResourceDeliveryTargetCache();
  rememberResourceDeliveryTarget(cache, 'lumber_camp', 'wood', false);

  assert.equal(shouldRefreshResourceDeliveryTarget(cache, 0.001, 'wood', false, false), true);
});

test('delivery target cache refreshes immediately when resource or transport mode changes', () => {
  const cache = createResourceDeliveryTargetCache();
  rememberResourceDeliveryTarget(cache, 'town_center', 'food', false);

  assert.equal(shouldRefreshResourceDeliveryTarget(cache, 0.001, 'wood', false, true), true);
  assert.equal(shouldRefreshResourceDeliveryTarget(cache, 0.001, 'food', true, true), true);
});

test('delivery target cache supports a cached miss and resets cleanly after deposit', () => {
  const cache = createResourceDeliveryTargetCache();
  rememberResourceDeliveryTarget(cache, null, 'food', false);
  assert.equal(shouldRefreshResourceDeliveryTarget(cache, 0.1, 'food', false, false), false);
  assert.equal(shouldRefreshResourceDeliveryTarget(cache, 0.5, 'food', false, false), true);

  rememberResourceDeliveryTarget(cache, 'town_center', 'food', false);
  resetResourceDeliveryTargetCache(cache);
  assert.equal(cache.buildingId, undefined);
  assert.equal(cache.resourceType, undefined);
  assert.equal(cache.isNaval, undefined);
  assert.equal(shouldRefreshResourceDeliveryTarget(cache, 0, 'food', false, false), true);
});

 test('invalid elapsed time cannot poison or permanently extend the refresh timer', () => {
  const cache = createResourceDeliveryTargetCache();
  rememberResourceDeliveryTarget(cache, 'town_center', 'food', false);
  assert.equal(shouldRefreshResourceDeliveryTarget(cache, Number.NaN, 'food', false, true), false);
  assert.equal(cache.refreshRemainingSeconds, RETURN_DROPOFF_TARGET_REFRESH_SECONDS);
  assert.equal(shouldRefreshResourceDeliveryTarget(cache, -1, 'food', false, true), false);
  assert.equal(shouldRefreshResourceDeliveryTarget(cache, 1, 'food', false, true), true);
});
