import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createUnitBadgeStaticLayerCache,
  createUnitBadgeStaticLayerKey,
  getCachedUnitBadgeStaticLayer,
  UNIT_BADGE_STATIC_LAYER_CACHE_LIMIT,
} from './unitBadgeStaticLayerCache';

test('unit badge static-layer cache shares existing layers and refreshes their LRU position', () => {
  const cache = createUnitBadgeStaticLayerCache<object>(2);
  const first = {};
  const second = {};
  const third = {};
  let firstCreates = 0;

  assert.equal(getCachedUnitBadgeStaticLayer(cache, 'first', () => {
    firstCreates++;
    return first;
  }), first);
  assert.equal(getCachedUnitBadgeStaticLayer(cache, 'second', () => second), second);
  assert.equal(getCachedUnitBadgeStaticLayer(cache, 'first', () => {
    firstCreates++;
    return {};
  }), first);
  assert.equal(getCachedUnitBadgeStaticLayer(cache, 'third', () => third), third);
  assert.equal(cache.entries.has('first'), true);
  assert.equal(cache.entries.has('second'), false);
  assert.equal(cache.entries.has('third'), true);
  assert.equal(firstCreates, 1);
  assert.equal(cache.entries.size, 2);
});

test('unit badge static-layer cache remains bounded for custom unit presentation keys', () => {
  const cache = createUnitBadgeStaticLayerCache<number>(3);
  for (let index = 0; index < 20; index++) {
    getCachedUnitBadgeStaticLayer(cache, `mod-unit-${index}`, () => index);
  }
  assert.equal(cache.entries.size, 3);
  assert.equal(cache.entries.has('mod-unit-17'), true);
  assert.equal(cache.entries.has('mod-unit-18'), true);
  assert.equal(cache.entries.has('mod-unit-19'), true);
  assert.equal(UNIT_BADGE_STATIC_LAYER_CACHE_LIMIT, 96);
});

test('zero-capacity badge cache disables retention without skipping layer creation', () => {
  const cache = createUnitBadgeStaticLayerCache<object>(0);
  let creates = 0;
  const create = () => {
    creates++;
    return {};
  };
  assert.notEqual(getCachedUnitBadgeStaticLayer(cache, 'uncached', create),
    getCachedUnitBadgeStaticLayer(cache, 'uncached', create));
  assert.equal(creates, 2);
  assert.equal(cache.entries.size, 0);
});

test('invalid badge cache capacity falls back to the shared safe limit', () => {
  const cache = createUnitBadgeStaticLayerCache<object>(Number.NaN);
  assert.equal(cache.maxEntries, UNIT_BADGE_STATIC_LAYER_CACHE_LIMIT);
});

test('unit badge static-layer keys preserve all flags and arbitrary text without collisions', () => {
  const base = createUnitBadgeStaticLayerKey(58, false, false, false, '⚔️', '騎士');
  assert.equal(base, createUnitBadgeStaticLayerKey(58, false, false, false, '⚔️', '騎士'));
  assert.notEqual(base, createUnitBadgeStaticLayerKey(80, false, false, false, '⚔️', '騎士'));
  assert.notEqual(base, createUnitBadgeStaticLayerKey(58, true, false, false, '⚔️', '騎士'));
  assert.notEqual(base, createUnitBadgeStaticLayerKey(58, false, true, false, '⚔️', '騎士'));
  assert.notEqual(base, createUnitBadgeStaticLayerKey(58, false, false, true, '⚔️', '騎士'));
  assert.notEqual(
    createUnitBadgeStaticLayerKey(58, false, false, false, 'a:b', 'c'),
    createUnitBadgeStaticLayerKey(58, false, false, false, 'a', 'b:c'),
  );
  assert.notEqual(
    createUnitBadgeStaticLayerKey(58, false, false, false, '⚔️', 'A|B'),
    createUnitBadgeStaticLayerKey(58, false, false, false, '⚔️', 'A'),
  );
});
