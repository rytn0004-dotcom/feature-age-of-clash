export interface UnitMeshRootTarget {
  position: {
    x: number;
    y: number;
    z: number;
    set(x: number, y: number, z: number): unknown;
  };
  visible: boolean;
  userData: {
    unitAnimationAccumulator?: number;
  };
}

export interface UnitRootPresentationSource {
  x: number;
  z: number;
  garrisonedInBuildingId?: string | null;
}

/**
 * Synchronize frame-bound unit root state only when a rendered frame is ready.
 * A garrisoned unit still clears its animation accumulator on every simulation
 * substep so it cannot accumulate a burst of animation time while sheltered.
 */
export function syncUnitMeshRootTransform(
  mesh: UnitMeshRootTarget,
  unit: UnitRootPresentationSource,
  updateFramePresentation: boolean,
): boolean {
  if (unit.garrisonedInBuildingId) {
    mesh.userData.unitAnimationAccumulator = 0;
    if (!updateFramePresentation) return false;
    if (mesh.visible) mesh.visible = false;
    return true;
  }

  if (!updateFramePresentation) return false;
  if (!mesh.visible) mesh.visible = true;
  if (mesh.position.x !== unit.x || mesh.position.y !== 0 || mesh.position.z !== unit.z) {
    mesh.position.set(unit.x, 0, unit.z);
  }
  return true;
}

/** A death effect is consumed later in the same substep, so its root must move immediately. */
export function syncDyingUnitMeshRootTransform(
  mesh: UnitMeshRootTarget,
  x: number,
  z: number,
): void {
  if (mesh.position.x !== x || mesh.position.y !== 0 || mesh.position.z !== z) {
    mesh.position.set(x, 0, z);
  }
}
