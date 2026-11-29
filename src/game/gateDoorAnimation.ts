/** Returns true when a gate leaf is settled and needs no further damping updates. */
export function isGateDoorRotationSettled(
  currentRotation: number,
  targetRotation: number,
  tolerance = 0.0005,
): boolean {
  return (
    Number.isFinite(currentRotation) &&
    Number.isFinite(targetRotation) &&
    Number.isFinite(tolerance) &&
    tolerance >= 0 &&
    Math.abs(currentRotation - targetRotation) <= tolerance
  );
}
