export const UNIT_DECORATION_SHADOW_MATRIX_DIRTY = 1;
export const UNIT_DECORATION_RING_MATRIX_DIRTY = 2;
export const UNIT_DECORATION_RING_COLOR_DIRTY = 4;

export interface UnitDecorationInstanceSnapshot {
  shadowX: number;
  shadowY: number;
  shadowZ: number;
  shadowScale: number;
  ringY: number;
  ringScale: number;
  colorR: number;
  colorG: number;
  colorB: number;
}

/** Creates one cache entry per instance slot; NaN forces its first upload. */
export function createUnitDecorationInstanceSnapshot(): UnitDecorationInstanceSnapshot {
  return {
    shadowX: Number.NaN,
    shadowY: Number.NaN,
    shadowZ: Number.NaN,
    shadowScale: Number.NaN,
    ringY: Number.NaN,
    ringScale: Number.NaN,
    colorR: Number.NaN,
    colorG: Number.NaN,
    colorB: Number.NaN,
  };
}

/**
 * Updates an instance-slot snapshot in place and returns a bitmask of the
 * GPU attributes that actually changed. No per-frame wrapper allocation.
 */
export function updateUnitDecorationInstanceSnapshot(
  snapshot: UnitDecorationInstanceSnapshot,
  shadowX: number,
  shadowY: number,
  shadowZ: number,
  shadowScale: number,
  ringY: number,
  ringScale: number,
  colorR: number,
  colorG: number,
  colorB: number,
): number {
  let dirty = 0;
  if (
    snapshot.shadowX !== shadowX ||
    snapshot.shadowY !== shadowY ||
    snapshot.shadowZ !== shadowZ ||
    snapshot.shadowScale !== shadowScale
  ) {
    dirty |= UNIT_DECORATION_SHADOW_MATRIX_DIRTY;
  }
  if (
    snapshot.shadowX !== shadowX ||
    snapshot.shadowZ !== shadowZ ||
    snapshot.ringY !== ringY ||
    snapshot.ringScale !== ringScale
  ) {
    dirty |= UNIT_DECORATION_RING_MATRIX_DIRTY;
  }
  if (
    snapshot.colorR !== colorR ||
    snapshot.colorG !== colorG ||
    snapshot.colorB !== colorB
  ) {
    dirty |= UNIT_DECORATION_RING_COLOR_DIRTY;
  }

  snapshot.shadowX = shadowX;
  snapshot.shadowY = shadowY;
  snapshot.shadowZ = shadowZ;
  snapshot.shadowScale = shadowScale;
  snapshot.ringY = ringY;
  snapshot.ringScale = ringScale;
  snapshot.colorR = colorR;
  snapshot.colorG = colorG;
  snapshot.colorB = colorB;
  return dirty;
}


export interface UnitRoleMarkerTransformSource {
  position: { x: number; y: number; z: number };
  quaternion: { x: number; y: number; z: number; w: number };
  scale: { x: number; y: number; z: number };
}

/** A reusable 20-number cache for a root transform composed with its marker-local transform. */
export function createUnitRoleMarkerTransformSnapshot(): Float64Array {
  const snapshot = new Float64Array(20);
  snapshot.fill(Number.NaN);
  return snapshot;
}

/**
 * Compares root and marker transforms without allocating a matrix or wrapper.
 * Returns true when the marker's world matrix must be refreshed.
 */
export function updateUnitRoleMarkerTransformSnapshot(
  snapshot: Float64Array,
  root: UnitRoleMarkerTransformSource,
  marker: UnitRoleMarkerTransformSource,
): boolean {
  let changed = false;

  const rootPositionX = root.position.x;
  if (snapshot[0] !== rootPositionX) changed = true;
  snapshot[0] = rootPositionX;
  const rootPositionY = root.position.y;
  if (snapshot[1] !== rootPositionY) changed = true;
  snapshot[1] = rootPositionY;
  const rootPositionZ = root.position.z;
  if (snapshot[2] !== rootPositionZ) changed = true;
  snapshot[2] = rootPositionZ;

  const rootQuaternionX = root.quaternion.x;
  if (snapshot[3] !== rootQuaternionX) changed = true;
  snapshot[3] = rootQuaternionX;
  const rootQuaternionY = root.quaternion.y;
  if (snapshot[4] !== rootQuaternionY) changed = true;
  snapshot[4] = rootQuaternionY;
  const rootQuaternionZ = root.quaternion.z;
  if (snapshot[5] !== rootQuaternionZ) changed = true;
  snapshot[5] = rootQuaternionZ;
  const rootQuaternionW = root.quaternion.w;
  if (snapshot[6] !== rootQuaternionW) changed = true;
  snapshot[6] = rootQuaternionW;

  const rootScaleX = root.scale.x;
  if (snapshot[7] !== rootScaleX) changed = true;
  snapshot[7] = rootScaleX;
  const rootScaleY = root.scale.y;
  if (snapshot[8] !== rootScaleY) changed = true;
  snapshot[8] = rootScaleY;
  const rootScaleZ = root.scale.z;
  if (snapshot[9] !== rootScaleZ) changed = true;
  snapshot[9] = rootScaleZ;

  const markerPositionX = marker.position.x;
  if (snapshot[10] !== markerPositionX) changed = true;
  snapshot[10] = markerPositionX;
  const markerPositionY = marker.position.y;
  if (snapshot[11] !== markerPositionY) changed = true;
  snapshot[11] = markerPositionY;
  const markerPositionZ = marker.position.z;
  if (snapshot[12] !== markerPositionZ) changed = true;
  snapshot[12] = markerPositionZ;

  const markerQuaternionX = marker.quaternion.x;
  if (snapshot[13] !== markerQuaternionX) changed = true;
  snapshot[13] = markerQuaternionX;
  const markerQuaternionY = marker.quaternion.y;
  if (snapshot[14] !== markerQuaternionY) changed = true;
  snapshot[14] = markerQuaternionY;
  const markerQuaternionZ = marker.quaternion.z;
  if (snapshot[15] !== markerQuaternionZ) changed = true;
  snapshot[15] = markerQuaternionZ;
  const markerQuaternionW = marker.quaternion.w;
  if (snapshot[16] !== markerQuaternionW) changed = true;
  snapshot[16] = markerQuaternionW;

  const markerScaleX = marker.scale.x;
  if (snapshot[17] !== markerScaleX) changed = true;
  snapshot[17] = markerScaleX;
  const markerScaleY = marker.scale.y;
  if (snapshot[18] !== markerScaleY) changed = true;
  snapshot[18] = markerScaleY;
  const markerScaleZ = marker.scale.z;
  if (snapshot[19] !== markerScaleZ) changed = true;
  snapshot[19] = markerScaleZ;

  return changed;
}


/** The same composed-transform cache is also used by buff-ring child meshes. */
export type UnitVisualChildTransformSource = UnitRoleMarkerTransformSource;
export const createUnitVisualChildTransformSnapshot = createUnitRoleMarkerTransformSnapshot;
export const updateUnitVisualChildTransformSnapshot = updateUnitRoleMarkerTransformSnapshot;


export interface UnitWorldMatrixUpdateSource {
  updateWorldMatrix(updateParents: boolean, updateChildren: boolean): void;
}

/**
 * Refresh only the animated unit root and one visual child. A full
 * updateMatrixWorld(true) would walk every mesh, weapon, ornament and
 * animation pivot even though the instance batch needs just this child.
 */
export function updateUnitVisualChildWorldMatrix(
  root: UnitWorldMatrixUpdateSource,
  child: UnitWorldMatrixUpdateSource,
  rootWorldMatrixReady = false,
): void {
  if (!rootWorldMatrixReady) root.updateWorldMatrix(true, false);
  child.updateWorldMatrix(false, false);
}
