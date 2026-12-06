/**
 * Returns the largest world-space axis scale represented by a Three.js
 * Matrix4 element array. This matches Matrix4.getMaxScaleOnAxis() without
 * requiring a world-transform decomposition or allocating a Vector3.
 *
 * Matrix columns (0..2, 4..6, 8..10) include parent, rotation, scale and
 * mirrored transforms, so the result remains correct for nested model roots.
 */
/**
 * Converts camera vertical FOV and viewport height into the focal-pixel
 * multiplier shared by projected-size LOD checks.
 */
export function getLodFocalPixels(viewportHeight: number, effectiveFovDegrees: number): number {
  const safeHeight = Math.max(1, viewportHeight);
  return safeHeight / (2 * Math.tan((effectiveFovDegrees * Math.PI / 180) * 0.5));
}

export function getMaxWorldScaleFromMatrixElements(elements: ArrayLike<number>): number {
  const scaleXSquared =
    elements[0] * elements[0] +
    elements[1] * elements[1] +
    elements[2] * elements[2];
  const scaleYSquared =
    elements[4] * elements[4] +
    elements[5] * elements[5] +
    elements[6] * elements[6];
  const scaleZSquared =
    elements[8] * elements[8] +
    elements[9] * elements[9] +
    elements[10] * elements[10];
  return Math.sqrt(Math.max(scaleXSquared, scaleYSquared, scaleZSquared));
}
