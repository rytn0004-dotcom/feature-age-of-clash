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
  let index = 0;
  const write = (value: number) => {
    if (snapshot[index] !== value) changed = true;
    snapshot[index++] = value;
  };

  write(root.position.x);
  write(root.position.y);
  write(root.position.z);
  write(root.quaternion.x);
  write(root.quaternion.y);
  write(root.quaternion.z);
  write(root.quaternion.w);
  write(root.scale.x);
  write(root.scale.y);
  write(root.scale.z);
  write(marker.position.x);
  write(marker.position.y);
  write(marker.position.z);
  write(marker.quaternion.x);
  write(marker.quaternion.y);
  write(marker.quaternion.z);
  write(marker.quaternion.w);
  write(marker.scale.x);
  write(marker.scale.y);
  write(marker.scale.z);
  return changed;
}
