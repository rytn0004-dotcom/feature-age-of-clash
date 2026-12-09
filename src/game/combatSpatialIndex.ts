export interface CombatSpatialUnit {
  id: string;
  x: number;
  z: number;
  hp: number;
  garrisonedInBuildingId?: string;
}

export interface CombatForceCandidate extends CombatSpatialUnit {
  faction: string;
  unitDef: { category: string };
}

export interface LocalCombatForceCounts {
  nearbyEnemyCount: number;
  nearbyAllyCount: number;
}

/** Counts nearby forces from already range-filtered candidates using AI roster semantics. */
export function countNearbyCombatForces<Unit extends CombatForceCandidate>(
  candidates: readonly Unit[],
  friendlyFactionId: string,
  isHostile: (unit: Unit) => boolean,
): LocalCombatForceCounts {
  let nearbyEnemyCount = 0;
  let nearbyAllyCount = 0;

  for (const unit of candidates) {
    if (unit.hp <= 0 || unit.garrisonedInBuildingId || unit.unitDef.category === 'worker') continue;
    if (unit.faction === friendlyFactionId) nearbyAllyCount++;
    else if (isHostile(unit)) nearbyEnemyCount++;
  }

  return { nearbyEnemyCount, nearbyAllyCount };
}

export interface CombatSpatialBuilding {
  id: string;
  x: number;
  z: number;
  hp: number;
}

interface CombatSpatialLocation<T> {
  key: CombatSpatialBucketKey;
  bucket: T[];
  index: number;
}

export interface CombatSpatialIndex<
  Unit extends CombatSpatialUnit = CombatSpatialUnit,
  Building extends CombatSpatialBuilding = CombatSpatialBuilding,
> {
  cellSize: number;
  units: Unit[];
  buildings: Building[];
  unitBuckets: Map<CombatSpatialBucketKey, Unit[]>;
  buildingBuckets: Map<CombatSpatialBucketKey, Building[]>;
  /** Empty bucket arrays recycled when an entity changes cell or the roster changes. */
  reusableUnitBuckets: Unit[][];
  reusableBuildingBuckets: Building[][];
  /** Raw roster identity snapshots distinguish normal movement from lifecycle changes. */
  unitRosterSnapshot: Unit[];
  buildingRosterSnapshot: Building[];
  /** Stable per-entity locations let unchanged cells skip bucket clear/reinsert work. */
  unitLocations: Map<Unit, CombatSpatialLocation<Unit>>;
  buildingLocations: Map<Building, CombatSpatialLocation<Building>>;
  reusableUnitLocations: CombatSpatialLocation<Unit>[];
  reusableBuildingLocations: CombatSpatialLocation<Building>[];
}

export interface CombatSpatialCandidates<
  Unit extends CombatSpatialUnit = CombatSpatialUnit,
  Building extends CombatSpatialBuilding = CombatSpatialBuilding,
> {
  units: Unit[];
  buildings: Building[];
}

/**
 * Keeps only the farthest-first targets a defensive volley can actually use.
 * The output and distance arrays are caller-owned scratch; the insertion pass
 * is O(candidateCount × volleyLimit), where normal building volleys are capped
 * at nine bolts, rather than sorting every enemy in range.
 */
export function selectFarthestCombatVolleyTargets<
  Unit extends Pick<CombatSpatialUnit, 'id' | 'x' | 'z'>,
>(
  candidates: readonly Unit[],
  originX: number,
  originZ: number,
  targetLimit: number,
  rosterOrderById: ReadonlyMap<string, number>,
  output: Unit[],
  distanceSquaredScratch: number[],
): Unit[] {
  output.length = 0;
  distanceSquaredScratch.length = 0;
  if (
    !Number.isFinite(originX) ||
    !Number.isFinite(originZ) ||
    !Number.isFinite(targetLimit) ||
    targetLimit <= 0
  ) return output;

  const limit = Math.min(candidates.length, Math.floor(targetLimit));
  if (limit <= 0) return output;

  for (const candidate of candidates) {
    if (!Number.isFinite(candidate.x) || !Number.isFinite(candidate.z)) continue;
    const dx = candidate.x - originX;
    const dz = candidate.z - originZ;
    const distanceSquared = dx * dx + dz * dz;
    const candidateOrder = rosterOrderById.get(candidate.id) ?? 0;
    let insertAt = 0;

    while (insertAt < output.length) {
      const existing = output[insertAt];
      const existingDistanceSquared = distanceSquaredScratch[insertAt];
      const existingOrder = rosterOrderById.get(existing.id) ?? 0;
      if (
        distanceSquared > existingDistanceSquared ||
        (distanceSquared === existingDistanceSquared && candidateOrder < existingOrder)
      ) break;
      insertAt++;
    }

    if (insertAt >= limit) continue;
    const nextLength = Math.min(limit, output.length + 1);
    for (let index = nextLength - 1; index > insertAt; index--) {
      output[index] = output[index - 1];
      distanceSquaredScratch[index] = distanceSquaredScratch[index - 1];
    }
    output[insertAt] = candidate;
    distanceSquaredScratch[insertAt] = distanceSquared;
    output.length = nextLength;
    distanceSquaredScratch.length = nextLength;
  }

  return output;
}


type CombatSpatialBucketKey = number | string;

const PACKED_SPATIAL_KEY_RADIX = 2 ** 26;
const PACKED_SPATIAL_X_LIMIT = 2 ** 26;
const PACKED_SPATIAL_Z_LIMIT = 2 ** 25;

/**
 * Packs the common, bounded map-cell coordinates into one exact integer key.
 * Very large coordinates fall back to the original textual representation so
 * the fast path cannot introduce numeric-key collisions outside its safe range.
 */
function spatialCellKey(cellX: number, cellZ: number): CombatSpatialBucketKey {
  if (
    Number.isSafeInteger(cellX) &&
    Number.isSafeInteger(cellZ) &&
    cellX > -PACKED_SPATIAL_X_LIMIT &&
    cellX < PACKED_SPATIAL_X_LIMIT &&
    cellZ >= -PACKED_SPATIAL_Z_LIMIT &&
    cellZ < PACKED_SPATIAL_Z_LIMIT
  ) {
    return cellX * PACKED_SPATIAL_KEY_RADIX + cellZ;
  }

  return cellX + ':' + cellZ;
}

const spatialKey = (x: number, z: number, cellSize: number): CombatSpatialBucketKey =>
  spatialCellKey(Math.floor(x / cellSize), Math.floor(z / cellSize));

function recycleBuckets<T>(
  buckets: Map<CombatSpatialBucketKey, T[]>,
  reusableBuckets: T[][],
): void {
  for (const bucket of buckets.values()) {
    bucket.length = 0;
    reusableBuckets.push(bucket);
  }
  buckets.clear();
}

function hasSameRoster<T>(previous: readonly T[], current: readonly T[]): boolean {
  if (previous.length !== current.length) return false;
  for (let index = 0; index < current.length; index++) {
    if (previous[index] !== current[index]) return false;
  }
  return true;
}

function copyRosterSnapshot<T>(snapshot: T[], current: readonly T[]): void {
  snapshot.length = current.length;
  for (let index = 0; index < current.length; index++) snapshot[index] = current[index];
}

function recycleSpatialLocations<T>(
  locations: Map<T, CombatSpatialLocation<T>>,
  reusableLocations: CombatSpatialLocation<T>[],
): void {
  for (const location of locations.values()) reusableLocations.push(location);
  locations.clear();
}

function resetSpatialIndex<T>(
  buckets: Map<CombatSpatialBucketKey, T[]>,
  reusableBuckets: T[][],
  locations: Map<T, CombatSpatialLocation<T>>,
  reusableLocations: CombatSpatialLocation<T>[],
): void {
  recycleBuckets(buckets, reusableBuckets);
  recycleSpatialLocations(locations, reusableLocations);
}

function attachSpatialEntry<T extends CombatSpatialUnit | CombatSpatialBuilding>(
  buckets: Map<CombatSpatialBucketKey, T[]>,
  reusableBuckets: T[][],
  locations: Map<T, CombatSpatialLocation<T>>,
  entity: T,
  key: CombatSpatialBucketKey,
  location: CombatSpatialLocation<T>,
): void {
  let bucket = buckets.get(key);
  if (!bucket) {
    bucket = reusableBuckets.pop() ?? [];
    bucket.length = 0;
    buckets.set(key, bucket);
  }
  location.key = key;
  location.bucket = bucket;
  location.index = bucket.length;
  bucket.push(entity);
  locations.set(entity, location);
}

function appendSpatialEntry<T extends CombatSpatialUnit | CombatSpatialBuilding>(
  buckets: Map<CombatSpatialBucketKey, T[]>,
  reusableBuckets: T[][],
  locations: Map<T, CombatSpatialLocation<T>>,
  reusableLocations: CombatSpatialLocation<T>[],
  entity: T,
  key: CombatSpatialBucketKey,
): CombatSpatialLocation<T> {
  let bucket = buckets.get(key);
  if (!bucket) {
    bucket = reusableBuckets.pop() ?? [];
    bucket.length = 0;
    buckets.set(key, bucket);
  }
  const location = reusableLocations.pop() ?? {
    key,
    bucket,
    index: bucket.length,
  };
  attachSpatialEntry(buckets, reusableBuckets, locations, entity, key, location);
  return location;
}

/** Remove one indexed entity in O(1), recycling an emptied spatial bucket. */
function detachSpatialEntry<T extends CombatSpatialUnit | CombatSpatialBuilding>(
  buckets: Map<CombatSpatialBucketKey, T[]>,
  reusableBuckets: T[][],
  locations: Map<T, CombatSpatialLocation<T>>,
  entity: T,
  location: CombatSpatialLocation<T>,
): void {
  const bucket = location.bucket;
  const lastIndex = bucket.length - 1;
  if (location.index >= 0 && location.index <= lastIndex && bucket[location.index] === entity) {
    const lastEntity = bucket[lastIndex];
    bucket.pop();
    if (location.index < lastIndex) {
      bucket[location.index] = lastEntity;
      const movedLocation = locations.get(lastEntity);
      if (movedLocation) movedLocation.index = location.index;
    }
  } else {
    // Defensive recovery for externally mutated/stale indexes. Keep the
    // bucket's swap-remove invariant so the moved entity can still detach in O(1).
    const fallbackIndex = bucket.indexOf(entity);
    if (fallbackIndex >= 0) {
      const lastEntity = bucket[lastIndex];
      bucket.pop();
      if (fallbackIndex < lastIndex) {
        bucket[fallbackIndex] = lastEntity;
        const movedLocation = locations.get(lastEntity);
        if (movedLocation) movedLocation.index = fallbackIndex;
      }
    }
  }
  if (bucket.length === 0) {
    buckets.delete(location.key);
    bucket.length = 0;
    reusableBuckets.push(bucket);
  }
}

/** Keep an entity's location record when it crosses cells; only its bucket slot changes. */
function upsertSpatialEntry<T extends CombatSpatialUnit | CombatSpatialBuilding>(
  buckets: Map<CombatSpatialBucketKey, T[]>,
  reusableBuckets: T[][],
  locations: Map<T, CombatSpatialLocation<T>>,
  reusableLocations: CombatSpatialLocation<T>[],
  entity: T,
  cellSize: number,
): void {
  const key = spatialKey(entity.x, entity.z, cellSize);
  const location = locations.get(entity);
  if (!location) {
    appendSpatialEntry(buckets, reusableBuckets, locations, reusableLocations, entity, key);
    return;
  }
  if (location.key === key) return;

  detachSpatialEntry(buckets, reusableBuckets, locations, entity, location);
  attachSpatialEntry(buckets, reusableBuckets, locations, entity, key, location);
}

function removeSpatialEntry<T extends CombatSpatialUnit | CombatSpatialBuilding>(
  buckets: Map<CombatSpatialBucketKey, T[]>,
  reusableBuckets: T[][],
  locations: Map<T, CombatSpatialLocation<T>>,
  reusableLocations: CombatSpatialLocation<T>[],
  entity: T,
): void {
  const location = locations.get(entity);
  if (!location) return;
  detachSpatialEntry(buckets, reusableBuckets, locations, entity, location);
  locations.delete(entity);
  reusableLocations.push(location);
}

/**
 * Builds a per-simulation-step broad phase for combat acquisition.
 * Positions are sampled once; callers rebuild after collision resolution before
 * the slower AI planning pass. Exact distance and hostility checks remain in rules.ts.
 */
export function createCombatSpatialIndex<
  Unit extends CombatSpatialUnit,
  Building extends CombatSpatialBuilding,
>(
  units: readonly Unit[],
  buildings: readonly Building[],
  requestedCellSize = 16,
): CombatSpatialIndex<Unit, Building> {
  const cellSize = Number.isFinite(requestedCellSize)
    ? Math.max(4, requestedCellSize)
    : 16;
  const index: CombatSpatialIndex<Unit, Building> = {
    cellSize,
    units: [],
    buildings: [],
    unitBuckets: new Map<CombatSpatialBucketKey, Unit[]>(),
    buildingBuckets: new Map<CombatSpatialBucketKey, Building[]>(),
    reusableUnitBuckets: [],
    reusableBuildingBuckets: [],
    unitRosterSnapshot: [],
    buildingRosterSnapshot: [],
    unitLocations: new Map<Unit, CombatSpatialLocation<Unit>>(),
    buildingLocations: new Map<Building, CombatSpatialLocation<Building>>(),
    reusableUnitLocations: [],
    reusableBuildingLocations: [],
  };
  return rebuildCombatSpatialIndexInPlace(index, units, buildings);
}

/**
 * Refresh an existing combat index without replacing its Maps, active-entity
 * arrays, or per-cell bucket arrays. The index is still a snapshot: callers
 * rebuild it after movement/collision before a later planning pass.
 */
export function rebuildCombatSpatialIndexInPlace<
  Unit extends CombatSpatialUnit,
  Building extends CombatSpatialBuilding,
>(
  index: CombatSpatialIndex<Unit, Building>,
  units: readonly Unit[],
  buildings: readonly Building[],
): CombatSpatialIndex<Unit, Building> {
  const unitRosterChanged = !hasSameRoster(index.unitRosterSnapshot, units);
  const buildingRosterChanged = !hasSameRoster(index.buildingRosterSnapshot, buildings);

  // Full rebuilds are reserved for roster/lifecycle changes. During ordinary
  // movement, stable entities retain their bucket and location record unless
  // they cross a cell boundary.
  if (unitRosterChanged) {
    resetSpatialIndex(
      index.unitBuckets,
      index.reusableUnitBuckets,
      index.unitLocations,
      index.reusableUnitLocations,
    );
    copyRosterSnapshot(index.unitRosterSnapshot, units);
  }
  if (buildingRosterChanged) {
    resetSpatialIndex(
      index.buildingBuckets,
      index.reusableBuildingBuckets,
      index.buildingLocations,
      index.reusableBuildingLocations,
    );
    copyRosterSnapshot(index.buildingRosterSnapshot, buildings);
  }

  index.units.length = 0;
  for (const unit of units) {
    // Preserve the prior <= 0 filtering semantics even for malformed NaN HP.
    const active =
      !(unit.hp <= 0) &&
      !unit.garrisonedInBuildingId &&
      Number.isFinite(unit.x) &&
      Number.isFinite(unit.z);
    if (!active) {
      if (!unitRosterChanged) {
        removeSpatialEntry(
          index.unitBuckets,
          index.reusableUnitBuckets,
          index.unitLocations,
          index.reusableUnitLocations,
          unit,
        );
      }
      continue;
    }

    index.units.push(unit);
    upsertSpatialEntry(
      index.unitBuckets,
      index.reusableUnitBuckets,
      index.unitLocations,
      index.reusableUnitLocations,
      unit,
      index.cellSize,
    );
  }

  index.buildings.length = 0;
  for (const building of buildings) {
    const active =
      !(building.hp <= 0) &&
      Number.isFinite(building.x) &&
      Number.isFinite(building.z);
    if (!active) {
      if (!buildingRosterChanged) {
        removeSpatialEntry(
          index.buildingBuckets,
          index.reusableBuildingBuckets,
          index.buildingLocations,
          index.reusableBuildingLocations,
          building,
        );
      }
      continue;
    }

    index.buildings.push(building);
    upsertSpatialEntry(
      index.buildingBuckets,
      index.reusableBuildingBuckets,
      index.buildingLocations,
      index.reusableBuildingLocations,
      building,
      index.cellSize,
    );
  }

  return index;
}

/** Returns the living entities inside an exact circular query around a combat unit. */
export function queryCombatSpatialIndex<
  Unit extends CombatSpatialUnit,
  Building extends CombatSpatialBuilding,
>(
  index: CombatSpatialIndex<Unit, Building>,
  x: number,
  z: number,
  radius: number,
  output: CombatSpatialCandidates<Unit, Building> = { units: [], buildings: [] },
): CombatSpatialCandidates<Unit, Building> {
  output.units.length = 0;
  output.buildings.length = 0;

  if (
    !Number.isFinite(x) ||
    !Number.isFinite(z) ||
    (!Number.isFinite(radius) && radius !== Infinity) ||
    radius < 0
  ) {
    return output;
  }

  if (radius === Infinity) {
    for (const unit of index.units) {
      if (unit.hp > 0 && !unit.garrisonedInBuildingId) output.units.push(unit);
    }
    for (const building of index.buildings) {
      if (building.hp > 0) output.buildings.push(building);
    }
    return output;
  }

  const radiusSquared = radius * radius;
  const minCellX = Math.floor((x - radius) / index.cellSize);
  const maxCellX = Math.floor((x + radius) / index.cellSize);
  const minCellZ = Math.floor((z - radius) / index.cellSize);
  const maxCellZ = Math.floor((z + radius) / index.cellSize);
  for (let cellX = minCellX; cellX <= maxCellX; cellX++) {
    for (let cellZ = minCellZ; cellZ <= maxCellZ; cellZ++) {
      const key = spatialCellKey(cellX, cellZ);
      const unitBucket = index.unitBuckets.get(key);
      if (unitBucket) {
        for (const unit of unitBucket) {
          if (unit.hp <= 0 || unit.garrisonedInBuildingId) continue;
          const dx = unit.x - x;
          const dz = unit.z - z;
          if (dx * dx + dz * dz <= radiusSquared) output.units.push(unit);
        }
      }

      const buildingBucket = index.buildingBuckets.get(key);
      if (buildingBucket) {
        for (const building of buildingBucket) {
          if (building.hp <= 0) continue;
          const dx = building.x - x;
          const dz = building.z - z;
          if (dx * dx + dz * dz <= radiusSquared) output.buildings.push(building);
        }
      }
    }
  }

  return output;
}


/** Returns nearby living buildings only, without visiting unit buckets. */
export function queryCombatSpatialBuildings<
  Unit extends CombatSpatialUnit,
  Building extends CombatSpatialBuilding,
>(
  index: CombatSpatialIndex<Unit, Building>,
  x: number,
  z: number,
  radius: number,
  output: Building[] = [],
): Building[] {
  output.length = 0;

  if (
    !Number.isFinite(x) ||
    !Number.isFinite(z) ||
    (!Number.isFinite(radius) && radius !== Infinity) ||
    radius < 0
  ) {
    return output;
  }

  if (radius === Infinity) {
    for (const building of index.buildings) {
      if (building.hp > 0) output.push(building);
    }
    return output;
  }

  const radiusSquared = radius * radius;
  const minCellX = Math.floor((x - radius) / index.cellSize);
  const maxCellX = Math.floor((x + radius) / index.cellSize);
  const minCellZ = Math.floor((z - radius) / index.cellSize);
  const maxCellZ = Math.floor((z + radius) / index.cellSize);

  for (let cellX = minCellX; cellX <= maxCellX; cellX++) {
    for (let cellZ = minCellZ; cellZ <= maxCellZ; cellZ++) {
      const bucket = index.buildingBuckets.get(spatialCellKey(cellX, cellZ));
      if (!bucket) continue;
      for (const building of bucket) {
        if (building.hp <= 0) continue;
        const dx = building.x - x;
        const dz = building.z - z;
        if (dx * dx + dz * dz <= radiusSquared) output.push(building);
      }
    }
  }

  return output;
}

/** Returns nearby living units only, without scanning building buckets. */
export function queryCombatSpatialUnits<
  Unit extends CombatSpatialUnit,
  Building extends CombatSpatialBuilding,
>(
  index: CombatSpatialIndex<Unit, Building>,
  x: number,
  z: number,
  radius: number,
  output: Unit[] = [],
): Unit[] {
  output.length = 0;

  if (
    !Number.isFinite(x) ||
    !Number.isFinite(z) ||
    (!Number.isFinite(radius) && radius !== Infinity) ||
    radius < 0
  ) {
    return output;
  }

  if (radius === Infinity) {
    for (const unit of index.units) {
      if (unit.hp > 0 && !unit.garrisonedInBuildingId) output.push(unit);
    }
    return output;
  }

  const radiusSquared = radius * radius;
  const minCellX = Math.floor((x - radius) / index.cellSize);
  const maxCellX = Math.floor((x + radius) / index.cellSize);
  const minCellZ = Math.floor((z - radius) / index.cellSize);
  const maxCellZ = Math.floor((z + radius) / index.cellSize);

  for (let cellX = minCellX; cellX <= maxCellX; cellX++) {
    for (let cellZ = minCellZ; cellZ <= maxCellZ; cellZ++) {
      const bucket = index.unitBuckets.get(spatialCellKey(cellX, cellZ));
      if (!bucket) continue;
      for (const unit of bucket) {
        if (unit.hp <= 0 || unit.garrisonedInBuildingId) continue;
        const dx = unit.x - x;
        const dz = unit.z - z;
        if (dx * dx + dz * dz <= radiusSquared) output.push(unit);
      }
    }
  }

  return output;
}

/**
 * Queries combat targets without touching building buckets when the caller
 * explicitly ignores buildings. AI escort/attack-move scans use this path often.
 */
export function queryCombatSpatialTargetCandidates<
  Unit extends CombatSpatialUnit,
  Building extends CombatSpatialBuilding,
>(
  index: CombatSpatialIndex<Unit, Building>,
  x: number,
  z: number,
  radius: number,
  includeBuildings: boolean,
  output: CombatSpatialCandidates<Unit, Building> = { units: [], buildings: [] },
): CombatSpatialCandidates<Unit, Building> {
  if (includeBuildings) {
    return queryCombatSpatialIndex(index, x, z, radius, output);
  }

  queryCombatSpatialUnits(index, x, z, radius, output.units);
  output.buildings.length = 0;
  return output;
}

/**
 * Collects units affected by a localized building aura. The combat index excludes
 * garrisoned units by design, so nearby host buildings and transport carriers are
 * also inspected and their sheltered units are merged back into the same result.
 * Caller-owned scratch buffers keep this safe for repeated simulation-step use.
 */
export function queryCombatAuraUnits<
  Unit extends CombatSpatialUnit & {
    transportCargoIds?: readonly string[];
  },
  Building extends CombatSpatialBuilding & {
    garrisonedUnitIds?: readonly string[];
  },
>(
  index: CombatSpatialIndex<Unit, Building>,
  unitById: ReadonlyMap<string, Unit>,
  x: number,
  z: number,
  radius: number,
  output: Unit[],
  unitCandidatesScratch: Unit[],
  buildingCandidatesScratch: Building[],
  includedIdsScratch: Set<string>,
): Unit[] {
  output.length = 0;
  unitCandidatesScratch.length = 0;
  buildingCandidatesScratch.length = 0;
  includedIdsScratch.clear();

  if (
    !Number.isFinite(x) ||
    !Number.isFinite(z) ||
    !Number.isFinite(radius) ||
    radius < 0
  ) return output;

  // Keep the one-cell halo: the spatial snapshot can be one movement update
  // behind a unit/host, and garrisoned entities inherit their host position.
  const broadRadius = radius + index.cellSize;
  const radiusSquared = radius * radius;
  const broadRadiusSquared = broadRadius * broadRadius;

  if (!Number.isFinite(broadRadius) || !Number.isFinite(broadRadiusSquared)) {
    // Preserve the existing infinite-range fallback for extreme finite inputs.
    queryCombatSpatialUnits(index, x, z, Infinity, unitCandidatesScratch);
    queryCombatSpatialBuildings(index, x, z, Infinity, buildingCandidatesScratch);
  } else {
    // Units and possible garrison hosts share the same cell rectangle. Visiting
    // both buckets together avoids two complete Map/cell traversals per shrine.
    const minCellX = Math.floor((x - broadRadius) / index.cellSize);
    const maxCellX = Math.floor((x + broadRadius) / index.cellSize);
    const minCellZ = Math.floor((z - broadRadius) / index.cellSize);
    const maxCellZ = Math.floor((z + broadRadius) / index.cellSize);

    for (let cellX = minCellX; cellX <= maxCellX; cellX++) {
      for (let cellZ = minCellZ; cellZ <= maxCellZ; cellZ++) {
        const key = spatialCellKey(cellX, cellZ);
        const unitBucket = index.unitBuckets.get(key);
        if (unitBucket) {
          for (const unit of unitBucket) {
            if (unit.hp <= 0 || unit.garrisonedInBuildingId) continue;
            const dx = unit.x - x;
            const dz = unit.z - z;
            if (dx * dx + dz * dz <= broadRadiusSquared) {
              unitCandidatesScratch.push(unit);
            }
          }
        }

        const buildingBucket = index.buildingBuckets.get(key);
        if (buildingBucket) {
          for (const building of buildingBucket) {
            if (building.hp <= 0) continue;
            const dx = building.x - x;
            const dz = building.z - z;
            if (dx * dx + dz * dz <= broadRadiusSquared) {
              buildingCandidatesScratch.push(building);
            }
          }
        }
      }
    }
  }

  for (const candidate of unitCandidatesScratch) {
    appendCombatAuraUnitIfInRange(
      candidate,
      x,
      z,
      radiusSquared,
      output,
      includedIdsScratch,
    );

    // Transport cargo follows the carrier's position but is intentionally
    // absent from normal combat queries while garrisoned.
    const cargoIds = candidate.transportCargoIds;
    if (!cargoIds?.length) continue;
    for (const cargoId of cargoIds) {
      const cargo = unitById.get(cargoId);
      if (cargo?.garrisonedInBuildingId === `transport:${candidate.id}`) {
        appendCombatAuraUnitIfInRange(
          cargo,
          x,
          z,
          radiusSquared,
          output,
          includedIdsScratch,
        );
      }
    }
  }

  for (const host of buildingCandidatesScratch) {
    const garrisonIds = host.garrisonedUnitIds;
    if (!garrisonIds?.length) continue;
    for (const unitId of garrisonIds) {
      const garrisoned = unitById.get(unitId);
      if (garrisoned?.garrisonedInBuildingId === host.id) {
        appendCombatAuraUnitIfInRange(
          garrisoned,
          x,
          z,
          radiusSquared,
          output,
          includedIdsScratch,
        );
      }
    }
  }

  return output;
}

function appendCombatAuraUnitIfInRange<Unit extends CombatSpatialUnit>(
  unit: Unit | undefined,
  x: number,
  z: number,
  radiusSquared: number,
  output: Unit[],
  includedIds: Set<string>,
): void {
  if (
    !unit ||
    !(unit.hp > 0) ||
    !Number.isFinite(unit.x) ||
    !Number.isFinite(unit.z)
  ) return;
  const dx = unit.x - x;
  const dz = unit.z - z;
  if (dx * dx + dz * dz > radiusSquared || includedIds.has(unit.id)) return;
  includedIds.add(unit.id);
  output.push(unit);
}
