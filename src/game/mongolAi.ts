export type MongolOvooMode = 'yam_relay' | 'sacred_extraction';

export interface MongolNearbyUnit {
  hp: number;
  x: number;
  z: number;
  garrisonedInBuildingId?: string;
}

/** Returns true only for a living, ungarrisoned hostile unit inside the Ovoo's threat radius. */
export function hasNearbyHostileUnit<T extends MongolNearbyUnit>(
  center: { x: number; z: number },
  units: readonly T[],
  isHostile: (unit: T) => boolean,
  radius = 18,
): boolean {
  if (
    !Number.isFinite(center.x) ||
    !Number.isFinite(center.z) ||
    !Number.isFinite(radius) ||
    radius < 0
  ) {
    return false;
  }

  const radiusSquared = radius * radius;
  return units.some((unit) => {
    if (
      unit.hp <= 0 ||
      unit.garrisonedInBuildingId ||
      !Number.isFinite(unit.x) ||
      !Number.isFinite(unit.z) ||
      !isHostile(unit)
    ) {
      return false;
    }
    const dx = unit.x - center.x;
    const dz = unit.z - center.z;
    return dx * dx + dz * dz <= radiusSquared;
  });
}

export interface MongolOvooPolicyInput {
  currentMode: MongolOvooMode;
  hasNearbyHostiles: boolean;
  hasNearbyMine: boolean;
  hasActiveProduction: boolean;
  hasWoundedArmy: boolean;
  hasNearbyFriendlyArmy: boolean;
  hornCooldown: number;
}

export interface MongolOvooPolicy {
  desiredMode: MongolOvooMode;
  shouldChangeMode: boolean;
  shouldTriggerWarHorn: boolean;
}

/**
 * Threats, nearby production, and wounded troops take priority over passive extraction.
 * The war horn is reserved for a real nearby threat with friendly troops in its aura.
 */
export function evaluateMongolOvooPolicy(input: MongolOvooPolicyInput): MongolOvooPolicy {
  let desiredMode = input.currentMode;
  const wantsYamRelay =
    input.hasNearbyHostiles || input.hasActiveProduction || input.hasWoundedArmy;

  if (wantsYamRelay) {
    desiredMode = 'yam_relay';
  } else if (input.hasNearbyMine) {
    desiredMode = 'sacred_extraction';
  }

  const cooldownReady = Number.isFinite(input.hornCooldown) && input.hornCooldown <= 0;
  return {
    desiredMode,
    shouldChangeMode: desiredMode !== input.currentMode,
    shouldTriggerWarHorn:
      input.hasNearbyHostiles && input.hasNearbyFriendlyArmy && cooldownReady,
  };
}


/** A Mangudai is a mounted archer: include it in the Mongol ranged support roster despite its cavalry category. */
export function isMongolRangedSupportUnit(unitDefId: string, unitCategory: string): boolean {
  return unitCategory === 'ranged' || unitDefId === 'mongol_mangudai';
}

/**
 * Mongol ranged formations use a small shaman support core rather than training only Mangudai.
 * One shaman per six ranged troops, capped at two, keeps area control useful without flooding the queue.
 */
export function shouldTrainMongolShaman(rangedUnitCount: number, currentShamanCount: number): boolean {
  const ranged = Math.max(0, Math.floor(Number.isFinite(rangedUnitCount) ? rangedUnitCount : 0));
  const shamans = Math.max(0, Math.floor(Number.isFinite(currentShamanCount) ? currentShamanCount : 0));
  const desiredShamans = Math.min(2, Math.floor(ranged / 6));
  return shamans < desiredShamans;
}


/** Keep a light Steppe Lancer wing in the cavalry roster: roughly one Lancer per three mounted troops, capped at four. */
export function shouldTrainMongolLancer(currentLancerCount: number, currentKeshikCount: number): boolean {
  const lancers = Math.max(0, Math.floor(Number.isFinite(currentLancerCount) ? currentLancerCount : 0));
  const keshiks = Math.max(0, Math.floor(Number.isFinite(currentKeshikCount) ? currentKeshikCount : 0));
  const desiredLancers = Math.min(4, Math.floor((lancers + keshiks + 2) / 3));
  return lancers < desiredLancers;
}


export interface MongolNearbyMine {
  x: number;
  z: number;
  amount: number;
  resourceType: string;
}

export interface MongolOvooNearbyCenter {
  id: string;
  x: number;
  z: number;
}

export interface MongolOvooNearbyProductionBuilding {
  id: string;
  x: number;
  z: number;
  queue: { length: number };
  activeTechId?: string | null;
}

export interface MongolOvooNearbyArmyUnit extends MongolNearbyUnit {
  maxHp: number;
}

export interface MongolOvooNearbyState<Node> {
  nearbyMine: Node | null;
  hasActiveProduction: boolean;
  hasWoundedArmy: boolean;
  hasNearbyFriendlyArmy: boolean;
}

/**
 * Returns the first live gold/stone node within the Ovoo's radius. Source
 * order is significant because extraction uses the first qualifying deposit.
 */
export function findNearbyMongolMine<Node extends MongolNearbyMine>(
  nodes: readonly Node[],
  center: { x: number; z: number },
  radius = 14,
): Node | null {
  if (
    !Number.isFinite(center.x) ||
    !Number.isFinite(center.z) ||
    Number.isNaN(radius) ||
    radius < 0
  ) return null;

  for (const node of nodes) {
    if (
      !(node.amount > 0) ||
      (node.resourceType !== 'gold' && node.resourceType !== 'stone')
    ) continue;
    const distance = Math.sqrt(
      (node.x - center.x) * (node.x - center.x) +
      (node.z - center.z) * (node.z - center.z),
    );
    if (distance <= radius) return node;
  }
  return null;
}

/**
 * Gathers the nearby mine, production, wounded-army and friendly-army facts
 * needed by an AI Ovoo decision. The two military-presence checks share one
 * scan, rather than independently traversing the army for the same center.
 */
export function scanMongolOvooNearbyState<
  Node extends MongolNearbyMine,
  Building extends MongolOvooNearbyProductionBuilding,
  Unit extends MongolOvooNearbyArmyUnit,
>(
  center: MongolOvooNearbyCenter,
  nodes: readonly Node[],
  buildings: readonly Building[],
  army: readonly Unit[],
): MongolOvooNearbyState<Node> {
  const nearbyMine = findNearbyMongolMine(nodes, center, 14);

  let hasActiveProduction = false;
  for (const building of buildings) {
    if (
      building.id === center.id ||
      !(building.queue.length > 0 || !!building.activeTechId)
    ) continue;
    const distance = Math.sqrt(
      (building.x - center.x) * (building.x - center.x) +
      (building.z - center.z) * (building.z - center.z),
    );
    if (distance <= 16) {
      hasActiveProduction = true;
      break;
    }
  }

  let hasWoundedArmy = false;
  let hasNearbyFriendlyArmy = false;
  for (const unit of army) {
    if (!(unit.hp > 0) || unit.garrisonedInBuildingId) continue;
    const distance = Math.sqrt(
      (unit.x - center.x) * (unit.x - center.x) +
      (unit.z - center.z) * (unit.z - center.z),
    );
    if (!hasWoundedArmy && unit.hp < unit.maxHp * 0.85 && distance <= 13.5) {
      hasWoundedArmy = true;
    }
    if (!hasNearbyFriendlyArmy && distance <= 16) {
      hasNearbyFriendlyArmy = true;
    }
    if (hasWoundedArmy && hasNearbyFriendlyArmy) break;
  }

  return {
    nearbyMine,
    hasActiveProduction,
    hasWoundedArmy,
    hasNearbyFriendlyArmy,
  };
}
