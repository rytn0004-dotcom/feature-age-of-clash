export const COMPLETED_BUILDING_VISUAL_SETTLE_THRESHOLD = 0.005;

/** Incomplete structures animate continuously; completed structures refresh only until settled. */
export function shouldUpdateCompletedBuildingConstructionVisual(
  isConstructed: boolean,
  visualIsStable: boolean,
  hammerImpulse: number,
): boolean {
  if (!isConstructed || !visualIsStable) return true;
  return Number.isFinite(hammerImpulse) && hammerImpulse > COMPLETED_BUILDING_VISUAL_SETTLE_THRESHOLD;
}

/** A completed model is stable only after its final construction impulse is visually settled. */
export function isCompletedBuildingConstructionVisualStable(
  isConstructed: boolean,
  hammerImpulse: number,
): boolean {
  return isConstructed &&
    (!Number.isFinite(hammerImpulse) || hammerImpulse <= COMPLETED_BUILDING_VISUAL_SETTLE_THRESHOLD);
}
