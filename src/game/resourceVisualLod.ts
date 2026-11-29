export interface ResourceVisualLodCameraSnapshot {
  x: number;
  y: number;
  z: number;
  effectiveFov: number;
  viewportHeight: number;
}

/** Creates an invalid snapshot so the first resource-LOD pass always runs. */
export function createResourceVisualLodCameraSnapshot(): ResourceVisualLodCameraSnapshot {
  return {
    x: Number.NaN,
    y: Number.NaN,
    z: Number.NaN,
    effectiveFov: Number.NaN,
    viewportHeight: Number.NaN,
  };
}

/**
 * Updates the camera signature in place and reports whether camera-dependent
 * static resource visuals need another LOD/shadow pass. No per-frame allocation.
 */
export function updateResourceVisualLodCameraSnapshot(
  snapshot: ResourceVisualLodCameraSnapshot,
  x: number,
  y: number,
  z: number,
  effectiveFov: number,
  viewportHeight: number,
): boolean {
  const changed =
    snapshot.x !== x ||
    snapshot.y !== y ||
    snapshot.z !== z ||
    snapshot.effectiveFov !== effectiveFov ||
    snapshot.viewportHeight !== viewportHeight;

  snapshot.x = x;
  snapshot.y = y;
  snapshot.z = z;
  snapshot.effectiveFov = effectiveFov;
  snapshot.viewportHeight = viewportHeight;
  return changed;
}
