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

  // Moving units commonly reuse the exact same world destination for many
  // consecutive steps. Skip all distance arithmetic in that dominant case.
  if (currentX === goalX && currentZ === goalZ) return false;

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


/** Equivalent to Math.hypot(ax - bx, az - bz) <= radius without a square root on the common path. */
export function isWithinRadius2D(
  ax: number,
  az: number,
  bx: number,
  bz: number,
  radius: number,
): boolean {
  if (radius < 0 || Number.isNaN(radius)) return false;
  const dx = ax - bx;
  const dz = az - bz;
  const distanceSquared = dx * dx + dz * dz;
  const radiusSquared = radius * radius;
  if (Number.isNaN(distanceSquared)) return false;
  if (Number.isFinite(distanceSquared) && Number.isFinite(radiusSquared)) {
    const slack = Math.max(1, radiusSquared) * Number.EPSILON * 4;
    if (distanceSquared < radiusSquared - slack) return true;
    if (distanceSquared > radiusSquared + slack) return false;
  }
  return Math.hypot(dx, dz) <= radius;
}

/** Equivalent to Math.hypot(ax - bx, az - bz) > radius without a square root on the common path. */
export function isBeyondRadius2D(
  ax: number,
  az: number,
  bx: number,
  bz: number,
  radius: number,
): boolean {
  if (Number.isNaN(radius)) return false;
  const dx = ax - bx;
  const dz = az - bz;
  const distanceSquared = dx * dx + dz * dz;
  const radiusSquared = radius * radius;
  if (Number.isNaN(distanceSquared)) return false;
  if (radius < 0) return true;
  if (Number.isFinite(distanceSquared) && Number.isFinite(radiusSquared)) {
    const slack = Math.max(1, radiusSquared) * Number.EPSILON * 4;
    if (distanceSquared > radiusSquared + slack) return true;
    if (distanceSquared < radiusSquared - slack) return false;
  }
  return Math.hypot(dx, dz) > radius;
}


/** Equivalent to Math.hypot(ax - bx, az - bz) < radius without a square root on the common path. */
export function isInsideRadius2D(
  ax: number,
  az: number,
  bx: number,
  bz: number,
  radius: number,
): boolean {
  if (radius <= 0 || Number.isNaN(radius)) return false;
  const dx = ax - bx;
  const dz = az - bz;
  const distanceSquared = dx * dx + dz * dz;
  const radiusSquared = radius * radius;
  if (Number.isNaN(distanceSquared)) return false;
  if (Number.isFinite(distanceSquared) && Number.isFinite(radiusSquared)) {
    const slack = Math.max(1, radiusSquared) * Number.EPSILON * 4;
    if (distanceSquared < radiusSquared - slack) return true;
    if (distanceSquared > radiusSquared + slack) return false;
  }
  return Math.hypot(dx, dz) < radius;
}

/** Equivalent to Math.hypot(ax - bx, az - bz) >= radius without a square root on the common path. */
export function isAtLeastRadius2D(
  ax: number,
  az: number,
  bx: number,
  bz: number,
  radius: number,
): boolean {
  if (Number.isNaN(radius)) return false;
  const dx = ax - bx;
  const dz = az - bz;
  const distanceSquared = dx * dx + dz * dz;
  if (Number.isNaN(distanceSquared)) return false;
  if (radius < 0) return true;
  const radiusSquared = radius * radius;
  if (Number.isFinite(distanceSquared) && Number.isFinite(radiusSquared)) {
    const slack = Math.max(1, radiusSquared) * Number.EPSILON * 4;
    if (distanceSquared > radiusSquared + slack) return true;
    if (distanceSquared < radiusSquared - slack) return false;
  }
  return Math.hypot(dx, dz) >= radius;
}


/**
 * Compares two points' distances from an origin without routinely taking square roots.
 * Values close enough that floating-point rounding could change ordering fall back
 * to Math.hypot, preserving the legacy tie and near-tie behavior.
 */
export function compareDistance2D(
  firstX: number,
  firstZ: number,
  secondX: number,
  secondZ: number,
  originX: number,
  originZ: number,
): -1 | 0 | 1 {
  const firstDx = firstX - originX;
  const firstDz = firstZ - originZ;
  const secondDx = secondX - originX;
  const secondDz = secondZ - originZ;
  const firstSquared = firstDx * firstDx + firstDz * firstDz;
  const secondSquared = secondDx * secondDx + secondDz * secondDz;

  if (Number.isFinite(firstSquared) && Number.isFinite(secondSquared)) {
    const slack =
      Math.max(1, firstSquared, secondSquared) * Number.EPSILON * 8;
    if (firstSquared < secondSquared - slack) return -1;
    if (firstSquared > secondSquared + slack) return 1;
  }

  const firstDistance = Math.hypot(firstDx, firstDz);
  const secondDistance = Math.hypot(secondDx, secondDz);
  return firstDistance < secondDistance ? -1 : firstDistance > secondDistance ? 1 : 0;
}
