import test from 'node:test';
import assert from 'node:assert/strict';
import {
  consumeUnitBadgeRefreshCadence,
  getUnitBadgeRefreshBudget,
  isUnitBadgeRefreshIndexScheduled,
  advanceUnitBadgeRefreshCursor,
  hasUrgentUnitBadgeChange,
  isUnitBadgePresentationCacheCurrent,
  getCachedUnitBadge,
  getCachedUnitBadgeByName,
  getUnitRoleBadgeIcon,
  getUnitBadgeHealthBucket,
  UNIT_BADGE_HEALTH_BUCKET_COUNT,
} from './unitBadgeCache';

test('unit badge lookup is cached after the first successful recursive search', () => {
  const badge = { visible: true };
  const cache: { unitBadge?: typeof badge | null } = {};
  let lookups = 0;
  const lookup = () => {
    lookups++;
    return badge;
  };

  assert.equal(getCachedUnitBadge(cache, lookup), badge);
  assert.equal(getCachedUnitBadge(cache, lookup), badge);
  assert.equal(getCachedUnitBadge(cache, lookup), badge);
  assert.equal(lookups, 1);
});

test('a missing badge can still be discovered when it is attached later', () => {
  const badge = { visible: true };
  const cache: { unitBadge?: typeof badge | null } = {};
  let available = false;
  let lookups = 0;
  const lookup = () => {
    lookups++;
    return available ? badge : null;
  };

  assert.equal(getCachedUnitBadge(cache, lookup), null);
  available = true;
  assert.equal(getCachedUnitBadge(cache, lookup), badge);
  assert.equal(getCachedUnitBadge(cache, lookup), badge);
  assert.equal(lookups, 2);
});

test('unit role icons preserve special siege golem and default behavior', () => {
  assert.equal(getUnitRoleBadgeIcon('villager', false), '⛏️');
  assert.equal(getUnitRoleBadgeIcon('knight', false), '🐎');
  assert.equal(getUnitRoleBadgeIcon('golem', false), '🪵');
  assert.equal(getUnitRoleBadgeIcon('golem', true), '🪨');
  assert.equal(getUnitRoleBadgeIcon('unknown-model', false), '⚔️');
});

test('unit badge health buckets coalesce small combat HP changes without losing threshold boundaries', () => {
  assert.equal(UNIT_BADGE_HEALTH_BUCKET_COUNT, 20);
  assert.equal(getUnitBadgeHealthBucket(1), 20);
  assert.equal(getUnitBadgeHealthBucket(0.951), 20);
  assert.equal(getUnitBadgeHealthBucket(0.95), 19);
  assert.equal(getUnitBadgeHealthBucket(0.901), 19);
  assert.equal(getUnitBadgeHealthBucket(0.9), 18);
  assert.equal(getUnitBadgeHealthBucket(0), 0);
});

test('unit badge health buckets clamp invalid ratios and invalid bucket counts safely', () => {
  assert.equal(getUnitBadgeHealthBucket(-1), 0);
  assert.equal(getUnitBadgeHealthBucket(2), 20);
  assert.equal(getUnitBadgeHealthBucket(Number.NaN), 0);
  assert.equal(getUnitBadgeHealthBucket(0.5, 10), 5);
  assert.equal(getUnitBadgeHealthBucket(0.5, 0), 1);
  assert.equal(getUnitBadgeHealthBucket(0.5, Number.NaN), 10);
});


test('named unit badge lookup caches the recursive child without a callback wrapper', () => {
  const badge = { visible: true };
  const root = {
    lookups: 0,
    getObjectByName(name: string) {
      this.lookups++;
      return name === 'unitBadge' ? badge : undefined;
    },
  };
  const cache: { unitBadge?: typeof badge | null } = {};

  assert.equal(getCachedUnitBadgeByName(cache, root), badge);
  assert.equal(getCachedUnitBadgeByName(cache, root), badge);
  assert.equal(root.lookups, 1);
});

test('named unit badge lookup retries when a child is attached after initialization', () => {
  const badge = { visible: true };
  let available = false;
  let lookups = 0;
  const root = {
    getObjectByName(name: string) {
      lookups++;
      return available && name === 'unitBadge' ? badge : undefined;
    },
  };
  const cache: { unitBadge?: typeof badge | null } = {};

  assert.equal(getCachedUnitBadgeByName(cache, root), null);
  available = true;
  assert.equal(getCachedUnitBadgeByName(cache, root), badge);
  assert.equal(getCachedUnitBadgeByName(cache, root), badge);
  assert.equal(lookups, 2);
});


test('unit badge static presentation remains cached until unit or observer context changes', () => {
  const unitDefinition = {};
  const cache = {
    unitDefinition,
    factionId: 'blue',
    observerFactionId: 'player',
    observerTeam: 1,
    humanPlayerId: 'player',
    humanTeam: 1,
    spectatorMode: false,
    shortName: 'Knight',
    icon: '🐎',
    prefix: '',
    hostile: false,
  };

  assert.equal(isUnitBadgePresentationCacheCurrent(
    cache, unitDefinition, 'blue', 'player', 1, 'player', 1, false,
  ), true);
  assert.equal(isUnitBadgePresentationCacheCurrent(
    cache, unitDefinition, 'blue', 'enemy', 2, 'player', 1, false,
  ), false, 'changing the observed faction/team must invalidate hostile prefix state');
  assert.equal(isUnitBadgePresentationCacheCurrent(
    cache, {}, 'blue', 'player', 1, 'player', 1, false,
  ), false, 'a transformed unit definition must invalidate the cached short name/icon');
  assert.equal(isUnitBadgePresentationCacheCurrent(
    cache, unitDefinition, 'blue', 'player', 1, 'player', 1, true,
  ), false, 'switching spectator mode must invalidate the cached faction prefix');
});

test('badge damage and action labels are coalesced while level changes remain urgent', () => {
  assert.equal(hasUrgentUnitBadgeChange(true, false), false,
    'damage and ordinary action-text changes should wait for the normal 5 Hz cadence');
  assert.equal(hasUrgentUnitBadgeChange(true, true), true,
    'level changes must refresh immediately');
  assert.equal(hasUrgentUnitBadgeChange(false, true), false,
    'a badge that was not enabled must keep its ID-staggered initial cadence');
});

test('unit badge refresh budget spreads overdue redraws across fair circular batches', () => {
  assert.equal(getUnitBadgeRefreshBudget(0), 0);
  assert.equal(getUnitBadgeRefreshBudget(1, 16), 1);
  assert.equal(getUnitBadgeRefreshBudget(100, 16), 8);
  assert.equal(getUnitBadgeRefreshBudget(400, 16), 32);
  assert.equal(getUnitBadgeRefreshBudget(100, 100), 50);
  assert.equal(getUnitBadgeRefreshBudget(400, 100), 200);
  assert.equal(getUnitBadgeRefreshBudget(400, 1000), 200,
    'a severe hitch must cap routine badge work at half the roster');
  assert.equal(getUnitBadgeRefreshBudget(100, 0), 1);
  assert.equal(getUnitBadgeRefreshBudget(400, Number.NaN), 200);
  assert.equal(getUnitBadgeRefreshBudget(Number.NaN), 0);

  const count = 5;
  const budget = getUnitBadgeRefreshBudget(count);
  const firstStart = 4;
  const firstBatch = Array.from({ length: count }, (_, index) => index)
    .filter((index) => isUnitBadgeRefreshIndexScheduled(index, firstStart, count, budget));
  assert.deepEqual(firstBatch, [0, 1, 4], 'the first batch wraps across the end of the roster');

  const secondStart = advanceUnitBadgeRefreshCursor(firstStart, budget, count);
  assert.equal(secondStart, 2);
  const secondBatch = Array.from({ length: count }, (_, index) => index)
    .filter((index) => isUnitBadgeRefreshIndexScheduled(index, secondStart, count, budget));
  assert.deepEqual(secondBatch, [2, 3, 4]);
  assert.deepEqual(
    [...new Set([...firstBatch, ...secondBatch])].sort((a, b) => a - b),
    [0, 1, 2, 3, 4],
    'two consecutive refresh windows must cover the complete roster',
  );
});

test('unit badge refresh window safely rejects invalid indices and handles full-roster budgets', () => {
  assert.equal(isUnitBadgeRefreshIndexScheduled(0, 0, 0, 1), false);
  assert.equal(isUnitBadgeRefreshIndexScheduled(0, 0, 10, 0), false);
  assert.equal(isUnitBadgeRefreshIndexScheduled(-1, 0, 10, 5), false);
  assert.equal(isUnitBadgeRefreshIndexScheduled(10, 0, 10, 5), false);
  assert.equal(isUnitBadgeRefreshIndexScheduled(0, Number.NaN, 10, 5), false);
  assert.equal(isUnitBadgeRefreshIndexScheduled(9, 0, 10, 10), true);
  assert.equal(advanceUnitBadgeRefreshCursor(7, 10, 10), 7);
  assert.equal(advanceUnitBadgeRefreshCursor(7, 3, 10), 0);
  assert.equal(advanceUnitBadgeRefreshCursor(7, 3, 0), 0);
});

test('unit badge refresh cadence distributes the initial real-time refresh across deterministic ID phases', () => {
  const states = Array.from({ length: 40 }, (_, index) => ({
    id: 'badge-unit-' + index,
  }));
  const frameRefreshes = Array(5).fill(0) as number[];
  const timestamps = [0, 50, 100, 150, 200];
  for (let frame = 0; frame < timestamps.length; frame++) {
    for (const state of states) {
      if (consumeUnitBadgeRefreshCadence(state, timestamps[frame])) frameRefreshes[frame]++;
    }
  }

  assert.equal(frameRefreshes.reduce((total, count) => total + count, 0), states.length);
  assert.ok(
    Math.max(...frameRefreshes) < states.length,
    'initial badge refreshes should be spread across real-time phases',
  );
});

test('unit badge refresh cadence repeats every 200ms of wall time without catch-up bursts', () => {
  const state: { id: string; badgeRefreshNextAtMs?: number } = {
    id: 'badge-cadence-repeat',
    badgeRefreshNextAtMs: 200,
  };
  assert.equal(consumeUnitBadgeRefreshCadence(state, 200), true);
  assert.equal(state.badgeRefreshNextAtMs, 400);

  assert.equal(consumeUnitBadgeRefreshCadence(state, 300), false);
  assert.equal(consumeUnitBadgeRefreshCadence(state, 399.9), false);
  assert.equal(consumeUnitBadgeRefreshCadence(state, 400), true);
  assert.equal(state.badgeRefreshNextAtMs, 600);
  assert.equal(consumeUnitBadgeRefreshCadence(state, 900), true);
  assert.equal(state.badgeRefreshNextAtMs, 1100);
});

test('unit badge refresh cadence ignores invalid time and safely waits for a valid clock', () => {
  const state = { id: 'badge-cadence-invalid', badgeRefreshNextAtMs: 200 };
  assert.equal(consumeUnitBadgeRefreshCadence(state, Number.NaN), false);
  assert.equal(state.badgeRefreshNextAtMs, 200);
  assert.equal(consumeUnitBadgeRefreshCadence(state, -1), false);
  assert.equal(consumeUnitBadgeRefreshCadence(state, 200), true);
  assert.equal(state.badgeRefreshNextAtMs, 400);
});


test('distance-LOD-hidden resolved badges skip per-frame presentation work but visibility transitions bypass the skip', async () => {
  const { shouldSkipUnitBadgePresentationRefresh } = await import('./unitBadgeCache');
  assert.equal(shouldSkipUnitBadgePresentationRefresh(false, undefined, false), false,
    'unresolved badges must still run the initial lookup cadence');
  assert.equal(shouldSkipUnitBadgePresentationRefresh(true, true, false), false,
    'visible badges keep the normal 5 Hz update path');
  assert.equal(shouldSkipUnitBadgePresentationRefresh(true, false, false), true,
    'hidden resolved badges can skip the entire presentation branch');
  assert.equal(shouldSkipUnitBadgePresentationRefresh(true, false, true), false,
    'a user visibility transition must refresh immediately');
});
