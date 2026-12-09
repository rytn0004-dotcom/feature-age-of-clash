import test from 'node:test';
import {
  collectWildlifeUnitInteractions,
  getWildlifeInteractionQueryRadius,
  tryConsumeWildlifeHunterAttack,
  type WildlifeInteractionUnit,
} from './wildlifeQueries';
import assert from 'node:assert/strict';
import {
  countNearbyCombatForces,
  createCombatSpatialIndex,
  type CombatSpatialCandidates,
  queryCombatSpatialIndex,
  queryCombatSpatialTargetCandidates,
  queryCombatSpatialBuildings,
  queryCombatSpatialUnits,
  queryCombatAuraUnits,
  selectFarthestCombatVolleyTargets,
  rebuildCombatSpatialIndexInPlace,
} from './combatSpatialIndex';



test('defensive volley target selection keeps only farthest targets with stable roster ties', () => {
  const candidates = [
    { id: 'near', x: 2, z: 0 },
    { id: 'far-later', x: -5, z: 0 },
    { id: 'middle', x: 3, z: 0 },
    { id: 'far-first', x: 5, z: 0 },
    { id: 'outside-data', x: Number.NaN, z: 100 },
  ];
  const rosterOrder = new Map([
    ['near', 0],
    ['far-later', 8],
    ['middle', 2],
    ['far-first', 4],
  ]);
  const output: typeof candidates = [];
  const distances: number[] = [];

  const topTwo = selectFarthestCombatVolleyTargets(
    candidates,
    0,
    0,
    2,
    rosterOrder,
    output,
    distances,
  );
  assert.deepEqual(topTwo.map((unit) => unit.id), ['far-first', 'far-later']);
  assert.equal(topTwo, output);
  assert.deepEqual(distances, [25, 25]);

  const all = selectFarthestCombatVolleyTargets(
    candidates,
    0,
    0,
    9,
    rosterOrder,
    output,
    distances,
  );
  assert.deepEqual(all.map((unit) => unit.id), ['far-first', 'far-later', 'middle', 'near']);
  assert.deepEqual(distances, [25, 25, 9, 4]);
});

test('defensive volley target selection clears reusable scratch for invalid requests', () => {
  const output = [{ id: 'stale', x: 1, z: 1 }];
  const distances = [2];
  selectFarthestCombatVolleyTargets(
    [{ id: 'valid', x: 1, z: 0 }],
    Number.NaN,
    0,
    2,
    new Map([['valid', 0]]),
    output,
    distances,
  );
  assert.deepEqual(output, []);
  assert.deepEqual(distances, []);
});

test('combat target query skips building buckets when buildings are not valid targets', () => {
  const units = [
    { id: 'near-unit', x: 1, z: 0, hp: 100 },
    { id: 'far-unit', x: 30, z: 0, hp: 100 },
  ];
  const buildings = [{ id: 'near-building', x: 1, z: 0, hp: 500 }];
  const index = createCombatSpatialIndex(units, buildings, 16);
  const output: CombatSpatialCandidates<typeof units[number], typeof buildings[number]> = {
    units: [],
    buildings: [{ id: 'stale-building', x: 0, z: 0, hp: 500 }],
  };
  const unitsBuffer = output.units;
  const buildingsBuffer = output.buildings;
  Object.defineProperty(index, 'buildingBuckets', {
    configurable: true,
    get() {
      throw new Error('unit-only combat target searches must not inspect building buckets');
    },
  });

  const result = queryCombatSpatialTargetCandidates(index, 0, 0, 5, false, output);
  assert.equal(result, output);
  assert.equal(result.units, unitsBuffer);
  assert.equal(result.buildings, buildingsBuffer);
  assert.deepEqual(result.units.map((unit) => unit.id), ['near-unit']);
  assert.deepEqual(result.buildings, []);
});

test('combat target query retains building candidates when the caller can attack buildings', () => {
  const units = [{ id: 'near-unit', x: 1, z: 0, hp: 100 }];
  const buildings = [{ id: 'near-building', x: 1, z: 0, hp: 500 }];
  const index = createCombatSpatialIndex(units, buildings, 16);
  const result = queryCombatSpatialTargetCandidates(index, 0, 0, 5, true);
  assert.deepEqual(result.units.map((unit) => unit.id), ['near-unit']);
  assert.deepEqual(result.buildings.map((building) => building.id), ['near-building']);
});

test('combat aura query: includes nearby field units, building garrisons and transport cargo', () => {
  const units = [
    { id: 'field', x: 1, z: 0, hp: 100 },
    {
      id: 'transport',
      x: 2, z: 0, hp: 100,
      transportCargoIds: ['cargo', 'dead-cargo'],
    },
    { id: 'cargo', x: 2, z: 0, hp: 60, garrisonedInBuildingId: 'transport:transport' },
    { id: 'dead-cargo', x: 2, z: 0, hp: 0, garrisonedInBuildingId: 'transport:transport' },
    { id: 'sheltered', x: 3, z: 0, hp: 80, garrisonedInBuildingId: 'tower' },
    { id: 'wrong-host', x: 3, z: 0, hp: 80, garrisonedInBuildingId: 'other-tower' },
    { id: 'outside', x: 9, z: 0, hp: 100 },
  ];
  const buildings = [
    { id: 'tower', x: 3, z: 0, hp: 500, garrisonedUnitIds: ['sheltered', 'missing', 'wrong-host', 'sheltered'] },
    { id: 'far-tower', x: 12, z: 0, hp: 500, garrisonedUnitIds: ['outside'] },
  ];
  const index = createCombatSpatialIndex(units, buildings, 4);
  const unitById = new Map(units.map((unit) => [unit.id, unit]));
  const output: typeof units = [];
  const unitScratch: typeof units = [];
  const buildingScratch: typeof buildings = [];
  const included = new Set<string>();

  const result = queryCombatAuraUnits(
    index,
    unitById,
    0,
    0,
    4,
    output,
    unitScratch,
    buildingScratch,
    included,
  );

  assert.deepEqual(result.map((unit) => unit.id), ['field', 'transport', 'cargo', 'sheltered']);
});

test('combat aura query: reuses scratch, deduplicates units and preserves exact radius', () => {
  const units = [
    { id: 'carrier', x: 4, z: 0, hp: 100, transportCargoIds: ['cargo'] },
    { id: 'cargo', x: 4, z: 0, hp: 100, garrisonedInBuildingId: 'transport:carrier' },
    { id: 'edge', x: 5, z: 0, hp: 100 },
  ];
  const buildings = [
    { id: 'host', x: 4, z: 0, hp: 500, garrisonedUnitIds: ['cargo'] },
  ];
  const index = createCombatSpatialIndex(units, buildings, 4);
  const unitById = new Map(units.map((unit) => [unit.id, unit]));
  const output = [{ id: 'stale', x: 0, z: 0, hp: 100 }];
  const unitScratch: typeof units = [];
  const buildingScratch: typeof buildings = [];
  const included = new Set<string>();

  queryCombatAuraUnits(index, unitById, 0, 0, 4, output, unitScratch, buildingScratch, included);
  assert.deepEqual(output.map((unit) => unit.id), ['carrier', 'cargo']);

  // A second query clears previous results and the reused dedupe set.
  queryCombatAuraUnits(index, unitById, 0, 0, 0, output, unitScratch, buildingScratch, included);
  assert.deepEqual(output, []);
});

test('combat aura query: keeps nearby garrisons when their host is only inside the broad-phase halo', () => {
  const units = [
    { id: 'outer-garrison', x: 2, z: 0, hp: 75, garrisonedInBuildingId: 'outer-tower' },
  ];
  const buildings = [
    { id: 'outer-tower', x: 7, z: 0, hp: 500, garrisonedUnitIds: ['outer-garrison'] },
  ];
  const index = createCombatSpatialIndex(units, buildings, 4);
  const unitById = new Map(units.map((unit) => [unit.id, unit]));
  const output: typeof units = [];
  const unitScratch: typeof units = [];
  const buildingScratch: typeof buildings = [];
  const included = new Set<string>();

  const result = queryCombatAuraUnits(
    index,
    unitById,
    0,
    0,
    4,
    output,
    unitScratch,
    buildingScratch,
    included,
  );

  assert.deepEqual(result.map((unit) => unit.id), ['outer-garrison']);
  assert.deepEqual(unitScratch, [], 'garrisoned units must not leak into field-unit candidates');
  assert.deepEqual(buildingScratch.map((building) => building.id), ['outer-tower']);
});

test('combat spatial index: queries exact circular neighbors across cell boundaries', () => {
  const units = [
    { id: 'center', x: 15.8, z: 0, hp: 100 },
    { id: 'edge', x: 16.2, z: 0, hp: 100 },
    { id: 'inside-diagonal', x: 18, z: 3, hp: 100 },
    { id: 'outside-circle', x: 20.5, z: 0, hp: 100 },
    { id: 'far', x: 80, z: 80, hp: 100 },
  ];
  const buildings = [
    { id: 'near-tower', x: 19, z: 0, hp: 500 },
    { id: 'outside-tower', x: 28, z: 0, hp: 500 },
  ];
  const index = createCombatSpatialIndex(units, buildings, 16);
  const result = queryCombatSpatialIndex(index, 16, 0, 4);

  assert.deepEqual(result.units.map((unit) => unit.id), [
    'center',
    'edge',
    'inside-diagonal',
  ]);
  assert.deepEqual(result.buildings.map((building) => building.id), ['near-tower']);
});

test('combat spatial index: excludes destroyed and garrisoned units but rechecks live state', () => {
  const units = [
    { id: 'alive', x: 0, z: 0, hp: 100 },
    { id: 'dead', x: 1, z: 0, hp: 0 },
    { id: 'garrisoned', x: 2, z: 0, hp: 100, garrisonedInBuildingId: 'tc' },
  ];
  const buildings = [
    { id: 'alive-building', x: 0, z: 1, hp: 500 },
    { id: 'dead-building', x: 1, z: 1, hp: 0 },
  ];
  const index = createCombatSpatialIndex(units, buildings);
  assert.deepEqual(queryCombatSpatialIndex(index, 0, 0, 5).units.map((unit) => unit.id), ['alive']);
  assert.deepEqual(queryCombatSpatialIndex(index, 0, 0, 5).buildings.map((building) => building.id), ['alive-building']);

  units[0].hp = 0;
  buildings[0].hp = 0;
  assert.deepEqual(queryCombatSpatialIndex(index, 0, 0, 5), { units: [], buildings: [] });
});

test('combat spatial index: indexed finite-radius results match a brute-force reference', () => {
  const units = Array.from({ length: 240 }, (_, index) => ({
    id: 'unit-' + index,
    x: ((index * 37) % 181) - 90,
    z: ((index * 53) % 179) - 89,
    hp: index % 19 === 0 ? 0 : 100,
    ...(index % 23 === 0 ? { garrisonedInBuildingId: 'shelter' } : {}),
  }));
  const buildings = Array.from({ length: 52 }, (_, index) => ({
    id: 'building-' + index,
    x: ((index * 29) % 171) - 85,
    z: ((index * 41) % 173) - 86,
    hp: index % 11 === 0 ? 0 : 600,
  }));
  const index = createCombatSpatialIndex(units, buildings, 13);
  const queries = [
    { x: 0, z: 0, radius: 14 },
    { x: -31.5, z: 22, radius: 28 },
    { x: 76, z: -64, radius: 9.5 },
    { x: 11, z: 74, radius: 44 },
  ];

  for (const query of queries) {
    const result = queryCombatSpatialIndex(index, query.x, query.z, query.radius);
    const expectedUnits = units
      .filter(
        (unit) =>
          unit.hp > 0 &&
          !unit.garrisonedInBuildingId &&
          Math.hypot(unit.x - query.x, unit.z - query.z) <= query.radius,
      )
      .map((unit) => unit.id)
      .sort();
    const expectedBuildings = buildings
      .filter(
        (building) =>
          building.hp > 0 &&
          Math.hypot(building.x - query.x, building.z - query.z) <= query.radius,
      )
      .map((building) => building.id)
      .sort();
    assert.deepEqual(result.units.map((unit) => unit.id).sort(), expectedUnits);
    assert.deepEqual(result.buildings.map((building) => building.id).sort(), expectedBuildings);
  }
});

test('combat spatial index: invalid query inputs safely return no candidates', () => {
  const index = createCombatSpatialIndex([{ id: 'u', x: 0, z: 0, hp: 100 }], []);
  assert.deepEqual(queryCombatSpatialIndex(index, Number.NaN, 0, 5), { units: [], buildings: [] });
  assert.deepEqual(queryCombatSpatialIndex(index, 0, 0, Number.NaN), { units: [], buildings: [] });
  assert.deepEqual(queryCombatSpatialIndex(index, 0, 0, -1), { units: [], buildings: [] });
});

test('combat spatial index: infinite range retains all living candidates', () => {
  const index = createCombatSpatialIndex(
    [
      { id: 'one', x: -80, z: 0, hp: 100 },
      { id: 'dead', x: 80, z: 0, hp: 0 },
    ],
    [{ id: 'town', x: 0, z: 0, hp: 1000 }],
  );
  const result = queryCombatSpatialIndex(index, 500, 500, Infinity);
  assert.deepEqual(result.units.map((unit) => unit.id), ['one']);
  assert.deepEqual(result.buildings.map((building) => building.id), ['town']);
});


test('combat spatial index: local cavalry force counts preserve AI faction and worker semantics', () => {
  const units = [
    { id: 'rider', x: 0, z: 0, hp: 45, faction: 'blue', unitDef: { category: 'cavalry' } },
    { id: 'ally', x: 4, z: 0, hp: 100, faction: 'blue', unitDef: { category: 'melee' } },
    { id: 'enemy', x: 8, z: 0, hp: 100, faction: 'red', unitDef: { category: 'ranged' } },
    { id: 'enemy-worker', x: 2, z: 0, hp: 100, faction: 'red', unitDef: { category: 'worker' } },
    { id: 'same-team-other-faction', x: 3, z: 0, hp: 100, faction: 'green', unitDef: { category: 'melee' } },
    { id: 'dead-enemy', x: 1, z: 0, hp: 0, faction: 'red', unitDef: { category: 'melee' } },
    { id: 'garrisoned-enemy', x: 1, z: 0, hp: 100, faction: 'red', garrisonedInBuildingId: 'keep', unitDef: { category: 'melee' } },
    { id: 'far-enemy', x: 11.51, z: 0, hp: 100, faction: 'red', unitDef: { category: 'melee' } },
  ];
  const index = createCombatSpatialIndex(units, []);
  const nearby = queryCombatSpatialIndex(index, 0, 0, 11.5).units;
  const counts = countNearbyCombatForces(nearby, 'blue', (unit) => unit.faction === 'red');

  assert.deepEqual(counts, { nearbyEnemyCount: 1, nearbyAllyCount: 2 });
});


test('combat spatial index: rebuild reuses maps, active arrays and bucket arrays without stale cells', () => {
  const firstUnit = { id: 'first', x: 1, z: 1, hp: 100 };
  const firstBuilding = { id: 'first-building', x: 2, z: 1, hp: 500 };
  const index = createCombatSpatialIndex([firstUnit], [firstBuilding], 16);
  const unitsArray = index.units;
  const buildingsArray = index.buildings;
  const unitMap = index.unitBuckets;
  const buildingMap = index.buildingBuckets;
  const originCellKey = 0;
  const movedCellKey = 6 * (2 ** 26) + 5;
  const unitBucket = index.unitBuckets.get(originCellKey);
  const buildingBucket = index.buildingBuckets.get(originCellKey);

  const movedUnit = { id: 'moved', x: 97, z: 81, hp: 100 };
  const movedBuilding = { id: 'moved-building', x: 98, z: 82, hp: 700 };
  const rebuilt = rebuildCombatSpatialIndexInPlace(index, [movedUnit], [movedBuilding]);

  assert.equal(rebuilt, index);
  assert.equal(index.units, unitsArray);
  assert.equal(index.buildings, buildingsArray);
  assert.equal(index.unitBuckets, unitMap);
  assert.equal(index.buildingBuckets, buildingMap);
  assert.equal(index.unitBuckets.has(originCellKey), false);
  assert.equal(index.buildingBuckets.has(originCellKey), false);
  assert.equal(index.unitBuckets.get(movedCellKey), unitBucket);
  assert.equal(index.buildingBuckets.get(movedCellKey), buildingBucket);
  assert.deepEqual(index.units.map((unit) => unit.id), ['moved']);
  assert.deepEqual(index.buildings.map((building) => building.id), ['moved-building']);

  const cleared = rebuildCombatSpatialIndexInPlace(index, [], []);
  assert.equal(cleared.units.length, 0);
  assert.equal(cleared.buildings.length, 0);
  assert.equal(cleared.unitBuckets.size, 0);
  assert.equal(cleared.buildingBuckets.size, 0);
});

test('combat spatial index: stable rosters retain bucket and location records between snapshots', () => {
  const first = { id: 'stable-first', x: 1, z: 1, hp: 100 };
  const second = { id: 'stable-second', x: 3, z: 2, hp: 100 };
  const building = { id: 'stable-building', x: 2, z: 1, hp: 500 };
  const units = [first, second];
  const buildings = [building];
  const index = createCombatSpatialIndex(units, buildings, 16);
  const unitBucket = index.unitBuckets.get(0)!;
  const buildingBucket = index.buildingBuckets.get(0)!;
  const firstLocation = index.unitLocations.get(first)!;
  const buildingLocation = index.buildingLocations.get(building)!;
  const unitMap = index.unitBuckets;
  const buildingMap = index.buildingBuckets;

  first.x = 4;
  building.z = 3;
  rebuildCombatSpatialIndexInPlace(index, units, buildings);

  assert.equal(index.unitBuckets, unitMap);
  assert.equal(index.buildingBuckets, buildingMap);
  assert.equal(index.unitBuckets.get(0), unitBucket, 'same-cell units should not leave and re-enter their bucket');
  assert.equal(index.buildingBuckets.get(0), buildingBucket);
  assert.equal(index.unitLocations.get(first), firstLocation);
  assert.equal(index.buildingLocations.get(building), buildingLocation);
  assert.deepEqual(queryCombatSpatialUnits(index, 4, 1, 0).map((unit) => unit.id), ['stable-first']);
  assert.deepEqual(queryCombatSpatialBuildings(index, 2, 3, 0).map((item) => item.id), ['stable-building']);
});

test('combat spatial index: cross-cell movement reuses the same location record and removes stale cells', () => {
  const moving = { id: 'cross-cell', x: 1, z: 1, hp: 100 };
  const staying = { id: 'stay-put', x: 2, z: 1, hp: 100 };
  const units = [moving, staying];
  const index = createCombatSpatialIndex(units, [], 16);
  const location = index.unitLocations.get(moving)!;
  const oldBucket = index.unitBuckets.get(0)!;

  moving.x = 33;
  moving.z = 1;
  rebuildCombatSpatialIndexInPlace(index, units, []);

  assert.equal(index.unitLocations.get(moving), location);
  assert.equal(index.unitBuckets.get(0), oldBucket);
  assert.equal(oldBucket.includes(moving), false);
  assert.equal(oldBucket.includes(staying), true);
  assert.equal(index.unitBuckets.get(2 * (2 ** 26))?.includes(moving), true);
  assert.deepEqual(queryCombatSpatialUnits(index, 1, 1, 2).map((unit) => unit.id), ['stay-put']);
  assert.deepEqual(queryCombatSpatialUnits(index, 33, 1, 0).map((unit) => unit.id), ['cross-cell']);
});

test('combat spatial index: stale location recovery preserves neighboring bucket indexes for later moves', () => {
  const first = { id: 'stale-first', x: 1, z: 1, hp: 100 };
  const second = { id: 'stale-second', x: 2, z: 1, hp: 100 };
  const third = { id: 'stale-third', x: 3, z: 1, hp: 100 };
  const firstBuilding = { id: 'stale-building-first', x: 1, z: 1, hp: 500 };
  const secondBuilding = { id: 'stale-building-second', x: 2, z: 1, hp: 500 };
  const thirdBuilding = { id: 'stale-building-third', x: 3, z: 1, hp: 500 };
  const units = [first, second, third];
  const buildings = [firstBuilding, secondBuilding, thirdBuilding];
  const index = createCombatSpatialIndex(units, buildings, 16);
  const oldUnitBucket = index.unitBuckets.get(0)!;
  const oldBuildingBucket = index.buildingBuckets.get(0)!;
  const firstLocation = index.unitLocations.get(first)!;
  const secondLocation = index.unitLocations.get(second)!;
  const thirdLocation = index.unitLocations.get(third)!;
  const firstBuildingLocation = index.buildingLocations.get(firstBuilding)!;
  const secondBuildingLocation = index.buildingLocations.get(secondBuilding)!;
  const thirdBuildingLocation = index.buildingLocations.get(thirdBuilding)!;

  // Simulate a stale slot from external index mutation. The defensive lookup
  // must remove by swap-with-last and repair the neighbor's location record.
  (firstLocation as { index: number }).index = 99;
  (firstBuildingLocation as { index: number }).index = 99;
  first.x = 33;
  firstBuilding.x = 33;
  rebuildCombatSpatialIndexInPlace(index, units, buildings);

  assert.equal(oldUnitBucket.length, 2);
  assert.equal(oldUnitBucket.includes(first), false);
  assert.equal(oldUnitBucket[thirdLocation.index], third);
  assert.equal(oldUnitBucket[secondLocation.index], second);
  assert.equal(oldBuildingBucket.length, 2);
  assert.equal(oldBuildingBucket.includes(firstBuilding), false);
  assert.equal(oldBuildingBucket[thirdBuildingLocation.index], thirdBuilding);
  assert.equal(oldBuildingBucket[secondBuildingLocation.index], secondBuilding);

  // The next normal cross-cell removal should use the repaired O(1) location.
  second.x = 49;
  secondBuilding.x = 49;
  rebuildCombatSpatialIndexInPlace(index, units, buildings);
  assert.equal(oldUnitBucket.length, 1);
  assert.equal(oldUnitBucket[thirdLocation.index], third);
  assert.equal(oldBuildingBucket.length, 1);
  assert.equal(oldBuildingBucket[thirdBuildingLocation.index], thirdBuilding);

  assert.deepEqual(queryCombatSpatialUnits(index, 49, 1, 0).map((unit) => unit.id), ['stale-second']);
  assert.deepEqual(queryCombatSpatialBuildings(index, 49, 1, 0).map((item) => item.id), ['stale-building-second']);
});

test('combat spatial index: inactive entities release and later reuse their location records', () => {
  const unit = { id: 'toggle-active', x: 1, z: 1, hp: 100 };
  const units = [unit];
  const index = createCombatSpatialIndex(units, [], 16);
  const location = index.unitLocations.get(unit)!;

  unit.hp = 0;
  rebuildCombatSpatialIndexInPlace(index, units, []);
  assert.equal(index.unitLocations.has(unit), false);
  assert.equal(index.units.length, 0);
  assert.equal(index.reusableUnitLocations.includes(location), true);
  assert.deepEqual(queryCombatSpatialUnits(index, 1, 1, 0), []);

  unit.hp = 100;
  rebuildCombatSpatialIndexInPlace(index, units, []);
  assert.equal(index.unitLocations.get(unit), location);
  assert.equal(index.units[0], unit);
  assert.deepEqual(queryCombatSpatialUnits(index, 1, 1, 0).map((item) => item.id), ['toggle-active']);
});

test('combat spatial index: incremental snapshots match brute-force results after roster and lifecycle changes', () => {
  const units = Array.from({ length: 72 }, (_, index) => ({
    id: 'incremental-unit-' + index,
    x: ((index * 17) % 101) - 50,
    z: ((index * 29) % 97) - 48,
    hp: 100,
    garrisonedInBuildingId: undefined as string | undefined,
  }));
  const buildings = Array.from({ length: 24 }, (_, index) => ({
    id: 'incremental-building-' + index,
    x: ((index * 23) % 89) - 44,
    z: ((index * 31) % 83) - 41,
    hp: 500,
  }));
  const index = createCombatSpatialIndex(units, buildings, 16);
  const queries = [
    { x: -30, z: -20, radius: 12 },
    { x: 0, z: 0, radius: 24 },
    { x: 33, z: 21, radius: 18 },
    { x: 60, z: -60, radius: 30 },
  ];

  const assertMatchesReference = () => {
    for (const query of queries) {
      const expectedUnits = units.filter((unit) =>
        !(unit.hp <= 0) &&
        !unit.garrisonedInBuildingId &&
        Number.isFinite(unit.x) &&
        Number.isFinite(unit.z) &&
        (unit.x - query.x) ** 2 + (unit.z - query.z) ** 2 <= query.radius ** 2
      ).map((unit) => unit.id).sort();
      const expectedBuildings = buildings.filter((building) =>
        !(building.hp <= 0) &&
        Number.isFinite(building.x) &&
        Number.isFinite(building.z) &&
        (building.x - query.x) ** 2 + (building.z - query.z) ** 2 <= query.radius ** 2
      ).map((building) => building.id).sort();
      const actual = queryCombatSpatialIndex(index, query.x, query.z, query.radius);
      assert.deepEqual(actual.units.map((unit) => unit.id).sort(), expectedUnits);
      assert.deepEqual(actual.buildings.map((building) => building.id).sort(), expectedBuildings);
    }
  };

  assertMatchesReference();
  for (let pass = 1; pass <= 5; pass++) {
    for (let unitIndex = 0; unitIndex < units.length; unitIndex++) {
      const unit = units[unitIndex];
      unit.x += ((unitIndex + pass) % 5) - 2;
      unit.z += ((unitIndex * 3 + pass) % 7) - 3;
      if ((unitIndex + pass) % 17 === 0) unit.hp = 0;
      else if ((unitIndex + pass) % 19 === 0) unit.garrisonedInBuildingId = 'keep';
      else {
        unit.hp = 100;
        unit.garrisonedInBuildingId = undefined;
      }
    }
    for (let buildingIndex = 0; buildingIndex < buildings.length; buildingIndex++) {
      const building = buildings[buildingIndex];
      building.x += ((buildingIndex + pass) % 3) - 1;
      building.z += ((buildingIndex * 2 + pass) % 5) - 2;
      if ((buildingIndex + pass) % 13 === 0) building.hp = 0;
      else building.hp = 500;
    }
    rebuildCombatSpatialIndexInPlace(index, units, buildings);
    assertMatchesReference();
  }

  const replacement = { id: 'incremental-new-unit', x: -1, z: 1, hp: 100, garrisonedInBuildingId: undefined as string | undefined };
  const changedRoster = [...units.slice(1), replacement];
  rebuildCombatSpatialIndexInPlace(index, changedRoster, buildings);
  assert.equal(index.unitRosterSnapshot.length, changedRoster.length);
  assert.deepEqual(
    queryCombatSpatialIndex(index, replacement.x, replacement.z, 0).units.map((unit) => unit.id),
    ['incremental-new-unit'],
  );
});

test('combat spatial index: reusable query outputs retain identity and clear previous candidates', () => {
  type TestUnit = { id: string; x: number; z: number; hp: number };
  type TestBuilding = { id: string; x: number; z: number; hp: number };
  const unit: TestUnit = { id: 'near', x: 0, z: 0, hp: 100 };
  const building: TestBuilding = { id: 'tower', x: 1, z: 0, hp: 500 };
  const index = createCombatSpatialIndex<TestUnit, TestBuilding>([unit], [building]);
  const output: CombatSpatialCandidates<TestUnit, TestBuilding> = { units: [], buildings: [] };
  const unitsBuffer = output.units;
  const buildingsBuffer = output.buildings;

  const first = queryCombatSpatialIndex(index, 0, 0, 5, output);
  assert.equal(first, output);
  assert.deepEqual(output.units.map((unit) => unit.id), ['near']);
  assert.deepEqual(output.buildings.map((building) => building.id), ['tower']);

  const invalid = queryCombatSpatialIndex(index, Number.NaN, 0, 5, output);
  assert.equal(invalid, output);
  assert.equal(output.units, unitsBuffer);
  assert.equal(output.buildings, buildingsBuffer);
  assert.equal(output.units.length, 0);
  assert.equal(output.buildings.length, 0);

  const all = queryCombatSpatialIndex(index, 100, 100, Infinity, output);
  assert.equal(all, output);
  assert.deepEqual(output.units.map((unit) => unit.id), ['near']);
  assert.deepEqual(output.buildings.map((building) => building.id), ['tower']);
});


test('wildlife interaction query: finds nearest ground threat and only active attackers in their own range', () => {
  type Candidate = WildlifeInteractionUnit;
  const makeUnit = (
    id: string,
    x: number,
    options: {
      hp?: number;
      category?: string;
      isNaval?: boolean;
      range?: number;
      state?: string;
      attackMoveGoal?: unknown;
      garrisonedInBuildingId?: string;
    } = {},
  ): Candidate => ({
    id,
    x,
    z: 0,
    hp: options.hp ?? 100,
    garrisonedInBuildingId: options.garrisonedInBuildingId,
    unitDef: {
      category: options.category ?? 'melee',
      isNaval: options.isNaval,
      stats: { range: options.range ?? 1.5 },
    },
    state: options.state ?? 'idle',
    attackMoveGoal: options.attackMoveGoal,
  });

  const idleThreat = makeUnit('idle-threat', 0.5);
  const closeMelee = makeUnit('close-melee', 2.4, { state: 'moving', attackMoveGoal: { x: 20, z: 0 } });
  const rangedAttacker = makeUnit('ranged-attacker', 6, { category: 'ranged', range: 6, state: 'attacking' });
  const outOfRange = makeUnit('out-of-range', 7, { category: 'ranged', range: 5, state: 'attacking' });
  const worker = makeUnit('worker', 1, { category: 'worker', state: 'attacking' });
  const idleMilitary = makeUnit('idle-military', 1.2);
  const naval = makeUnit('naval', 0.2, { isNaval: true, state: 'attacking' });
  const dead = makeUnit('dead', 0.1, { hp: 0, state: 'attacking' });
  const garrisoned = makeUnit('garrisoned', 0.15, { garrisonedInBuildingId: 'keep', state: 'attacking' });

  const output = {
    nearestThreat: null as { x: number; z: number; d: number } | null,
    attackers: [] as Candidate[],
  };
  const attackersBuffer = output.attackers;
  const first = collectWildlifeUnitInteractions(
    [idleThreat, closeMelee, rangedAttacker, outOfRange, worker, idleMilitary, naval, dead, garrisoned],
    0,
    0,
    18,
    output,
  );

  assert.equal(first, output);
  assert.equal(output.nearestThreat?.x, 0.5);
  assert.deepEqual(output.attackers.map((unit) => unit.id), ['close-melee', 'ranged-attacker']);
  assert.equal(output.attackers, attackersBuffer);

  const nearestVector = output.nearestThreat;
  collectWildlifeUnitInteractions([rangedAttacker], 0, 0, 18, output);
  assert.equal(output.nearestThreat, nearestVector, 'nearest-threat vector should be reused');
  assert.equal(output.nearestThreat?.x, 6);
  assert.deepEqual(output.attackers.map((unit) => unit.id), ['ranged-attacker']);
});

test('wildlife interaction query: invalid and out-of-range candidates are ignored safely', () => {
  const output = {
    nearestThreat: null as { x: number; z: number; d: number } | null,
    attackers: [] as WildlifeInteractionUnit[],
  };
  collectWildlifeUnitInteractions([], 0, 0, 18, output);
  assert.deepEqual(output, { nearestThreat: null, attackers: [] });
  collectWildlifeUnitInteractions([], Number.NaN, 0, 18, output);
  assert.deepEqual(output, { nearestThreat: null, attackers: [] });
});


test('wildlife query radius: only active ground hunters expand deer interaction range', () => {
  const makeUnit = (
    id: string,
    options: {
      range?: number;
      category?: string;
      state?: string;
      isNaval?: boolean;
      hp?: number;
      garrisonedInBuildingId?: string;
      attackMoveGoal?: unknown;
    } = {},
  ): WildlifeInteractionUnit => ({
    id,
    x: 0,
    z: 0,
    hp: options.hp ?? 100,
    garrisonedInBuildingId: options.garrisonedInBuildingId,
    unitDef: {
      category: options.category ?? 'ranged',
      isNaval: options.isNaval,
      stats: { range: options.range ?? 1.5 },
    },
    state: options.state ?? 'idle',
    attackMoveGoal: options.attackMoveGoal,
  });

  const units = [
    makeUnit('idle-long-range', { range: 500 }),
    makeUnit('worker', { range: 700, category: 'worker', state: 'attacking' }),
    makeUnit('naval', { range: 800, isNaval: true, state: 'attacking' }),
    makeUnit('garrisoned', { range: 900, garrisonedInBuildingId: 'keep', state: 'attacking' }),
    makeUnit('dead', { range: 1000, hp: 0, state: 'attacking' }),
    makeUnit('active-ranged', { range: 8, state: 'attacking' }),
  ];

  assert.equal(getWildlifeInteractionQueryRadius(units, 18), 18);
  assert.equal(
    getWildlifeInteractionQueryRadius([makeUnit('long-range-hunter', { range: 28, state: 'attacking' })], 18),
    28.5,
  );
  assert.equal(
    getWildlifeInteractionQueryRadius([makeUnit('infinite-hunter', { range: Infinity, state: 'attacking' })], 18),
    Infinity,
  );
  assert.equal(getWildlifeInteractionQueryRadius(units, Number.NaN), 0);
});

test('wildlife hunter cooldown: one unit cannot spend its attack interval multiple times on the same frame', () => {
  const hunter: { wildlifeHuntReadyAt?: number } = {};

  assert.equal(tryConsumeWildlifeHunterAttack(hunter, 10, 1), true);
  assert.equal(hunter.wildlifeHuntReadyAt, 11);
  // A second nearby deer in the same simulation frame must not decrement or reset cooldown.
  assert.equal(tryConsumeWildlifeHunterAttack(hunter, 10, 1), false);
  assert.equal(tryConsumeWildlifeHunterAttack(hunter, 10.99, 1), false);
  assert.equal(tryConsumeWildlifeHunterAttack(hunter, 11, 1), true);
  assert.equal(hunter.wildlifeHuntReadyAt, 12);

  const fastHunter: { wildlifeHuntReadyAt?: number } = {};
  assert.equal(tryConsumeWildlifeHunterAttack(fastHunter, 2, 5), true);
  assert.equal(fastHunter.wildlifeHuntReadyAt, 2.5);
  assert.equal(tryConsumeWildlifeHunterAttack(fastHunter, Number.NaN, 5), false);
});


test('combat spatial unit query reuses its output and matches the unit half of the full query', () => {
  const units = [
    { id: 'near-a', x: 15.8, z: 0, hp: 100 },
    { id: 'near-b', x: 18, z: 3, hp: 100 },
    { id: 'dead', x: 16, z: 1, hp: 0 },
    { id: 'sheltered', x: 17, z: 0, hp: 100, garrisonedInBuildingId: 'keep' },
    { id: 'far', x: 45, z: 0, hp: 100 },
  ];
  const buildings = [{ id: 'tower', x: 16, z: 0, hp: 500 }];
  const index = createCombatSpatialIndex(units, buildings, 16);
  const output: typeof units = [];
  const identity = output;

  assert.equal(queryCombatSpatialUnits(index, 16, 0, 4, output), identity);
  assert.deepEqual(output.map((unit) => unit.id), ['near-a', 'near-b']);
  assert.deepEqual(
    output.map((unit) => unit.id).sort(),
    queryCombatSpatialIndex(index, 16, 0, 4).units.map((unit) => unit.id).sort(),
  );

  queryCombatSpatialUnits(index, 500, 500, 3, output);
  assert.equal(output, identity);
  assert.deepEqual(output, []);
  queryCombatSpatialUnits(index, 0, 0, Number.NaN, output);
  assert.equal(output, identity);
  assert.deepEqual(output, []);
});

test('combat spatial unit query includes nearby entities after small snapshot movement', () => {
  const movedUnit = { id: 'moving', x: 25, z: 0, hp: 100 };
  const index = createCombatSpatialIndex([movedUnit], [], 16);
  // The old bucket is still visited by the widened query; exact live position is used.
  movedUnit.x = 9;

  const nearby = queryCombatSpatialUnits(index, 0, 0, 25);
  assert.deepEqual(nearby.map((unit) => unit.id), ['moving']);
});

test('combat spatial unit query preserves infinite-range and invalid-input semantics', () => {
  const index = createCombatSpatialIndex(
    [
      { id: 'alive', x: 80, z: 80, hp: 100 },
      { id: 'dead', x: 0, z: 0, hp: 0 },
      { id: 'garrisoned', x: 1, z: 0, hp: 100, garrisonedInBuildingId: 'keep' },
    ],
    [],
  );
  const output: Array<{ id: string; x: number; z: number; hp: number; garrisonedInBuildingId?: string }> = [];

  assert.deepEqual(queryCombatSpatialUnits(index, 0, 0, Infinity, output).map((unit) => unit.id), ['alive']);
  assert.deepEqual(queryCombatSpatialUnits(index, Number.POSITIVE_INFINITY, 0, 5, output), []);
  assert.deepEqual(queryCombatSpatialUnits(index, 0, 0, -1, output), []);
});

test('combat spatial building query visits only building buckets and reuses its output', () => {
  const units = Array.from({ length: 160 }, (_, index) => ({
    id: 'unit-' + index,
    x: (index % 16) * 16,
    z: Math.floor(index / 16) * 16,
    hp: 100,
  }));
  const buildings = [
    { id: 'near-a', x: 15.8, z: 0, hp: 500 },
    { id: 'near-b', x: 18, z: 3, hp: 600 },
    { id: 'dead', x: 16, z: 1, hp: 0 },
    { id: 'far', x: 45, z: 0, hp: 700 },
  ];
  const index = createCombatSpatialIndex(units, buildings, 16);
  const output: typeof buildings = [];
  const identity = output;

  assert.equal(queryCombatSpatialBuildings(index, 16, 0, 4, output), identity);
  assert.deepEqual(output.map((building) => building.id), ['near-a', 'near-b']);
  assert.deepEqual(
    output.map((building) => building.id).sort(),
    queryCombatSpatialIndex(index, 16, 0, 4).buildings.map((building) => building.id).sort(),
  );

  buildings[0].hp = 0;
  queryCombatSpatialBuildings(index, 16, 0, 4, output);
  assert.equal(output, identity);
  assert.deepEqual(output.map((building) => building.id), ['near-b']);

  assert.deepEqual(queryCombatSpatialBuildings(index, 0, 0, Infinity, output).map((building) => building.id), ['near-b', 'far']);
  assert.deepEqual(queryCombatSpatialBuildings(index, Number.NaN, 0, 4, output), []);
  assert.deepEqual(queryCombatSpatialBuildings(index, 0, 0, -1, output), []);
});


test('combat spatial index: packed keys stay collision-free for negative and oversized map cells', () => {
  const units = [
    { id: 'negative', x: -17, z: -33, hp: 100 },
    { id: 'positive-overflow', x: 0, z: 600_000_000, hp: 100 },
    { id: 'negative-overflow', x: 0, z: -600_000_000, hp: 100 },
  ];
  const index = createCombatSpatialIndex(units, [], 16);

  const keys = [...index.unitBuckets.keys()];
  assert.ok(keys.includes(-2 * (2 ** 26) - 3), 'ordinary negative cells should use packed numeric keys');
  assert.ok(keys.includes('0:37500000'), 'large positive cells should use the safe string fallback');
  assert.ok(keys.includes('0:-37500000'), 'large negative cells should use a distinct safe string fallback');

  assert.deepEqual(queryCombatSpatialUnits(index, -17, -33, 0.5).map((unit) => unit.id), ['negative']);
  assert.deepEqual(queryCombatSpatialUnits(index, 0, 600_000_000, 0.5).map((unit) => unit.id), ['positive-overflow']);
  assert.deepEqual(queryCombatSpatialUnits(index, 0, -600_000_000, 0.5).map((unit) => unit.id), ['negative-overflow']);
});
