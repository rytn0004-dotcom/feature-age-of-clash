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

export interface BuildingVisualInputSnapshot {
  isConstructed: boolean | null;
  buildProgress: number;
  hp: number;
  maxHp: number;
}

/** Forces the first rendered state to be computed, then tracks only meaningful input changes. */
export function createBuildingVisualInputSnapshot(): BuildingVisualInputSnapshot {
  return {
    isConstructed: null,
    buildProgress: Number.NaN,
    hp: Number.NaN,
    maxHp: Number.NaN,
  };
}

/** Updates one building's scalar input snapshot without allocating a per-step result. */
export function updateBuildingVisualInputSnapshot(
  snapshot: BuildingVisualInputSnapshot,
  isConstructed: boolean,
  buildProgress: number,
  hp: number,
  maxHp: number,
): boolean {
  const changed =
    snapshot.isConstructed !== isConstructed ||
    snapshot.buildProgress !== buildProgress ||
    snapshot.hp !== hp ||
    snapshot.maxHp !== maxHp;

  snapshot.isConstructed = isConstructed;
  snapshot.buildProgress = buildProgress;
  snapshot.hp = hp;
  snapshot.maxHp = maxHp;
  return changed;
}


export type ConstructionActionMode = 'build' | 'repair' | 'wall-repair';

export interface ConstructionActionLabelCache {
  buildingId?: string;
  mode?: ConstructionActionMode;
  percent?: number;
  label?: string;
}

/** Allocated once per active builder; keeps unchanged construction HUD text stable. */
export function createConstructionActionLabelCache(): ConstructionActionLabelCache {
  return {};
}

/**
 * Reuses the previous label while the worker remains on the same building,
 * work mode and displayed percentage. Building names are formatted only when
 * one of those display inputs changes, rather than once per simulation step.
 */
export function updateConstructionActionLabel(
  cache: ConstructionActionLabelCache,
  buildingId: string,
  buildingName: string,
  mode: ConstructionActionMode,
  percent: number,
): string {
  if (
    cache.buildingId === buildingId &&
    cache.mode === mode &&
    cache.percent === percent &&
    typeof cache.label === 'string'
  ) return cache.label;

  const firstSpace = buildingName.indexOf(' ');
  const shortName = firstSpace < 0 ? buildingName : buildingName.slice(0, firstSpace);
  const label = mode === 'wall-repair'
    ? `🧱 修復城牆 (${percent}%)`
    : mode === 'repair'
      ? `🔧 修復${shortName} (${percent}%)`
      : `🔨 建造${shortName} (${percent}%)`;

  cache.buildingId = buildingId;
  cache.mode = mode;
  cache.percent = percent;
  cache.label = label;
  return label;
}
