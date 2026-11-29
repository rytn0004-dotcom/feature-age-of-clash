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
