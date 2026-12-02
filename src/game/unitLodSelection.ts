/**
 * Build the set of units that must bypass distance-based visual LOD.
 * Called once per unit-LOD batch so the unit loop performs O(1) membership checks.
 */
export function updateUnitLodHighDetailSet(
  highDetailUnitIds: Set<string>,
  selectedUnitIds: readonly string[],
  inspectedUnitId: string | null,
): Set<string> {
  highDetailUnitIds.clear();
  for (const unitId of selectedUnitIds) highDetailUnitIds.add(unitId);
  if (inspectedUnitId !== null) highDetailUnitIds.add(inspectedUnitId);
  return highDetailUnitIds;
}

/** Creates a standalone high-detail ID set for callers that do not own scratch storage. */
export function createUnitLodHighDetailSet(
  selectedUnitIds: readonly string[],
  inspectedUnitId: string | null,
): ReadonlySet<string> {
  return updateUnitLodHighDetailSet(new Set<string>(), selectedUnitIds, inspectedUnitId);
}

/**
 * Full-rate joint animation is most valuable near the camera. Far units keep
 * their simulation and mesh positions every step, while their visual joints
 * update at a bounded lower cadence. Selected units and active construction
 * can opt out of distance throttling.
 */
export function getUnitAnimationUpdateIntervalSeconds(
  distanceSquared: number,
  forceHighDetail = false,
): number {
  if (forceHighDetail || !Number.isFinite(distanceSquared) || distanceSquared < 0) {
    return 0.05;
  }
  if (distanceSquared <= 28 * 28) return 0.05;
  if (distanceSquared <= 58 * 58) return 0.1;
  return 0.2;
}


/**
 * Stable per-unit animation phase so idle breathing and secondary movement do
 * not look like a synchronized crowd. The seed is derived once per mesh and
 * reused by all procedural animation channels.
 */
export function getUnitAnimationPhaseOffsetSeconds(unitId: string): number {
  let hash = 2166136261;
  for (let index = 0; index < unitId.length; index++) {
    hash = Math.imul(hash ^ unitId.charCodeAt(index), 16777619);
  }
  return ((hash >>> 0) % 997) / 997 * Math.PI * 2;
}

export interface UnitVisualLodSnapshot {
  x: number;
  z: number;
  level: number;
  visualScale: number;
  forceHighDetail: boolean;
  overheadBadgesEnabled: boolean;
  visible: boolean;
}

/** New unit meshes begin dirty so their first LOD pass always initializes all detail flags. */
export function createUnitVisualLodSnapshot(): UnitVisualLodSnapshot {
  return {
    x: Number.NaN,
    z: Number.NaN,
    level: Number.NaN,
    visualScale: Number.NaN,
    forceHighDetail: false,
    overheadBadgesEnabled: false,
    visible: false,
  };
}

/** Updates one mesh's camera-independent LOD inputs without allocating per tick. */
export function updateUnitVisualLodSnapshot(
  snapshot: UnitVisualLodSnapshot,
  x: number,
  z: number,
  level: number,
  visualScale: number,
  forceHighDetail: boolean,
  overheadBadgesEnabled: boolean,
  visible: boolean,
): boolean {
  const changed =
    snapshot.x !== x ||
    snapshot.z !== z ||
    snapshot.level !== level ||
    snapshot.visualScale !== visualScale ||
    snapshot.forceHighDetail !== forceHighDetail ||
    snapshot.overheadBadgesEnabled !== overheadBadgesEnabled ||
    snapshot.visible !== visible;

  snapshot.x = x;
  snapshot.z = z;
  snapshot.level = level;
  snapshot.visualScale = visualScale;
  snapshot.forceHighDetail = forceHighDetail;
  snapshot.overheadBadgesEnabled = overheadBadgesEnabled;
  snapshot.visible = visible;
  return changed;
}
