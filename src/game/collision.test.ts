import test from 'node:test';
import assert from 'node:assert/strict';
import type {
  BuildingEntity,
  ResourceNode,
  TerrainBlockedDisc,
  TerrainBlockedRect,
  TerrainPassableBridge,
  UnitEntity,
  UnitCategory,
} from '../types/game';
import {
  resolveUnitBuildingCollisions,
  resolveUnitResourceCollisions,
  resolveUnitUnitCollisions,
  getUnitColliderRadius,
  getResourceColliderRadius,
  sortCollisionEntriesByIndex,
  findFirstCollisionEntryAfterIndex,
  appendCollisionEntriesAfterIndex,
  getUnitCollisionFirstDisplacementShare,
  extendMaximumBuildingCollisionRadius,
  createCollisionResolutionScratch,
  filterTerrainObstaclesToBounds,
  createTerrainObstaclePointSpatialIndex,
  getTerrainObstaclePointQueryCandidates,
  isPointInTerrainObstacle,
  doesCircleOverlapWallFootprint,
  doWallFootprintsOverlap,
} from './collision';

function makeUnit(
  id: string,
  x: number,
  z: number,
  options: {
    category?: UnitCategory;
    hp?: number;
    garrisonedInBuildingId?: string;
    state?: string;
    targetResourceNodeId?: string;
    targetBuildingId?: string;
    velocity?: { x: number; z: number };
  } = {},
): UnitEntity {
  return {
    id,
    x,
    z,
    hp: options.hp ?? 100,
    maxHp: 100,
    garrisonedInBuildingId: options.garrisonedInBuildingId,
    state: options.state ?? 'idle',
    targetResourceNodeId: options.targetResourceNodeId,
    targetBuildingId: options.targetBuildingId,
    velocity: options.velocity ?? { x: 0, z: 0 },
    unitDef: {
      category: options.category ?? 'melee',
      visual: { scale: 1 },
    },
  } as unknown as UnitEntity;
}

function makeBuilding(
  id: string,
  x: number,
  z: number,
  buildingType: string = 'tower',
  size = 2.2,
  extra: { gateOpen?: boolean; wallBreached?: boolean } = {},
): BuildingEntity {
  return {
    id,
    x,
    z,
    hp: 500,
    buildingType,
    buildingDef: { size, isWall: buildingType === 'wall' },
    gateOpen: extra.gateOpen ?? false,
    wallBreached: extra.wallBreached ?? false,
  } as unknown as BuildingEntity;
}

function makeResource(
  id: string,
  x: number,
  z: number,
  resourceType: string = 'wood',
  subtype?: ResourceNode['subtype'],
): ResourceNode {
  return {
    id,
    x,
    z,
    amount: 100,
    resourceType,
    subtype,
  } as ResourceNode;
}

test('collision candidate collection appends only roster entries after the current unit', () => {
  const source = [9, 1, 7, 0, 11, 3, 8, 2, 10, 4, 6, 5].map((index) => ({
    item: { id: index },
    index,
    radius: 0.4,
    key: index,
    bucketIndex: 0,
  }));
  const output = [source[0]];
  const originalFirst = output[0];

  appendCollisionEntriesAfterIndex(source, output, 5);
  assert.deepEqual(output.map((entry) => entry.index), [9, 9, 7, 11, 8, 10, 6]);
  assert.strictEqual(output[0], originalFirst, 'the reusable output keeps its existing prefix');
  assert.ok(output.slice(1).every((entry) => source.includes(entry)), 'source collision records are reused');

  const previousLength = output.length;
  appendCollisionEntriesAfterIndex(source, output, 11);
  assert.equal(output.length, previousLength, 'no later roster candidates are appended past the final unit');
});

test('collision candidate binary search skips every roster index at or before the current unit', () => {
  const entries = [0, 2, 4, 7, 11, 18, 25].map((index) => ({ index }));
  assert.equal(findFirstCollisionEntryAfterIndex(entries, -1), 0);
  assert.equal(findFirstCollisionEntryAfterIndex(entries, 0), 1);
  assert.equal(findFirstCollisionEntryAfterIndex(entries, 3), 2);
  assert.equal(findFirstCollisionEntryAfterIndex(entries, 11), 5);
  assert.equal(findFirstCollisionEntryAfterIndex(entries, 24), 6);
  assert.equal(findFirstCollisionEntryAfterIndex(entries, 25), entries.length);
  assert.equal(findFirstCollisionEntryAfterIndex([], 0), 0);
});

test('collision candidate sorting preserves stable roster order for small and large batches', () => {
  const smallOrder = [9, 1, 7, 0, 11, 3, 8, 2, 10, 4, 6, 5];
  const smallEntries = smallOrder.map((index) => ({
    item: { id: index },
    index,
    radius: 0.4,
    key: index,
    bucketIndex: 0,
  }));
  sortCollisionEntriesByIndex(smallEntries);
  assert.deepEqual(smallEntries.map((entry) => entry.index), Array.from({ length: 12 }, (_, index) => index));

  const largeEntries = Array.from({ length: 80 }, (_, index) => ({
    item: { id: 79 - index },
    index: 79 - index,
    radius: 0.4,
    key: index,
    bucketIndex: 0,
  }));
  sortCollisionEntriesByIndex(largeEntries);
  assert.deepEqual(largeEntries.map((entry) => entry.index), Array.from({ length: 80 }, (_, index) => index));

  const almostOrdered = [0, 1, 2, 6, 3, 4, 5, 7].map((index) => ({
    item: { id: index },
    index,
    radius: 0.4,
    key: index,
    bucketIndex: 0,
  }));
  sortCollisionEntriesByIndex(almostOrdered);
  assert.deepEqual(almostOrdered.map((entry) => entry.index), [0, 1, 2, 3, 4, 5, 6, 7]);
});

test('collision index: bucket slots remain valid after repeated cross-cell swap-removal', () => {
  const scratch = createCollisionResolutionScratch();
  const units = Array.from({ length: 32 }, (_, index) =>
    makeUnit('crowd-' + index, 7.92 + (index % 4) * 0.015, ((index % 5) - 2) * 0.01),
  );

  const assertBucketSlots = () => {
    const index = scratch.unitIndex;
    for (const [key, bucket] of index.buckets) {
      for (let slot = 0; slot < bucket.length; slot++) {
        const entry = bucket[slot];
        assert.equal(entry.key, key);
        assert.equal(entry.bucketIndex, slot);
        assert.equal(index.entries[entry.index], entry);
      }
    }
    for (const entry of index.entries) {
      if (!entry) continue;
      const bucket = index.buckets.get(entry.key);
      assert.ok(bucket);
      assert.equal(bucket[entry.bucketIndex], entry);
    }
  };

  resolveUnitUnitCollisions(units, 8, scratch);
  assertBucketSlots();

  // A rebuild must refresh the slot metadata for the newly compacted roster.
  resolveUnitUnitCollisions(units, 2, scratch);
  assertBucketSlots();
});

test('collision broad phase: overlapping units are pushed apart and distant units stay untouched', () => {
  const first = makeUnit('first', 0, 0);
  const second = makeUnit('second', 0.2, 0);
  const distant = makeUnit('distant', 40, 40);
  const distantStart = { x: distant.x, z: distant.z };

  resolveUnitUnitCollisions([first, second, distant]);

  assert.ok(first.x < 0);
  assert.ok(second.x > 0);
  assert.ok(first.x !== 0 || first.z !== 0);
  assert.deepEqual({ x: distant.x, z: distant.z }, distantStart);
});

test('collision broad phase: exact unit tangency is not treated as overlap', () => {
  const radius = getUnitColliderRadius('melee');
  const first = makeUnit('tangent-a', 0, 0);
  const second = makeUnit('tangent-b', radius * 2, 0);
  const before = [[first.x, first.z], [second.x, second.z]];
  resolveUnitUnitCollisions([first, second]);
  assert.deepEqual([[first.x, first.z], [second.x, second.z]], before);
});

test('unit collision broad phase refreshes when correction crosses a query edge within the same home cell', () => {
  const first = makeUnit('edge-first', 7.1, 0);
  const second = makeUnit('edge-second', 6.8, 0);
  const enteringCandidate = makeUnit('edge-entering', 8.02, 0);

  resolveUnitUnitCollisions([first, second, enteringCandidate]);

  assert.ok(
    enteringCandidate.x > 8.02,
    'a candidate in the newly covered adjacent cell must be resolved after the first pair shifts the query bounds',
  );
});

test('collision broad phase: centered overlaps stay deterministic and skip dead or garrisoned units', () => {
  const firstA = makeUnit('a', 0, 0);
  const secondA = makeUnit('b', 0, 0);
  const garrisoned = makeUnit('garrisoned', 0, 0, { garrisonedInBuildingId: 'town-center' });
  const dead = makeUnit('dead', 0, 0, { hp: 0 });
  const firstB = makeUnit('a', 0, 0);
  const secondB = makeUnit('b', 0, 0);

  resolveUnitUnitCollisions([firstA, secondA, garrisoned, dead]);
  resolveUnitUnitCollisions([firstB, secondB]);

  assert.deepEqual(
    { first: [firstA.x, firstA.z], second: [secondA.x, secondA.z] },
    { first: [firstB.x, firstB.z], second: [secondB.x, secondB.z] },
  );
  assert.deepEqual([garrisoned.x, garrisoned.z], [0, 0]);
  assert.deepEqual([dead.x, dead.z], [0, 0]);
});

test('building collision broad phase refreshes after displacement exposes an adjacent cell', () => {
  const unit = makeUnit('building-edge-unit', 13.8, 0);
  const firstBuilding = makeBuilding('building-edge-first', 13.8, 0, 'tower');
  const newlyCoveredBuilding = makeBuilding('building-edge-second', 17.5, 0, 'tower');

  resolveUnitBuildingCollisions([unit], [firstBuilding, newlyCoveredBuilding]);

  const requiredDistance = 1.65 + getUnitColliderRadius('melee') + 0.02;
  assert.ok(
    Math.hypot(unit.x - newlyCoveredBuilding.x, unit.z - newlyCoveredBuilding.z) >= requiredDistance - 1e-6,
    'the newly covered building cell must be checked after the first building displaces the unit',
  );
});

test('resource collision broad phase refreshes after displacement exposes an adjacent cell', () => {
  const unit = makeUnit('resource-edge-unit', 13.7, 0);
  const firstResource = makeResource('resource-edge-first', 13.7, 0, 'gold');
  const newlyCoveredResource = makeResource('resource-edge-second', 17.8, 0, 'gold');

  resolveUnitResourceCollisions([unit], [firstResource, newlyCoveredResource]);

  const requiredDistance = getResourceColliderRadius('gold') + getUnitColliderRadius('melee') + 0.02;
  assert.ok(
    Math.hypot(unit.x - newlyCoveredResource.x, unit.z - newlyCoveredResource.z) >= requiredDistance - 1e-6,
    'the newly covered resource cell must be checked after the first resource displaces the unit',
  );
});

test('collision broad phase: units are pushed outside solid buildings but gates and breached walls remain passable', () => {
  const trapped = makeUnit('trapped', 0, 0);
  const townCenter = makeBuilding('tc', 0, 0, 'town_center', 5);
  resolveUnitBuildingCollisions([trapped], [townCenter]);
  const requiredDistance = 4.18 + getUnitColliderRadius('melee') + 0.02;
  assert.ok(Math.hypot(trapped.x, trapped.z) >= requiredDistance - 1e-6);

  const gatePasser = makeUnit('gate-passer', 0, 0);
  const breachedPasser = makeUnit('breach-passer', 20, 0);
  resolveUnitBuildingCollisions(
    [gatePasser, breachedPasser],
    [
      makeBuilding('open-gate', 0, 0, 'gate', 2, { gateOpen: true }),
      makeBuilding('breached-wall', 20, 0, 'wall', 1.48, { wallBreached: true }),
    ],
  );
  assert.deepEqual([gatePasser.x, gatePasser.z], [0, 0]);
  assert.deepEqual([breachedPasser.x, breachedPasser.z], [20, 0]);
});

test('collision broad phase: destroyed buildings and depleted nodes are omitted from collision queries', () => {
  const scratch = createCollisionResolutionScratch();
  const unit = makeUnit('observer', 0, 0);
  const destroyedBuilding = { ...makeBuilding('destroyed-tower', 0, 0), hp: 0 };
  resolveUnitBuildingCollisions([unit], [destroyedBuilding], scratch);
  assert.deepEqual([unit.x, unit.z], [0, 0]);
  assert.equal(scratch.buildingIndex.entryCount, 0);

  const depletedNode = { ...makeResource('depleted-gold', 0, 0, 'gold'), amount: 0 };
  resolveUnitResourceCollisions([unit], [depletedNode], scratch);
  assert.deepEqual([unit.x, unit.z], [0, 0]);
  assert.equal(scratch.resourceIndex.entryCount, 0);
});

test('collision broad phase: exact building tangency is not treated as overlap', () => {
  const townCenter = makeBuilding('tangent-town-center', 0, 0, 'town_center', 5);
  const tangentDistance = 4.18 + getUnitColliderRadius('melee');
  const unit = makeUnit('tangent-building-unit', tangentDistance, 0);
  const before = [unit.x, unit.z];
  resolveUnitBuildingCollisions([unit], [townCenter]);
  assert.deepEqual([unit.x, unit.z], before);
});

test('collision broad phase: gathering workers keep their resource interaction radius', () => {
  const worker = makeUnit('worker', 0.4, 0, {
    category: 'worker',
    state: 'gathering',
    targetResourceNodeId: 'wood-node',
  });
  resolveUnitResourceCollisions([worker], [makeResource('wood-node', 0, 0)]);
  const expected = 0.72 + getUnitColliderRadius('worker') * 0.45 + 0.02;
  assert.ok(Math.abs(Math.hypot(worker.x, worker.z) - expected) < 1e-6);
});

test('collision broad phase: non-harvesters are kept clear of resource nodes and farm crops stay walkable', () => {
  const soldier = makeUnit('soldier', 0.4, 0, { category: 'melee' });
  const farmWorker = makeUnit('farm-worker', 20, 0, { category: 'worker' });
  resolveUnitResourceCollisions(
    [soldier, farmWorker],
    [
      makeResource('wood-node', 0, 0),
      makeResource('farm-crop', 0, 0, 'food', 'farm'),
    ],
  );
  const expected = 0.72 + getUnitColliderRadius('melee') + 0.02;
  assert.ok(Math.abs(Math.hypot(soldier.x, soldier.z) - expected) < 1e-6);
  assert.deepEqual([farmWorker.x, farmWorker.z], [20, 0]);
});


test('wall preview broad-phase detects terrain, building and resource blockers', async () => {
  const { isWallChainPreviewObstructed } = await import('./collision');
  const placements = [{ x: 0, z: 0 }, { x: 2.7, z: 0 }];

  assert.equal(isWallChainPreviewObstructed(placements, 1.48, [], []), false);
  assert.equal(
    isWallChainPreviewObstructed(
      [{ x: 0, z: 0 }, { x: 2.7, z: 0 }],
      1.48,
      [],
      [],
      [],
      [{ x: 1.35, z: 0, radius: 0.2, kind: 'cliff' } as any],
      [],
      [{ x: 0, z: 0 }, { x: 2.7, z: 0 }],
    ),
    true,
    'terrain blockers between projected wall centres should turn the preview red',
  );
  assert.equal(
    isWallChainPreviewObstructed(
      placements,
      1.48,
      [],
      [],
      [],
      [{ x: 2.7, z: 0, radius: 0.2, kind: 'cliff' } as any],
    ),
    true,
  );
  assert.equal(
    isWallChainPreviewObstructed(
      placements,
      1.48,
      [makeBuilding('blocking-house', 2.7, 0, 'house', 1.65)],
      [],
    ),
    true,
  );
  assert.equal(
    isWallChainPreviewObstructed(
      placements,
      1.48,
      [],
      [{
        id: 'blocking-mine',
        x: 2.7,
        z: 0,
        amount: 100,
        resourceType: 'gold',
      } as unknown as ResourceNode],
    ),
    true,
  );
});

test('wall footprint uses model-sized oriented rectangles for nearby structure checks', () => {
  const horizontal = { x: 0, z: 0, rotationY: 0 };
  assert.equal(doesCircleOverlapWallFootprint(horizontal, 0, 1.0, 0.3), false);
  assert.equal(doesCircleOverlapWallFootprint(horizontal, 2.3, 0, 0.9), true);

  const vertical = { x: 0, z: 0, rotationY: -Math.PI / 2 };
  assert.equal(doesCircleOverlapWallFootprint(vertical, 1.2, 0, 0.7), true);
  assert.equal(doesCircleOverlapWallFootprint(vertical, 1.45, 0, 0.7), false);
});

test('wall footprint SAT catches crossing walls and leaves separated parallel walls clear', () => {
  assert.equal(doWallFootprintsOverlap(
    { x: 0, z: 0, rotationY: 0 },
    { x: 0, z: 0, rotationY: Math.PI / 2 },
  ), true);
  assert.equal(doWallFootprintsOverlap(
    { x: 0, z: 0, rotationY: 0 },
    { x: 0, z: 1.5, rotationY: 0 },
  ), false);
});

test('terrain candidate filtering reuses arrays and removes stale values', () => {
  const reusable = { rects: [] as any[], discs: [] as any[], bridges: [] as any[] };
  const rect = { x1: -2, z1: 0, x2: 2, z2: 0, kind: 'water' as const };
  const first = filterTerrainObstaclesToBounds(
    { minX: -1, maxX: 1, minZ: -1, maxZ: 1 }, [rect], [], [], 0, reusable,
  );
  assert.equal(first, reusable);
  assert.deepEqual(first.rects, [rect]);
  const second = filterTerrainObstaclesToBounds(
    { minX: 40, maxX: 42, minZ: 40, maxZ: 42 }, [rect], [], [], 0, reusable,
  );
  assert.equal(second, reusable);
  assert.deepEqual(second.rects, []);
});

test('wall preview allows explicitly snapped endpoint walls at tight turns only', async () => {
  const { isWallChainPreviewObstructed } = await import('./collision');
  const corner = [{ x: 1.35, z: 1.35, rotationY: -Math.PI / 2 }];
  const snappedAnchor = makeBuilding('snapped-anchor', 0, 0, 'wall', 1.6);
  const unrelatedWall = makeBuilding('unrelated-wall', 0, 0, 'wall', 1.6);

  assert.equal(
    isWallChainPreviewObstructed(corner, 1.6, [snappedAnchor], [], [], [], [], [], []),
    true,
    'an unconnected wall remains a blocker',
  );
  assert.equal(
    isWallChainPreviewObstructed(corner, 1.6, [snappedAnchor], [], [], [], [], [], ['snapped-anchor']),
    false,
    'the wall explicitly snapped as the route endpoint can be joined',
  );
  assert.equal(
    isWallChainPreviewObstructed(corner, 1.6, [snappedAnchor, unrelatedWall], [], [], [], [], [], ['snapped-anchor']),
    true,
    'ignoring the endpoint must not disable collision with unrelated structures',
  );
});

test('wall preview broad-phase ignores destroyed buildings and depleted resource nodes', async () => {
  const { isWallChainPreviewObstructed } = await import('./collision');
  const placement = [{ x: 0, z: 0 }];
  const destroyed = { ...makeBuilding('destroyed', 0, 0), hp: 0 };
  const depleted = {
    id: 'depleted',
    x: 0,
    z: 0,
    amount: 0,
    resourceType: 'gold',
  } as unknown as ResourceNode;

  assert.equal(isWallChainPreviewObstructed(placement, 1.48, [destroyed], [depleted]), false);
});


test('unit collision index caches stationary-builder state once per synchronous pair pass', () => {
  const scratch = createCollisionResolutionScratch();
  const reads = {
    builderState: 0,
    builderTarget: 0,
    builderVelocity: 0,
    movingState: 0,
  };
  const builder = makeUnit('cached-builder', 0, 0, {
    state: 'building',
    targetBuildingId: 'wall-1',
    velocity: { x: 0, z: 0 },
  });
  Object.defineProperties(builder, {
    state: {
      configurable: true,
      get() { reads.builderState++; return 'building'; },
    },
    targetBuildingId: {
      configurable: true,
      get() { reads.builderTarget++; return 'wall-1'; },
    },
    velocity: {
      configurable: true,
      get() { reads.builderVelocity++; return { x: 0, z: 0 }; },
    },
  });
  const moving = makeUnit('cached-moving', 0.4, 0, { state: 'moving' });
  Object.defineProperty(moving, 'state', {
    configurable: true,
    get() { reads.movingState++; return 'moving'; },
  });

  resolveUnitUnitCollisions([builder, moving], 0.52, scratch);
  assert.deepEqual(reads, {
    builderState: 1,
    builderTarget: 1,
    builderVelocity: 1,
    movingState: 1,
  });

  reads.builderState = 0;
  reads.builderTarget = 0;
  reads.builderVelocity = 0;
  reads.movingState = 0;
  resolveUnitUnitCollisions([builder, moving], 0.52, scratch);
  assert.deepEqual(reads, {
    builderState: 1,
    builderTarget: 1,
    builderVelocity: 1,
    movingState: 1,
  }, 'a stable roster rebuild must refresh each cached collision flag exactly once');
});

test('collision priority: stationary builders give way only slightly to moving traffic', () => {
  const builder = makeUnit('builder', 0, 0, {
    category: 'worker',
    state: 'building',
    targetBuildingId: 'wall-segment',
    velocity: { x: 0, z: 0 },
  });
  const passer = makeUnit('passer', 0.2, 0, {
    state: 'moving',
    velocity: { x: -1, z: 0 },
  });

  resolveUnitUnitCollisions([builder, passer]);

  assert.ok(Math.abs(builder.x) < Math.abs(passer.x));
  assert.ok(builder.x > -0.04, 'the builder should absorb only a small part of the correction');
  assert.ok(passer.x > 0.1, 'the moving unit should be moved out of the work position');
});

test('collision priority is independent of unit array order', () => {
  const passer = makeUnit('passer', -0.2, 0, {
    state: 'moving',
    velocity: { x: 1, z: 0 },
  });
  const builder = makeUnit('builder', 0, 0, {
    category: 'worker',
    state: 'building',
    targetBuildingId: 'wall-segment',
    velocity: { x: 0, z: 0 },
  });

  resolveUnitUnitCollisions([passer, builder]);

  assert.ok(Math.abs(builder.x) < Math.abs(passer.x));
  assert.ok(builder.x < 0.04, 'the builder should not be displaced by most of the correction');
  assert.ok(passer.x < -0.1, 'the moving unit should yield regardless of iteration order');
});

test('collision priority: two stationary builders and ordinary units still share correction evenly', () => {
  const firstBuilder = makeUnit('builder-a', 0, 0, {
    category: 'worker',
    state: 'building',
    targetBuildingId: 'wall-a',
    velocity: { x: 0, z: 0 },
  });
  const secondBuilder = makeUnit('builder-b', 0.2, 0, {
    category: 'worker',
    state: 'building',
    targetBuildingId: 'wall-b',
    velocity: { x: 0, z: 0 },
  });
  assert.equal(getUnitCollisionFirstDisplacementShare(firstBuilder, secondBuilder), 0.5);

  const movingA = makeUnit('moving-a', 0, 0, { state: 'moving', velocity: { x: 1, z: 0 } });
  const movingB = makeUnit('moving-b', 0.2, 0, { state: 'moving', velocity: { x: -1, z: 0 } });
  assert.equal(getUnitCollisionFirstDisplacementShare(movingA, movingB), 0.5);
  assert.equal(getUnitCollisionFirstDisplacementShare(firstBuilder, movingB), 0.12);
  assert.equal(getUnitCollisionFirstDisplacementShare(movingA, secondBuilder), 0.88);
});


test('collision index: stable rosters refresh moved entities without rebuilding bucket storage', () => {
  const scratch = createCollisionResolutionScratch();
  const unit = makeUnit('moving', 1, 1);
  const units = [unit];

  resolveUnitUnitCollisions(units, 0.52, scratch);
  const entries = scratch.unitIndex.entries;
  const buckets = scratch.unitIndex.buckets;
  const entry = scratch.unitIndex.entries[0]!;
  const previousKey = entry.key;

  unit.x = 97;
  unit.z = 81;
  resolveUnitUnitCollisions(units, 0.52, scratch);

  assert.equal(scratch.unitIndex.entries, entries);
  assert.equal(scratch.unitIndex.buckets, buckets);
  assert.equal(scratch.unitIndex.entries[0], entry);
  assert.notEqual(entry.key, previousKey);
  assert.equal(buckets.has(previousKey), false);
  assert.equal(buckets.get(entry.key)?.[entry.bucketIndex], entry);
  assert.equal(scratch.unitIndex.entryCount, 1);
});

test('collision index: active-state changes remove and restore entries without stale buckets', () => {
  const scratch = createCollisionResolutionScratch();
  const unit = makeUnit('toggle', 1, 1);
  const units = [unit];

  resolveUnitUnitCollisions(units, 0.52, scratch);
  const entry = scratch.unitIndex.entries[0]!;
  unit.hp = 0;
  resolveUnitUnitCollisions(units, 0.52, scratch);
  assert.equal(scratch.unitIndex.entries[0], undefined);
  assert.equal(scratch.unitIndex.entryCount, 0);
  assert.equal(scratch.unitIndex.buckets.size, 0);

  unit.hp = 100;
  resolveUnitUnitCollisions(units, 0.52, scratch);
  assert.equal(scratch.unitIndex.entries[0], entry, 'inactive entries should be recycled on reactivation');
  assert.equal(scratch.unitIndex.entryCount, 1);
});

test('collision index: building radius changes remove and restore the same cached entry', () => {
  const scratch = createCollisionResolutionScratch();
  const unit = makeUnit('observer', 40, 40);
  const gate = makeBuilding('gate', 0, 0, 'gate', 2);
  const buildings = [gate];

  resolveUnitBuildingCollisions([unit], buildings, scratch);
  const entry = scratch.buildingIndex.entries[0]!;
  assert.ok(entry.radius > 0);

  gate.gateOpen = true;
  resolveUnitBuildingCollisions([unit], buildings, scratch);
  assert.equal(scratch.buildingIndex.entries[0], undefined);
  assert.equal(scratch.buildingIndex.maxRadius, 0);

  gate.gateOpen = false;
  resolveUnitBuildingCollisions([unit], buildings, scratch);
  assert.equal(scratch.buildingIndex.entries[0], entry);
  assert.ok(scratch.buildingIndex.maxRadius > 0);
});

test('collision scratch: reuses collision maps, entries, buckets and candidate buffers across steps', () => {
  const scratch = createCollisionResolutionScratch();
  const firstUnits = [
    makeUnit('first-a', 0, 0),
    makeUnit('first-b', 0.2, 0),
  ];
  const buildings = [makeBuilding('tower-a', 40, 40)];
  const resources = [makeResource('wood-a', -40, -40)];

  resolveUnitUnitCollisions(firstUnits, 0.52, scratch);
  resolveUnitBuildingCollisions(firstUnits, buildings, scratch);
  resolveUnitResourceCollisions(firstUnits, resources, scratch);

  const unitMap = scratch.unitIndex.buckets;
  const unitEntries = scratch.unitIndex.entries;
  const previousUnitEntries = new Set(scratch.unitIndex.entries.filter(Boolean));
  const previousUnitBuckets = new Set(scratch.unitIndex.buckets.values());
  const unitCandidates = scratch.unitCandidates;
  const buildingMap = scratch.buildingIndex.buckets;
  const buildingEntries = scratch.buildingIndex.entries;
  const buildingBucket = [...scratch.buildingIndex.buckets.values()][0];
  const resourceMap = scratch.resourceIndex.buckets;
  const resourceEntries = scratch.resourceIndex.entries;
  const resourceBucket = [...scratch.resourceIndex.buckets.values()][0];
  const buildingCandidates = scratch.buildingCandidates;
  const resourceCandidates = scratch.resourceCandidates;

  const nextUnits = [makeUnit('next-unit', 64, 64)];
  resolveUnitUnitCollisions(nextUnits, 0.52, scratch);
  resolveUnitBuildingCollisions(nextUnits, [makeBuilding('next-tower', 64, 64)], scratch);
  resolveUnitResourceCollisions(nextUnits, [makeResource('next-wood', 64, 64)], scratch);

  assert.equal(scratch.unitIndex.buckets, unitMap);
  assert.equal(scratch.unitIndex.entries, unitEntries);
  assert.ok(previousUnitEntries.has(scratch.unitIndex.entries[0]!), 'an existing entity entry object should be recycled');
  const packedNextCellKey = 16 * (2 ** 26) + 16;
  assert.ok(previousUnitBuckets.has(scratch.unitIndex.buckets.get(packedNextCellKey)!), 'an existing unit bucket array should be recycled');
  assert.equal(scratch.unitCandidates, unitCandidates);
  assert.deepEqual(scratch.unitIndex.entries.map(entry => entry?.item.id), ['next-unit']);

  assert.equal(scratch.buildingIndex.buckets, buildingMap);
  assert.equal(scratch.buildingIndex.entries, buildingEntries);
  assert.equal([...scratch.buildingIndex.buckets.values()][0], buildingBucket);
  assert.equal(scratch.buildingCandidates, buildingCandidates);
  assert.deepEqual(scratch.buildingIndex.entries.map(entry => entry?.item.id), ['next-tower']);

  assert.equal(scratch.resourceIndex.buckets, resourceMap);
  assert.equal(scratch.resourceIndex.entries, resourceEntries);
  assert.equal([...scratch.resourceIndex.buckets.values()][0], resourceBucket);
  assert.equal(scratch.resourceCandidates, resourceCandidates);
  assert.deepEqual(scratch.resourceIndex.entries.map(entry => entry?.item.id), ['next-wood']);
});

test('collision scratch: clears stale entries and buckets when all entities become inactive', () => {
  const scratch = createCollisionResolutionScratch();
  resolveUnitUnitCollisions([makeUnit('active', 0, 0)], 0.52, scratch);
  resolveUnitUnitCollisions([makeUnit('inactive', 0, 0, { hp: 0 })], 0.52, scratch);
  assert.equal(scratch.unitIndex.entryCount, 0);
  assert.equal(scratch.unitIndex.buckets.size, 0);
  assert.equal(scratch.unitIndex.entries.length, 1);
  assert.equal(scratch.unitIndex.entries[0], undefined);
});

test('wildlife collision radii reserve enough space for large hunted animals', () => {
  assert.equal(getResourceColliderRadius('food', 'hunt'), 0.58);
  assert.equal(getResourceColliderRadius('food', 'boar'), 0.92);
  assert.equal(getResourceColliderRadius('food', 'aurochs'), 1.5);
});


test('terrain obstacle AABB filtering preserves exact collision results throughout its query bounds', () => {
  const rects = [
    { x1: -20, z1: 0, x2: 20, z2: 0, kind: 'water' as const, halfWidth: 3 },
    { x1: 35, z1: 35, x2: 50, z2: 35, kind: 'cliff' as const },
  ];
  const discs = [
    { x: 4, z: 3, radius: 2, kind: 'water' as const },
    { x: 60, z: 60, radius: 8, kind: 'cliff' as const },
  ];
  const bridges = [
    { x: 0, z: 0, halfWidth: 2, halfLength: 7, angle: Math.PI / 4 },
    { x: 90, z: 90, halfWidth: 4, halfLength: 9, angle: 0 },
  ];
  const bounds = { minX: -6, maxX: 8, minZ: -5, maxZ: 7 };
  const filtered = filterTerrainObstaclesToBounds(bounds, rects, discs, bridges, 1.6);

  assert.ok(filtered.rects.includes(rects[0]));
  assert.ok(!filtered.rects.includes(rects[1]));
  assert.ok(filtered.discs.includes(discs[0]));
  assert.ok(!filtered.discs.includes(discs[1]));
  assert.ok(filtered.bridges.includes(bridges[0]));
  assert.ok(!filtered.bridges.includes(bridges[1]));

  for (let x = bounds.minX - 1.6; x <= bounds.maxX + 1.6; x += 0.37) {
    for (let z = bounds.minZ - 1.6; z <= bounds.maxZ + 1.6; z += 0.41) {
      assert.equal(
        isPointInTerrainObstacle(x, z, filtered.rects, filtered.discs, filtered.bridges),
        isPointInTerrainObstacle(x, z, rects, discs, bridges),
        `filtered terrain query must be exact at (${x.toFixed(2)}, ${z.toFixed(2)})`,
      );
    }
  }
});

test('terrain obstacle disc and capsule checks preserve inclusive radius boundaries', () => {
  assert.equal(
    isPointInTerrainObstacle(3, 4, [], [{ x: 0, z: 0, radius: 5, kind: 'water' }], []),
    true,
    'a point exactly on a circular obstacle boundary remains blocked',
  );
  assert.equal(
    isPointInTerrainObstacle(3, 4.0001, [], [{ x: 0, z: 0, radius: 5, kind: 'water' }], []),
    false,
    'a point just outside a circular obstacle remains clear',
  );

  const capsule = [{ x1: -10, z1: 0, x2: 10, z2: 0, halfWidth: 5, kind: 'water' as const }];
  assert.equal(
    isPointInTerrainObstacle(0, 5, capsule, [], []),
    true,
    'a point exactly on a segment obstacle boundary remains blocked',
  );
  assert.equal(
    isPointInTerrainObstacle(0, 5.0001, capsule, [], []),
    false,
    'a point just outside a segment obstacle remains clear',
  );
});

test('terrain obstacle AABB filtering rejects invalid bounds without throwing', () => {
  assert.deepEqual(
    filterTerrainObstaclesToBounds({ minX: 2, maxX: 1, minZ: 0, maxZ: 1 }, [], [], []),
    { rects: [], discs: [], bridges: [] },
  );
});

test('wildlife terrain point index preserves exact water, bridge and cliff collision results', () => {
  const rects: TerrainBlockedRect[] = [
    { x1: -20, z1: 0, x2: 20, z2: 0, kind: 'water', halfWidth: 2.8 },
    { x1: -7, z1: -14, x2: 4, z2: -9, kind: 'cliff', halfWidth: 1.2 },
  ];
  const discs: TerrainBlockedDisc[] = [
    { x: 6, z: 4, radius: 2.6, kind: 'water' },
    { x: -14, z: 12, radius: 3.1, kind: 'cliff' },
  ];
  const cliffDiscs: TerrainBlockedDisc[] = [
    { x: 13, z: -8, radius: 2.2, kind: 'cliff' },
    // The engine applies cliff clearance after the bridge passability exception.
    { x: 0, z: 0, radius: 0.1, kind: 'cliff' },
  ];
  const bridges: TerrainPassableBridge[] = [
    { x: 0, z: 0, halfWidth: 2.4, halfLength: 7, angle: Math.PI / 4 },
    { x: 18, z: 13, halfWidth: 1.8, halfLength: 5.5, angle: -0.3 },
  ];
  const index = createTerrainObstaclePointSpatialIndex(rects, discs, cliffDiscs, bridges, 6);

  const isCliffBlocked = (x: number, z: number, candidates: readonly TerrainBlockedDisc[]) => {
    for (const cliff of candidates) {
      const dx = x - cliff.x;
      const dz = z - cliff.z;
      const reach = cliff.radius + 0.75;
      if (dx * dx + dz * dz <= reach * reach) return true;
    }
    return false;
  };
  const isFullyBlocked = (
    x: number,
    z: number,
    waterRects: TerrainBlockedRect[],
    waterDiscs: TerrainBlockedDisc[],
    passableBridges: TerrainPassableBridge[],
    cliffs: readonly TerrainBlockedDisc[],
  ) => isPointInTerrainObstacle(x, z, waterRects, waterDiscs, passableBridges) ||
    isCliffBlocked(x, z, cliffs);

  // Include cell boundaries and negative coordinates, where floor-based grid
  // keys are most likely to expose off-by-one candidate omissions.
  const coordinates = new Set<number>();
  for (let value = -24; value <= 24; value += 0.37) coordinates.add(Number(value.toFixed(4)));
  for (let value = -24; value <= 24; value += 6) coordinates.add(value);
  for (const x of coordinates) {
    for (const z of coordinates) {
      const candidates = getTerrainObstaclePointQueryCandidates(index, x, z);
      assert.equal(
        isFullyBlocked(x, z, candidates.rects, candidates.discs, candidates.bridges, candidates.cliffDiscs),
        isFullyBlocked(x, z, rects, discs, bridges, cliffDiscs),
        `indexed wildlife terrain result should match exact source arrays at (${x}, ${z})`,
      );
    }
  }

  const first = getTerrainObstaclePointQueryCandidates(index, 1.25, 1.75);
  const second = getTerrainObstaclePointQueryCandidates(index, 5.75, 5.25);
  assert.equal(first, second, 'queries within the same cell should reuse its candidate arrays');
  assert.equal(
    getTerrainObstaclePointQueryCandidates(index, 90, -90),
    index.empty,
    'an empty cell should reuse the shared empty candidate list',
  );
  assert.ok(
    isFullyBlocked(0, 0, rects, discs, bridges, cliffDiscs),
    'cliff collision still blocks a point that the bridge passability check would otherwise allow',
  );
});

test('wildlife terrain point index handles oversized obstacles and invalid cell sizes safely', () => {
  const largeWaterDisc = { x: 0, z: 0, radius: Number.POSITIVE_INFINITY, kind: 'water' as const };
  const index = createTerrainObstaclePointSpatialIndex(
    [],
    [largeWaterDisc],
    [],
    [],
    Number.NaN,
  );
  assert.equal(index.cellSize, 12, 'invalid cell sizes fall back to the stable default');
  for (const [x, z] of [[-91, -91], [0, 0], [91, 91]] as const) {
    const candidates = getTerrainObstaclePointQueryCandidates(index, x, z);
    assert.ok(candidates.discs.includes(largeWaterDisc), 'an unbounded obstacle must remain a candidate throughout the world');
    assert.equal(isPointInTerrainObstacle(x, z, candidates.rects, candidates.discs, candidates.bridges), true);
  }
});

test('wildlife broad-phase radius grows for oversized structures and remains conservative after removal', () => {
  const stockMaximum = 4.52;
  const oversizedWall = makeBuilding('oversized-wall', 0, 0, 'wall', 7.5);
  const expanded = extendMaximumBuildingCollisionRadius(stockMaximum, oversizedWall);
  assert.equal(expanded, 7.5);

  const openGate = makeBuilding('open-gate', 0, 0, 'gate', 1.6, { gateOpen: true });
  assert.equal(
    extendMaximumBuildingCollisionRadius(expanded, openGate),
    7.5,
    'a removed, opened or breached large structure may leave a wider but safe query radius',
  );

  const invalidCurrent = extendMaximumBuildingCollisionRadius(Number.NaN, makeBuilding('town-center', 0, 0, 'town_center'));
  assert.equal(invalidCurrent, 4.18);
});


test('collision grid: packs negative cells and safely falls back for extreme coordinates', () => {
  const scratch = createCollisionResolutionScratch();
  const units = [
    makeUnit('negative-cell', -17, -33),
    makeUnit('positive-extreme', 0, 600_000_000),
    makeUnit('negative-extreme', 0, -600_000_000),
  ];

  resolveUnitUnitCollisions(units, 0, scratch);

  const keys = [...scratch.unitIndex.buckets.keys()];
  assert.ok(keys.includes(-5 * (2 ** 26) - 9), 'ordinary negative cells should use packed numeric keys');
  assert.ok(keys.includes('0:150000000'), 'large positive cells should use the safe string fallback');
  assert.ok(keys.includes('0:-150000000'), 'large negative cells should use a distinct safe string fallback');
});


test('collision grid: four-meter cells separate nearby but non-overlapping unit clusters', () => {
  const scratch = createCollisionResolutionScratch();
  const units = [
    makeUnit('grid-cell-a', 0, 0),
    makeUnit('grid-cell-b', 4.5, 0),
  ];

  resolveUnitUnitCollisions(units, 0, scratch);

  assert.equal(scratch.unitIndex.entryCount, 2);
  assert.equal(
    scratch.unitIndex.buckets.size,
    2,
    'units more than four meters apart should not occupy the same broad-phase bucket',
  );
  assert.deepEqual(
    units.map((unit) => [unit.x, unit.z]),
    [[0, 0], [4.5, 0]],
    'narrower broad-phase cells must not alter exact non-overlap results',
  );
});
