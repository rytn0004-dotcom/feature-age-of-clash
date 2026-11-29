import assert from 'node:assert/strict';
import test from 'node:test';
import {
  activateParticlePoolEntry,
  deactivateParticlePoolEntry,
} from './activeParticlePool';

function makePool(size: number) {
  return Array.from({ length: size }, (_, instanceId) => ({
    instanceId,
    active: false,
    activeListIndex: -1,
  }));
}

test('active particle pool: activating a slot appends it exactly once', () => {
  const pool = makePool(3);
  const active: number[] = [];
  assert.equal(activateParticlePoolEntry(pool[1], active), true);
  assert.equal(activateParticlePoolEntry(pool[1], active), false);
  assert.deepEqual(active, [1]);
  assert.equal(pool[1].active, true);
  assert.equal(pool[1].activeListIndex, 0);
});

test('active particle pool: swap-removal updates the moved slot index in O(1)', () => {
  const pool = makePool(4);
  const active: number[] = [];
  activateParticlePoolEntry(pool[0], active);
  activateParticlePoolEntry(pool[1], active);
  activateParticlePoolEntry(pool[3], active);

  assert.equal(deactivateParticlePoolEntry(pool[1], pool, active), true);
  assert.deepEqual(active, [0, 3]);
  assert.equal(pool[1].active, false);
  assert.equal(pool[1].activeListIndex, -1);
  assert.equal(pool[3].activeListIndex, 1);
  assert.equal(deactivateParticlePoolEntry(pool[1], pool, active), false);
});

test('active particle pool: an overwritten active slot stays in the list without duplicates', () => {
  const pool = makePool(2);
  const active: number[] = [];
  activateParticlePoolEntry(pool[0], active);
  pool[0].active = true;
  assert.equal(activateParticlePoolEntry(pool[0], active), false);
  assert.deepEqual(active, [0]);
  assert.equal(deactivateParticlePoolEntry(pool[0], pool, active), true);
  assert.deepEqual(active, []);
});
