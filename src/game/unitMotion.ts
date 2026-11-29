export interface MutableUnitVelocity {
  velocity: {
    x: number;
    z: number;
  };
}

/**
 * Updates an existing unit velocity vector in place.
 * Simulation calls this on every step, so retaining the vector avoids
 * allocating a short-lived object for each moving or stationary unit.
 */
export function setUnitVelocity<T extends MutableUnitVelocity>(
  unit: T,
  x: number,
  z: number,
): void {
  unit.velocity.x = x;
  unit.velocity.z = z;
}


/**
 * Tests whether a movement destination has shifted beyond the re-path threshold.
 * Squared-distance rejection handles ordinary frames without Math.hypot; values
 * near the boundary retain the exact original distance comparison.
 */
export function hasMovementGoalShifted(
  currentX: number,
  currentZ: number,
  goalX: number,
  goalZ: number,
  threshold = 1.8,
): boolean {
  if (threshold < 0 || !Number.isFinite(threshold)) {
    return Math.hypot(currentX - goalX, currentZ - goalZ) > threshold;
  }

  const dx = currentX - goalX;
  const dz = currentZ - goalZ;
  const distanceSquared = dx * dx + dz * dz;
  const thresholdSquared = threshold * threshold;
  if (Number.isFinite(distanceSquared) && Number.isFinite(thresholdSquared)) {
    const slack = Math.max(1, thresholdSquared) * Number.EPSILON * 4;
    if (distanceSquared > thresholdSquared + slack) return true;
    if (distanceSquared < thresholdSquared - slack) return false;
  }
  return Math.hypot(dx, dz) > threshold;
}
