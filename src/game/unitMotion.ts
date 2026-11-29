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
