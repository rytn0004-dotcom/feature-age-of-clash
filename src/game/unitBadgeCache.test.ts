import test from 'node:test';
import assert from 'node:assert/strict';
import {
  consumeUnitBadgeRefreshCadence,
  hasUrgentUnitBadgeChange,
  isUnitBadgePresentationCacheCurrent,
  getCachedUnitBadge,
  getCachedUnitBadgeByName,
  getUnitRoleBadgeIcon,
  getUnitBadgeHealthBucket,
  UNIT_BADGE_HEALTH_BUCKET_COUNT,
  UNIT_BADGE_REFRESH_INTERVAL_MS,
  UNIT_BADGE_LARGE_ROSTER_THRESHOLD,
  UNIT_BADGE_LARGE_ROSTER_REFRESH_INTERVAL_MS,
  getUnitBadgeRefreshIntervalMs,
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
    'damage and ordinary action-text changes should wait for the selected badge cadence');
  assert.equal(hasUrgentUnitBadgeChange(true, true), true,
    'level changes must refresh immediately');
  assert.equal(hasUrgentUnitBadgeChange(false, true), false,
    'a badge that was not enabled must keep its ID-staggered initial cadence');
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


test('large unit rosters use a slightly slower badge-only refresh cadence', () => {
  assert.equal(UNIT_BADGE_REFRESH_INTERVAL_MS, 200);
  assert.equal(UNIT_BADGE_LARGE_ROSTER_THRESHOLD, 200);
  assert.equal(UNIT_BADGE_LARGE_ROSTER_REFRESH_INTERVAL_MS, 250);
  assert.equal(getUnitBadgeRefreshIntervalMs(199), 200);
  assert.equal(getUnitBadgeRefreshIntervalMs(200), 250);
  assert.equal(getUnitBadgeRefreshIntervalMs(400), 250);
  assert.equal(getUnitBadgeRefreshIntervalMs(Number.NaN), 200);
  assert.equal(getUnitBadgeRefreshIntervalMs(Number.POSITIVE_INFINITY), 200);
});

test('large-roster badge cadence keeps ID-phased updates distributed across 250ms', () => {
  const intervalMs = getUnitBadgeRefreshIntervalMs(400);
  const states = Array.from({ length: 40 }, (_, index) => ({
    id: 'large-badge-unit-' + index,
  }));
  const frameRefreshes = Array(6).fill(0) as number[];
  const timestamps = [0, 50, 100, 150, 200, 250];

  for (let frame = 0; frame < timestamps.length; frame++) {
    for (const state of states) {
      if (consumeUnitBadgeRefreshCadence(state, timestamps[frame], intervalMs)) {
        frameRefreshes[frame]++;
      }
    }
  }

  assert.equal(frameRefreshes.reduce((total, count) => total + count, 0), states.length);
  assert.ok(Math.max(...frameRefreshes) < states.length);
});

test('large-roster badge cadence repeats every 250ms without catch-up bursts', () => {
  const intervalMs = getUnitBadgeRefreshIntervalMs(400);
  const state: { id: string; badgeRefreshNextAtMs?: number } = {
    id: 'large-badge-cadence-repeat',
    badgeRefreshNextAtMs: 250,
  };

  assert.equal(consumeUnitBadgeRefreshCadence(state, 250, intervalMs), true);
  assert.equal(state.badgeRefreshNextAtMs, 500);
  assert.equal(consumeUnitBadgeRefreshCadence(state, 499.9, intervalMs), false);
  assert.equal(consumeUnitBadgeRefreshCadence(state, 500, intervalMs), true);
  assert.equal(state.badgeRefreshNextAtMs, 750);
  assert.equal(consumeUnitBadgeRefreshCadence(state, 1000, intervalMs), true);
  assert.equal(state.badgeRefreshNextAtMs, 1250);
});

test('invalid badge cadence intervals safely fall back to the normal cadence', () => {
  const state: { id: string; badgeRefreshNextAtMs?: number } = { id: 'large-badge-cadence-invalid', badgeRefreshNextAtMs: 0 };
  assert.equal(consumeUnitBadgeRefreshCadence(state, 0, Number.NaN), true);
  assert.equal(state.badgeRefreshNextAtMs, UNIT_BADGE_REFRESH_INTERVAL_MS);
});
