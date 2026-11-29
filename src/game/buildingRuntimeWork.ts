export interface BuildingDefenseCapability {
  attack?: number | null;
  canGarrisonAttack?: boolean;
}

/** Unarmed buildings never need the per-step garrison-defense profile calculation. */
export function hasBuildingDefenseCapability(
  definition: BuildingDefenseCapability | null | undefined,
): boolean {
  const attack = definition?.attack;
  return (Number.isFinite(attack) && (attack as number) > 0) || definition?.canGarrisonAttack === true;
}

export interface BuildingDamageVisualSnapshot {
  damageSeverity: number;
  hitFlashActive: boolean;
  sagTiltRad: number;
  emberPulseFrame: number;
}

/** A NaN snapshot forces one initial synchronization for each building mesh. */
export function createBuildingDamageVisualSnapshot(): BuildingDamageVisualSnapshot {
  return {
    damageSeverity: Number.NaN,
    hitFlashActive: false,
    sagTiltRad: Number.NaN,
    emberPulseFrame: Number.NaN,
  };
}

/**
 * Reports whether damage materials/cracks/rig transforms require work.
 * Severe-damage ember flicker stays lively at 20 Hz instead of every simulation substep.
 */
export function shouldUpdateBuildingDamageVisual(
  snapshot: BuildingDamageVisualSnapshot,
  damageSeverity: number,
  hitFlashActive: boolean,
  sagTiltRad: number,
  simulationTime: number,
): boolean {
  const safeSeverity = Number.isFinite(damageSeverity)
    ? Math.max(0, Math.min(1, damageSeverity))
    : 0;
  const safeSag = Number.isFinite(sagTiltRad) ? sagTiltRad : 0;
  const safeTime = Number.isFinite(simulationTime) ? Math.max(0, simulationTime) : 0;
  const emberPulseFrame = safeSeverity > 0.48 && !hitFlashActive
    ? Math.floor(safeTime * 20)
    : -1;
  const changed =
    snapshot.damageSeverity !== safeSeverity ||
    snapshot.hitFlashActive !== hitFlashActive ||
    snapshot.sagTiltRad !== safeSag ||
    snapshot.emberPulseFrame !== emberPulseFrame;

  snapshot.damageSeverity = safeSeverity;
  snapshot.hitFlashActive = hitFlashActive;
  snapshot.sagTiltRad = safeSag;
  snapshot.emberPulseFrame = emberPulseFrame;
  return changed;
}
