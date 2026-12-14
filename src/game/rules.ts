import {
  Resources,
  ResourceType,
  UnitStats,
  GameMod,
  AiCondition,
  AiRule,
  AiAction,
  ResourceNode,
  EntityCommon,
  FactionId,
  MatchParticipant,
  UnitEntity,
  UnitDefinition,
  BuildingEntity,
  AgeLevel,
  ShrineType,
  ContestedPoint,
  TechDefinition,
  UnitCategory,
} from '../types/game';
import { findTechDef, getCappedProductionSpeedMultiplier, getEffectiveProductionDuration, getResourceGatherTechMultiplier } from './civilizations';
import { estimateDeliveredResourcePerMinute } from './economyInsights';
import { isWithinRadius2D, isBeyondRadius2D, isInsideRadius2D, compareDistance2D } from './unitMotion';
import {
  advanceWildlifeGait,
  clampWildlifeDeltaSeconds,
  getWildlifeFacingYaw,
  sanitizeWildlifeVelocity,
  sanitizeWildlifeYaw,
} from './wildlifeFacing';

// Shared deterministic order for small, frequent AI economy loops.
const AI_RESOURCE_TYPES: readonly ResourceType[] = ['food', 'wood', 'gold', 'stone'];
const AI_FOOD_DONOR_ORDER: readonly ResourceType[] = ['stone', 'gold', 'wood'];

export const FIELD_RAM_TECH_ID = 'shared_field_engineering';
export const FIELD_RAM_REQUIRED_INFANTRY = 4;
export const FIELD_RAM_COST: Resources = { food: 0, wood: 140, gold: 60, stone: 0 };
/** Field-assembled battering rams follow the same global production time scale. */
export const FIELD_RAM_ASSEMBLY_BASE_DURATION = 18;
export const FIELD_RAM_ASSEMBLY_DURATION = getEffectiveProductionDuration(FIELD_RAM_ASSEMBLY_BASE_DURATION);

/** Ready-builder estimate for the 4-person project; fewer than 3 cancels assembly. */
export function estimateFieldRamAssemblyDuration(readyBuilderCount: number): number | null {
  const readyCount = Math.floor(Number.isFinite(readyBuilderCount) ? readyBuilderCount : 0);
  if (readyCount < 3) return null;
  return +(FIELD_RAM_ASSEMBLY_DURATION * 4 / readyCount).toFixed(3);
}


export const WALL_REPAIR_COST: Resources = { food: 0, wood: 12, gold: 0, stone: 5 };

/**
 * Builder contribution curve requested for cooperative construction:
 * worker 1 = 1.00; workers 2–5 add 0.75 / 0.60 / 0.50 / 0.50;
 * every worker after the fifth adds a further 0.50.
 *
 * This gives the first builder full value while keeping additional builders
 * useful without allowing them to multiply construction speed linearly.
 */
const INITIAL_CONSTRUCTION_WORKER_CONTRIBUTIONS = [1, 0.75, 0.6, 0.5, 0.5] as const;
const ADDITIONAL_CONSTRUCTION_WORKER_CONTRIBUTION = 0.5;

export function getConstructionWorkerMultiplier(workerCount: number): number {
  const count = Math.max(0, Math.floor(Number.isFinite(workerCount) ? workerCount : 0));
  if (count === 0) return 0;

  const initialCount = Math.min(count, INITIAL_CONSTRUCTION_WORKER_CONTRIBUTIONS.length);
  const initialMultiplier = INITIAL_CONSTRUCTION_WORKER_CONTRIBUTIONS
    .slice(0, initialCount)
    .reduce((total, contribution) => total + contribution, 0);
  const additionalCount = Math.max(0, count - INITIAL_CONSTRUCTION_WORKER_CONTRIBUTIONS.length);
  return +(initialMultiplier + additionalCount * ADDITIONAL_CONSTRUCTION_WORKER_CONTRIBUTION).toFixed(3);
}

/** Returns null when there are no active builders or the inputs are invalid. */
export function estimateConstructionTimeRemaining(
  buildTime: number,
  progress: number,
  workerCount: number,
  constructionSpeedMultiplier = 1
): number | null {
  if (
    !Number.isFinite(buildTime) ||
    buildTime <= 0 ||
    !Number.isFinite(progress) ||
    !Number.isFinite(constructionSpeedMultiplier) ||
    constructionSpeedMultiplier <= 0
  ) {
    return null;
  }
  const workerMultiplier = getConstructionWorkerMultiplier(workerCount);
  if (workerMultiplier <= 0) return null;
  const cappedSpeed = getCappedProductionSpeedMultiplier(constructionSpeedMultiplier);
  const remainingBaseWork = Math.max(0, 1 - Math.max(0, Math.min(1, progress))) * buildTime;
  return getEffectiveProductionDuration(remainingBaseWork, cappedSpeed) / workerMultiplier;
}

/**
 * AI combat units withdraw to friendly garrisons when critically damaged.
 * Ranged troops are protected earlier; siege engines and workers use their
 * own specialist survival/economy routines and are deliberately excluded.
 */
export function shouldAiUnitSeekShelter(
  hp: number,
  maxHp: number,
  category: UnitCategory,
  personality: 'easy' | 'standard' | 'hard' | 'defensive' = 'standard'
): boolean {
  if (
    category === 'worker' ||
    category === 'siege' ||
    !Number.isFinite(hp) ||
    !Number.isFinite(maxHp) ||
    maxHp <= 0
  ) {
    return false;
  }

  const roleThreshold: Partial<Record<UnitCategory, number>> = {
    melee: 0.28,
    ranged: 0.38,
    cavalry: 0.32,
    special: 0.34,
  };
  const personalityScale = personality === 'defensive'
    ? 1.3
    : personality === 'hard'
      ? 0.88
      : personality === 'easy'
        ? 0.82
        : 1;

  return Math.max(0, hp) / maxHp <= (roleThreshold[category] || 0.3) * personalityScale;
}

/** Workers resume their economy immediately; military units stay sheltered until recovered. */
export function shouldAiUnitLeaveShelter(
  hp: number,
  maxHp: number,
  category: UnitCategory,
  recoveryRatio = 0.72
): boolean {
  if (category === 'worker') return true;
  if (!Number.isFinite(hp) || !Number.isFinite(maxHp) || maxHp <= 0) return false;
  const threshold = Number.isFinite(recoveryRatio)
    ? Math.max(0, Math.min(1, recoveryRatio))
    : 0.72;
  return Math.max(0, hp) / maxHp >= threshold;
}
/** A live unit can reserve one shelter slot while it is actively walking to that garrison. */
export interface GarrisonReservationUnit {
  id: string;
  faction: string;
  hp: number;
  state: string;
  targetGarrisonBuildingId?: string;
  garrisonedInBuildingId?: string;
}

/**
 * Checks whether any garrison slots remain without counting every incoming
 * reservation after the building is already full. Common unit arrival checks
 * only need this boolean; callers that need an exact count keep using
 * countPendingGarrisonReservations.
 */
export function hasPendingGarrisonReservationCapacity(
  buildingId: string,
  faction: string,
  units: readonly GarrisonReservationUnit[],
  availableSlots: number,
  excludedUnitIds?: ReadonlySet<string>,
  excludedUnitId?: string,
): boolean {
  if (!Number.isFinite(availableSlots) || availableSlots <= 0) return false;
  const slotLimit = Math.floor(availableSlots);
  if (slotLimit <= 0) return false;

  let count = 0;
  for (const unit of units) {
    if (
      Number.isFinite(unit.hp) &&
      unit.hp > 0 &&
      unit.faction === faction &&
      unit.state === 'garrisoning' &&
      unit.targetGarrisonBuildingId === buildingId &&
      !unit.garrisonedInBuildingId &&
      unit.id !== excludedUnitId &&
      !excludedUnitIds?.has(unit.id)
    ) {
      count++;
      if (count >= slotLimit) return false;
    }
  }
  return true;
}

export function countPendingGarrisonReservations(
  buildingId: string,
  faction: string,
  units: readonly GarrisonReservationUnit[],
  excludedUnitIds?: ReadonlySet<string>,
  excludedUnitId?: string,
): number {
  let count = 0;
  for (const unit of units) {
    if (
      Number.isFinite(unit.hp) &&
      unit.hp > 0 &&
      unit.faction === faction &&
      unit.state === 'garrisoning' &&
      unit.targetGarrisonBuildingId === buildingId &&
      !unit.garrisonedInBuildingId &&
      unit.id !== excludedUnitId &&
      !excludedUnitIds?.has(unit.id)
    ) {
      count++;
    }
  }
  return count;
}

/**
 * Aggregate live incoming shelter reservations in one pass rather than scanning
 * the full faction roster once for every garrison-capable building.
 * The caller owns and reuses the output map across sequential AI decisions.
 */
export function countPendingGarrisonReservationsByBuilding(
  faction: string,
  units: readonly GarrisonReservationUnit[],
  output: Map<string, number>,
): Map<string, number> {
  output.clear();
  if (!faction) return output;

  for (const unit of units) {
    const buildingId = unit.targetGarrisonBuildingId;
    if (
      !buildingId ||
      !Number.isFinite(unit.hp) ||
      unit.hp <= 0 ||
      unit.faction !== faction ||
      unit.state !== 'garrisoning' ||
      unit.garrisonedInBuildingId
    ) continue;

    output.set(buildingId, (output.get(buildingId) || 0) + 1);
  }
  return output;
}

/** Remaining capacity after both occupants and live incoming reservations are accounted for. */
export function getAvailableGarrisonSlots(
  maxCapacity: number,
  occupiedCount: number,
  incomingCount = 0
): number {
  if (!Number.isFinite(maxCapacity) || maxCapacity <= 0) return 0;
  const capacity = Math.floor(maxCapacity);
  const occupied = Number.isFinite(occupiedCount)
    ? Math.max(0, Math.floor(occupiedCount))
    : capacity;
  const incoming = Number.isFinite(incomingCount)
    ? Math.max(0, Math.floor(incomingCount))
    : capacity;
  return Math.max(0, capacity - occupied - incoming);
}

export interface GarrisonShelterCandidate {
  id: string;
  x: number;
  z: number;
  freeSlots: number;
  /** Optional source order used by the player Town Bell to preserve roster-order ties. */
  order?: number;
}

export interface GarrisonedWorkerShelterBuildingCandidate {
  faction: string;
  hp: number;
  isConstructed: boolean;
  garrisonedUnitIds?: readonly string[];
}

export interface GarrisonedWorkerShelterUnitCandidate {
  hp: number;
  unitDef: { category: string };
}

/**
 * Collects buildings containing living workers in one roster pass.
 * The output also retains workers in damaged/unfinished buildings so a bell
 * recall preserves the legacy release behavior; the return value only counts
 * living workers in active (constructed, non-destroyed) shelters.
 */
export function collectFriendlyGarrisonedWorkerShelters<
  Building extends GarrisonedWorkerShelterBuildingCandidate,
  Unit extends GarrisonedWorkerShelterUnitCandidate,
>(
  buildings: readonly Building[],
  faction: string,
  unitById: ReadonlyMap<string, Unit>,
  output: Building[],
): boolean {
  output.length = 0;
  let hasActiveShelteredWorker = false;

  for (const building of buildings) {
    if (building.faction !== faction || !building.garrisonedUnitIds?.length) continue;

    let containsLivingWorker = false;
    for (const unitId of building.garrisonedUnitIds) {
      const unit = unitById.get(unitId);
      if (!unit || unit.hp <= 0 || unit.unitDef.category !== 'worker') continue;
      containsLivingWorker = true;
      break;
    }
    if (!containsLivingWorker) continue;

    output.push(building);
    // Preserve the original comparison behavior, including the NaN edge case.
    if (!(building.hp <= 0) && building.isConstructed) {
      hasActiveShelteredWorker = true;
    }
  }

  return hasActiveShelteredWorker;
}

/** Select the nearest available shelter in linear time, with stable ID tie-breaking. */
export function selectNearestGarrisonShelter<T extends GarrisonShelterCandidate>(
  x: number,
  z: number,
  candidates: readonly T[]
): T | null {
  if (!Number.isFinite(x) || !Number.isFinite(z)) return null;

  let best: T | null = null;
  let bestDistanceSq = Number.POSITIVE_INFINITY;
  for (const candidate of candidates) {
    if (
      candidate.freeSlots <= 0 ||
      !Number.isFinite(candidate.x) ||
      !Number.isFinite(candidate.z)
    ) {
      continue;
    }
    const dx = candidate.x - x;
    const dz = candidate.z - z;
    const distanceSq = dx * dx + dz * dz;
    if (!Number.isFinite(distanceSq)) continue;

    const candidateOrder = Number.isFinite(candidate.order) ? candidate.order : undefined;
    const bestOrder = best && Number.isFinite(best.order) ? best.order : undefined;
    const winsTie = candidateOrder !== undefined && bestOrder !== undefined
      ? candidateOrder < bestOrder
      : !best || candidate.id < best.id;

    if (distanceSq < bestDistanceSq || (distanceSq === bestDistanceSq && winsTie)) {
      best = candidate;
      bestDistanceSq = distanceSq;
    }
  }
  return best;
}

export const WALL_BREACH_HP_RATIO = 0.32;
export const WALL_TOWER_LINK_RANGE = 5.8;

/** A siege hit opens a repairable breach once a wall segment falls below its structural threshold. */
export function shouldBreachWallAfterSiegeHit(
  building: Pick<BuildingEntity, 'buildingDef' | 'hp' | 'maxHp' | 'wallBreached'>
): boolean {
  return (
    !!building.buildingDef.isWall &&
    !building.wallBreached &&
    building.hp > 0 &&
    building.hp <= building.maxHp * WALL_BREACH_HP_RATIO
  );
}

/** A completed friendly watchtower reinforces nearby wall sections and gates. */
export function isWallLinkedToTower(
  wall: Pick<BuildingEntity, 'buildingType' | 'buildingDef' | 'faction' | 'x' | 'z' | 'hp' | 'isConstructed' | 'wallBreached' | 'gateOpen'>,
  buildings: readonly Pick<BuildingEntity, 'buildingType' | 'faction' | 'x' | 'z' | 'hp' | 'isConstructed'>[]
): boolean {
  if (!wall.buildingDef.isWall || wall.hp <= 0 || !wall.isConstructed || wall.wallBreached || (wall.buildingType === 'gate' && wall.gateOpen)) return false;
  return buildings.some(
    (building) =>
      building.buildingType === 'tower' &&
      building.faction === wall.faction &&
      building.hp > 0 &&
      building.isConstructed &&
      isWithinRadius2D(wall.x, wall.z, building.x, building.z, WALL_TOWER_LINK_RANGE)
  );
}

export const WALL_SEGMENT_SPACING = 2.7;

export interface WallChainPoint {
  x: number;
  z: number;
}

export interface WallSegmentPlacement extends WallChainPoint {
  rotationY: number;
  sectionIndex: number;
}

/**
 * Converts one fixed wall section into oriented modular wall pieces.
 * Keeping this operation section-local lets the live preview cache completed
 * sections and only recalculate the endpoint section while the pointer moves.
 */
export function layoutWallChainSection(
  start: WallChainPoint,
  end: WallChainPoint,
  sectionIndex = 0,
  maxSpacing = WALL_SEGMENT_SPACING,
  reusablePlacements?: WallSegmentPlacement[],
): WallSegmentPlacement[] {
  const placements = reusablePlacements ?? [];
  if (
    !Number.isFinite(start.x) ||
    !Number.isFinite(start.z) ||
    !Number.isFinite(end.x) ||
    !Number.isFinite(end.z) ||
    !Number.isFinite(maxSpacing) ||
    maxSpacing <= 0
  ) {
    placements.length = 0;
    return placements;
  }

  const dx = end.x - start.x;
  const dz = end.z - start.z;
  const length = Math.hypot(dx, dz);
  if (!Number.isFinite(length) || length < 0.75) {
    placements.length = 0;
    return placements;
  }

  const count = Math.max(1, Math.ceil(length / maxSpacing));
  const rotationY = -Math.atan2(dz, dx);
  for (let index = 0; index < count; index++) {
    const t = (index + 0.5) / count;
    const placement = placements[index] ?? { x: 0, z: 0, rotationY: 0, sectionIndex };
    placement.x = start.x + dx * t;
    placement.z = start.z + dz * t;
    placement.rotationY = rotationY;
    placement.sectionIndex = sectionIndex;
    placements[index] = placement;
  }
  placements.length = count;
  return placements;
}

/**
 * Converts clicked wall corners into oriented modular wall pieces.
 * Each section is evenly subdivided so the 2.85-unit wall mesh slightly overlaps its neighbours.
 */
export function layoutWallChain(
  points: readonly WallChainPoint[],
  maxSpacing = WALL_SEGMENT_SPACING
): WallSegmentPlacement[] {
  if (points.length < 2 || !Number.isFinite(maxSpacing) || maxSpacing <= 0) return [];

  const placements: WallSegmentPlacement[] = [];
  for (let sectionIndex = 0; sectionIndex < points.length - 1; sectionIndex++) {
    placements.push(
      ...layoutWallChainSection(points[sectionIndex], points[sectionIndex + 1], sectionIndex, maxSpacing),
    );
  }
  return placements;
}

/** Wall costs scale by the number of modular segments, not by the number of clicks. */
export function calculateWallChainCost(segmentCount: number, costPerSegment: Resources): Resources {
  const count = Math.max(0, Math.floor(Number.isFinite(segmentCount) ? segmentCount : 0));
  return {
    food: (costPerSegment.food || 0) * count,
    wood: (costPerSegment.wood || 0) * count,
    gold: (costPerSegment.gold || 0) * count,
    stone: (costPerSegment.stone || 0) * count,
  };
}

/**
 * Per-second income from a captured strategic shrine.
 * The three shrine identities deliberately trade food, timber, gold and stone.
 */
export function getShrineIncome(type: ShrineType, blessingActive: boolean): Resources {
  if (type === 'harvest') {
    return { food: blessingActive ? 3 : 2, wood: 2, gold: 0, stone: 0 };
  }
  if (type === 'forge') {
    return { food: 0, wood: 0, gold: blessingActive ? 3 : 2, stone: blessingActive ? 3 : 2 };
  }
  return { food: 0, wood: blessingActive ? 2 : 1, gold: blessingActive ? 4 : 3, stone: 0 };
}

export function getShrineBlessingHoldTime(type: ShrineType): number {
  return type === 'forge' ? 16 : type === 'war' ? 18 : 24;
}

/**
 * Checks if current resources can cover cost.
 */
export function canAfford(current: Resources, cost: Resources): boolean {
  return (
    current.food >= (cost.food || 0) &&
    current.wood >= (cost.wood || 0) &&
    current.gold >= (cost.gold || 0) &&
    current.stone >= (cost.stone || 0)
  );
}

/** Shared age gate used by player, AI, construction and unit production paths. */
export function isAgeUnlocked(requiredAge: AgeLevel | undefined, currentAge: AgeLevel | number): boolean {
  return requiredAge === undefined || currentAge >= requiredAge;
}

/** Centralized field-ram requirements shared by gameplay and the HUD. */
export function canAssembleFieldRam(
  currentAge: AgeLevel | number,
  researchedTechIds: readonly string[],
  eligibleInfantryCount: number,
  resources: Resources
): { ok: boolean; reason?: string } {
  if (!isAgeUnlocked(2, currentAge)) {
    return { ok: false, reason: '🔒 野戰工程隊需要時代 II' };
  }
  if (!researchedTechIds.includes(FIELD_RAM_TECH_ID)) {
    return { ok: false, reason: '🔒 請先在兵營研發「野戰工程隊」' };
  }
  if (eligibleInfantryCount < FIELD_RAM_REQUIRED_INFANTRY) {
    return { ok: false, reason: '🪵 野外組裝衝車至少需要 4 名可調度的近戰步兵' };
  }
  if (!canAfford(resources, FIELD_RAM_COST)) {
    return { ok: false, reason: '⚠️ 野戰衝車需要 140 木材與 60 黃金' };
  }
  return { ok: true };
}

export interface AiFieldEngineeringReadiness {
  age: number;
  researched: boolean;
  researchInProgress: boolean;
  meleeUnitCount: number;
  hasAvailableBarracks: boolean;
  prerequisitesMet: boolean;
  resources: Resources;
  reserveFood: number;
  reserveGold: number;
  techCost: Resources;
}

/** Maps the generic AI "knight" request to an actual cavalry unit in every civilization. */
export function resolveAiKnightUnitId(civilizationId: string): string {
  if (civilizationId === 'anime') return 'scout_rider';
  if (civilizationId === 'fantasy') return 'fantasy_paladin';
  if (civilizationId === 'mongol') return 'mongol_keshik';
  return 'knight';
}

/** Prioritizes the Age II field-engineering unlock over optional research once the AI can afford it safely. */
export function shouldPrioritizeAiFieldEngineering(input: AiFieldEngineeringReadiness): boolean {
  if (
    input.age < 2 ||
    input.researched ||
    input.researchInProgress ||
    input.meleeUnitCount < FIELD_RAM_REQUIRED_INFANTRY ||
    !input.hasAvailableBarracks ||
    !input.prerequisitesMet
  ) {
    return false;
  }

  const spendable: Resources = {
    ...input.resources,
    food: Math.max(0, input.resources.food - input.reserveFood),
    gold: Math.max(0, input.resources.gold - input.reserveGold),
  };
  return canAfford(spendable, input.techCost);
}

/**
 * Deducts cost from resources without negative values.
 */
export function deductCost(current: Resources, cost: Resources): Resources {
  return {
    food: Math.max(0, current.food - (cost.food || 0)),
    wood: Math.max(0, current.wood - (cost.wood || 0)),
    gold: Math.max(0, current.gold - (cost.gold || 0)),
    stone: Math.max(0, current.stone - (cost.stone || 0)),
  };
}

/**
 * Adds two resource bags.
 */
export function addResources(a: Resources, b: Partial<Resources>): Resources {
  return {
    food: a.food + (b.food || 0),
    wood: a.wood + (b.wood || 0),
    gold: a.gold + (b.gold || 0),
    stone: a.stone + (b.stone || 0),
  };
}

/**
 * RTS damage calculation: minimum 1 damage, mitigation by defense.
 */
export function calculateDamage(
  attackerAttack: number,
  defenderDefense: number,
  damageMultiplier = 1
): number {
  const effectiveAtk = attackerAttack * damageMultiplier;
  const raw = Math.max(1, effectiveAtk - defenderDefense);
  return Math.round(raw);
}

/**
 * Unit-vs-unit damage factoring in category counter bonuses (e.g. anti-cavalry pikes, anti-ranged flanking)
 * and bonus ranged pierce defense (so battered siege rams & shieldwalls resist arrow fire).
 */
export function getUnitVsUnitDamage(
  attackerAttack: number,
  defender: Pick<UnitEntity, 'unitDef' | 'buffSpeedUntil' | 'buffDefenseBonus' | 'armorShredUntil' | 'armorShredAmount'>,
  isRangedProjectile = false,
  currentSimTime = 0,
  attackerBonusVsCategory?: Partial<Record<UnitCategory, number>>
): number {
  const buffDef =
    defender.buffSpeedUntil && defender.buffSpeedUntil > currentSimTime
      ? defender.buffDefenseBonus || 0
      : 0;
  const pierceArmor = isRangedProjectile ? defender.unitDef.stats.rangedDefense || 0 : 0;
  const counterBonus = attackerBonusVsCategory?.[defender.unitDef.category] || 0;
  const armorShred = defender.armorShredUntil && defender.armorShredUntil > currentSimTime
    ? Math.max(0, defender.armorShredAmount || 0)
    : 0;
  const totalDef = Math.max(0, (defender.unitDef.stats.defense || 0) + buffDef + pierceArmor - armorShred);
  return calculateDamage(attackerAttack + counterBonus, totalDef);
}

/**
 * Returns effective building armor considering base armor, Age era reinforcement, and defensive techs.
 */
export function getEffectiveBuildingArmor(
  building: Pick<BuildingEntity, 'buildingDef' | 'buildingType' | 'wallTowerLinked'>,
  defenderAge = 1,
  defenderTechIds: string[] = []
): number {
  const baseArmor = building.buildingDef.buildingArmor ?? 5;
  const ageBonus = Math.max(0, defenderAge - 1) * 2;
  let techBonus = 0;
  for (const tId of defenderTechIds) {
    const tech = findTechDef(tId);
    if (tech?.effect.buildingArmorBonus) {
      techBonus += tech.effect.buildingArmorBonus;
    }
  }
  const towerLinkBonus = building.wallTowerLinked ? 4 : 0;
  return baseArmor + ageBonus + techBonus + towerLinkBonus;
}


/**
 * Medieval assault methods — NO residual burn DoT.
 * Damage identity comes from role + sustained sapping channel + structure material.
 * Greek-fire siphons use a dedicated short-range cone profile (handled in engine splash).
 */
export function getBuildingAssaultProfile(
  attacker: Pick<UnitEntity, 'unitDef' | 'unitDefId'>
): {
  method: import('../types/game').BuildingAssaultMethod;
  damageMultiplier: number;
  floatLabel: string;
  /** Prefer adjacent assault (torch / sap); engine may slow attack-move from range */
  wantsContact: boolean;
} {
  const cat = attacker.unitDef.category;
  const stats = attacker.unitDef.stats;
  const id = attacker.unitDefId;

  if (id === 'greek_fire_siphon') {
    return {
      method: 'greek_fire',
      damageMultiplier: 1.05,
      floatLabel: '',
      wantsContact: false,
    };
  }

  if (stats.ignoresBuildingArmor || cat === 'siege') {
    if (id === 'fantasy_goblin_sapper' || id.includes('sapper')) {
      return {
        method: 'blast',
        damageMultiplier: 1.05,
        floatLabel: '',
        wantsContact: true,
      };
    }
    return {
      method: 'ram',
      damageMultiplier: 1,
      floatLabel: '',
      wantsContact: true,
    };
  }

  if (cat === 'ranged' || cat === 'special') {
    return {
      method: 'arrow_chip',
      damageMultiplier: 1,
      floatLabel: '',
      wantsContact: false,
    };
  }

  if (cat === 'cavalry') {
    return {
      method: 'cavalry_harass',
      damageMultiplier: 0.5,
      floatLabel: '',
      wantsContact: true,
    };
  }

  if (cat === 'worker') {
    return {
      method: 'sap',
      damageMultiplier: 0.75,
      floatLabel: '',
      wantsContact: true,
    };
  }

  // Infantry: classic torch assault — burst identity, not DoT
  return {
    method: 'torch',
    damageMultiplier: 0.9,
    floatLabel: '',
    wantsContact: true,
  };
}

export function isWoodenBuilding(buildingType: string): boolean {
  return (
    buildingType === 'farm' ||
    buildingType === 'lumber_camp' ||
    buildingType === 'mining_camp' ||
    buildingType === 'dock'
  );
}

/**
 * Sustained assault bonus: infantry/workers "sap" or torch the same structure.
 * After ~8s continuous attack on one building, up to +55% anti-building damage.
 */
export function getSiegeChannelMultiplier(channelTime: number | undefined, method: string): number {
  if (!channelTime || channelTime <= 0) return 1;
  if (method !== 'torch' && method !== 'sap' && method !== 'blast') return 1;
  // Cap so mass infantry cannot fully replace siege engines
  const t = Math.min(12, channelTime);
  return 1 + (t / 12) * 0.55;
}

/**
 * Building damage — material, assault method, channeling, tech/landmarks.
 * No residual fire DoT; greek-fire direct hits are front-loaded.
 */
export function calculateBuildingDamage(
  attacker: Pick<UnitEntity, 'unitDef' | 'unitDefId' | 'siegeChannelTime'>,
  building: Pick<BuildingEntity, 'buildingDef' | 'buildingType'>,
  defenderAge = 1,
  defenderTechIds: string[] = [],
  attackerTechIds: string[] = [],
  attackerLandmarks: string[] = [],
  ownerHasSiegeSupply = false
): number {
  const stats = attacker.unitDef.stats;
  const profile = getBuildingAssaultProfile(attacker);
  const cat = attacker.unitDef.category;

  let baseBuildingAtk =
    stats.buildingAttack ??
    (cat === 'siege'
      ? stats.attack * 2.2
      : cat === 'ranged' || cat === 'special'
      ? Math.max(2, Math.round(stats.attack * 0.32))
      : cat === 'cavalry'
      ? Math.max(2, Math.round(stats.attack * 0.38))
      : Math.max(3, Math.round(stats.attack * 0.52)));

  if (profile.method === 'arrow_chip') {
    baseBuildingAtk *= isWoodenBuilding(building.buildingType) ? 1.2 : 0.5;
  }
  if (profile.method === 'torch' || profile.method === 'sap') {
    if (isWoodenBuilding(building.buildingType)) baseBuildingAtk *= 1.4;
  }
  if (profile.method === 'greek_fire') {
    // Naphtha excels vs timber/docks; solid but not a castle eraser
    baseBuildingAtk *= isWoodenBuilding(building.buildingType) ? 1.55 : 1.05;
  }

  let mult = profile.damageMultiplier;
  mult *= getSiegeChannelMultiplier(attacker.siegeChannelTime, profile.method);

  if (attackerLandmarks.includes('landmark_arsenal')) mult *= 2.0;
  if (cat !== 'siege' && attackerTechIds.includes('shared_siege_engineers')) mult *= 1.25;
  // Contested shrine long-hold: army-wide siege supplies (oil, ladders, pavises)
  if (ownerHasSiegeSupply && cat !== 'siege') mult *= 1.12;

  const effectiveAtk = baseBuildingAtk * mult;

  if (
    stats.ignoresBuildingArmor ||
    cat === 'siege' ||
    profile.method === 'ram' ||
    profile.method === 'blast' ||
    profile.method === 'greek_fire'
  ) {
    const floor = profile.method === 'greek_fire' ? 6 : profile.method === 'blast' ? 4 : 5;
    return Math.max(floor, Math.round(effectiveAtk));
  }

  const bArmor = getEffectiveBuildingArmor(building, defenderAge, defenderTechIds);
  const net = effectiveAtk - bArmor;
  return Math.max(1, Math.round(net));
}

export function getBuildingMaxGarrison(
  building: Pick<BuildingEntity, 'buildingDef'>
): number {
  return building.buildingDef.maxGarrison || 0;
}

export function computeGarrisonDefenseProfile(
  building: Pick<BuildingEntity, 'buildingDef' | 'buildingType' | 'garrisonedUnitIds' | 'ovooMode'>,
  allUnits: Array<Pick<UnitEntity, 'id' | 'hp' | 'unitDef'>>,
  defenderTechIds: string[] = [],
  unitById?: ReadonlyMap<string, Pick<UnitEntity, 'hp'>>,
): {
  volleyCount: number;
  damagePerBolt: number;
  range: number;
  cooldown: number;
} {
  const garrisonIds = building.garrisonedUnitIds || [];
  // Engine callers pass their match-scoped O(1) ID index; standalone rules/HUD
  // callers retain the array fallback for compatibility.
  let mannedCount = 0;
  for (const unitId of garrisonIds) {
    const unit = unitById
      ? unitById.get(unitId)
      : allUnits.find((candidate) => candidate.id === unitId);
    if (unit && unit.hp > 0) mannedCount++;
  }

  const isCastle =
    building.buildingType === 'castle' || building.buildingType === 'landmark_citadel';
  const baseAttack = building.buildingDef.attack || 0;
  const baseRange = building.buildingDef.range || 0;
  const canFireFromGarrison = !!building.buildingDef.canGarrisonAttack && mannedCount > 0;

  if ((baseAttack <= 0 && !canFireFromGarrison) || baseRange <= 0) {
    return { volleyCount: 0, damagePerBolt: 0, range: 0, cooldown: 1.5 };
  }

  // Buildings without intrinsic gunners (like Town Center / Special Building base) fire only when manned,
  // or fortified towers/castles fire extra bolts per garrisoned defender!
  const requiresGarrisonToFire = building.buildingType === 'town_center' ||
    building.buildingType === 'armory_forge' ||
    building.buildingType === 'spirit_shrine' ||
    building.buildingType === 'mana_well';

  if (requiresGarrisonToFire && mannedCount === 0) {
    return { volleyCount: 0, damagePerBolt: 0, range: baseRange, cooldown: 1.4 };
  }

  const baseBolts = isCastle ? 3 : building.buildingType === 'ovoo_relay'
    ? building.ovooMode === 'sacred_extraction' ? 2 : 1
    : requiresGarrisonToFire ? 0 : 1;
  const extraBolts = Math.min(6, Math.ceil(mannedCount / 2) + (mannedCount > 0 ? 1 : 0));
  const volleyCount = Math.max(1, baseBolts + extraBolts);

  let arrowSlitsRangeBonus = 0;
  let arrowSlitsRateMult = 1;
  let murderHolesBonus = 0;
  for (const tId of defenderTechIds) {
    const tech = findTechDef(tId);
    if (!tech) continue;
    if (tech.effect.towerRangeBonus) arrowSlitsRangeBonus += tech.effect.towerRangeBonus;
    if (tech.effect.towerAttackRateMultiplier) arrowSlitsRateMult *= tech.effect.towerAttackRateMultiplier;
    if (mannedCount > 0 && tech.effect.garrisonAttackBonus) {
      murderHolesBonus += tech.effect.garrisonAttackBonus;
    }
  }

  const baseCooldown = isCastle ? 1.0 : 1.35;
  return {
    volleyCount,
    damagePerBolt: Math.max(8, baseAttack + murderHolesBonus + (mannedCount > 0 ? 2 : 0)),
    range: baseRange + arrowSlitsRangeBonus,
    cooldown: +(baseCooldown / arrowSlitsRateMult).toFixed(2),
  };
}

export interface BuildingCombatStats {
  attackDamage: number;
  volleyCount: number;
  attackDisplay: string;
  attackMethod: string;
  attackType: string;
  range: number;
  cooldown: number;
  buildingArmor: number;
}

/**
 * Computes human-readable combat, attack method/type, range, and structural defense stats for building inspection HUD.
 */
export function getBuildingCombatStats(
  building: Pick<BuildingEntity, 'buildingDef' | 'buildingType' | 'garrisonedUnitIds' | 'ovooMode'>,
  allUnits: Array<Pick<UnitEntity, 'id' | 'hp' | 'unitDef'>>,
  defenderAge = 1,
  defenderTechIds: string[] = []
): BuildingCombatStats {
  const bArmor = getEffectiveBuildingArmor(building, defenderAge, defenderTechIds);
  const defProfile = computeGarrisonDefenseProfile(building, allUnits, defenderTechIds);
  const baseAttack = building.buildingDef.attack || 0;
  const baseRange = building.buildingDef.range || 0;
  const effectiveRange = defProfile.range > 0 ? defProfile.range : baseRange;
  const canFireFromGarrison = !!building.buildingDef.canGarrisonAttack;
  const isCastle = building.buildingType === 'castle' || building.buildingType === 'landmark_citadel';
  const isArcaneOrShrine = building.buildingType === 'mana_well' || building.buildingType === 'spirit_shrine' || building.buildingType === 'ovoo_relay';
  const requiresGarrison =
    building.buildingType === 'town_center' ||
    building.buildingType === 'armory_forge' ||
    building.buildingType === 'spirit_shrine' ||
    building.buildingType === 'mana_well';

  if (baseAttack <= 0 && !canFireFromGarrison) {
    return {
      attackDamage: 0,
      volleyCount: 0,
      attackDisplay: '0 (無攻擊武裝)',
      attackMethod: building.buildingDef.isWall ? '堅壁阻隔防線' : '無武裝輔助建築',
      attackType: '無',
      range: 0,
      cooldown: 0,
      buildingArmor: bArmor,
    };
  }

  const attackType = isArcaneOrShrine
    ? '魔法靈壓彈幕'
    : isCastle || building.buildingType === 'landmark_arsenal'
    ? '重型城防弩砲'
    : '物理穿刺遠程';

  const attackMethod = building.buildingType === 'ovoo_relay'
    ? building.ovooMode === 'sacred_extraction' ? '敖包聚靈·雙重靈箭' : '敖包驛站·靈箭哨戒'
    : requiresGarrison
    ? isArcaneOrShrine
      ? '駐軍感應齊射'
      : '駐軍齊射箭雨'
    : isCastle
    ? '自動火網＋駐軍'
    : '自動哨塔＋駐軍';

  if (defProfile.volleyCount === 0) {
    const potentialDmg = Math.max(8, baseAttack + 2);
    return {
      attackDamage: 0,
      volleyCount: 0,
      attackDisplay: `待命 (駐軍後 ${potentialDmg}×2+ 發)`,
      attackMethod,
      attackType,
      range: effectiveRange,
      cooldown: defProfile.cooldown,
      buildingArmor: bArmor,
    };
  }

  return {
    attackDamage: defProfile.damagePerBolt,
    volleyCount: defProfile.volleyCount,
    attackDisplay: `${defProfile.damagePerBolt} × ${defProfile.volleyCount} 發`,
    attackMethod,
    attackType,
    range: effectiveRange,
    cooldown: defProfile.cooldown,
    buildingArmor: bArmor,
  };
}

/**
 * Applies custom mod balance multipliers to unit stats.
 */
export function applyBalanceMultipliers(
  base: UnitStats,
  multipliers: GameMod['balanceMultipliers']
): UnitStats {
  return {
    ...base,
    maxHp: Math.round(base.maxHp * (multipliers.unitHp || 1)),
    attack: Math.round(base.attack * (multipliers.unitDamage || 1)),
    speed: +(base.speed * (multipliers.moveSpeed || 1)).toFixed(2),
    gatherSpeed: +(base.gatherSpeed * (multipliers.gatherRate || 1)).toFixed(2),
  };
}

export interface AiEvaluationSnapshot {
  food: number;
  wood: number;
  gold: number;
  stone: number;
  armyCount: number;
  meleeCount?: number;
  rangedCount?: number;
  cavalryCount?: number;
  siegeCount?: number;
  workerCount: number;
  underAttack: number; // 1 or 0
  enemyProximity: number; // distance to closest enemy
  gameTime: number; // elapsed seconds
  age?: number;
  buildingCount?: number;
  enemyArmyCount?: number;
}

/**
 * Evaluates a single AI condition.
 */
export function evaluateCondition(
  condition: AiCondition,
  snapshot: AiEvaluationSnapshot
): boolean {
  const rawVal = snapshot[condition.field];
  const currentVal = typeof rawVal === 'number' ? rawVal : 0;
  const targetVal = condition.value;

  switch (condition.operator) {
    case '>':
      return currentVal > targetVal;
    case '<':
      return currentVal < targetVal;
    case '>=':
      return currentVal >= targetVal;
    case '<=':
      return currentVal <= targetVal;
    case '==':
      return currentVal === targetVal;
    case '!=':
      return currentVal !== targetVal;
    default:
      return false;
  }
}

/**
 * Evaluates tactical AI rules and returns the highest priority triggered action.
 */
export function evaluateAiScript(
  rules: AiRule[],
  snapshot: AiEvaluationSnapshot
): AiAction | null {
  const matchingRules = rules
    .filter((r) => r.enabled)
    .filter((r) => r.conditions.every((cond) => evaluateCondition(cond, snapshot)))
    .sort((a, b) => b.action.priority - a.action.priority);

  if (matchingRules.length === 0) return null;
  return matchingRules[0].action;
}

export interface AiPlanResult {
  primaryAction: AiAction | null;
  combatAction: AiAction | null;
  trainActions: AiAction[];
  buildAction: AiAction | null;
  gatherAction: AiAction | null;
}

/** Caller-owned synchronous buffers for repeated per-faction AI plan evaluation. */
export interface AiPlanScratch {
  matchedActions: AiAction[];
  trainActions: AiAction[];
  seenTrainTargets: Set<string>;
}

export function createAiPlanScratch(): AiPlanScratch {
  return {
    matchedActions: [],
    trainActions: [],
    seenTrainTargets: new Set<string>(),
  };
}

/**
 * Multi-category tactical AI script evaluator: allows AI to execute combat, worker/army production,
 * base expansion/age advancement, and economy focus simultaneously without rules starving each other.
 *
 * When scratch is supplied, its arrays are reused and the returned trainActions
 * must be consumed before the next call with that same scratch object.
 */
export function evaluateAiPlan(
  rules: AiRule[],
  snapshot: AiEvaluationSnapshot,
  scratch?: AiPlanScratch
): AiPlanResult {
  const matched = scratch?.matchedActions ?? [];
  matched.length = 0;
  for (const rule of rules) {
    if (!rule.enabled) continue;
    let conditionsMet = true;
    for (const condition of rule.conditions) {
      if (!evaluateCondition(condition, snapshot)) {
        conditionsMet = false;
        break;
      }
    }
    if (conditionsMet) matched.push(rule.action);
  }
  // Preserve the original stable priority ordering; matched actions retain rule order on ties.
  matched.sort((a, b) => b.priority - a.priority);

  let combatAction: AiAction | null = null;
  let buildAction: AiAction | null = null;
  let gatherAction: AiAction | null = null;
  const trainActions = scratch?.trainActions ?? [];
  trainActions.length = 0;
  const seenTrainTargets = scratch?.seenTrainTargets ?? new Set<string>();
  seenTrainTargets.clear();

  for (const act of matched) {
    switch (act.type) {
      case 'defend_base':
      case 'retreat_to_base':
      case 'cluster_attack':
      case 'attack_player':
      case 'patrol_mid':
        if (!combatAction) combatAction = act;
        break;
      case 'train_unit': {
        const key = act.targetId || 'villager';
        if (!seenTrainTargets.has(key)) {
          seenTrainTargets.add(key);
          trainActions.push(act);
        }
        break;
      }
      case 'build':
      case 'advance_age':
        if (!buildAction) buildAction = act;
        break;
      case 'gather_priority':
        if (!gatherAction) gatherAction = act;
        break;
    }
  }

  return {
    primaryAction: matched[0] || null,
    combatAction,
    trainActions,
    buildAction,
    gatherAction,
  };
}


/** Build stock targets from next-age cost and the rolling, observed net burn rate. */
export function computeAiResourceDemandTargets(
  age: AgeLevel | number,
  netRates?: Partial<Record<ResourceType, number>>
): Resources {
  const nextAgeCost = age < 2 ? { food: 400, gold: 200 } : age < 3 ? { food: 1200, gold: 600 } : age < 4 ? { food: 2400, gold: 1200 } : null;
  const targets: Resources = {
    food: Math.max(700, nextAgeCost?.food || 0),
    wood: age < 2 ? 220 : age < 3 ? 280 : 340,
    gold: Math.max(250, nextAgeCost?.gold || 0),
    stone: age < 2 ? 40 : age < 3 ? 120 : age < 4 ? 200 : 260,
  };
  if (!netRates) return targets;
  for (const type of ['food', 'wood', 'gold', 'stone'] as ResourceType[]) {
    const rate = netRates[type];
    if (!Number.isFinite(rate) || (rate as number) >= -4) continue;
    const base = targets[type];
    // Bound the forecast so a temporary spending spike cannot destabilize allocation.
    targets[type] = Math.min(base * 2.5, Math.max(base, Math.abs(rate as number) * 2.5));
  }
  return targets;
}

export interface AiAgeUpReadinessTargets {
  rule: AiRule | null;
  minimumWorkers: number;
  minimumGameTime: number;
}

/** Resolve age-up workforce/time thresholds from the active difficulty's own rule set. */
export function getAiAgeUpReadinessTargets(
  rules: readonly AiRule[],
  age: number,
  fallback: { minimumWorkers: number; minimumGameTime: number },
): AiAgeUpReadinessTargets {
  const matchesAge = (rule: AiRule): boolean => {
    if (!rule.enabled || rule.action.type !== 'advance_age') return false;
    const condition = rule.conditions.find((item) => item.field === 'age');
    if (!condition || !Number.isFinite(age)) return false;
    switch (condition.operator) {
      case '<': return age < condition.value;
      case '<=': return age <= condition.value;
      case '>': return age > condition.value;
      case '>=': return age >= condition.value;
      case '==': return age === condition.value;
      case '!=': return age !== condition.value;
      default: return false;
    }
  };
  const rule = rules.find(matchesAge) || null;
  const workerCondition = rule?.conditions.find(
    (condition) => condition.field === 'workerCount' && condition.operator === '>='
  );
  const timeCondition = rule?.conditions.find(
    (condition) => condition.field === 'gameTime' && condition.operator === '>='
  );
  const minimumWorkers = workerCondition && Number.isFinite(workerCondition.value)
    ? Math.max(0, workerCondition.value)
    : fallback.minimumWorkers;
  const minimumGameTime = timeCondition && Number.isFinite(timeCondition.value)
    ? Math.max(0, timeCondition.value)
    : fallback.minimumGameTime;
  return { rule, minimumWorkers, minimumGameTime };
}

export interface AiAgeUpSavingReadiness {
  age: number;
  gameTime: number;
  workerCount: number;
  minimumWorkers: number;
  minimumGameTime: number;
  landmarkActive: boolean;
  resources: Resources;
  ageUpCost: Resources | null;
}

/**
 * Protect the next-age landmark budget as soon as the AI meets its workforce/time gate.
 * Keep the reserve even after it can afford the landmark: construction placement or builder
 * assignment can fail for a few decision ticks, and optional military production must not
 * immediately spend the newly reached threshold before the landmark actually starts.
 */
export function shouldAiSaveForNextAge(input: AiAgeUpSavingReadiness): boolean {
  if (
    !Number.isFinite(input.age) || input.age < 1 || input.age >= 4 ||
    !Number.isFinite(input.gameTime) || !Number.isFinite(input.workerCount) ||
    !Number.isFinite(input.minimumWorkers) || !Number.isFinite(input.minimumGameTime) ||
    input.landmarkActive || !input.ageUpCost ||
    input.workerCount < input.minimumWorkers || input.gameTime < input.minimumGameTime
  ) return false;
  return true;
}

/** Start the next landmark as soon as its own difficulty gate and full cost are met.
 * Do not begin a strategic age-up while the faction is under an active attack. */
export function shouldAiStartNextAgeLandmark(
  input: AiAgeUpSavingReadiness & { underAttack: number },
): boolean {
  if (!Number.isFinite(input.underAttack) || input.underAttack > 0) return false;
  if (!shouldAiSaveForNextAge(input) || !input.ageUpCost) return false;
  return canAfford(input.resources, input.ageUpCost);
}

/** Keep the age-up reserve unless an active attack or undersized army needs defense. */
export function shouldAiDeferOptionalMilitaryProduction(input: {
  savingForAgeUp: boolean;
  armyCount: number;
  underAttack: number;
  minimumDefenseArmy?: number;
}): boolean {
  const minimumArmy = Number.isFinite(input.minimumDefenseArmy)
    ? Math.max(0, Math.floor(input.minimumDefenseArmy as number))
    : 3;
  return input.savingForAgeUp && Number.isFinite(input.armyCount) &&
    input.armyCount >= minimumArmy && Number.isFinite(input.underAttack) &&
    input.underAttack <= 0;
}

/**
 * Returns whether a unit should contribute to combat army strength.
 * Transport ships are special production units but do not fight; fishing boats
 * are workers and are excluded by category.
 */
export function isAiMilitaryArmyUnit(unitDefId: string, category: string): boolean {
  return category !== 'worker' && unitDefId !== 'transport_boat';
}

/**
 * Selects the least-loaded eligible production building without allocating a
 * filtered candidate array or sorting it. Strictly-smaller replacement keeps
 * the source roster's stable order when queue lengths tie.
 */
export interface AiTrainingBuildingCandidate {
  id: string;
  hp: number;
  isConstructed: boolean;
  queue: readonly unknown[];
  buildingDef: { trainableUnits: readonly string[] };
}

export interface AiConstructionResumeWorkerCandidate {
  x: number;
  z: number;
  hp: number;
  state: string;
  targetBuildingId?: string;
}

export interface AiConstructionResumeWorkerSelection {
  activeBuilderCount: number;
  availableWorkerCount: number;
}

/**
 * Counts site builders and selects the nearest two available resume workers in
 * one roster pass. Strict distance comparisons preserve source order on ties,
 * matching the previous stable filter/sort/slice pipeline.
 */
export function selectAiConstructionResumeWorkers<
  Worker extends AiConstructionResumeWorkerCandidate,
>(
  workers: readonly Worker[],
  buildingId: string,
  targetX: number,
  targetZ: number,
  output: Worker[],
  selection: AiConstructionResumeWorkerSelection,
): void {
  output.length = 0;
  selection.activeBuilderCount = 0;
  selection.availableWorkerCount = 0;

  let first: Worker | null = null;
  let second: Worker | null = null;
  let firstDistance = Number.POSITIVE_INFINITY;
  let secondDistance = Number.POSITIVE_INFINITY;

  for (const worker of workers) {
    if (worker.state === 'building' && worker.targetBuildingId === buildingId) {
      selection.activeBuilderCount++;
    }
    if (
      worker.hp <= 0 ||
      worker.state === 'building' ||
      worker.state === 'returning_resource' ||
      worker.state === 'garrisoning'
    ) continue;

    selection.availableWorkerCount++;
    // Only relative ordering matters here; squared distances are monotonic and
    // avoid a square root for every eligible worker. Strict comparisons retain
    // the original roster order when two workers are equally close.
    const dx = worker.x - targetX;
    const dz = worker.z - targetZ;
    const distanceSquared = dx * dx + dz * dz;
    if (!first || distanceSquared < firstDistance) {
      second = first;
      secondDistance = firstDistance;
      first = worker;
      firstDistance = distanceSquared;
    } else if (!second || distanceSquared < secondDistance) {
      second = worker;
      secondDistance = distanceSquared;
    }
  }

  if (first) output.push(first);
  if (second) output.push(second);
}

export function selectAiTrainingBuilding<T extends AiTrainingBuildingCandidate>(
  buildings: readonly T[],
  unitDefId: string,
  maxQueueLength = 3,
): T | null {
  const queueLimit = Number.isFinite(maxQueueLength)
    ? Math.max(0, Math.floor(maxQueueLength))
    : 3;
  if (!unitDefId || queueLimit <= 0) return null;

  let best: T | null = null;
  let bestQueueLength = Number.POSITIVE_INFINITY;

  for (const building of buildings) {
    if (
      !Number.isFinite(building.hp) ||
      building.hp <= 0 ||
      !building.isConstructed ||
      !Array.isArray(building.queue)
    ) continue;

    const queueLength = building.queue.length;
    if (
      !Number.isSafeInteger(queueLength) ||
      queueLength < 0 ||
      queueLength >= queueLimit ||
      queueLength >= bestQueueLength ||
      !building.buildingDef.trainableUnits.includes(unitDefId)
    ) continue;

    best = building;
    bestQueueLength = queueLength;
  }

  return best;
}

/**
 * Finds the broadest configured army ceiling among enabled military training rules.
 * The largest threshold is intentional: specialized siege rules may allow a larger
 * force than the regular melee/ranged role targets.
 */
export function getAiMilitaryProductionCap(rules: readonly AiRule[]): number | null {
  let maximum: number | null = null;
  for (const rule of rules) {
    if (!rule.enabled || rule.action.type !== 'train_unit') continue;
    for (const condition of rule.conditions) {
      if (
        condition.field !== 'armyCount' ||
        condition.operator !== '<' ||
        !Number.isFinite(condition.value)
      ) continue;
      const candidate = Math.max(0, Math.floor(condition.value));
      maximum = maximum === null ? candidate : Math.max(maximum, candidate);
    }
  }
  return maximum;
}

/**
 * Queue reservations count as committed army strength. Invalid counts fail closed
 * so corrupt mod data cannot create an unbounded production loop.
 */
export function shouldAiQueueMilitaryUnit(
  activeArmyCount: number,
  queuedArmyCount: number,
  maximumArmyCount: number | null,
): boolean {
  if (maximumArmyCount === null) return true;
  if (
    !Number.isFinite(activeArmyCount) ||
    !Number.isFinite(queuedArmyCount) ||
    !Number.isFinite(maximumArmyCount)
  ) return false;

  const active = Math.max(0, Math.floor(activeArmyCount));
  const queued = Math.max(0, Math.floor(queuedArmyCount));
  const maximum = Math.max(0, Math.floor(maximumArmyCount));
  return active + queued < maximum;
}

/**
 * Computes desired worker allocation across food/wood/gold/stone based on current Age,
 * resource deficits, and active gather_priority script mode.
 */
export function computeAiWorkerAllocation(
  resources: Resources,
  workerCount: number,
  gatherFocus = 'balanced_eco',
  age: AgeLevel | number = 1,
  netRates?: Partial<Record<ResourceType, number>>
): Record<ResourceType, number> {
  const result: Record<ResourceType, number> = { food: 0, wood: 0, gold: 0, stone: 0 };
  if (!Number.isFinite(workerCount) || workerCount < 1) return result;
  const safeWorkerCount = Math.floor(workerCount);
  if (!Number.isSafeInteger(safeWorkerCount) || safeWorkerCount <= 0) return result;

  // Save files and custom mods can contain non-finite or negative stock values.
  // Normalize once so bad data cannot poison every allocation weight with NaN.
  const safeStock = (value: number): number =>
    Number.isFinite(value) ? Math.max(0, value) : 0;
  const safeResources: Resources = {
    food: safeStock(resources.food),
    wood: safeStock(resources.wood),
    gold: safeStock(resources.gold),
    stone: safeStock(resources.stone),
  };
  const safeAge = Number.isFinite(age) ? age : 1;

  // Base weights by economic strategy
  let weights: Record<ResourceType, number>;
  if (gatherFocus === 'food') {
    weights = { food: 0.6, wood: 0.25, gold: 0.1, stone: 0.05 };
  } else if (gatherFocus === 'wood') {
    weights = { food: 0.3, wood: 0.5, gold: 0.12, stone: 0.08 };
  } else if (gatherFocus === 'gold') {
    weights = { food: 0.3, wood: 0.2, gold: 0.42, stone: 0.08 };
  } else if (gatherFocus === 'stone') {
    weights = { food: 0.28, wood: 0.25, gold: 0.17, stone: 0.3 };
  } else if (gatherFocus === 'military_eco' || safeAge >= 2) {
    weights = { food: 0.38, wood: 0.24, gold: 0.28, stone: 0.1 };
  } else {
    // Early game worker & camp ramp
    weights = { food: 0.52, wood: 0.3, gold: 0.13, stone: 0.05 };
  }

  // Reserve a gradual share of labor for the next age instead of waiting for
  // food/gold to fall below tiny emergency thresholds. The boost fades to zero
  // as each age-up resource target is reached, preventing post-upgrade hoarding.
  const nextAgeCost =
    safeAge < 2
      ? { food: 400, gold: 200 }
      : safeAge < 3
      ? { food: 1200, gold: 600 }
      : safeAge < 4
      ? { food: 2400, gold: 1200 }
      : null;
  if (nextAgeCost) {
    const foodReserveGap = Math.max(0, Math.min(1, (nextAgeCost.food - Math.max(0, safeResources.food)) / nextAgeCost.food));
    const goldReserveGap = Math.max(0, Math.min(1, (nextAgeCost.gold - Math.max(0, safeResources.gold)) / nextAgeCost.gold));
    weights.food += foodReserveGap * 0.28;
    weights.gold += goldReserveGap * 0.26;
  }

  // Dynamic deficit correction: boost starved essentials without starving everything else
  if (safeResources.food < 110) weights.food += 0.26;
  if (safeResources.wood < 110) weights.wood += 0.22;
  if (safeResources.gold < 70 && safeWorkerCount >= 4) weights.gold += 0.18;
  if (safeAge >= 2 && safeResources.stone < 60 && safeWorkerCount >= 7) weights.stone += 0.1;

  // Use rolling inventory flow as a bounded correction, not as the sole source
  // of truth. Discrete construction / army purchases can create short negative
  // bursts, so only react while stock is still below a soft safety target.
  if (netRates) {
    const stockTargets = computeAiResourceDemandTargets(safeAge, netRates);

    for (const type of AI_RESOURCE_TYPES) {
      const netPerMinute = netRates[type];
      if (!Number.isFinite(netPerMinute)) continue;

      const stock = Math.max(0, safeResources[type] || 0);
      const target = stockTargets[type];
      if (netPerMinute! < -4 && stock < target * 1.5) {
        weights[type] += Math.min(0.2, (-netPerMinute! - 4) / 60);
      } else if (netPerMinute! > 8 && stock > target) {
        weights[type] = Math.max(0.04, weights[type] - Math.min(0.12, (netPerMinute! - 8) / 120));
      }
    }
  }

  const totalW = weights.food + weights.wood + weights.gold + weights.stone;
  const types = AI_RESOURCE_TYPES;
  const remainders: Array<{ type: ResourceType; rem: number }> = [];
  let assigned = 0;

  for (const t of types) {
    const exact = (weights[t] / totalW) * safeWorkerCount;
    const floored = Math.floor(exact);
    result[t] = floored;
    assigned += floored;
    remainders.push({ type: t, rem: exact - floored });
  }

  remainders.sort((a, b) => b.rem - a.rem);
  for (let i = 0; i < safeWorkerCount - assigned; i++) {
    result[remainders[i % remainders.length].type]++;
  }

  // Guarantee at least 1 food worker whenever AI has >= 2 workers and food isn't overflowing
  if (safeWorkerCount >= 2 && result.food === 0 && safeResources.food < 1600) {
    const donor = AI_FOOD_DONOR_ORDER.find((t) => result[t] > 0);
    if (donor) {
      result[donor]--;
      result.food++;
    }
  }

  return result;
}

/**
 * Prevent AI worker queues from overshooting their economic target or consuming
 * the resources reserved for the next-age landmark.
 *
 * Queued villagers count as committed workers. The minimum workforce needed
 * for the next age may still be reached, but once that threshold is met, the
 * next worker must be affordable without dipping into the landmark reserve.
 */
export function shouldAiQueueWorker(options: {
  workerCount: number;
  queuedWorkerCount: number;
  workerCap: number;
  resources: Resources;
  workerCost: Resources;
  ageUpReserve: Resources;
  minimumWorkersForAgeUp: number;
}): boolean {
  const committedWorkers =
    Math.max(0, Math.floor(Number.isFinite(options.workerCount) ? options.workerCount : 0)) +
    Math.max(0, Math.floor(Number.isFinite(options.queuedWorkerCount) ? options.queuedWorkerCount : 0));
  const workerCap = Math.max(0, Math.floor(Number.isFinite(options.workerCap) ? options.workerCap : 0));
  if (committedWorkers >= workerCap) return false;

  const resourceTypes = AI_RESOURCE_TYPES;
  const canAffordWorker = resourceTypes.every(
    (type) => (options.resources[type] || 0) >= (options.workerCost[type] || 0)
  );
  if (!canAffordWorker) return false;

  const minimumWorkers = Math.max(
    0,
    Math.floor(Number.isFinite(options.minimumWorkersForAgeUp) ? options.minimumWorkersForAgeUp : 0)
  );
  if (committedWorkers < minimumWorkers) return true;

  return resourceTypes.every(
    (type) =>
      (options.resources[type] || 0) - (options.workerCost[type] || 0) >=
      (options.ageUpReserve[type] || 0)
  );
}

/** Selects the largest unmet resource target that currently has a live node. */
export function selectAiWorkerResourceType(
  activeCounts: Readonly<Record<ResourceType, number>>,
  desiredAlloc: Readonly<Record<ResourceType, number>>,
  availableTypes: readonly ResourceType[]
): ResourceType | null {
  let recipient: ResourceType | null = null;
  let recipientDeficit = 0;

  for (const type of AI_RESOURCE_TYPES) {
    if (!availableTypes.includes(type)) continue;
    const deficit = desiredAlloc[type] - activeCounts[type];
    if (deficit > recipientDeficit) {
      recipient = type;
      recipientDeficit = deficit;
    }
  }

  return recipient;
}

/**
 * Ranks every currently under-filled resource by its unmet worker target.
 * The fixed resource order is the deterministic tie-breaker. Callers can skip
 * destinations whose route search failed and continue without starving a worker.
 */
export function selectAiWorkerResourceFallbackOrder(
  activeCounts: Readonly<Record<ResourceType, number>>,
  desiredAlloc: Readonly<Record<ResourceType, number>>,
  availableTypes: readonly ResourceType[],
  excludedTypes?: ReadonlySet<ResourceType>,
  reusableOutput?: ResourceType[],
): ResourceType[] {
  const ordered = reusableOutput ?? [];
  ordered.length = 0;

  for (let rank = 0; rank < AI_RESOURCE_TYPES.length; rank++) {
    let bestType: ResourceType | null = null;
    let bestDeficit = 0;

    for (const type of AI_RESOURCE_TYPES) {
      if (
        !availableTypes.includes(type) ||
        excludedTypes?.has(type) ||
        ordered.includes(type)
      ) continue;

      const deficit = desiredAlloc[type] - activeCounts[type];
      if (Number.isFinite(deficit) && deficit > bestDeficit) {
        bestType = type;
        bestDeficit = deficit;
      }
    }

    if (!bestType) break;
    ordered.push(bestType);
  }

  return ordered;
}

/**
 * Rebalancing may only take over a plain, uncommitted resource-gathering task.
 * Cargo, queued commands and explicit wildlife hunts must finish uninterrupted.
 */
export function isAiWorkerEligibleForEconomicReassignment(
  worker: {
    state: string;
    targetResourceNodeId?: string;
    targetEntityId?: string;
    targetBuildingId?: string;
    targetGarrisonBuildingId?: string;
    fieldAssemblyProjectId?: string;
    carryingResource?: { amount: number };
    commandQueue?: readonly unknown[];
    queuedGatherStopAfterDeposit?: boolean;
  },
  targetNode: Pick<ResourceNode, 'amount' | 'subtype'> | null | undefined,
): boolean {
  if (
    worker.state !== 'gathering' ||
    !worker.targetResourceNodeId ||
    worker.targetEntityId ||
    worker.targetBuildingId ||
    worker.targetGarrisonBuildingId ||
    worker.fieldAssemblyProjectId ||
    !!worker.commandQueue?.length ||
    !!worker.queuedGatherStopAfterDeposit ||
    !targetNode ||
    !Number.isFinite(targetNode.amount) ||
    targetNode.amount <= 0 ||
    isHuntableWildlifeSubtype(targetNode.subtype)
  ) {
    return false;
  }

  // Presence of a cargo record means this worker is inside a delivery cycle;
  // do not reclaim it until the deposit step clears the record.
  if (worker.carryingResource) return false;

  return true;
}

/**
 * Chooses the most urgent resource-node relocation and a safe worker in one
 * deterministic scan. This avoids allocating/sorting candidate arrays and,
 * importantly, never evacuates queued work, cargo deliveries or wildlife hunts.
 */
export function selectAiResourceNodeRelocation<
  TNode extends Pick<ResourceNode, 'id' | 'amount' | 'resourceType' | 'subtype'>,
  TWorker extends {
    id: string;
    state: string;
    targetResourceNodeId?: string;
    targetEntityId?: string;
    targetBuildingId?: string;
    targetGarrisonBuildingId?: string;
    fieldAssemblyProjectId?: string;
    carryingResource?: { amount: number };
    commandQueue?: readonly unknown[];
    queuedGatherStopAfterDeposit?: boolean;
  },
>(
  nodes: readonly TNode[],
  gatherRateByNodeId: ReadonlyMap<string, number>,
  workers: readonly TWorker[],
  leadTimeSeconds = 12,
  nodesById?: ReadonlyMap<string, TNode>,
  workerByNodeIdScratch?: Map<string, TWorker>,
): { node: TNode; worker: TWorker } | null {
  workerByNodeIdScratch?.clear();
  if (!Number.isFinite(leadTimeSeconds) || leadTimeSeconds <= 0) return null;

  let bestNode: TNode | null = null;
  let bestWorker: TWorker | null = null;
  let bestRemainingSeconds = Number.POSITIVE_INFINITY;

  // The engine has already rebuilt its resource ID index for this AI tick.
  // Use it to identify the best eligible worker for each node in one roster
  // pass, then compare depleted nodes in a second pass: O(workers + nodes).
  if (nodesById && workerByNodeIdScratch) {
    for (const worker of workers) {
      const nodeId = worker.targetResourceNodeId;
      if (!nodeId) continue;
      const node = nodesById.get(nodeId);
      if (!isAiWorkerEligibleForEconomicReassignment(worker, node)) continue;

      const current = workerByNodeIdScratch.get(nodeId);
      if (!current || worker.id.localeCompare(current.id) < 0) {
        workerByNodeIdScratch.set(nodeId, worker);
      }
    }

    for (const node of nodes) {
      const totalRate = gatherRateByNodeId.get(node.id);
      if (
        !Number.isFinite(totalRate) ||
        !shouldRelocateFromResourceNode(node.amount, totalRate as number, leadTimeSeconds)
      ) continue;

      const remainingSeconds = node.amount / (totalRate as number);
      if (!Number.isFinite(remainingSeconds)) continue;
      const nodeWorker = workerByNodeIdScratch.get(node.id);
      if (!nodeWorker) continue;

      if (
        !bestNode ||
        remainingSeconds < bestRemainingSeconds - 1e-9 ||
        (
          Math.abs(remainingSeconds - bestRemainingSeconds) <= 1e-9 &&
          node.id.localeCompare(bestNode.id) < 0
        )
      ) {
        bestNode = node;
        bestWorker = nodeWorker;
        bestRemainingSeconds = remainingSeconds;
      }
    }

    workerByNodeIdScratch.clear();
    return bestNode && bestWorker ? { node: bestNode, worker: bestWorker } : null;
  }

  // Compatibility path for standalone callers without a prebuilt node index.
  for (const node of nodes) {
    const totalRate = gatherRateByNodeId.get(node.id);
    if (
      !Number.isFinite(totalRate) ||
      !shouldRelocateFromResourceNode(node.amount, totalRate as number, leadTimeSeconds)
    ) continue;

    const remainingSeconds = node.amount / (totalRate as number);
    if (!Number.isFinite(remainingSeconds)) continue;

    let nodeWorker: TWorker | null = null;
    for (const worker of workers) {
      if (
        worker.targetResourceNodeId !== node.id ||
        !isAiWorkerEligibleForEconomicReassignment(worker, node)
      ) continue;

      if (!nodeWorker || worker.id.localeCompare(nodeWorker.id) < 0) {
        nodeWorker = worker;
      }
    }
    if (!nodeWorker) continue;

    if (
      !bestNode ||
      remainingSeconds < bestRemainingSeconds - 1e-9 ||
      (
        Math.abs(remainingSeconds - bestRemainingSeconds) <= 1e-9 &&
        node.id.localeCompare(bestNode.id) < 0
      )
    ) {
      bestNode = node;
      bestWorker = nodeWorker;
      bestRemainingSeconds = remainingSeconds;
    }
  }

  return bestNode && bestWorker ? { node: bestNode, worker: bestWorker } : null;
}

/**
 * Finds the next eligible gatherer in round-robin order. The engine advances
 * its cursor after each attempt, so one worker with an unreachable destination
 * cannot permanently block every other worker from being rebalanced.
 */
export function selectAiWorkerReassignmentCandidateIndex<
  TWorker extends {
    state: string;
    targetResourceNodeId?: string;
    targetEntityId?: string;
    targetBuildingId?: string;
    targetGarrisonBuildingId?: string;
    fieldAssemblyProjectId?: string;
    carryingResource?: { amount: number };
    commandQueue?: readonly unknown[];
    queuedGatherStopAfterDeposit?: boolean;
  },
  TNode extends Pick<ResourceNode, 'amount' | 'subtype' | 'resourceType'>,
>(
  workers: readonly TWorker[],
  resourceType: ResourceType,
  nodesById: ReadonlyMap<string, TNode>,
  startIndex = 0,
): number {
  const count = workers.length;
  if (count === 0) return -1;
  const normalizedStart = Number.isFinite(startIndex)
    ? ((Math.trunc(startIndex) % count) + count) % count
    : 0;

  for (let offset = 0; offset < count; offset++) {
    const index = (normalizedStart + offset) % count;
    const worker = workers[index];
    const nodeId = worker.targetResourceNodeId;
    if (!nodeId) continue;
    const node = nodesById.get(nodeId);
    if (
      node?.resourceType !== resourceType ||
      !isAiWorkerEligibleForEconomicReassignment(worker, node)
    ) continue;
    return index;
  }

  return -1;
}

/** Moves at most one worker from a clear surplus to a clear resource deficit. */
export function selectAiWorkerReassignment(
  activeCounts: Readonly<Record<ResourceType, number>>,
  desiredAlloc: Readonly<Record<ResourceType, number>>,
  availableTypes: readonly ResourceType[] = AI_RESOURCE_TYPES
): { from: ResourceType; to: ResourceType } | null {
  let donor: ResourceType | null = null;
  let donorSurplus = 1;
  let recipient: ResourceType | null = null;
  let recipientDeficit = 1;

  for (const type of AI_RESOURCE_TYPES) {
    const surplus = activeCounts[type] - desiredAlloc[type];
    if (surplus > donorSurplus) {
      donor = type;
      donorSurplus = surplus;
    }

    if (!availableTypes.includes(type)) continue;
    const deficit = desiredAlloc[type] - activeCounts[type];
    if (deficit > recipientDeficit) {
      recipient = type;
      recipientDeficit = deficit;
    }
  }

  if (!donor || !recipient) return null;
  return { from: donor, to: recipient };
}

/**
 * 2D Euclidean distance.
 */
export function getDistance(x1: number, z1: number, x2: number, z2: number): number {
  const dx = x2 - x1;
  const dz = z2 - z1;
  return Math.sqrt(dx * dx + dz * dz);
}

/**
 * Select the highest-scoring forward gold deposit without allocating and sorting
 * a temporary candidate array for every idle AI worker.
 *
 * Strictly-greater replacement preserves Array.sort's stable source order for
 * equal scores, matching the previous filter/map/sort selection behavior.
 */
export function selectBestForwardGoldNode<
  T extends Pick<ResourceNode, 'id' | 'resourceType' | 'amount' | 'x' | 'z'>
>(
  nodes: readonly T[],
  anchorX: number,
  anchorZ: number,
  nodeWorkerCounts: ReadonlyMap<string, number>,
): { node: T; score: number } | null {
  if (!Number.isFinite(anchorX) || !Number.isFinite(anchorZ)) return null;

  let best: { node: T; score: number } | null = null;

  for (const node of nodes) {
    if (
      node.resourceType !== 'gold' ||
      !Number.isFinite(node.amount) ||
      node.amount <= 80 ||
      !Number.isFinite(node.x) ||
      !Number.isFinite(node.z)
    ) continue;

    const homeDistance = getDistance(anchorX, anchorZ, node.x, node.z);
    const centerDistance = getDistance(0, 0, node.x, node.z);
    const rawCongestion = nodeWorkerCounts.get(node.id) ?? 0;
    const congestion = Number.isFinite(rawCongestion) ? Math.max(0, rawCongestion) : 0;
    const score = node.amount * 0.02 - homeDistance * 0.4 - centerDistance * 0.15 - congestion * 8;

    if (!Number.isFinite(score)) continue;
    if (!best || score > best.score) best = { node, score };
  }

  return best;
}

export const FOOD_GATHER_MULTIPLIERS: Record<string, number> = {
  deep_fish: 1.55,
  shore_fish: 1.32,
  hunt: 1.15,
  boar: 1.42,
  aurochs: 1.55,
  berry: 1.0,
  farm: 1.0,
  food: 1.0,
};

export const FOOD_SOURCE_PRIORITY: Record<string, number> = {
  deep_fish: 5,
  shore_fish: 4,
  hunt: 3,
  boar: 1,
  aurochs: 1,
  berry: 2,
  farm: 2,
  food: 1,
};

/**
 * Returns a safe resource harvest amount without exceeding the node reserve or
 * the worker's remaining carry capacity. Invalid simulation data never creates
 * negative cargo, replenishes a node, or propagates NaN into the economy.
 */
export function getSafeResourceHarvestDelta(
  resourceAmount: number,
  cargoAmount: number,
  gatherRate: number,
  dt: number,
  carryCapacity: number,
): number {
  if (
    !Number.isFinite(resourceAmount) ||
    !Number.isFinite(cargoAmount) ||
    !Number.isFinite(gatherRate) ||
    !Number.isFinite(dt) ||
    !Number.isFinite(carryCapacity) ||
    resourceAmount <= 0 ||
    cargoAmount < 0 ||
    gatherRate <= 0 ||
    dt <= 0 ||
    carryCapacity <= 0 ||
    cargoAmount >= carryCapacity
  ) return 0;

  const availableCapacity = carryCapacity - cargoAmount;
  const harvestBudget = gatherRate * dt;
  if (!Number.isFinite(harvestBudget) || harvestBudget <= 0) return 0;
  return Math.max(0, Math.min(resourceAmount, availableCapacity, harvestBudget));
}

/** Wildlife that can seriously injure an isolated gatherer is never auto-assigned by default. */
export function isDangerousWildlifeSubtype(subtype?: ResourceNode['subtype'] | string): boolean {
  return subtype === 'boar' || subtype === 'aurochs';
}

/** Only living boars/aurochs are unsafe for routine villager auto-assignment. */
export function isLiveDangerousWildlife(
  node: Pick<ResourceNode, 'subtype' | 'animalAlive' | 'animalHp'>,
): boolean {
  return isDangerousWildlifeSubtype(node.subtype) &&
    node.animalAlive !== false &&
    (node.animalHp === undefined || node.animalHp > 0);
}

/** Living animal nodes whose meat can only be harvested after the animal is killed. */
export function isHuntableWildlifeSubtype(subtype?: ResourceNode['subtype'] | string): boolean {
  return subtype === 'hunt' || isDangerousWildlifeSubtype(subtype);
}

/** Armed ground units can be explicitly assigned to any land animal; workers use normal gather orders. */
export function canUnitHuntWildlife(
  unitDef: Pick<UnitDefinition, 'category' | 'isNaval'>,
  subtype?: ResourceNode['subtype'] | string,
): boolean {
  return isHuntableWildlifeSubtype(subtype) &&
    !unitDef.isNaval &&
    (
      unitDef.category === 'melee' ||
      unitDef.category === 'ranged' ||
      unitDef.category === 'cavalry' ||
      unitDef.category === 'special'
    );
}

/** Workers and close-range combat roles reserve separate approach sectors around living wildlife. */
export function canUnitUseWildlifeMeleeHuntSlot(category: UnitCategory): boolean {
  return category === 'worker' || category === 'melee' || category === 'cavalry' || category === 'special';
}

/** Keeps melee hunters inside weapon reach without pushing them into animal collision. */
export function getWildlifeMeleeHuntApproachRange(nodeRadius: number, weaponRange: number): number {
  const safeRadius = Number.isFinite(nodeRadius) ? Math.max(0, nodeRadius) : 0;
  const safeWeaponRange = Number.isFinite(weaponRange) ? Math.max(0, weaponRange) : 0;
  const contactDistance = safeRadius + 1.35;
  const attackReach = Math.max(2.4, safeWeaponRange + 0.5);
  return Math.max(2.4, Math.min(contactDistance, attackReach));
}

/**
 * Assigns a stable individual side for a solo order, but evenly spaces hunters
 * when several units receive the same order together. This avoids every unit
 * sent separately to one animal converging on the same node-derived angle.
 */
export function getWildlifeHuntOrderSlotAngle(
  slotIndex: number,
  slotCount: number,
  phaseOffset: number,
  individualFallbackAngle: number,
): number {
  const safeFallback = Number.isFinite(individualFallbackAngle) ? individualFallbackAngle : 0;
  if (!Number.isFinite(slotCount) || slotCount <= 1) return safeFallback;
  return getWildlifeHuntPartySlotAngle(slotIndex, slotCount, phaseOffset);
}

/** Assigns deterministic, evenly spaced approach sectors to a coordinated hunting party. */
export function getWildlifeHuntPartySlotAngle(
  slotIndex: number,
  slotCount: number,
  phaseOffset = 0,
): number {
  const safePhase = Number.isFinite(phaseOffset) ? phaseOffset : 0;
  if (!Number.isFinite(slotIndex) || !Number.isFinite(slotCount) || slotCount < 1) return safePhase;
  const count = Math.max(1, Math.floor(slotCount));
  const index = ((Math.floor(slotIndex) % count) + count) % count;
  return safePhase + (index / count) * Math.PI * 2;
}

export interface WildlifeHuntApproachPoint {
  x: number;
  z: number;
}

/** Writes a stable melee stand-off point into caller-owned storage (no per-tick allocation). */
export function writeWildlifeMeleeHuntApproachPoint(
  output: WildlifeHuntApproachPoint,
  animalX: number,
  animalZ: number,
  nodeRadius: number,
  weaponRange: number,
  approachAngle: number,
): WildlifeHuntApproachPoint {
  const safeX = Number.isFinite(animalX) ? animalX : 0;
  const safeZ = Number.isFinite(animalZ) ? animalZ : 0;
  const safeRadius = Number.isFinite(nodeRadius) ? Math.max(0, nodeRadius) : 0;
  const safeAngle = Number.isFinite(approachAngle) ? approachAngle : 0;
  const attackRange = getWildlifeMeleeHuntApproachRange(safeRadius, weaponRange);
  const standOffRadius = Math.min(
    attackRange - 0.15,
    Math.max(safeRadius + 0.55, attackRange * 0.82),
  );
  const safeStandOffRadius = Math.max(0.25, Number.isFinite(standOffRadius) ? standOffRadius : 0.25);
  output.x = safeX + Math.cos(safeAngle) * safeStandOffRadius;
  output.z = safeZ + Math.sin(safeAngle) * safeStandOffRadius;
  return output;
}

/** Maximum distance from a reserved ring point before a hunter is considered out of position. */
export const WILDLIFE_HUNT_SLOT_TOLERANCE = 0.9;

/**
 * Decides whether a melee hunter should move to its assigned ring point.
 * Hunters already in weapon range give up on repositioning after a sustained stall,
 * so an unreachable ideal slot never prevents them from attacking the animal.
 */
export function shouldRepositionWildlifeMeleeHunter(
  distanceToAnimal: number,
  attackRange: number,
  distanceToSlot: number,
  stuckDuration = 0,
  recoveryCooldown = 0,
  stallLimitSeconds = 1.8,
  slotTolerance = WILDLIFE_HUNT_SLOT_TOLERANCE,
): boolean {
  if (
    !Number.isFinite(distanceToAnimal) ||
    !Number.isFinite(attackRange) ||
    !Number.isFinite(distanceToSlot)
  ) return false;

  if (distanceToAnimal > Math.max(0, attackRange)) return true;

  const safeStuckDuration = Number.isFinite(stuckDuration) ? Math.max(0, stuckDuration) : 0;
  const safeRecoveryCooldown = Number.isFinite(recoveryCooldown) ? Math.max(0, recoveryCooldown) : 0;
  const safeStallLimit = Number.isFinite(stallLimitSeconds) && stallLimitSeconds > 0
    ? stallLimitSeconds
    : 1.8;
  const safeTolerance = Number.isFinite(slotTolerance) ? Math.max(0, slotTolerance) : WILDLIFE_HUNT_SLOT_TOLERANCE;

  return (
    distanceToSlot > safeTolerance &&
    safeStuckDuration < safeStallLimit &&
    safeRecoveryCooldown <= 0
  );
}

/** Risk classification remains separate so AI can reserve deliberate parties for aggressive beasts. */
export function canUnitHuntDangerousWildlife(
  unitDef: Pick<UnitDefinition, 'category' | 'isNaval'>,
  subtype?: ResourceNode['subtype'] | string,
): boolean {
  return isDangerousWildlifeSubtype(subtype) &&
    !unitDef.isNaval &&
    (
      unitDef.category === 'melee' ||
      unitDef.category === 'ranged' ||
      unitDef.category === 'cavalry'
    );
}

export function getWildlifeMaxHealth(subtype?: ResourceNode['subtype'] | string): number {
  if (subtype === 'aurochs') return 360;
  if (subtype === 'boar') return 200;
  return 32;
}

export interface AiWildlifeHuntReadiness {
  gameTime: number;
  food: number;
  armyCount: number;
  availableHunters: number;
  availableFrontlineHunters: number;
  enemyDistance: number;
  underAttack: boolean;
  hasActiveHuntParty: boolean;
}

/** AI only commits a multi-unit hunting party when its economy needs food and the front is quiet. */
export function shouldAiOrganizeWildlifeHunt(state: AiWildlifeHuntReadiness): boolean {
  return Number.isFinite(state.gameTime) &&
    state.gameTime >= 150 &&
    Number.isFinite(state.food) &&
    state.food <= 420 &&
    Number.isFinite(state.armyCount) &&
    state.armyCount >= 9 &&
    Number.isFinite(state.availableHunters) &&
    state.availableHunters >= 4 &&
    Number.isFinite(state.availableFrontlineHunters) &&
    state.availableFrontlineHunters >= 2 &&
    !Number.isNaN(state.enemyDistance) &&
    state.enemyDistance >= 32 &&
    !state.underAttack &&
    !state.hasActiveHuntParty;
}

export const RICH_NODE_GATHER_MULTIPLIER = 1.35;
export const FARM_RESEED_WOOD_COST = 60;


export interface AiResourceCampWorkerProfile {
  gatherPerSecond: number;
  carryCapacity: number;
  moveSpeed: number;
  currentTravelDistance: number;
  proposedTravelDistance: number;
}

/** Estimate the simulated-seconds payback for a new resource drop-off camp. */
export function estimateAiResourceCampPaybackSeconds(input: {
  resourceType: ResourceType;
  totalNodeAmount: number;
  gatherers: readonly AiResourceCampWorkerProfile[];
  woodCost: number;
  minimumGatherers?: number;
  minimumDistanceSaved?: number;
  maximumPaybackSeconds?: number;
}): number | null {
  const minimumGatherers = Number.isFinite(input.minimumGatherers) ? Math.max(1, Math.floor(input.minimumGatherers as number)) : 3;
  const minimumDistanceSaved = Number.isFinite(input.minimumDistanceSaved) ? Math.max(0, input.minimumDistanceSaved as number) : 8;
  const maximumPaybackSeconds = Number.isFinite(input.maximumPaybackSeconds) ? Math.max(0, input.maximumPaybackSeconds as number) : 180;
  if (
    (input.resourceType !== 'wood' && input.resourceType !== 'gold' && input.resourceType !== 'stone') ||
    !Number.isFinite(input.totalNodeAmount) || input.totalNodeAmount <= 0 ||
    !Number.isFinite(input.woodCost) || input.woodCost <= 0 ||
    input.gatherers.length < minimumGatherers
  ) return null;

  let totalGatherRate = 0;
  let currentDeliveredPerMinute = 0;
  let proposedDeliveredPerMinute = 0;
  let weightedDistanceSaved = 0;
  for (const worker of input.gatherers) {
    if (
      !Number.isFinite(worker.gatherPerSecond) || worker.gatherPerSecond <= 0 ||
      !Number.isFinite(worker.carryCapacity) || worker.carryCapacity <= 0 ||
      !Number.isFinite(worker.moveSpeed) || worker.moveSpeed <= 0 ||
      !Number.isFinite(worker.currentTravelDistance) || worker.currentTravelDistance < 0 ||
      !Number.isFinite(worker.proposedTravelDistance) || worker.proposedTravelDistance < 0
    ) return null;
    totalGatherRate += worker.gatherPerSecond;
    weightedDistanceSaved += worker.currentTravelDistance - worker.proposedTravelDistance;
    currentDeliveredPerMinute += estimateDeliveredResourcePerMinute(worker.gatherPerSecond, worker.carryCapacity, worker.moveSpeed, worker.currentTravelDistance);
    proposedDeliveredPerMinute += estimateDeliveredResourcePerMinute(worker.gatherPerSecond, worker.carryCapacity, worker.moveSpeed, worker.proposedTravelDistance);
  }
  if (
    totalGatherRate <= 0 ||
    input.totalNodeAmount < totalGatherRate * 90 ||
    weightedDistanceSaved / input.gatherers.length < minimumDistanceSaved
  ) return null;

  const throughputGain = proposedDeliveredPerMinute - currentDeliveredPerMinute;
  if (throughputGain <= 0) return null;
  const resourceValue = input.resourceType === 'gold' ? 1.2 : 1;
  const paybackSeconds = (input.woodCost * 60) / (throughputGain * resourceValue);
  return Number.isFinite(paybackSeconds) && paybackSeconds <= maximumPaybackSeconds ? +paybackSeconds.toFixed(2) : null;
}

/**
 * Predicts whether a resource node will run dry before gatherers can reasonably
 * finish relocating. Rates are total active gathering output in resources/sec.
 */
export function shouldRelocateFromResourceNode(
  remainingAmount: number,
  totalGatherRatePerSecond: number,
  relocationLeadTimeSeconds = 12
): boolean {
  if (
    !Number.isFinite(remainingAmount) ||
    remainingAmount < 0 ||
    !Number.isFinite(totalGatherRatePerSecond) ||
    totalGatherRatePerSecond <= 0 ||
    !Number.isFinite(relocationLeadTimeSeconds) ||
    relocationLeadTimeSeconds <= 0
  ) {
    return false;
  }

  return remainingAmount <= totalGatherRatePerSecond * relocationLeadTimeSeconds;
}

export function getNodeTierGatherMultiplier(nodeTier?: ResourceNode['nodeTier']): number {
  return nodeTier === 'rich' ? RICH_NODE_GATHER_MULTIPLIER : 1.0;
}

export function getFoodGatherMultiplier(subtype?: ResourceNode['subtype'] | string): number {
  return FOOD_GATHER_MULTIPLIERS[subtype || 'farm'] ?? 1.0;
}

export function getFoodSourcePriority(subtype?: ResourceNode['subtype'] | string): number {
  return FOOD_SOURCE_PRIORITY[subtype || 'farm'] ?? 1;
}

export function getEffectiveGatherMultiplier(
  node: Pick<ResourceNode, 'resourceType' | 'subtype' | 'nodeTier'>,
  researchedTechs: string[],
  hasStarOath = false,
  cachedResourceTechMultiplier?: number,
): number {
  const subtypeMult = node.resourceType === 'food' ? getFoodGatherMultiplier(node.subtype) : 1.0;
  const tierMult = getNodeTierGatherMultiplier(node.nodeTier);
  const techMult = cachedResourceTechMultiplier ?? getResourceGatherTechMultiplier(researchedTechs, node.resourceType);
  const oathMult = hasStarOath ? STAR_RELIC_OATH_GATHER : 1.0;
  return +(subtypeMult * tierMult * techMult * oathMult).toFixed(3);
}

/**
 * Finds closest resource node of a given type with remaining resources.
 */
export function findClosestResourceNode(
  x: number,
  z: number,
  nodes: ResourceNode[],
  type?: ResourceType,
  maxDistance = Infinity
): ResourceNode | null {
  let closest: ResourceNode | null = null;
  let minDistance = maxDistance;

  for (const node of nodes) {
    if (node.amount <= 0) continue;
    if (type && node.resourceType !== type) continue;
    const dist = getDistance(x, z, node.x, node.z);
    if (dist < minDistance) {
      minDistance = dist;
      closest = node;
    }
  }
  return closest;
}

/**
 * Selects a resource node while accounting for current workers already assigned to each node.
 * The congestion penalty spreads new workers across nearby deposits without ignoring travel distance
 * or the higher yield of rich / preferred food sources.
 */
export function findBalancedResourceNode(
  x: number,
  z: number,
  nodes: ResourceNode[],
  type: ResourceType | undefined,
  assignedCounts: ReadonlyMap<string, number> = new Map(),
  maxDistance = Infinity,
  allowDangerousHunt = false
): ResourceNode | null {
  let best: ResourceNode | null = null;
  let bestScore = Infinity;

  for (const node of nodes) {
    if (node.amount <= 0 || (type && node.resourceType !== type)) continue;
    // Wild boars can injure isolated villagers; automatic economy dispatch
    // leaves them to deliberate hunting parties unless explicitly authorized.
    if (isLiveDangerousWildlife(node) && !allowDangerousHunt) continue;
    const distance = getDistance(x, z, node.x, node.z);
    if (distance > maxDistance) continue;

    const assigned = Math.max(0, assignedCounts.get(node.id) || 0);
    const congestionPenalty = assigned * 5.5;
    const foodYieldBonus = node.resourceType === 'food' ? getFoodSourcePriority(node.subtype) * 4.5 : 0;
    const richNodeBonus = node.nodeTier === 'rich' ? 4 : 0;
    const score = distance + congestionPenalty - foodYieldBonus - richNodeBonus;

    if (score < bestScore) {
      bestScore = score;
      best = node;
    }
  }

  return best;
}

/**
 * Enforces land vs naval gathering rules:
 * - Land units cannot harvest offshore `deep_fish`.
 * - Naval Fishing Boats can harvest both `deep_fish` and `shore_fish`, and cannot harvest land nodes.
 * - Role-specific wildlife hunting eligibility is handled by `canUnitHuntWildlife`.
 */
export function canUnitGatherNode(
  unitDef: Pick<UnitDefinition, 'id' | 'category' | 'isNaval'>,
  node: Pick<ResourceNode, 'resourceType' | 'subtype'>
): boolean {
  const isBoat = !!unitDef.isNaval || unitDef.id === 'fishing_boat';
  if (isBoat) {
    return node.resourceType === 'food' && (node.subtype === 'deep_fish' || node.subtype === 'shore_fish');
  }
  if (node.subtype === 'deep_fish') {
    return false;
  }
  return true;
}

/**
 * Validates a direct or queued gather order by unit role.
 * Workers may harvest ordinary resources and carcasses; armed ground units
 * may only hunt living wildlife; naval units remain limited to fish.
 */
export function canUnitReceiveGatherOrder(
  unitDef: Pick<UnitDefinition, 'id' | 'category' | 'isNaval'>,
  node: Pick<ResourceNode, 'resourceType' | 'subtype' | 'animalAlive' | 'animalHp'>,
): boolean {
  if (!canUnitGatherNode(unitDef, node)) return false;

  if (isHuntableWildlifeSubtype(node.subtype)) {
    if (unitDef.category === 'worker') return true;
    return canUnitHuntWildlife(unitDef, node.subtype) &&
      node.animalAlive !== false &&
      (node.animalHp === undefined || node.animalHp > 0);
  }

  return unitDef.category === 'worker' || !!unitDef.isNaval || unitDef.id === 'fishing_boat';
}

/**
 * Selects optimal available food node balancing food yield against travel distance.
 * Dangerous boars and aurochs are excluded from autonomous worker reassignment by default;
 * players and sufficiently strong AI armies can assign coordinated hunting parties.
 */
export function findBestFoodResourceNode(
  x: number,
  z: number,
  nodes: ResourceNode[],
  maxDistance = 36,
  allowDeepFish = false,
  fishOnly = false,
  allowDangerousHunt = false
): ResourceNode | null {
  let best: ResourceNode | null = null;
  let bestScore = -Infinity;

  for (const node of nodes) {
    if (node.amount <= 0 || node.resourceType !== 'food') continue;
    if (isLiveDangerousWildlife(node) && !allowDangerousHunt) continue;
    if (!allowDeepFish && node.subtype === 'deep_fish') continue;
    if (fishOnly && node.subtype !== 'deep_fish' && node.subtype !== 'shore_fish') continue;
    const dist = getDistance(x, z, node.x, node.z);
    if (dist >= maxDistance) continue;
    const prio = getFoodSourcePriority(node.subtype);
    const score = prio * 16 - dist;
    if (score > bestScore) {
      bestScore = score;
      best = node;
    }
  }
  return best;
}

/**
 * Unit nameplates only expand to show a health bar after real damage.
 * A small tolerance avoids flicker from floating-point healing at full HP.
 */
export function shouldShowUnitHealthBar(hp: number, maxHp: number): boolean {
  if (!Number.isFinite(hp) || !Number.isFinite(maxHp) || maxHp <= 0) return false;
  return hp > 0 && hp < maxHp - 0.5;
}

export type BattlefieldVisualTier =
  | 'worker'
  | 'frontline'
  | 'ranged'
  | 'cavalry'
  | 'siege'
  | 'special'
  | 'champion'
  | 'naval';

export interface BattlefieldVisualProfile {
  tier: BattlefieldVisualTier;
  badgeThresholdPx: number;
  badgeScale: number;
  roleMarker: 'crest' | 'siege' | null;
  roleMarkerThresholdPx: number;
}

/**
 * Stable visual hierarchy for zoomed-out RTS readability.
 * Workers use compact labels; signature units, champions and siege engines
 * retain a clearer battlefield identity without changing combat statistics.
 */
export function getBattlefieldVisualProfile(
  category: UnitCategory,
  modelType: UnitDefinition['visual']['modelType'],
  isNaval = false,
  level = 1,
  hasSpecialAbility = false
): BattlefieldVisualProfile {
  let tier: BattlefieldVisualTier;
  if (isNaval || modelType === 'boat') {
    tier = 'naval';
  } else if (category === 'worker') {
    tier = 'worker';
  } else if (category === 'siege') {
    tier = 'siege';
  } else if (level >= 3) {
    tier = 'champion';
  } else if (
    category === 'special' ||
    hasSpecialAbility ||
    modelType === 'guardian' ||
    modelType === 'oracle' ||
    modelType === 'artificer'
  ) {
    tier = 'special';
  } else if (category === 'cavalry') {
    tier = 'cavalry';
  } else if (category === 'ranged') {
    tier = 'ranged';
  } else {
    tier = 'frontline';
  }

  const profiles: Record<BattlefieldVisualTier, Omit<BattlefieldVisualProfile, 'tier'>> = {
    worker: { badgeThresholdPx: 39, badgeScale: 0.88, roleMarker: null, roleMarkerThresholdPx: 0 },
    frontline: { badgeThresholdPx: 34, badgeScale: 0.96, roleMarker: null, roleMarkerThresholdPx: 0 },
    ranged: { badgeThresholdPx: 32, badgeScale: 1, roleMarker: null, roleMarkerThresholdPx: 0 },
    cavalry: { badgeThresholdPx: 29, badgeScale: 1.03, roleMarker: null, roleMarkerThresholdPx: 0 },
    siege: { badgeThresholdPx: 25, badgeScale: 1.1, roleMarker: 'siege', roleMarkerThresholdPx: 23 },
    special: { badgeThresholdPx: 22, badgeScale: 1.16, roleMarker: 'crest', roleMarkerThresholdPx: 19 },
    champion: { badgeThresholdPx: 18, badgeScale: 1.24, roleMarker: 'crest', roleMarkerThresholdPx: 16 },
    naval: { badgeThresholdPx: 25, badgeScale: 1.08, roleMarker: null, roleMarkerThresholdPx: 0 },
  };
  return { tier, ...profiles[tier] };
}

export type ParticleBudgetKind = 'hit' | 'spark' | 'wood' | 'gold' | 'stone' | 'leaf' | 'meat' | 'dust' | 'smoke' | 'ember';

/** Preserve combat feedback while trimming decorative bursts during low quality or large battles. */
export function computeParticleBurstCount(
  requestedCount: number,
  qualityLevel: 0 | 1 | 2,
  aliveUnitCount: number,
  kind: ParticleBudgetKind
): number {
  const count = Math.max(0, Math.floor(Number.isFinite(requestedCount) ? requestedCount : 0));
  if (count === 0) return 0;

  const safeUnitCount = Math.max(0, Number.isFinite(aliveUnitCount) ? aliveUnitCount : 0);
  const critical = kind === 'hit' || kind === 'spark' || kind === 'ember';
  const qualityScale = critical
    ? ([0.68, 0.86, 1] as const)[qualityLevel]
    : ([0.42, 0.72, 1] as const)[qualityLevel];
  const densityStart = critical ? 100 : 72;
  const densityRange = critical ? 520 : 300;
  const densityFloor = critical ? 0.55 : 0.3;
  const densityScale = Math.max(densityFloor, 1 - Math.max(0, safeUnitCount - densityStart) / densityRange);
  const materialScale = kind === 'leaf' || kind === 'meat' || kind === 'dust' || kind === 'smoke' ? 0.9 : 1;
  return Math.max(1, Math.min(count, Math.floor(count * qualityScale * densityScale * materialScale)));
}

export interface FrameTimeSummary {
  averageMs: number;
  p95Ms: number;
  maxMs: number;
}

/** Deterministic frame-time summary used by the in-game pressure-test overlay. */
export function summarizeFrameTimes(samples: readonly number[]): FrameTimeSummary {
  const valid = samples.filter((sample) => Number.isFinite(sample) && sample > 0).sort((a, b) => a - b);
  if (valid.length === 0) return { averageMs: 0, p95Ms: 0, maxMs: 0 };
  const total = valid.reduce((sum, sample) => sum + sample, 0);
  const p95Index = Math.max(0, Math.ceil(valid.length * 0.95) - 1);
  return {
    averageMs: total / valid.length,
    p95Ms: valid[p95Index],
    maxMs: valid[valid.length - 1],
  };
}

export const DEFAULT_PARTICIPANT_PALETTE: Array<{
  colorHex: number;
  colorCss: string;
  accentHex: number;
}> = [
  { colorHex: 0x2563eb, colorCss: '#3b82f6', accentHex: 0x60a5fa }, // Royal Blue
  { colorHex: 0xdc2626, colorCss: '#ef4444', accentHex: 0xf87171 }, // Crimson Red
  { colorHex: 0x059669, colorCss: '#10b981', accentHex: 0x34d399 }, // Emerald Green
  { colorHex: 0xd97706, colorCss: '#f59e0b', accentHex: 0xfbbf24 }, // Amber Gold
  { colorHex: 0x7c3aed, colorCss: '#8b5cf6', accentHex: 0xa78bfa }, // Royal Violet
  { colorHex: 0x0891b2, colorCss: '#06b6d4', accentHex: 0x22d3ee }, // Teal Cyan
];

export interface TeamVisualColor {
  colorHex: number;
  colorCss: string;
}

/** Stable team colours used for unit rings and map outlines, separate from each faction's own livery. */
export const TEAM_VISUAL_PALETTE: readonly TeamVisualColor[] = [
  { colorHex: 0x0ea5e9, colorCss: '#0ea5e9' }, // Team 1 — Azure
  { colorHex: 0xf43f5e, colorCss: '#f43f5e' }, // Team 2 — Rose
  { colorHex: 0x84cc16, colorCss: '#84cc16' }, // Team 3 — Lime
  { colorHex: 0xf59e0b, colorCss: '#f59e0b' }, // Team 4 — Amber
];

export function getTeamVisualColor(team: number): TeamVisualColor {
  const safeTeam = Math.max(1, Number.isFinite(team) ? Math.floor(team) : 1);
  return TEAM_VISUAL_PALETTE[(safeTeam - 1) % TEAM_VISUAL_PALETTE.length];
}

export function createDefaultParticipants(): MatchParticipant[] {
  return [
    {
      id: 'player',
      name: '玩家勢力',
      controller: 'player',
      team: 1,
      civilization: 'medieval',
      ...DEFAULT_PARTICIPANT_PALETTE[0],
    },
    {
      id: 'enemy',
      name: '電腦 AI 2',
      controller: 'ai',
      team: 2,
      civilization: 'anime',
      aiPersonality: 'standard',
      ...DEFAULT_PARTICIPANT_PALETTE[1],
    },
  ];
}

/**
 * Generates distinct, evenly-spaced starting positions around an enlarged tactical ring on the map.
 */
export function generateSpawnPositions(
  count: number,
  radius = 58
): Array<{ x: number; z: number }> {
  if (count <= 0) return [];
  if (count === 2) {
    // Classic diagonal opposition (-46, -40) vs (46, 40) with wide room for outside-TC mines
    return [
      { x: -46, z: -40 },
      { x: 46, z: 40 },
    ];
  }
  const positions: Array<{ x: number; z: number }> = [];
  const startAngle = (-3 * Math.PI) / 4; // Bottom-left / north-west classic camera anchor for slot 0
  for (let i = 0; i < count; i++) {
    const angle = startAngle + (i / count) * Math.PI * 2;
    positions.push({
      x: Math.round(Math.cos(angle) * radius),
      z: Math.round(Math.sin(angle) * radius),
    });
  }
  return positions;
}

/**
 * Returns true if two entities are hostile (different teams and neither is neutral).
 */
/** Primitive-only hostility check for hot paths that already have faction/team values. */
export function areFactionTeamsHostile(
  factionA: FactionId,
  teamA: number | undefined,
  factionB: FactionId,
  teamB: number | undefined,
): boolean {
  if (factionA === 'neutral' || factionB === 'neutral') return false;
  if (teamA !== undefined && teamB !== undefined) return teamA !== teamB;
  return factionA !== factionB;
}

/** Returns true when two entities belong to different non-neutral teams. */
export function areHostile(
  a: { faction: FactionId; team?: number },
  b: { faction: FactionId; team?: number }
): boolean {
  return areFactionTeamsHostile(a.faction, a.team, b.faction, b.team);
}

/**
 * Returns true when a match has zero human players (All-AI spectator battle).
 */
export function isAllAiMatch(participants: MatchParticipant[]): boolean {
  return participants.length > 0 && !participants.some((p) => p.controller === 'player');
}

export interface MatchWinnerSummary {
  team: number;
  factionIds: string[];
  names: string[];
}

export interface MatchOutcome {
  isOver: boolean;
  result?: 'victory' | 'defeat';
  winner?: MatchWinnerSummary | null;
}

/**
 * Pure victory/defeat & all-AI spectator match outcome resolver.
 */
export function resolveMatchOutcome(
  participants: MatchParticipant[],
  units: Array<Pick<UnitEntity, 'faction' | 'team' | 'hp' | 'unitDef'>>,
  buildings: Array<Pick<BuildingEntity, 'faction' | 'team' | 'hp' | 'buildingType'>>
): MatchOutcome {
  const allAi = isAllAiMatch(participants);
  const aliveByFaction = new Map<string, boolean>();

  for (const b of buildings) {
    if (b.hp > 0 && b.buildingType === 'town_center') {
      aliveByFaction.set(b.faction, true);
    }
  }
  for (const u of units) {
    if (u.hp > 0 && (u.unitDef.category !== 'worker' || allAi)) {
      if (u.unitDef.category !== 'worker') {
        aliveByFaction.set(u.faction, true);
      }
    }
  }

  if (allAi) {
    // A faction also survives while it has workers AND any building, or a TC, or military units
    for (const p of participants) {
      if (aliveByFaction.get(p.id)) continue;
      const hasAnyBldg = buildings.some((b) => b.faction === p.id && b.hp > 0);
      const hasAnyUnit = units.some((u) => u.faction === p.id && u.hp > 0);
      if (hasAnyBldg && hasAnyUnit) aliveByFaction.set(p.id, true);
    }

    const aliveTeams = new Set<number>();
    for (const p of participants) {
      if (aliveByFaction.get(p.id)) aliveTeams.add(p.team);
    }

    if (aliveTeams.size <= 1) {
      const winTeam = aliveTeams.size === 1 ? Array.from(aliveTeams)[0] : participants[0]?.team ?? 1;
      const teamParticipants = participants.filter((p) => p.team === winTeam);
      return {
        isOver: true,
        result: 'victory',
        winner: {
          team: winTeam,
          factionIds: teamParticipants.map((p) => p.id),
          names: teamParticipants.map((p) => p.name),
        },
      };
    }
    return { isOver: false };
  }

  const human = participants.find((p) => p.controller === 'player') || participants[0];
  const humanHasTc = buildings.some(
    (b) => b.faction === human.id && b.hp > 0 && b.buildingType === 'town_center'
  );
  const humanHasUnits = units.some((u) => u.faction === human.id && u.hp > 0);

  if (!humanHasTc && !humanHasUnits) {
    const enemyTeam = participants.find((p) => p.team !== human.team)?.team ?? 2;
    const winners = participants.filter((p) => p.team === enemyTeam);
    return {
      isOver: true,
      result: 'defeat',
      winner: {
        team: enemyTeam,
        factionIds: winners.map((p) => p.id),
        names: winners.map((p) => p.name),
      },
    };
  }

  const anyHostileAlive =
    buildings.some(
      (b) =>
        b.hp > 0 &&
        b.buildingType === 'town_center' &&
        areHostile({ faction: human.id, team: human.team }, b)
    ) ||
    units.some(
      (u) =>
        u.hp > 0 &&
        u.unitDef.category !== 'worker' &&
        areHostile({ faction: human.id, team: human.team }, u)
    );

  if (!anyHostileAlive) {
    const winners = participants.filter((p) => p.team === human.team);
    return {
      isOver: true,
      result: 'victory',
      winner: {
        team: human.team,
        factionIds: winners.map((p) => p.id),
        names: winners.map((p) => p.name),
      },
    };
  }

  return { isOver: false };
}

/**
 * Finds closest hostile entity.
 */
export function findClosestEnemy<T extends EntityCommon>(
  x: number,
  z: number,
  myFaction: FactionId,
  entities: T[],
  maxRange = Infinity,
  myTeam?: number
): T | null {
  let closest: T | null = null;
  let minDistanceSquared = Number.POSITIVE_INFINITY;
  const maxRangeSquared = maxRange * maxRange;
  const maxRangeSquaredSlack = Number.isFinite(maxRangeSquared)
    ? Math.max(1, maxRangeSquared) * Number.EPSILON * 4
    : 0;

  for (const ent of entities) {
    if (!areFactionTeamsHostile(myFaction, myTeam, ent.faction, ent.team)) continue;
    if (ent.hp <= 0) continue;
    if ((ent as unknown as Partial<UnitEntity>).garrisonedInBuildingId) continue;

    const dx = ent.x - x;
    const dz = ent.z - z;
    const distanceSquared = dx * dx + dz * dz;
    if (Number.isFinite(distanceSquared)) {
      // Broad-phase reject candidates that cannot beat the exclusive range
      // or the current nearest target. Close comparisons fall back to Math.hypot
      // so floating-point ties keep the original first-roster selection.
      if (
        distanceSquared > maxRangeSquared + maxRangeSquaredSlack ||
        (closest && distanceSquared > minDistanceSquared + Math.max(1, minDistanceSquared) * Number.EPSILON * 4)
      ) continue;
    }

    // Keep the legacy exclusive range boundary, but avoid calculating an
    // actual distance unless the squared values are close enough to require it.
    if (!isInsideRadius2D(x, z, ent.x, ent.z, maxRange)) continue;
    if (!closest || compareDistance2D(ent.x, ent.z, closest.x, closest.z, x, z) < 0) {
      minDistanceSquared = distanceSquared;
      closest = ent;
    }
  }
  return closest;
}

// ------------------ TACTICAL 1v1 COUNTER & CLUSTER TARGETING ------------------

export interface CombatTargetContext {
  defendAnchor?: { x: number; z: number; radius?: number } | null;
  clusterFocusTargetId?: string | null;
  maxSearchRange?: number;
}

/** Reusable buffers for the synchronous per-unit target-selection hot path. */
export interface CombatTargetSelectionScratch {
  /** Reusable hostile candidate list when hostile and allied inputs share a roster. */
  hostileUnitCandidates: UnitEntity[];
  alliesOnTargetCounts: Map<string, number>;
}

export function createCombatTargetSelectionScratch(): CombatTargetSelectionScratch {
  return {
    hostileUnitCandidates: [],
    alliesOnTargetCounts: new Map<string, number>(),
  };
}

const DEFENSIVE_BUILDING_TYPES = new Set([
  'tower',
  'castle',
  'town_center',
  'landmark_citadel',
  'landmark_arsenal',
  'landmark_barracks',
]);

const MILITARY_BUILDING_TYPES = new Set([
  'barracks',
  'archery_range',
  'armory_forge',
  'spirit_shrine',
  'mana_well',
]);

/**
 * Scores how suitable a hostile unit or building is as a 1v1 matchup or focus-fire target
 * for `attacker`. Higher score = better tactical choice.
 */
function scoreUnitMatchupTargetInternal(
  attacker: UnitEntity,
  target: UnitEntity | BuildingEntity,
  alliedUnits: UnitEntity[] = [],
  context: CombatTargetContext = {},
  nearbyAlliesOnly = false,
  precomputedAlliesOnTarget?: ReadonlyMap<string, number>,
  precomputedDistance?: number,
): number {
  const dist = precomputedDistance ?? getDistance(attacker.x, attacker.z, target.x, target.z);
  const attackerCat = attacker.unitDef.category;
  const isFastFlanker = attackerCat === 'cavalry' || attacker.unitDef.stats.speed >= 4.8;
  const isSiege = attackerCat === 'siege' || attacker.unitDefId === 'fantasy_treant';
  const hpRatio = Math.max(0, Math.min(1, target.hp / Math.max(1, target.maxHp)));

  let score = 0;

  // 1. Finisher incentive: finish low-HP targets faster to reduce incoming enemy DPS
  score += (1 - hpRatio) * 30;

  // 2. Squad focus-fire / cluster incentive
  if (context.clusterFocusTargetId && context.clusterFocusTargetId === target.id) {
    score += attackerCat === 'ranged' || attackerCat === 'siege' ? 42 : 24;
  }

  let alliesOnSameTarget = precomputedAlliesOnTarget?.get(target.id) || 0;
  if (!precomputedAlliesOnTarget) {
    for (const ally of alliedUnits) {
      if (
        ally.id !== attacker.id &&
        ally.hp > 0 &&
        ally.faction === attacker.faction &&
        ally.targetEntityId === target.id &&
        (nearbyAlliesOnly || isWithinRadius2D(attacker.x, attacker.z, ally.x, ally.z, 16))
      ) {
        alliesOnSameTarget++;
      }
    }
  }
  if (attackerCat === 'ranged') {
    score += Math.min(4, alliesOnSameTarget) * 10; // ranged units stack focus-fire cleanly without blocking!
  } else if (attackerCat === 'melee' || attackerCat === 'cavalry') {
    // First 2 melee allies focusing is great; >= 4 causes pathing congestion around 1 small unit
    if (alliesOnSameTarget > 0 && alliesOnSameTarget <= 2) score += 8;
    else if (target.type === 'unit' && alliesOnSameTarget >= 4) score -= 22;
  }

  // 3. Base defense priority: enemies threatening allied structures/workers get top priority
  if (context.defendAnchor) {
    const anchorRadius = context.defendAnchor.radius ?? 22;
    const distToAnchor = getDistance(target.x, target.z, context.defendAnchor.x, context.defendAnchor.z);
    if (distToAnchor <= anchorRadius) {
      score += 58 - distToAnchor * 0.8;
    }
  }

  // 4. Role vs Target Counter Matrix (1v1 optimal matchup)
  if (target.type === 'unit') {
    const tUnit = target as UnitEntity;
    const tCat = tUnit.unitDef.category;

    if (isSiege) {
      // Siege prefers hitting clustered slow frontline or defensive fortifications over chasing fast flankers
      score += tCat === 'siege' ? 12 : tCat === 'cavalry' ? -15 : 6;
    } else if (isFastFlanker) {
      // Cavalry & agile ninjas counter backline archers, mages, siege engines & exposed workers
      if (tCat === 'ranged' || tCat === 'siege') score += 55;
      else if (tCat === 'worker') score += 32;
      else if (tCat === 'melee') score += 16;
      else score += 12;
    } else if (attackerCat === 'ranged') {
      // Ranged counters approaching melee & fragile high-DPS enemies while staying safe
      if (tCat === 'melee' || tCat === 'cavalry') score += 46;
      else if (tCat === 'ranged') score += 38;
      else if (tCat === 'siege') score += 28;
      else score += 12;

      // Immediate danger bonus if enemy is closing inside attacker's comfort range
      if (dist <= attacker.unitDef.stats.range + 2) score += 16;
    } else {
      // Frontline Melee intercepts enemy melee, cavalry, ranged threats; deprioritizes chasing buildings
      if (tCat === 'cavalry' || tCat === 'melee') score += 48;
      else if (tCat === 'ranged' || tCat === 'siege') score += 44;
      else if (tCat === 'worker') score += 18;
    }
  } else {
    const tBldg = target as BuildingEntity;
    const isDefensiveBldg = DEFENSIVE_BUILDING_TYPES.has(tBldg.buildingType);
    const isMilitaryBldg = MILITARY_BUILDING_TYPES.has(tBldg.buildingType);

    if (isSiege) {
      // Siege specializes in flattening towers, castles & TCs
      if (isDefensiveBldg) score += 95;
      else if (isMilitaryBldg) score += 62;
      else score += 38;
    } else {
      // Combat troops prefer killing hostile troops & towers before swinging at farms/houses
      if (isDefensiveBldg) score += 12;
      else if (isMilitaryBldg) score += 4;
      else score -= 35; // Avoid wasting DPS on a Farm while enemy army is nearby!
    }
  }

  // 5. Distance decay (ranged/siege care slightly less about extra steps within weapon range)
  const effectiveRange = Math.max(0, dist - (target.type === 'building' ? 2.5 : 0.5));
  const inRangeDiscount = effectiveRange <= attacker.unitDef.stats.range ? 0.5 : 1.0;
  const distWeight = isSiege ? 1.5 : isFastFlanker ? 1.8 : 2.3;
  score -= effectiveRange * distWeight * inRangeDiscount;

  return score;
}

export function scoreUnitMatchupTarget(
  attacker: UnitEntity,
  target: UnitEntity | BuildingEntity,
  alliedUnits: UnitEntity[] = [],
  context: CombatTargetContext = {}
): number {
  return scoreUnitMatchupTargetInternal(attacker, target, alliedUnits, context, false);
}


/**
 * Selects the single highest-value combat target for an individual unit using 1v1 counter scoring.
 */
export function selectOptimalCombatTarget(
  attacker: UnitEntity,
  hostileUnits: UnitEntity[],
  hostileBuildings: BuildingEntity[] = [],
  alliedUnits: UnitEntity[] = [],
  context: CombatTargetContext = {},
  scratch?: CombatTargetSelectionScratch,
): UnitEntity | BuildingEntity | null {
  const maxRange = context.maxSearchRange ?? Infinity;
  const maxRangeSquared = maxRange * maxRange;
  const rangeSquaredSlack = Number.isFinite(maxRangeSquared)
    ? Math.max(1, maxRangeSquared) * Number.EPSILON * 4
    : 0;

  const hostileCandidates = scratch?.hostileUnitCandidates ?? [];
  hostileCandidates.length = 0;
  const alliesOnTargetCounts = scratch?.alliesOnTargetCounts ?? new Map<string, number>();
  alliesOnTargetCounts.clear();

  const countFocusAlly = (ally: UnitEntity): void => {
    if (
      ally.id === attacker.id ||
      ally.hp <= 0 ||
      ally.faction !== attacker.faction ||
      !ally.targetEntityId
    ) return;
    const dx = attacker.x - ally.x;
    const dz = attacker.z - ally.z;
    if (dx * dx + dz * dz > 256) return;
    alliesOnTargetCounts.set(
      ally.targetEntityId,
      (alliesOnTargetCounts.get(ally.targetEntityId) || 0) + 1,
    );
  };

  if (hostileUnits === alliedUnits) {
    // The live engine passes one spatial candidate roster for both roles.
    // Classify each candidate once: hostile units are cached in source order,
    // while local same-faction targets contribute to the focus-fire counters.
    for (const candidate of hostileUnits) {
      if (candidate.hp > 0 && !candidate.garrisonedInBuildingId && areHostile(attacker, candidate)) {
        hostileCandidates.push(candidate);
      }
      countFocusAlly(candidate);
    }
  } else {
    // Keep the public selector's existing behavior for distinct unit rosters.
    for (const ally of alliedUnits) countFocusAlly(ally);
    for (const candidate of hostileUnits) {
      if (candidate.hp > 0 && !candidate.garrisonedInBuildingId && areHostile(attacker, candidate)) {
        hostileCandidates.push(candidate);
      }
    }
  }

  let bestTarget: UnitEntity | BuildingEntity | null = null;
  let bestScore = -Infinity;

  for (const u of hostileCandidates) {
    const dx = u.x - attacker.x;
    const dz = u.z - attacker.z;
    const distanceSquared = dx * dx + dz * dz;
    if (maxRange < 0 || distanceSquared > maxRangeSquared + rangeSquaredSlack) continue;
    const d = getDistance(attacker.x, attacker.z, u.x, u.z);
    if (d > maxRange) continue;
    const s = scoreUnitMatchupTargetInternal(attacker, u, alliedUnits, context, true, alliesOnTargetCounts, d);
    if (s > bestScore || (s === bestScore && (!bestTarget || u.id.localeCompare(bestTarget.id) < 0))) {
      bestScore = s;
      bestTarget = u;
    }
  }

  for (const b of hostileBuildings) {
    if (b.hp <= 0 || !areHostile(attacker, b)) continue;
    const dx = b.x - attacker.x;
    const dz = b.z - attacker.z;
    const distanceSquared = dx * dx + dz * dz;
    if (maxRange < 0 || distanceSquared > maxRangeSquared + rangeSquaredSlack) continue;
    const d = getDistance(attacker.x, attacker.z, b.x, b.z);
    if (d > maxRange) continue;
    const s = scoreUnitMatchupTargetInternal(attacker, b, alliedUnits, context, true, alliesOnTargetCounts, d);
    if (s > bestScore || (s === bestScore && (!bestTarget || b.id.localeCompare(bestTarget.id) < 0))) {
      bestScore = s;
      bestTarget = b;
    }
  }

  return bestTarget;
}


/**
 * Applies target-selection hysteresis so an AI unit does not abandon a valid target
 * for a marginally better option on every strategic tick.
 */
export function shouldSwitchCombatTarget(
  attacker: UnitEntity,
  currentTarget: UnitEntity | BuildingEntity | null | undefined,
  candidateTarget: UnitEntity | BuildingEntity | null | undefined,
  alliedUnits: UnitEntity[] = [],
  context: CombatTargetContext = {},
  minimumScoreGain = 18
): boolean {
  if (
    !candidateTarget ||
    candidateTarget.hp <= 0 ||
    (candidateTarget.type === 'unit' && !!(candidateTarget as UnitEntity).garrisonedInBuildingId) ||
    !areHostile(attacker, candidateTarget)
  ) {
    return false;
  }

  if (
    !currentTarget ||
    currentTarget.hp <= 0 ||
    (currentTarget.type === 'unit' && !!(currentTarget as UnitEntity).garrisonedInBuildingId) ||
    !areHostile(attacker, currentTarget)
  ) {
    return true;
  }

  if (currentTarget.id === candidateTarget.id) return false;

  const scoreGain =
    scoreUnitMatchupTarget(attacker, candidateTarget, alliedUnits, context) -
    scoreUnitMatchupTarget(attacker, currentTarget, alliedUnits, context);
  const requiredGain = Number.isFinite(minimumScoreGain) ? Math.max(0, minimumScoreGain) : 18;
  return scoreGain >= requiredGain;
}


export type CombatFormationRole = 'frontline' | 'backline' | 'flank' | 'siege' | 'support';

export interface CombatFormationSlot {
  unitId: string;
  x: number;
  z: number;
  role: CombatFormationRole;
  lateralIndex: number;
}

/**
 * Assigns deterministic role-based approach slots around a shared objective.
 * Melee screens the front, ranged and siege stay behind, cavalry spreads to both flanks,
 * and support units occupy the protected middle line. Workers are intentionally excluded.
 */
export type CombatFormationLayoutMember = Pick<UnitEntity, 'id' | 'x' | 'z' | 'unitDef'>;

export interface CombatFormationLayoutScratch {
  members: CombatFormationLayoutMember[];
  seenUnitIds: Set<string>;
  frontline: CombatFormationLayoutMember[];
  backline: CombatFormationLayoutMember[];
  cavalry: CombatFormationLayoutMember[];
  support: CombatFormationLayoutMember[];
  siege: CombatFormationLayoutMember[];
  output: CombatFormationSlot[];
}

/** Creates reusable role rosters and output records for sequential formation layouts. */
export function createCombatFormationLayoutScratch(): CombatFormationLayoutScratch {
  return {
    members: [],
    seenUnitIds: new Set<string>(),
    frontline: [],
    backline: [],
    cavalry: [],
    support: [],
    siege: [],
    output: [],
  };
}

/** Releases all entity and slot references held by a match-local formation workspace. */
export function clearCombatFormationLayoutScratch(scratch: CombatFormationLayoutScratch): void {
  scratch.members.length = 0;
  scratch.seenUnitIds.clear();
  scratch.frontline.length = 0;
  scratch.backline.length = 0;
  scratch.cavalry.length = 0;
  scratch.support.length = 0;
  scratch.siege.length = 0;
  scratch.output.length = 0;
}

/**
 * Assigns deterministic role-based approach slots around a shared objective.
 * Melee screens the front, cavalry spreads to the flanks, ranged/special units stay
 * protected and siege remains rearward. A supplied scratch keeps role arrays and
 * slot objects reusable across repeated AI decisions.
 */
export function layoutCombatFormation(
  units: readonly CombatFormationLayoutMember[],
  objective: { x: number; z: number },
  maxWorldExtent = 84,
  reusableScratch?: CombatFormationLayoutScratch,
): CombatFormationSlot[] {
  const scratch = reusableScratch ?? createCombatFormationLayoutScratch();
  const members = scratch.members;
  const seenUnitIds = scratch.seenUnitIds;
  const frontline = scratch.frontline;
  const backline = scratch.backline;
  const cavalry = scratch.cavalry;
  const support = scratch.support;
  const siege = scratch.siege;
  const result = scratch.output;

  members.length = 0;
  seenUnitIds.clear();
  frontline.length = 0;
  backline.length = 0;
  cavalry.length = 0;
  support.length = 0;
  siege.length = 0;

  if (
    !Number.isFinite(objective.x) ||
    !Number.isFinite(objective.z) ||
    !Number.isFinite(maxWorldExtent) ||
    maxWorldExtent <= 0
  ) {
    result.length = 0;
    return result;
  }

  let sumX = 0;
  let sumZ = 0;
  for (const unit of units) {
    if (
      !unit.id ||
      !Number.isFinite(unit.x) ||
      !Number.isFinite(unit.z) ||
      unit.unitDef.category === 'worker' ||
      seenUnitIds.has(unit.id)
    ) continue;

    seenUnitIds.add(unit.id);
    members.push(unit);
    sumX += unit.x;
    sumZ += unit.z;
    switch (unit.unitDef.category) {
      case 'melee': frontline.push(unit); break;
      case 'ranged': backline.push(unit); break;
      case 'cavalry': cavalry.push(unit); break;
      case 'special': support.push(unit); break;
      case 'siege': siege.push(unit); break;
    }
  }

  if (members.length === 0) {
    result.length = 0;
    return result;
  }

  const centerX = sumX / members.length;
  const centerZ = sumZ / members.length;
  let dirX = objective.x - centerX;
  let dirZ = objective.z - centerZ;
  const dirLength = Math.hypot(dirX, dirZ);
  if (dirLength < 0.001) {
    dirX = 1;
    dirZ = 0;
  } else {
    dirX /= dirLength;
    dirZ /= dirLength;
  }
  const sideX = -dirZ;
  const sideZ = dirX;
  const limit = Math.max(1, maxWorldExtent);
  const spacingScale = Math.min(1.55, 1 + Math.max(0, members.length - 8) * 0.006);
  const centered = (index: number, count: number, spacing: number) =>
    (index - (count - 1) / 2) * spacing;
  let outputIndex = 0;

  const writeSlot = (
    unitId: string,
    role: CombatFormationRole,
    depth: number,
    lateral: number,
    lateralIndex: number,
  ): void => {
    const x = Math.max(-limit, Math.min(limit, objective.x - dirX * depth + sideX * lateral));
    const z = Math.max(-limit, Math.min(limit, objective.z - dirZ * depth + sideZ * lateral));
    let entry = result[outputIndex];
    if (!entry) {
      entry = { unitId, role, lateralIndex, x, z };
      result.push(entry);
    } else {
      entry.unitId = unitId;
      entry.role = role;
      entry.lateralIndex = lateralIndex;
      entry.x = x;
      entry.z = z;
    }
    outputIndex++;
  };

  frontline.sort((a, b) => a.id.localeCompare(b.id));
  for (let index = 0; index < frontline.length; index++) {
    writeSlot(frontline[index].id, 'frontline', 5.2 * spacingScale, centered(index, frontline.length, 2.1 * spacingScale), index);
  }

  backline.sort((a, b) => a.id.localeCompare(b.id));
  for (let index = 0; index < backline.length; index++) {
    writeSlot(backline[index].id, 'backline', 11.2 * spacingScale, centered(index, backline.length, 2.4 * spacingScale), index);
  }

  cavalry.sort((a, b) => a.id.localeCompare(b.id));
  for (let index = 0; index < cavalry.length; index++) {
    const rank = Math.floor(index / 2);
    const flank = index % 2 === 0 ? -1 : 1;
    writeSlot(cavalry[index].id, 'flank', (8.2 + rank * 1.4) * spacingScale, flank * (5.2 + rank * 2.1) * spacingScale, index);
  }

  support.sort((a, b) => a.id.localeCompare(b.id));
  for (let index = 0; index < support.length; index++) {
    writeSlot(support[index].id, 'support', 9.0 * spacingScale, centered(index, support.length, 2.7 * spacingScale), index);
  }

  siege.sort((a, b) => a.id.localeCompare(b.id));
  for (let index = 0; index < siege.length; index++) {
    writeSlot(siege[index].id, 'siege', 18.5 * spacingScale, centered(index, siege.length, 3.6 * spacingScale), index);
  }

  result.length = outputIndex;
  result.sort((a, b) => a.unitId.localeCompare(b.unitId));
  return result;
}

export interface RaidTargetAssignment {
  raiderId: string;
  targetId: string;
}

export interface RaidTargetAssignmentScratch<
  R extends { id: string; x: number; z: number; targetEntityId?: string },
  T extends { id: string; x: number; z: number },
> {
  orderedRaiders: R[];
  orderedTargets: T[];
  targetById: Map<string, T>;
  counts: Map<string, number>;
  assigned: Map<string, string>;
  output: RaidTargetAssignment[];
}

/** Creates reusable caller-owned storage for sequential raid assignment passes. */
export function createRaidTargetAssignmentScratch<
  R extends { id: string; x: number; z: number; targetEntityId?: string },
  T extends { id: string; x: number; z: number },
>(): RaidTargetAssignmentScratch<R, T> {
  return {
    orderedRaiders: [],
    orderedTargets: [],
    targetById: new Map<string, T>(),
    counts: new Map<string, number>(),
    assigned: new Map<string, string>(),
    output: [],
  };
}

/** Releases references held by a match-local raid assignment workspace. */
export function clearRaidTargetAssignmentScratch<
  R extends { id: string; x: number; z: number; targetEntityId?: string },
  T extends { id: string; x: number; z: number },
>(scratch: RaidTargetAssignmentScratch<R, T>): void {
  scratch.orderedRaiders.length = 0;
  scratch.orderedTargets.length = 0;
  scratch.targetById.clear();
  scratch.counts.clear();
  scratch.assigned.clear();
  scratch.output.length = 0;
}

/**
 * Distributes raiders across exposed targets, caps focus-fire per target, and preserves
 * still-valid existing assignments before allocating unassigned units by proximity.
 *
 * Supplying a scratch workspace avoids per-decision copies, filtered arrays, maps and
 * result objects. Stable-ID ordering, capacity limits and sticky assignments are unchanged.
 */
export function assignRaidTargets<
  R extends { id: string; x: number; z: number; targetEntityId?: string },
  T extends { id: string; x: number; z: number },
>(
  raiders: readonly R[],
  targets: readonly T[],
  maxAttackersPerTarget = 2,
  reusableScratch?: RaidTargetAssignmentScratch<R, T>,
): RaidTargetAssignment[] {
  const scratch = reusableScratch ?? createRaidTargetAssignmentScratch<R, T>();
  const orderedRaiders = scratch.orderedRaiders;
  const orderedTargets = scratch.orderedTargets;
  const targetById = scratch.targetById;
  const counts = scratch.counts;
  const assigned = scratch.assigned;
  const output = scratch.output;

  orderedRaiders.length = 0;
  orderedTargets.length = 0;
  targetById.clear();
  counts.clear();
  assigned.clear();
  if (raiders.length === 0 || targets.length === 0 || !Number.isFinite(maxAttackersPerTarget)) {
    output.length = 0;
    return output;
  }

  const capacity = Math.max(1, Math.floor(maxAttackersPerTarget));
  for (const raider of raiders) orderedRaiders.push(raider);
  orderedRaiders.sort((a, b) => a.id.localeCompare(b.id));

  for (const target of targets) {
    if (target.id && Number.isFinite(target.x) && Number.isFinite(target.z)) {
      orderedTargets.push(target);
    }
  }
  orderedTargets.sort((a, b) => a.id.localeCompare(b.id));
  for (const target of orderedTargets) targetById.set(target.id, target);

  // Keep valid existing assignments first to avoid oscillation between nearby workers.
  for (const raider of orderedRaiders) {
    const current = raider.targetEntityId ? targetById.get(raider.targetEntityId) : undefined;
    if (!current || (counts.get(current.id) || 0) >= capacity) continue;
    assigned.set(raider.id, current.id);
    counts.set(current.id, (counts.get(current.id) || 0) + 1);
  }

  // Fill remaining raiders with the nearest target that still has capacity.
  for (const raider of orderedRaiders) {
    if (assigned.has(raider.id)) continue;
    let nearest: T | null = null;
    let nearestDistance = Infinity;
    for (const target of orderedTargets) {
      if ((counts.get(target.id) || 0) >= capacity) continue;
      const distance = getDistance(raider.x, raider.z, target.x, target.z);
      if (
        distance < nearestDistance - 0.0001 ||
        (Math.abs(distance - nearestDistance) <= 0.0001 && (!nearest || target.id < nearest.id))
      ) {
        nearest = target;
        nearestDistance = distance;
      }
    }
    if (!nearest) continue;
    assigned.set(raider.id, nearest.id);
    counts.set(nearest.id, (counts.get(nearest.id) || 0) + 1);
  }

  let outputIndex = 0;
  for (const raider of orderedRaiders) {
    const targetId = assigned.get(raider.id);
    if (targetId === undefined) continue;
    let entry = output[outputIndex];
    if (!entry) {
      entry = { raiderId: raider.id, targetId };
      output.push(entry);
    } else {
      entry.raiderId = raider.id;
      entry.targetId = targetId;
    }
    outputIndex++;
  }
  output.length = outputIndex;
  return output;
}

/**
 * Picks a coordinated cluster focus-fire target for an entire squad based on squad centroid,
 * enemy concentration, threat priority, and siege fortifications.
 */
/**
 * Selects available frontline escorts near a siege group without overriding units with active orders.
 * Melee and cavalry are preferred as screens, while proximity keeps the escort from being left behind.
 */
export function selectSiegeEscortUnits<
  T extends { id: string; x: number; z: number; state: string; unitDef: { category: UnitCategory } }
>(
  siegeUnits: readonly { x: number; z: number }[],
  candidates: readonly T[],
  maxEscortCount: number
): T[] {
  if (siegeUnits.length === 0 || maxEscortCount <= 0) return [];

  const centerX = siegeUnits.reduce((sum, unit) => sum + unit.x, 0) / siegeUnits.length;
  const centerZ = siegeUnits.reduce((sum, unit) => sum + unit.z, 0) / siegeUnits.length;
  const rolePenalty: Partial<Record<UnitCategory, number>> = {
    melee: 0,
    cavalry: 2.2,
    ranged: 7.5,
  };

  return candidates
    .filter(
      (unit) =>
        unit.state === 'idle' &&
        unit.unitDef.category !== 'siege' &&
        unit.unitDef.category !== 'worker'
    )
    .map((unit) => ({
      unit,
      score:
        getDistance(centerX, centerZ, unit.x, unit.z) * 0.75 +
        (rolePenalty[unit.unitDef.category] ?? 9),
    }))
    .sort((a, b) => a.score - b.score)
    .slice(0, Math.floor(maxEscortCount))
    .map((entry) => entry.unit);
}

export interface SiegeEscortAssignment<T> {
  escort: T;
  siegeId: string;
  /** Stable lateral slot within this siege unit's escort screen. */
  slotIndex: number;
}

/**
 * Maintains a stable escort roster around active siege units.
 * Previously assigned escorts stay attached while moving or intercepting threats;
 * only idle, unassigned units may be recruited into the screen.
 */
export function selectSiegeEscortAssignments<
  T extends {
    id: string;
    x: number;
    z: number;
    state: string;
    siegeEscortTargetId?: string;
    unitDef: { category: UnitCategory };
  }
>(
  siegeUnits: readonly { id: string; x: number; z: number }[],
  candidates: readonly T[],
  maxEscortCount: number,
): SiegeEscortAssignment<T>[] {
  const limit = Number.isFinite(maxEscortCount) ? Math.max(0, Math.floor(maxEscortCount)) : 0;
  const activeSieges = siegeUnits
    .filter((siege) => !!siege.id && Number.isFinite(siege.x) && Number.isFinite(siege.z))
    .slice()
    .sort((a, b) => a.id.localeCompare(b.id));
  if (activeSieges.length === 0 || limit === 0) return [];

  const siegeById = new Map(activeSieges.map((siege) => [siege.id, siege] as const));
  const isEligible = (unit: T) =>
    !!unit.id &&
    Number.isFinite(unit.x) &&
    Number.isFinite(unit.z) &&
    unit.unitDef.category !== 'siege' &&
    unit.unitDef.category !== 'worker' &&
    (unit.unitDef.category === 'melee' ||
      unit.unitDef.category === 'cavalry' ||
      unit.unitDef.category === 'ranged' ||
      unit.unitDef.category === 'special');
  const rolePenalty: Partial<Record<UnitCategory, number>> = {
    melee: 0,
    cavalry: 2.2,
    ranged: 7.5,
    special: 9,
  };

  const chosen: Array<{ escort: T; siegeId: string }> = [];
  const chosenIds = new Set<string>();

  // Keep existing links first so a moving escort is never dropped and re-recruited
  // on every AI planning tick.
  for (const candidate of candidates) {
    if (chosen.length >= limit) break;
    if (
      !isEligible(candidate) ||
      (candidate.state !== 'idle' && candidate.state !== 'moving' && candidate.state !== 'attacking') ||
      !candidate.siegeEscortTargetId ||
      !siegeById.has(candidate.siegeEscortTargetId) ||
      chosenIds.has(candidate.id)
    ) continue;

    chosen.push({ escort: candidate, siegeId: candidate.siegeEscortTargetId });
    chosenIds.add(candidate.id);
  }

  const rankedIdle: Array<{ escort: T; siegeId: string; score: number; sourceIndex: number }> = [];
  candidates.forEach((candidate, sourceIndex) => {
    if (!isEligible(candidate) || candidate.state !== 'idle' || chosenIds.has(candidate.id)) return;

    let bestSiegeId: string | null = null;
    let bestScore = Infinity;
    for (const siege of activeSieges) {
      const score =
        getDistance(siege.x, siege.z, candidate.x, candidate.z) * 0.75 +
        (rolePenalty[candidate.unitDef.category] ?? 9);
      if (
        score < bestScore - 0.0001 ||
        (Math.abs(score - bestScore) <= 0.0001 && (!bestSiegeId || siege.id < bestSiegeId))
      ) {
        bestScore = score;
        bestSiegeId = siege.id;
      }
    }
    if (bestSiegeId) rankedIdle.push({ escort: candidate, siegeId: bestSiegeId, score: bestScore, sourceIndex });
  });

  rankedIdle.sort((a, b) => a.score - b.score || a.sourceIndex - b.sourceIndex);
  for (const entry of rankedIdle) {
    if (chosen.length >= limit) break;
    chosen.push({ escort: entry.escort, siegeId: entry.siegeId });
    chosenIds.add(entry.escort.id);
  }

  const nextSlotBySiege = new Map<string, number>();
  return chosen
    .slice()
    .sort((a, b) => a.siegeId.localeCompare(b.siegeId) || a.escort.id.localeCompare(b.escort.id))
    .map((entry) => {
      const slotIndex = nextSlotBySiege.get(entry.siegeId) || 0;
      nextSlotBySiege.set(entry.siegeId, slotIndex + 1);
      return { ...entry, slotIndex };
    });
}

export function selectClusterFocusTarget(
  squadUnits: UnitEntity[],
  hostileUnits: UnitEntity[],
  hostileBuildings?: BuildingEntity[],
  options?: { maxEnemyRangeFromCentroid?: number; defendAnchor?: { x: number; z: number; radius?: number } | null }
): UnitEntity | BuildingEntity | null {
  if (squadUnits.length === 0) return null;

  // The previous reduce/find/some traversed the same squad three times.
  // Preserve each source-order rule while collecting all aggregate data in one pass.
  let sumX = 0;
  let sumZ = 0;
  let representative: UnitEntity | null = null;
  let hasSiegeUnit = false;
  for (const unit of squadUnits) {
    sumX += unit.x;
    sumZ += unit.z;
    if (!representative && unit.hp > 0) representative = unit;
    if (unit.hp > 0 && (unit.unitDef.category === 'siege' || unit.unitDefId === 'fantasy_treant')) {
      hasSiegeUnit = true;
    }
  }
  const cx = sumX / squadUnits.length;
  const cz = sumZ / squadUnits.length;
  const requestedRange = options?.maxEnemyRangeFromCentroid;
  const defendAnchor = options?.defendAnchor;
  const defendAnchorRadius = defendAnchor?.radius ?? 22;
  const defendAnchorRadiusSquared = defendAnchorRadius * defendAnchorRadius;
  const defendAnchorRadiusSquaredSlack = Number.isFinite(defendAnchorRadiusSquared)
    ? Math.max(1, defendAnchorRadiusSquared) * Number.EPSILON * 4
    : 0;
  const maxRange =
    requestedRange === Infinity
      ? Infinity
      : typeof requestedRange === 'number' && Number.isFinite(requestedRange)
        ? Math.max(0, requestedRange)
        : 26;
  const maxRangeSquared = maxRange * maxRange;
  const rangeSquaredSlack = Number.isFinite(maxRangeSquared)
    ? Math.max(1, maxRangeSquared) * Number.EPSILON * 4
    : 0;
  const squadRepresentative = representative || squadUnits[0];

  let bestTarget: UnitEntity | BuildingEntity | null = null;
  let bestScore = -Infinity;

  // Compare units and structures in one scoring pass. Returning as soon as a unit is
  // found would make defensive buildings invisible whenever even a low-value worker
  // happened to be inside the acquisition radius.
  for (const unit of hostileUnits) {
    if (
      unit.hp <= 0 ||
      unit.garrisonedInBuildingId ||
      !areFactionTeamsHostile(squadRepresentative.faction, squadRepresentative.team, unit.faction, unit.team)
    ) continue;
    const dx = unit.x - cx;
    const dz = unit.z - cz;
    const distanceSquared = dx * dx + dz * dz;
    if (distanceSquared > maxRangeSquared + rangeSquaredSlack) continue;
    const distance = getDistance(cx, cz, unit.x, unit.z);
    if (distance > maxRange) continue;

    let unitScore = 45;
    if (unit.unitDef.category === 'ranged' || unit.unitDef.category === 'siege') unitScore += 28;
    else if (unit.unitDef.category !== 'worker') unitScore += 18;

    // Finish wounded high-value threats and protect the area around a defended anchor.
    const hpRatio = Math.max(0, Math.min(1, unit.hp / Math.max(1, unit.maxHp)));
    unitScore += (1 - hpRatio) * 35;
    if (defendAnchor && defendAnchorRadius >= 0) {
      const anchorDx = unit.x - defendAnchor.x;
      const anchorDz = unit.z - defendAnchor.z;
      const anchorDistanceSquared = anchorDx * anchorDx + anchorDz * anchorDz;
      if (anchorDistanceSquared <= defendAnchorRadiusSquared + defendAnchorRadiusSquaredSlack) {
        unitScore += 40;
      }
    }
    unitScore -= distance * 1.4;

    const tied = Math.abs(unitScore - bestScore) <= 0.0001;
    if (
      unitScore > bestScore + 0.0001 ||
      (tied && (!bestTarget || unit.id.localeCompare(bestTarget.id) < 0))
    ) {
      bestScore = unitScore;
      bestTarget = unit;
    }
  }

  if (hostileBuildings) {
    for (const building of hostileBuildings) {
      if (
        building.hp <= 0 ||
        !areFactionTeamsHostile(
          squadRepresentative.faction,
          squadRepresentative.team,
          building.faction,
          building.team,
        )
      ) continue;
      const dx = building.x - cx;
      const dz = building.z - cz;
      const distanceSquared = dx * dx + dz * dz;
      if (distanceSquared > maxRangeSquared + rangeSquaredSlack) continue;
      const distance = getDistance(cx, cz, building.x, building.z);
      // Cluster focus is a local tactical choice. Distant defenses must not pull the
      // whole army across the map; the strategic stronghold remains the fallback.
      if (distance > maxRange) continue;

      const isDefensive = DEFENSIVE_BUILDING_TYPES.has(building.buildingType);
      const isMilitary = MILITARY_BUILDING_TYPES.has(building.buildingType);
      let buildingScore = isDefensive
        ? hasSiegeUnit
          ? 88
          : 66
        : isMilitary
          ? 42
          : 12;
      const hpRatio = Math.max(0, Math.min(1, building.hp / Math.max(1, building.maxHp)));
      buildingScore += (1 - hpRatio) * 25;
      buildingScore -= distance * (hasSiegeUnit ? 1.25 : 1.45);

      const tied = Math.abs(buildingScore - bestScore) <= 0.0001;
      if (
        buildingScore > bestScore + 0.0001 ||
        (tied && (!bestTarget || building.id.localeCompare(bestTarget.id) < 0))
      ) {
        bestScore = buildingScore;
        bestTarget = building;
      }
    }
  }

  return bestTarget;
}

// ------------------ AUDIO, LOCOMOTION & BUILDING VISUAL STATE HELPERS ------------------

/**
 * Computes smooth spatial audio attenuation [0..1] based on distance from the camera listener.
 * Returns 0 outside maxHearingRange so distant off-screen skirmishes never saturate audio voices.
 */
export function computeSpatialAudioGain(
  distToListener: number,
  maxHearingRange = 42
): number {
  if (!Number.isFinite(distToListener) || distToListener < 0) return 1;
  if (maxHearingRange <= 0 || distToListener >= maxHearingRange) return 0;
  const normalized = Math.max(0, Math.min(1, distToListener / maxHearingRange));
  // Gentle quadratic-cosine rolloff: full clarity near focus, smooth fade toward screen edges
  const falloff = Math.pow(1 - normalized, 1.55);
  return +Math.max(0, Math.min(1, falloff)).toFixed(4);
}

export interface GameSpeedOption {
  value: number;
  label: string;
  tag: string;
}

export const GAME_SPEED_OPTIONS: ReadonlyArray<GameSpeedOption> = [
  { value: 1.0, label: '1x', tag: '標準' },
  { value: 1.5, label: '1.5x', tag: '略快' },
  { value: 2.0, label: '2x', tag: '快速' },
  { value: 10.0, label: '10x', tag: '極速' },
  { value: 20.0, label: '20x', tag: '超高速' },
];

export function getNextGameSpeed(currentSpeed: number): number {
  const idx = GAME_SPEED_OPTIONS.findIndex((o) => Math.abs(o.value - currentSpeed) < 0.01);
  if (idx < 0) return GAME_SPEED_OPTIONS[0].value;
  return GAME_SPEED_OPTIONS[(idx + 1) % GAME_SPEED_OPTIONS.length].value;
}

/**
 * Splits high-multiplier frame deltas (up to 20x) into collision-safe simulation sub-steps
 * so high speeds accelerate game time accurately without unit tunneling or browser stalls.
 */
export function computeSimulationSubsteps(
  rawDt: number,
  gameSpeed: number,
  isSoftwareGl = false
): { stepDt: number; steps: number } {
  const safeRaw = Math.min(Math.max(0.001, Number.isFinite(rawDt) ? rawDt : 0.016), isSoftwareGl ? 0.2 : 0.05);
  const safeSpeed = Math.max(0.25, Math.min(20, Number.isFinite(gameSpeed) ? gameSpeed : 1));
  const maxFrameSimDt = isSoftwareGl ? 1.8 : 1.5;
  const totalDt = Math.min(safeRaw * safeSpeed, maxFrameSimDt);
  const steps = Math.max(1, Math.ceil(totalDt / 0.05));
  return {
    stepDt: totalDt / steps,
    steps,
  };
}

export interface BuildingVisualState {
  stage: 1 | 2 | 3 | 4; // 1=foundation/scaffold, 2=walls framing, 3=roof/details, 4=completed
  tier1Reveal: number; // 0..1 grounded base plinth
  tier2Reveal: number; // 0..1 main structural walls
  tier3Reveal: number; // 0..1 roofs, turrets, finials
  showScaffold: boolean;
  scaffoldHeightScale: number;
  foundationReveal: number; // 0..1 construction earth pad & corner stakes settle
  planksOpacity: number; // 0..1 scaffolding catwalk plank fade during erection/dismantle
  hpRatio: number;
  damageSeverity: number; // 0 (healthy) -> 1 (critically wrecked)
  isSmoking: boolean;
  isBurning: boolean;
  sagTiltRad: number;
}

const clamp01 = (v: number): number => Math.max(0, Math.min(1, v));
const smooth01 = (v: number): number => {
  const t = clamp01(v);
  return t * t * (3 - 2 * t);
};

/**
 * Pure state mapper for staged building construction (avoiding whole-mesh Y stretching/floating)
 * and progressive structural damage (scorching, smoke, fire, slight structural tilt).
 */
export function computeBuildingVisualState(
  isConstructed: boolean,
  buildProgress: number,
  hp: number,
  maxHp: number
): BuildingVisualState {
  const p = isConstructed ? 1 : clamp01(buildProgress);
  const hpRatio = clamp01(hp / Math.max(1, maxHp));

  const stage: 1 | 2 | 3 | 4 = isConstructed || p >= 1
    ? 4
    : p < 0.34
    ? 1
    : p < 0.72
    ? 2
    : 3;

  // Smooth, continuous vertical emergence per architectural tier (grounded from base upward)
  const tier1Reveal = isConstructed ? 1 : clamp01(0.06 + smooth01(p / 0.3) * 0.94);
  const tier2Reveal = isConstructed ? 1 : smooth01((p - 0.2) / 0.5);
  const tier3Reveal = isConstructed ? 1 : smooth01((p - 0.62) / 0.36);

  const showScaffold = !isConstructed && p < 0.995;
  const scaffoldHeightScale = p < 0.1
    ? 0.08 + smooth01(p / 0.1) * 0.44
    : p < 0.86
    ? 0.52 + smooth01((p - 0.1) / 0.72) * 0.48
    : Math.max(0.05, 1 - smooth01((p - 0.86) / 0.14) * 0.95);

  const foundationReveal = isConstructed
    ? 0
    : p < 0.12
    ? 0.25 + smooth01(p / 0.12) * 0.75
    : p > 0.88
    ? Math.max(0.1, 1 - smooth01((p - 0.88) / 0.12) * 0.9)
    : 1;

  const planksOpacity = isConstructed
    ? 0
    : p < 0.14
    ? smooth01(p / 0.14)
    : p > 0.86
    ? 1 - smooth01((p - 0.86) / 0.14)
    : 1;

  const damageSeverity = isConstructed && hpRatio < 0.78
    ? clamp01((0.78 - hpRatio) / 0.78)
    : 0;

  return {
    stage,
    tier1Reveal,
    tier2Reveal,
    tier3Reveal,
    showScaffold,
    scaffoldHeightScale,
    foundationReveal,
    planksOpacity,
    hpRatio,
    damageSeverity,
    isSmoking: isConstructed && hpRatio > 0 && hpRatio < 0.72,
    isBurning: isConstructed && hpRatio > 0 && hpRatio < 0.38,
    sagTiltRad: isConstructed && hpRatio > 0 && hpRatio < 0.45
      ? ((0.45 - hpRatio) / 0.45) * 0.048
      : 0,
  };
}

/**
 * Computes exact stride phase increment (in radians) locked to horizontal ground displacement,
 * so feet plant naturally onto terrain at every movement speed without ice-skating.
 */
export function computeStridePhaseDelta(
  distMoved: number,
  unitScale = 1,
  isMounted = false
): number {
  if (!Number.isFinite(distMoved) || distMoved <= 0) return 0;
  const safeScale = Math.max(0.5, unitScale || 1);
  // Full gait cycle (2*PI) covers ~0.92m on foot or ~1.55m for a galloping mount
  const fullCycleDist = (isMounted ? 1.55 : 0.92) * safeScale;
  const delta = (distMoved / fullCycleDist) * (Math.PI * 2);
  return Math.min(1.15, delta);
}



/** Star-oath comet: one relic per match, a choice between home buff and instant shrine claim. */
export type StarRelicPhase = 'waiting' | 'ground' | 'carried' | 'spent';

export const STAR_RELIC_FALL_AT = 72;
export const STAR_RELIC_CHANNEL_SEC = 5.5;
export const STAR_RELIC_PICKUP_RANGE = 2.15;
export const STAR_RELIC_OATH_SEC = 75;
export const STAR_RELIC_CARRY_SPEED = 0.78;
export const STAR_RELIC_OATH_GATHER = 1.2;

export interface StarRelicWorkerQueryUnit {
  id: string;
  x: number;
  z: number;
  hp: number;
  faction: string;
  garrisonedInBuildingId?: string;
  state: string;
  currentActionText?: string;
  unitDef: {
    category: string;
    isNaval?: boolean;
  };
}

/**
 * Selects the nearest worker in the comet's exact pickup radius.
 * Candidate lists may come from a spatial grid and therefore have a different
 * iteration order from the original unit roster; exact distance ties retain
 * the roster-first behavior used by the original full scan.
 */
export function selectNearestStarRelicWorker<Unit extends StarRelicWorkerQueryUnit>(
  candidates: readonly Unit[],
  rosterOrder: readonly Unit[],
  x: number,
  z: number,
  maxRange: number,
): Unit | null {
  if (
    !Number.isFinite(x) ||
    !Number.isFinite(z) ||
    !Number.isFinite(maxRange) ||
    maxRange < 0
  ) return null;

  let best: Unit | null = null;
  let bestRosterIndex = -1;
  for (const unit of candidates) {
    // Preserve the original ground-search comparison semantics, including
    // rejecting non-finite distances while allowing only positive-distance checks.
    if (unit.hp <= 0 || unit.garrisonedInBuildingId) continue;
    if (unit.unitDef.category !== 'worker' || unit.unitDef.isNaval) continue;
    if (!isWithinRadius2D(unit.x, unit.z, x, z, maxRange)) continue;

    const distanceOrder = best
      ? compareDistance2D(unit.x, unit.z, best.x, best.z, x, z)
      : -1;
    if (!best || distanceOrder < 0) {
      best = unit;
      bestRosterIndex = -1;
      continue;
    }

    if (distanceOrder === 0) {
      if (bestRosterIndex < 0) bestRosterIndex = rosterOrder.indexOf(best);
      const candidateRosterIndex = rosterOrder.indexOf(unit);
      if (candidateRosterIndex >= 0 && (bestRosterIndex < 0 || candidateRosterIndex < bestRosterIndex)) {
        best = unit;
        bestRosterIndex = candidateRosterIndex;
      }
    }
  }
  return best;
}

/**
 * Rebuilds one first-eligible worker per faction in original roster order.
 * This replaces one full unit scan per AI participant while preserving the
 * previous Array.find semantics and its action-state filter.
 */
export function rebuildStarRelicAiWorkerRosterByFaction<
  Unit extends StarRelicWorkerQueryUnit,
>(
  units: readonly Unit[],
  output: Map<string, Unit>,
): Map<string, Unit> {
  output.clear();
  for (const unit of units) {
    if (!(unit.hp > 0) || unit.garrisonedInBuildingId) continue;
    if (unit.unitDef.category !== 'worker' || unit.unitDef.isNaval) continue;
    if (unit.state !== 'idle' && unit.currentActionText !== '前往星誓') continue;
    if (!output.has(unit.faction)) output.set(unit.faction, unit);
  }
  return output;
}

export function starRelicShouldFall(simTime: number, phase: StarRelicPhase): boolean {
  return phase === 'waiting' && simTime >= STAR_RELIC_FALL_AT;
}

/** Channel builds while a worker stands on the comet; decays if they step away. */
export function advanceStarRelicChannel(channel: number, inRange: boolean, dt: number): number {
  if (dt <= 0) return channel;
  if (!inRange) return Math.max(0, channel - dt * 1.6);
  return channel + dt;
}

export function starRelicChannelComplete(channel: number): boolean {
  return channel >= STAR_RELIC_CHANNEL_SEC;
}

/** Prefer a landing that is not inside any player's spawn courtyard. */
export function pickStarRelicSite(
  rand: () => number,
  avoid: Array<{ x: number; z: number }>
): { x: number; z: number } {
  for (let i = 0; i < 28; i++) {
    const x = (rand() - 0.5) * 110;
    const z = (rand() - 0.5) * 110;
    const clear = avoid.every((a) => isBeyondRadius2D(a.x, a.z, x, z, 20));
    if (clear) return { x, z };
  }
  return { x: 0, z: 8 };
}

export interface StarRelicShrineCandidate {
  x: number;
  z: number;
  radius: number;
  ownerFaction: string;
}

/** Finds the nearest shrine within relic delivery range without temporary arrays or sorting. */
export function selectNearestStarRelicDeliveryShrine<T extends StarRelicShrineCandidate>(
  x: number,
  z: number,
  shrines: readonly T[],
): T | null {
  let nearest: T | null = null;
  for (const shrine of shrines) {
    if (!isWithinRadius2D(x, z, shrine.x, shrine.z, shrine.radius + 0.4)) continue;
    if (!nearest || compareDistance2D(shrine.x, shrine.z, nearest.x, nearest.z, x, z) < 0) {
      nearest = shrine;
    }
  }
  return nearest;
}

/** Finds the nearest shrine not owned by the relic carrier's faction, preserving source-order ties. */
export function selectNearestUnownedStarRelicShrine<T extends StarRelicShrineCandidate>(
  x: number,
  z: number,
  faction: string,
  shrines: readonly T[],
): T | null {
  let nearest: T | null = null;
  for (const shrine of shrines) {
    if (shrine.ownerFaction === faction) continue;
    if (!nearest || compareDistance2D(shrine.x, shrine.z, nearest.x, nearest.z, x, z) < 0) {
      nearest = shrine;
    }
  }
  return nearest;
}

export type StarRelicDelivery = 'oath' | 'shrine' | 'none';

export function resolveStarRelicDelivery(opts: {
  carrierX: number;
  carrierZ: number;
  townCenterX: number;
  townCenterZ: number;
  shrine?: { x: number; z: number; radius: number; ownerFaction: string; carrierFaction: string } | null;
}): StarRelicDelivery {
  if (
    opts.shrine &&
    opts.shrine.ownerFaction !== opts.shrine.carrierFaction &&
    isWithinRadius2D(opts.carrierX, opts.carrierZ, opts.shrine.x, opts.shrine.z, opts.shrine.radius + 0.4)
  ) {
    return 'shrine';
  }
  if (isWithinRadius2D(opts.carrierX, opts.carrierZ, opts.townCenterX, opts.townCenterZ, 4.2)) {
    return 'oath';
  }
  return 'none';
}

// ------------------ CONTESTED SHRINE PRESENCE & SUMMARY ------------------

export interface ShrinePresenceEvaluation {
  leader: FactionId | null;
  leaderWeight: number;
  isTie: boolean;
  isContested: boolean;
  activeFactions: FactionId[];
}

export interface ContestedPresenceFactionWeight {
  faction: FactionId;
  team: number;
  weight: number;
  order?: number;
}

/** Match-scoped scratch for shrine presence aggregation and stable faction ordering. */
export interface ContestedPresenceScratch {
  factionWeightsById: Map<FactionId, ContestedPresenceFactionWeight>;
  teamWeightsById: Map<number, number>;
  factionEntries: ContestedPresenceFactionWeight[];
  result: ShrinePresenceEvaluation;
}

export function createContestedPresenceScratch(): ContestedPresenceScratch {
  return {
    factionWeightsById: new Map<FactionId, ContestedPresenceFactionWeight>(),
    teamWeightsById: new Map<number, number>(),
    factionEntries: [],
    result: {
      leader: null,
      leaderWeight: 0,
      isTie: false,
      isContested: false,
      activeFactions: [],
    },
  };
}

/**
 * Evaluates unit presence inside a contested shrine by team & faction weight.
 * Candidate order can come from a spatial hash, so optional original roster
 * indices preserve the same faction tie winner as a full unit-roster scan.
 *
 * Pass match-scoped scratch and a point-owned active-factions array to reuse
 * Maps, aggregate records, the result object and output storage across updates.
 */
export function evaluateContestedPresence(
  entries: Array<{ faction: FactionId; team: number; weight: number; order?: number }>,
  scratch: ContestedPresenceScratch = createContestedPresenceScratch(),
  activeFactionsOutput: FactionId[] = scratch.result.activeFactions,
): ShrinePresenceEvaluation {
  const byFaction = scratch.factionWeightsById;
  const byTeam = scratch.teamWeightsById;
  const factionEntries = scratch.factionEntries;
  byFaction.clear();
  byTeam.clear();

  let factionCount = 0;
  for (const entry of entries) {
    if (!(entry.weight > 0)) continue;

    const previous = byFaction.get(entry.faction);
    if (previous) {
      previous.weight += entry.weight;
      if (entry.order !== undefined && (previous.order === undefined || entry.order < previous.order)) {
        previous.order = entry.order;
      }
    } else {
      let aggregate = factionEntries[factionCount];
      if (!aggregate) {
        aggregate = {
          faction: entry.faction,
          team: entry.team,
          weight: entry.weight,
          order: entry.order,
        };
        factionEntries[factionCount] = aggregate;
      } else {
        aggregate.faction = entry.faction;
        aggregate.team = entry.team;
        aggregate.weight = entry.weight;
        aggregate.order = entry.order;
      }
      byFaction.set(entry.faction, aggregate);
      factionCount++;
    }

    byTeam.set(entry.team, (byTeam.get(entry.team) || 0) + entry.weight);
  }

  // Stable insertion sort avoids the copied arrays produced by filter/sort.
  // Shrines have only a handful of participating factions, so this remains cheap.
  for (let index = 1; index < factionCount; index++) {
    const current = factionEntries[index];
    let insertAt = index - 1;
    while (insertAt >= 0) {
      const previous = factionEntries[insertAt];
      const weightDelta = current.weight - previous.weight;
      const shouldMoveBefore = weightDelta > 0 ||
        (weightDelta === 0 &&
          current.order !== undefined &&
          previous.order !== undefined &&
          current.order < previous.order);
      if (!shouldMoveBefore) break;
      factionEntries[insertAt + 1] = previous;
      insertAt--;
    }
    factionEntries[insertAt + 1] = current;
  }

  let topTeamWeight = -Infinity;
  let secondTeamWeight = -Infinity;
  let teamCount = 0;
  for (const teamWeight of byTeam.values()) {
    teamCount++;
    if (teamWeight > topTeamWeight) {
      secondTeamWeight = topTeamWeight;
      topTeamWeight = teamWeight;
    } else if (teamWeight > secondTeamWeight) {
      secondTeamWeight = teamWeight;
    }
  }

  activeFactionsOutput.length = 0;
  for (let index = 0; index < factionCount; index++) {
    activeFactionsOutput.push(factionEntries[index].faction);
  }

  const result = scratch.result;
  result.leader = teamCount >= 2 && topTeamWeight === secondTeamWeight
    ? null
    : factionCount > 0
      ? factionEntries[0].faction
      : null;
  result.leaderWeight = factionCount > 0 ? factionEntries[0].weight : 0;
  result.isTie = teamCount >= 2 && topTeamWeight === secondTeamWeight;
  result.isContested = teamCount >= 2;
  result.activeFactions = activeFactionsOutput;
  return result;
}

export interface ContestedShrineSummary {
  shrineIcon: string;
  shrineRole: string;
  shrineBlessingName: string;
  shrinePerkDesc: string;
  isNeutral: boolean;
  ownerName: string;
  ownerColorHex: number;
  ownerColorCss: string;
  capturingName: string | null;
  capturingColorHex: number | null;
  capturingColorCss: string | null;
  progressPct: number;
  blessingThreshold: number;
  blessingPct: number;
  income: Resources;
  statusKind: 'contested_tie' | 'contested_push' | 'capturing' | 'blessed' | 'owned' | 'neutral';
  statusLabel: string;
  badgeValueText: string;
  badgeActionText: string;
  badgeRatio: number;
}

export function getContestedShrineSummary(
  point: ContestedPoint,
  participants: Array<{ id: FactionId; name: string; colorHex: number; colorCss: string }>
): ContestedShrineSummary {
  const shrineIcon = point.shrineType === 'war' ? '⚔️' : point.shrineType === 'harvest' ? '🌾' : '⚒️';
  const shrineRole =
    point.shrineType === 'war' ? '戰意祭壇' : point.shrineType === 'harvest' ? '豐饒祭壇' : '鍛造祭壇';
  const shrineBlessingName =
    point.shrineType === 'war' ? '戰意祝福' : point.shrineType === 'harvest' ? '豐饒祝福' : '鍛造祝福';
  const shrinePerkDesc =
    point.shrineType === 'war'
      ? '主產黃金與少量木材；持續佔領啟用軍備加速與戰陣防禦靈氣。'
      : point.shrineType === 'harvest'
      ? '持續產出糧食與木材；附近友軍村民與部隊獲得行軍加速。'
      : '穩定提供黃金與石料；駐軍與附近部隊防禦力強化、加速鍛造祝福。';

  const ownerP = point.ownerFaction !== 'neutral'
    ? participants.find((p) => p.id === point.ownerFaction) ?? null
    : null;
  const capP = point.capturingFaction
    ? participants.find((p) => p.id === point.capturingFaction) ?? null
    : null;

  const isNeutral = point.ownerFaction === 'neutral';
  const ownerName = ownerP ? ownerP.name : '中立據點';
  const ownerColorHex = ownerP ? ownerP.colorHex : 0xa8a29e;
  const ownerColorCss = ownerP ? ownerP.colorCss : '#94a3b8';

  const progressPct = Math.max(0, Math.min(100, Math.round((point.captureProgress || 0) * 100)));
  const blessingThreshold = getShrineBlessingHoldTime(point.shrineType);
  const blessingPct = point.siegeSupplyActive
    ? 100
    : Math.max(0, Math.min(100, Math.round(((point.holdTime || 0) / Math.max(1, blessingThreshold)) * 100)));
  const income = getShrineIncome(point.shrineType, point.siegeSupplyActive);

  let statusKind: ContestedShrineSummary['statusKind'] = 'neutral';
  let statusLabel = '中立 · 待佔領';
  let badgeValueText = '中立';
  let badgeActionText = `${shrineRole} · 可佔領`;
  let badgeRatio = progressPct / 100;

  if (point.isContested && isNeutral) {
    statusKind = 'contested_tie';
    statusLabel = progressPct > 0 ? `雙方爭奪中 (${progressPct}%)` : '雙方爭奪對峙中';
    badgeValueText = progressPct > 0 ? `爭奪 ${progressPct}%` : '爭奪中';
    badgeActionText = '⚔️ 雙方交鋒爭奪中！';
  } else if (point.isContested && !isNeutral) {
    const isStall = !point.capturingFaction || point.capturingFaction === point.ownerFaction;
    statusKind = isStall ? 'contested_tie' : 'contested_push';
    statusLabel = capP && capP.id !== point.ownerFaction
      ? `⚔️ ${capP.name} 搶奪中 (${progressPct}%)`
      : '⚔️ 據點激戰防守中';
    badgeValueText = `${ownerName} ${progressPct}%`;
    badgeActionText = capP && capP.id !== point.ownerFaction
      ? `⚔️ ${capP.name} 爭奪中`
      : '⚔️ 雙方激戰爭奪中';
  } else if (isNeutral && capP && progressPct > 2) {
    statusKind = 'capturing';
    statusLabel = `${capP.name} 佔領中 (${progressPct}%)`;
    badgeValueText = `${progressPct}%`;
    badgeActionText = `🚩 ${capP.name} 佔領中`;
  } else if (!isNeutral && capP && capP.id !== point.ownerFaction && progressPct < 99) {
    statusKind = 'capturing';
    statusLabel = `${capP.name} 奪取中 (${progressPct}%)`;
    badgeValueText = `${progressPct}%`;
    badgeActionText = `🚩 ${capP.name} 奪取中`;
  } else if (!isNeutral && point.siegeSupplyActive) {
    statusKind = 'blessed';
    statusLabel = `${ownerName} · ${shrineBlessingName}已啟動`;
    badgeValueText = `${ownerName}`;
    badgeActionText = `✨ ${shrineBlessingName}生效中`;
    badgeRatio = 1;
  } else if (!isNeutral) {
    statusKind = 'owned';
    statusLabel = `${ownerName} 佔領中 (祝福 ${blessingPct}%)`;
    badgeValueText = `${ownerName}`;
    badgeActionText = blessingPct > 5 ? `🛡️ 佔領 · 祝福 ${blessingPct}%` : `🚩 ${ownerName} 已佔領`;
    badgeRatio = 1;
  }

  return {
    shrineIcon,
    shrineRole,
    shrineBlessingName,
    shrinePerkDesc,
    isNeutral,
    ownerName,
    ownerColorHex,
    ownerColorCss,
    capturingName: capP ? capP.name : null,
    capturingColorHex: capP ? capP.colorHex : null,
    capturingColorCss: capP ? capP.colorCss : null,
    progressPct,
    blessingThreshold,
    blessingPct,
    income,
    statusKind,
    statusLabel,
    badgeValueText,
    badgeActionText,
    badgeRatio,
  };
}

// ------------------ WILD DEER (山羌) FLEEING & LOCOMOTION ------------------

/** Fixed world-space travel budget for one deer panic; the flee timer remains a hard safety cap. */
export const WILD_ANIMAL_ESCAPE_DISTANCE = 5;

export function triggerWildAnimalPanic(
  node: ResourceNode,
  threatX: number,
  threatZ: number,
  simTime: number,
  duration = 2.6
): void {
  if (!node.animalAlive || node.animalPanicSuppressed) return;
  // One panic per encounter. Repeated harvest hits from a pursuing worker must not
  // keep extending the run timer or reset its cooldown every attack interval.
  node.animalPanicSuppressed = true;
  node.animalFleeDistanceRemaining = WILD_ANIMAL_ESCAPE_DISTANCE;
  node.animalFleeUntil = Math.max(node.animalFleeUntil || 0, simTime + duration);
  node.animalFleeCooldown = Math.max(node.animalFleeCooldown || 0, simTime + duration + 1.5);
  const dx = node.x - threatX;
  const dz = node.z - threatZ;
  const len = Math.hypot(dx, dz);
  if (len > 0.001) {
    node.animalWanderAngle = Math.atan2(dz, dx);
  }
}

const WILD_ANIMAL_ESCAPE_ANGLE_OFFSETS = [0, 0.55, -0.55, 1.1, -1.1, 1.65, -1.65, 2.25, -2.25, Math.PI] as const;

/**
 * Samples candidate angles fanning around `preferredAngle` to pick an obstacle-free
 * escape vector so deer smoothly steer along riverbanks/cliffs/buildings instead of bouncing in place.
 */
export function pickWildAnimalEscapeAngle(
  x: number,
  z: number,
  preferredAngle: number,
  isBlocked: (cx: number, cz: number) => boolean
): number | null {
  for (const off of WILD_ANIMAL_ESCAPE_ANGLE_OFFSETS) {
    const ang = preferredAngle + off;
    const dx = Math.cos(ang);
    const dz = Math.sin(ang);
    // Check the immediate steering step as well as farther look-ahead points.
    // A route can look open at 1.4/2.9 world units while its actual next step clips a wall.
    const nearX = x + dx * 0.45;
    const nearZ = z + dz * 0.45;
    const tx1 = x + dx * 1.4;
    const tz1 = z + dz * 1.4;
    const tx2 = x + dx * 2.9;
    const tz2 = z + dz * 2.9;
    if (
      !isBlocked(nearX, nearZ) &&
      !isBlocked(tx1, tz1) &&
      !isBlocked(tx2, tz2)
    ) {
      return ang;
    }
  }
  for (const off of WILD_ANIMAL_ESCAPE_ANGLE_OFFSETS) {
    const ang = preferredAngle + off;
    const dx = Math.cos(ang);
    const dz = Math.sin(ang);
    const nearX = x + dx * 0.45;
    const nearZ = z + dz * 0.45;
    const tx1 = x + dx * 1.15;
    const tz1 = z + dz * 1.15;
    if (!isBlocked(nearX, nearZ) && !isBlocked(tx1, tz1)) {
      return ang;
    }
  }
  return null;
}

export interface WildAnimalStepOutput {
  distMoved: number;
  actualSpeed: number;
  isFleeing: boolean;
  isGrazing: boolean;
  yaw: number;
  moveBlend: number;
  gaitPhase: number;
  hopY: number;
}

/**
 * Updates wild animal (山羌) steering, flee cooldown, terrain obstacle avoidance,
 * and computes displacement-locked animation parameters so blocked or cooling-down
 * deer never jump in place.
 */
export function stepWildAnimalState(
  node: ResourceNode,
  nearestThreat: { x: number; z: number; d: number } | null,
  simTime: number,
  dt: number,
  isBlocked: (cx: number, cz: number) => boolean,
  rand: () => number = Math.random
): WildAnimalStepOutput {
  const DETECT_RANGE = 12.5;
  const MAX_FLEE_SPEED = 5.4;
  const MIN_FLEE_SPEED = 3.1;
  const WANDER_SPEED = 1.05;
  const prevX = node.x;
  const prevZ = node.z;
  const clampedDt = clampWildlifeDeltaSeconds(dt);
  node.animalVx = sanitizeWildlifeVelocity(node.animalVx);
  node.animalVz = sanitizeWildlifeVelocity(node.animalVz);

  const REARM_RANGE = 16.5;
  // Re-arm only after the encounter has disengaged. A worker following the moving
  // deer keeps panic disarmed instead of causing repeated sprints.
  if (node.animalPanicSuppressed && (!nearestThreat || nearestThreat.d >= REARM_RANGE)) {
    node.animalPanicSuppressed = false;
    node.animalFleeCooldown = Math.max(node.animalFleeCooldown || 0, simTime + 1.1);
  }
  if (
    nearestThreat && nearestThreat.d < DETECT_RANGE &&
    !node.animalPanicSuppressed &&
    (node.animalFleeCooldown || 0) <= simTime
  ) {
    triggerWildAnimalPanic(node, nearestThreat.x, nearestThreat.z, simTime, 1.9);
  }

  let fleeDistanceRemaining = Number.isFinite(node.animalFleeDistanceRemaining)
    ? Math.max(0, node.animalFleeDistanceRemaining as number)
    : (node.animalFleeUntil || 0) > simTime
      ? WILD_ANIMAL_ESCAPE_DISTANCE
      : 0;
  node.animalFleeDistanceRemaining = fleeDistanceRemaining;
  const wasFleeing = (node.animalFleeUntil || 0) > simTime && fleeDistanceRemaining > 0;
  let isFleeing = wasFleeing;

  if (isFleeing) {
    const preferredAngle = nearestThreat
      ? Math.atan2(node.z - nearestThreat.z, node.x - nearestThreat.x)
      : node.animalWanderAngle ?? Math.atan2(node.animalVz || 0, node.animalVx || 1);

    const escapeAngle = pickWildAnimalEscapeAngle(node.x, node.z, preferredAngle, isBlocked);
    if (escapeAngle === null) {
      node.animalVx = 0;
      node.animalVz = 0;
    } else {
      node.animalWanderAngle = escapeAngle;
      const urgency = nearestThreat
        ? Math.max(0, Math.min(1, 1 - nearestThreat.d / DETECT_RANGE))
        : 0.25;
      const targetSpd = MIN_FLEE_SPEED + (MAX_FLEE_SPEED - MIN_FLEE_SPEED) * urgency;
      const tvx = Math.cos(escapeAngle) * targetSpd;
      const tvz = Math.sin(escapeAngle) * targetSpd;
      const accel = 1 - Math.exp(-9 * clampedDt);
      node.animalVx = (node.animalVx || 0) + (tvx - (node.animalVx || 0)) * accel;
      node.animalVz = (node.animalVz || 0) + (tvz - (node.animalVz || 0)) * accel;
    }
  } else {
    // Clean transition out of fleeing into calm grazing cooldown
    if (
      (node.animalFleeUntil || 0) > 0 &&
      ((node.animalFleeUntil || 0) <= simTime || fleeDistanceRemaining <= 0)
    ) {
      node.animalFleeUntil = 0;
      node.animalFleeDistanceRemaining = 0;
      node.animalFleeCooldown = Math.max(node.animalFleeCooldown || 0, simTime + 1.4);
      node.animalWanderMoving = false;
      node.animalWanderTimer = 2.2 + rand() * 2.2;
    }

    node.animalWanderTimer = (node.animalWanderTimer ?? (1.5 + rand() * 2.5)) - clampedDt;
    if ((node.animalWanderTimer || 0) <= 0) {
      const shouldWalk = rand() < 0.36;
      node.animalWanderMoving = shouldWalk;
      if (shouldWalk) {
        const baseAng = (node.animalWanderAngle ?? rand() * Math.PI * 2) + (rand() - 0.5) * 1.8;
        const clearAng = pickWildAnimalEscapeAngle(node.x, node.z, baseAng, isBlocked);
        if (clearAng !== null) {
          node.animalWanderAngle = clearAng;
          node.animalWanderTimer = 1.6 + rand() * 1.4;
        } else {
          node.animalWanderMoving = false;
          node.animalWanderTimer = 2.4 + rand() * 2.0;
        }
      } else {
        node.animalWanderTimer = 2.6 + rand() * 2.8;
      }
    }

    if (node.animalWanderMoving) {
      const ang = node.animalWanderAngle ?? 0;
      if (isBlocked(node.x + Math.cos(ang) * 1.35, node.z + Math.sin(ang) * 1.35)) {
        const redirect = pickWildAnimalEscapeAngle(node.x, node.z, ang + 1.4, isBlocked);
        if (redirect !== null) {
          node.animalWanderAngle = redirect;
        } else {
          node.animalWanderMoving = false;
        }
      }
    }

    if (node.animalWanderMoving) {
      const ang = node.animalWanderAngle ?? 0;
      const tvx = Math.cos(ang) * WANDER_SPEED;
      const tvz = Math.sin(ang) * WANDER_SPEED;
      const blend = 1 - Math.exp(-5 * clampedDt);
      node.animalVx = (node.animalVx || 0) + (tvx - (node.animalVx || 0)) * blend;
      node.animalVz = (node.animalVz || 0) + (tvz - (node.animalVz || 0)) * blend;
    } else {
      const brake = Math.exp(-8 * clampedDt);
      node.animalVx = (node.animalVx || 0) * brake;
      node.animalVz = (node.animalVz || 0) * brake;
      if (isInsideRadius2D(node.animalVx, node.animalVz, 0, 0, 0.05)) {
        node.animalVx = 0;
        node.animalVz = 0;
      }
    }
  }

  let nx = Math.max(-91, Math.min(91, node.x + (node.animalVx || 0) * clampedDt));
  let nz = Math.max(-91, Math.min(91, node.z + (node.animalVz || 0) * clampedDt));

  // Clamp the final flee step to the remaining travel budget so an unblocked
  // deer always stops at the same total escape distance, regardless of frame rate.
  if (isFleeing && fleeDistanceRemaining > 0) {
    const proposedDx = nx - prevX;
    const proposedDz = nz - prevZ;
    const proposedDistance = Math.hypot(proposedDx, proposedDz);
    if (proposedDistance > fleeDistanceRemaining) {
      const scale = fleeDistanceRemaining / proposedDistance;
      nx = prevX + proposedDx * scale;
      nz = prevZ + proposedDz * scale;
      node.animalVx = (node.animalVx || 0) * scale;
      node.animalVz = (node.animalVz || 0) * scale;
    }
  }

  if (isBlocked(nx, nz)) {
    nx = prevX;
    nz = prevZ;
    node.animalVx = 0;
    node.animalVz = 0;
    isFleeing = false;
  }

  node.x = nx;
  node.z = nz;

  const dxMoved = nx - prevX;
  const dzMoved = nz - prevZ;
  const distMoved = Math.hypot(dxMoved, dzMoved);
  if (wasFleeing && distMoved > 0) {
    fleeDistanceRemaining = Math.max(0, fleeDistanceRemaining - distMoved);
    node.animalFleeDistanceRemaining = fleeDistanceRemaining;
    if (fleeDistanceRemaining <= 1e-7) {
      node.animalFleeDistanceRemaining = 0;
      node.animalFleeUntil = simTime;
    }
  }
  const actualSpeed = distMoved / clampedDt;

  // Update facing strictly from actual post-collision translation so the model
  // never appears to run sideways while its velocity or route changes.
  let yaw = sanitizeWildlifeYaw(node.animalYaw);
  const displacementYaw = getWildlifeFacingYaw(dxMoved, dzMoved);
  if (displacementYaw !== null && actualSpeed > 0.15) {
    yaw = displacementYaw;
  }
  node.animalYaw = yaw;

  const gait = advanceWildlifeGait(
    node.animalGaitPhase,
    node.animalMoveBlend,
    distMoved,
    actualSpeed,
    clampedDt,
  );
  const moveBlend = gait.moveBlend;
  const gaitPhase = gait.gaitPhase;
  node.animalMoveBlend = moveBlend;
  node.animalGaitPhase = gaitPhase;

  // Bounding lift ONLY occurs during genuine fast running translation — zero hop while grazing, wandering, blocked, or cooling down
  const hopY =
    actualSpeed >= 2.2 && moveBlend > 0.35
      ? Math.max(0, Math.sin(gaitPhase)) * 0.11 * Math.min(1, (actualSpeed - 2.2) / 3.0)
      : 0;

  return {
    distMoved,
    actualSpeed,
    isFleeing,
    isGrazing: actualSpeed < 0.22 && !isFleeing,
    yaw,
    moveBlend,
    gaitPhase,
    hopY,
  };
}


/** Records the first unit that provoked a wild boar; active hunts keep a stable target lease. */
export function triggerWildBoarAggression(node: ResourceNode, attackerId: string, simTime: number): void {
  if (!node.animalAlive || !attackerId) return;
  const activeUntil = node.animalAggroUntil || 0;
  if (!node.animalAggroTargetId || activeUntil <= simTime) {
    node.animalAggroTargetId = attackerId;
  }
  node.animalAggroUntil = Math.max(activeUntil, simTime + 8);
}

/**
 * Keeps a boar committed to its current hunter while that unit is still actively hunting.
 * If the hunter dies, is garrisoned, changes orders, or becomes invalid, hand off to the
 * nearest living ground unit still gathering this exact boar. Stable ID tie-breaking makes
 * the fallback deterministic across clients and replays.
 */
export function selectWildBoarAggroTarget(
  currentTargetId: string | undefined,
  boarX: number,
  boarZ: number,
  candidates: readonly UnitEntity[],
  nodeId: string,
): UnitEntity | null {
  if (!Number.isFinite(boarX) || !Number.isFinite(boarZ) || !nodeId) return null;

  let lockedTarget: UnitEntity | null = null;
  let nearestTarget: UnitEntity | null = null;
  let nearestDistance = Number.POSITIVE_INFINITY;
  let nearestFrontliner: UnitEntity | null = null;
  let nearestFrontlinePriority = Number.POSITIVE_INFINITY;
  let nearestFrontlineDistance = Number.POSITIVE_INFINITY;
  let healthiestFrontliner: UnitEntity | null = null;
  let healthiestFrontlinerRatio = -1;
  let healthiestFrontlinerDistance = Number.POSITIVE_INFINITY;

  // Resolve target lock, fallback target and optional ranged-hunter screen together.
  // The previous ranged-only fallback needed a second pass over the same full unit roster.
  for (const candidate of candidates) {
    if (
      !Number.isFinite(candidate.hp) ||
      candidate.hp <= 0 ||
      candidate.garrisonedInBuildingId ||
      candidate.unitDef.isNaval ||
      candidate.state !== 'gathering' ||
      candidate.targetResourceNodeId !== nodeId ||
      !candidate.id ||
      !Number.isFinite(candidate.x) ||
      !Number.isFinite(candidate.z)
    ) continue;

    if (candidate.id === currentTargetId) lockedTarget = candidate;

    const distance = Math.hypot(candidate.x - boarX, candidate.z - boarZ);
    if (
      distance < nearestDistance - 1e-9 ||
      (Math.abs(distance - nearestDistance) <= 1e-9 &&
        (!nearestTarget || candidate.id.localeCompare(nearestTarget.id) < 0))
    ) {
      nearestTarget = candidate;
      nearestDistance = distance;
    }

    const category = candidate.unitDef.category;
    if (
      distance <= WILD_BOAR_FRONTLINE_SCREEN_RADIUS &&
      (category === 'worker' || category === 'melee' || category === 'cavalry' || category === 'special')
    ) {
      const frontlinePriority = category === 'worker' ? 1 : 0;
      if (
        frontlinePriority < nearestFrontlinePriority ||
        (frontlinePriority === nearestFrontlinePriority && (
          distance < nearestFrontlineDistance - 1e-9 ||
          (Math.abs(distance - nearestFrontlineDistance) <= 1e-9 &&
            (!nearestFrontliner || candidate.id.localeCompare(nearestFrontliner.id) < 0))
        ))
      ) {
        nearestFrontliner = candidate;
        nearestFrontlinePriority = frontlinePriority;
        nearestFrontlineDistance = distance;
      }

      // Reserve a healthier military screen as a deterministic relief option.
      // Workers remain a fallback screen, never a preferred damage-rotation target.
      if (category === 'melee' || category === 'cavalry' || category === 'special') {
        const healthRatio = Number.isFinite(candidate.maxHp) && candidate.maxHp > 0
          ? Math.max(0, Math.min(1, candidate.hp / candidate.maxHp))
          : 1;
        if (
          healthRatio > healthiestFrontlinerRatio + 1e-9 ||
          (Math.abs(healthRatio - healthiestFrontlinerRatio) <= 1e-9 && (
            distance < healthiestFrontlinerDistance - 1e-9 ||
            (Math.abs(distance - healthiestFrontlinerDistance) <= 1e-9 &&
              (!healthiestFrontliner || candidate.id.localeCompare(healthiestFrontliner.id) < 0))
          ))
        ) {
          healthiestFrontliner = candidate;
          healthiestFrontlinerRatio = healthRatio;
          healthiestFrontlinerDistance = distance;
        }
      }
    }
  }

  if (lockedTarget) {
    const lockedRole = lockedTarget.unitDef.category;
    if (nearestFrontliner) {
      const screenRole = nearestFrontliner.unitDef.category;
      const shouldProtectRanged = lockedRole === 'ranged';
      const shouldRelieveWorker = lockedRole === 'worker' && screenRole !== 'worker';
      if (shouldProtectRanged || shouldRelieveWorker) return nearestFrontliner;
    }

    const isMilitaryFrontliner =
      lockedRole === 'melee' || lockedRole === 'cavalry' || lockedRole === 'special';
    const lockedHealthRatio = Number.isFinite(lockedTarget.maxHp) && lockedTarget.maxHp > 0
      ? Math.max(0, Math.min(1, lockedTarget.hp / lockedTarget.maxHp))
      : 1;
    if (
      isMilitaryFrontliner &&
      lockedHealthRatio <= WILD_BOAR_FRONTLINE_RELIEF_HEALTH_RATIO &&
      healthiestFrontliner &&
      healthiestFrontliner.id !== lockedTarget.id &&
      healthiestFrontlinerRatio >= lockedHealthRatio + WILD_BOAR_FRONTLINE_RELIEF_MIN_ADVANTAGE
    ) {
      return healthiestFrontliner;
    }
    return lockedTarget;
  }

  return nearestTarget;
}

export const WILD_BOAR_FRONTLINE_SCREEN_RADIUS = 9;
/** A frontline hunter below this health fraction may hand aggro to a healthier ally. */
export const WILD_BOAR_FRONTLINE_RELIEF_HEALTH_RATIO = 0.35;
/** Minimum health-fraction advantage required before rotating aggro; prevents target jitter. */
export const WILD_BOAR_FRONTLINE_RELIEF_MIN_ADVANTAGE = 0.2;

export interface WildBoarRangedHuntPlan {
  mode: 'approach' | 'retreat' | 'hold';
  goalX: number;
  goalZ: number;
  minRange: number;
  preferredRange: number;
  maxRange: number;
}

/** Shared compact firing band for ranged units explicitly ordered to hunt any land animal. */
export function getWildlifeRangedHuntPlan(
  unitX: number,
  unitZ: number,
  animalX: number,
  animalZ: number,
  weaponRange: number,
  fallbackAngle = 0,
): WildBoarRangedHuntPlan | null {
  if (
    ![unitX, unitZ, animalX, animalZ, weaponRange, fallbackAngle].every(Number.isFinite) ||
    weaponRange <= 2.25
  ) return null;

  const maxRange = Math.max(4.8, Math.min(8, weaponRange * 0.68));
  const minRange = Math.max(3.2, maxRange - 2.1);
  const preferredRange = (minRange + maxRange) * 0.5;
  const dx = unitX - animalX;
  const dz = unitZ - animalZ;
  const distance = Math.hypot(dx, dz);
  const angle = distance > 0.001 ? Math.atan2(dz, dx) : fallbackAngle;

  return {
    mode: distance > maxRange ? 'approach' : distance < minRange ? 'retreat' : 'hold',
    goalX: animalX + Math.cos(angle) * preferredRange,
    goalZ: animalZ + Math.sin(angle) * preferredRange,
    minRange,
    preferredRange,
    maxRange,
  };
}

/** Backward-compatible alias retained for existing boar tactics and balance tests. */
export function getWildBoarRangedHuntPlan(
  unitX: number,
  unitZ: number,
  boarX: number,
  boarZ: number,
  weaponRange: number,
  fallbackAngle = 0,
): WildBoarRangedHuntPlan | null {
  return getWildlifeRangedHuntPlan(unitX, unitZ, boarX, boarZ, weaponRange, fallbackAngle);
}

export const WILD_BOAR_HOME_LEASH_RADIUS = 26;
export const WILD_BOAR_HOME_ARRIVAL_RADIUS = 1.8;
export const WILD_BOAR_TARGET_HUNT_LEASH_RADIUS = 31;

export interface WildBoarStepOutput {
  distMoved: number;
  actualSpeed: number;
  yaw: number;
  gaitPhase: number;
  moveBlend: number;
  isCharging: boolean;
  isReturning: boolean;
}

/**
 * Pursuit steering for provoked boars. They may chase only inside their habitat leash;
 * after disengagement or reaching the leash, they finish a calm return to their home anchor.
 */
export function stepWildBoarState(
  node: ResourceNode,
  target: { x: number; z: number } | null,
  dt: number,
  isBlocked: (cx: number, cz: number) => boolean,
  home?: { x: number; z: number } | null,
): WildBoarStepOutput {
  const prevX = node.x;
  const prevZ = node.z;
  const clampedDt = clampWildlifeDeltaSeconds(dt);
  node.animalVx = sanitizeWildlifeVelocity(node.animalVx);
  node.animalVz = sanitizeWildlifeVelocity(node.animalVz);
  const hasHome = !!home && Number.isFinite(home.x) && Number.isFinite(home.z);
  const homeDistance = hasHome ? Math.hypot(node.x - home!.x, node.z - home!.z) : 0;
  const targetHomeDistance = hasHome && target
    ? Math.hypot(target.x - home!.x, target.z - home!.z)
    : 0;

  let arrivedHomeThisStep = false;
  if (hasHome) {
    if (
      homeDistance >= WILD_BOAR_HOME_LEASH_RADIUS - 0.5 ||
      (!target && homeDistance > WILD_BOAR_HOME_ARRIVAL_RADIUS) ||
      (!!target && targetHomeDistance > WILD_BOAR_TARGET_HUNT_LEASH_RADIUS &&
        homeDistance > WILD_BOAR_HOME_ARRIVAL_RADIUS)
    ) {
      node.animalReturningHome = true;
    }
    if (node.animalReturningHome && homeDistance <= WILD_BOAR_HOME_ARRIVAL_RADIUS) {
      node.animalReturningHome = false;
      node.animalVx = 0;
      node.animalVz = 0;
      arrivedHomeThisStep = true;
    }
  } else {
    node.animalReturningHome = false;
  }

  const isReturning = !!hasHome &&
    !!node.animalReturningHome &&
    homeDistance > WILD_BOAR_HOME_ARRIVAL_RADIUS;
  const targetWithinHabitat = !hasHome ||
    !target ||
    targetHomeDistance <= WILD_BOAR_TARGET_HUNT_LEASH_RADIUS;
  const canChase = !!target && targetWithinHabitat && !isReturning && !arrivedHomeThisStep;
  const dx = canChase ? target!.x - node.x : 0;
  const dz = canChase ? target!.z - node.z : 0;
  const distance = Math.hypot(dx, dz);
  const attackRange = 2.25;
  let targetVx = 0;
  let targetVz = 0;
  let isCharging = false;
  let movementAngle: number | null = null;
  let facingIntentAngle: number | null = null;
  let movementWasBlocked = false;

  if (isReturning && hasHome) {
    const homeDx = home!.x - node.x;
    const homeDz = home!.z - node.z;
    movementAngle = Math.atan2(homeDz, homeDx);
    const returnAngle = pickWildAnimalEscapeAngle(node.x, node.z, movementAngle, isBlocked);
    if (returnAngle !== null) {
      facingIntentAngle = returnAngle;
      targetVx = Math.cos(returnAngle) * 2.45;
      targetVz = Math.sin(returnAngle) * 2.45;
    }
  } else if (canChase && distance > attackRange) {
    movementAngle = Math.atan2(dz, dx);
    const chaseAngle = pickWildAnimalEscapeAngle(node.x, node.z, movementAngle, isBlocked);
    if (chaseAngle !== null) {
      facingIntentAngle = chaseAngle;
      targetVx = Math.cos(chaseAngle) * 4.15;
      targetVz = Math.sin(chaseAngle) * 4.15;
      isCharging = true;
    }
  }

  const blend = 1 - Math.exp(-((isReturning ? 7.5 : isCharging ? 11 : 9)) * clampedDt);
  node.animalVx = (node.animalVx || 0) + (targetVx - (node.animalVx || 0)) * blend;
  node.animalVz = (node.animalVz || 0) + (targetVz - (node.animalVz || 0)) * blend;

  let nx = Math.max(-91, Math.min(91, node.x + node.animalVx * clampedDt));
  let nz = Math.max(-91, Math.min(91, node.z + node.animalVz * clampedDt));

  // Never allow momentum to carry the animal outside its fixed habitat radius.
  if (hasHome) {
    const fromHomeX = nx - home!.x;
    const fromHomeZ = nz - home!.z;
    const nextHomeDistance = Math.hypot(fromHomeX, fromHomeZ);
    if (nextHomeDistance > WILD_BOAR_HOME_LEASH_RADIUS) {
      const scale = WILD_BOAR_HOME_LEASH_RADIUS / nextHomeDistance;
      const leashX = home!.x + fromHomeX * scale;
      const leashZ = home!.z + fromHomeZ * scale;
      if (!isBlocked(leashX, leashZ)) {
        nx = leashX;
        nz = leashZ;
      } else {
        nx = prevX;
        nz = prevZ;
        movementWasBlocked = true;
      }
      node.animalVx = 0;
      node.animalVz = 0;
      isCharging = false;
    }
  }

  if (isBlocked(nx, nz)) {
    nx = prevX;
    nz = prevZ;
    movementWasBlocked = true;
    node.animalVx = 0;
    node.animalVz = 0;
    isCharging = false;
  }
  node.x = nx;
  node.z = nz;

  const movedX = nx - prevX;
  const movedZ = nz - prevZ;
  const distMoved = Math.hypot(movedX, movedZ);
  const actualSpeed = distMoved / clampedDt;
  let yaw = sanitizeWildlifeYaw(node.animalYaw);
  const displacementYaw = getWildlifeFacingYaw(movedX, movedZ);
  if (displacementYaw !== null && actualSpeed > 0.15) {
    yaw = displacementYaw;
  } else if (!movementWasBlocked && facingIntentAngle !== null) {
    yaw = getWildlifeFacingYaw(Math.cos(facingIntentAngle), Math.sin(facingIntentAngle)) ?? yaw;
  }
  node.animalYaw = yaw;

  const gait = advanceWildlifeGait(
    node.animalGaitPhase,
    node.animalMoveBlend,
    distMoved,
    actualSpeed,
    clampedDt,
    node.subtype === 'aurochs' ? 2.25 : 2.85,
  );
  node.animalGaitPhase = gait.gaitPhase;
  node.animalMoveBlend = gait.moveBlend;
  return {
    distMoved,
    actualSpeed,
    yaw,
    gaitPhase: gait.gaitPhase,
    moveBlend: gait.moveBlend,
    isCharging,
    isReturning,
  };
}

export interface AiTechCandidateInput {
  buildingId: string;
  tech: TechDefinition;
}

export interface AiTechDecisionContext {
  resources: Resources;
  reserveFood: number;
  reserveGold: number;
  age: number;
  workerCount: number;
  aiPersonality?: MatchParticipant['aiPersonality'];
  /** Current and queued roster counts; Mongol mounted archers overlap cavalry and ranged roles. */
  ownComposition?: Partial<Record<UnitCategory, number>> & {
    mongolMountedArchers?: number;
  };
  enemyComposition: {
    melee: number;
    ranged: number;
    cavalry: number;
    siege: number;
    fortificationCount: number;
  };
}

/**
 * Context-aware AI tech scoring so AI actively counter-researches enemy compositions,
 * invests in early economic camps, and chooses mutually-exclusive doctrines matching its personality & matchup.
 */
export function evaluateAiTechChoice(
  candidates: AiTechCandidateInput[],
  ctx: AiTechDecisionContext
): AiTechCandidateInput | null {
  let best: AiTechCandidateInput | null = null;
  let bestScore = -Infinity;

  const { enemyComposition, aiPersonality } = ctx;
  const isDefensiveAi = aiPersonality === 'defensive' || aiPersonality === 'easy';
  const isAggressiveAi = aiPersonality === 'hard';
  const ownComposition = ctx.ownComposition || {};
  const safeOwnCount = (category: UnitCategory): number => {
    const count = ownComposition[category];
    return Number.isFinite(count) ? Math.max(0, Math.floor(count as number)) : 0;
  };
  const ownMountedArchers = Number.isFinite(ownComposition.mongolMountedArchers)
    ? Math.max(0, Math.floor(ownComposition.mongolMountedArchers as number))
    : 0;
  const ownCategoryTotal = (Object.keys(ownComposition) as Array<keyof typeof ownComposition>)
    .filter((key): key is UnitCategory => key !== 'mongolMountedArchers' && key !== 'worker')
    .reduce((total, category) => total + safeOwnCount(category), 0);
  const uniqueOwnArmyTotal = Math.max(
    0,
    ownCategoryTotal - Math.min(ownMountedArchers, safeOwnCount('ranged'), safeOwnCount('cavalry')),
  );

  for (const cand of candidates) {
    const { tech } = cand;
    const afterFood = ctx.resources.food - (tech.cost.food || 0);
    const afterGold = ctx.resources.gold - (tech.cost.gold || 0);
    if (!canAfford(ctx.resources, tech.cost)) continue;
    if (afterFood < ctx.reserveFood || afterGold < ctx.reserveGold) continue;

    let score = 20;

    // 0. Value a technology by the roster that can use it now, including queued units.
    // This prevents the AI from spending a scarce research slot on a counter or upgrade
    // for a category it has not actually fielded. Mangudai count as both cavalry and ranged
    // for role planning, but are only counted once when a tech targets both categories.
    if (tech.targetCategories?.length) {
      let targetedOwnCount = tech.targetCategories.reduce(
        (total, category) => total + safeOwnCount(category),
        0,
      );
      if (tech.targetCategories.includes('ranged') && tech.targetCategories.includes('cavalry')) {
        targetedOwnCount -= Math.min(
          ownMountedArchers,
          safeOwnCount('ranged'),
          safeOwnCount('cavalry'),
        );
      }
      const safeTargetedCount = Math.max(0, targetedOwnCount);
      if (safeTargetedCount > 0) {
        const rosterShare = uniqueOwnArmyTotal > 0
          ? Math.min(1, safeTargetedCount / uniqueOwnArmyTotal)
          : 0;
        const coveredRoleCount = tech.targetCategories.filter((category) => safeOwnCount(category) > 0).length;
        const multiRoleSynergy = Math.max(0, coveredRoleCount - 1) * 8;
        score += 6 + Math.min(22, safeTargetedCount * 2) + rosterShare * 10 + multiRoleSynergy;
        if (tech.effect.attackBonus) score += Math.min(18, tech.effect.attackBonus * 3);
        if (tech.effect.defenseBonus || tech.effect.rangedDefenseBonus) {
          score += Math.min(14, ((tech.effect.defenseBonus || 0) + (tech.effect.rangedDefenseBonus || 0)) * 2.5);
        }
        if (tech.effect.rangeBonus) score += Math.min(18, tech.effect.rangeBonus * 7);
        if (tech.effect.speedMultiplier) {
          score += Math.min(12, Math.max(0, tech.effect.speedMultiplier - 1) * 55);
        }
        if (tech.effect.hpMultiplier) {
          score += Math.min(16, Math.max(0, tech.effect.hpMultiplier - 1) * 80);
        }
        if (tech.effect.attackRateMultiplier) {
          score += Math.min(16, Math.max(0, tech.effect.attackRateMultiplier - 1) * 70);
        }
      } else {
        score -= 16;
      }
    }

    // 1. Economic & logistics priority (strongest early, scales down when saturated)
    const isEcoTech =
      !!tech.effect.gatherMultiplier ||
      !!tech.effect.gatherByType ||
      !!tech.effect.carryCapacityBonus;
    if (isEcoTech) {
      score += ctx.age <= 2 ? 32 : 16;
      if (ctx.workerCount >= 5) score += 8;
    }

    // 2. Reactive counterplay vs enemy army composition
    if (enemyComposition.ranged >= 3) {
      const threatBonus = Math.min(18, enemyComposition.ranged * 3);
      if (tech.effect.rangedDefenseBonus) score += 36 + threatBonus;
      if (tech.effect.bonusVsCategory?.ranged) score += 34 + threatBonus;
    }
    if (enemyComposition.cavalry >= 2) {
      const threatBonus = Math.min(18, enemyComposition.cavalry * 4);
      if (tech.effect.bonusVsCategory?.cavalry) score += 40 + threatBonus;
    }
    if (enemyComposition.melee >= 3) {
      const threatBonus = Math.min(16, enemyComposition.melee * 3);
      if (tech.effect.bonusVsCategory?.melee) score += 32 + threatBonus;
      if (tech.effect.attackBonus) score += 12;
      if (tech.effect.defenseBonus) score += 10;
    }

    // 3. Fortification & siege arms race
    if (enemyComposition.fortificationCount >= 2) {
      if (tech.effect.siegeDamageMultiplier) score += 34;
    }
    if (tech.effect.buildingArmorBonus || tech.effect.buildingHpMultiplier || tech.effect.towerRangeBonus) {
      score += isDefensiveAi ? 30 : 10;
    }

    // 4. Mutually exclusive doctrine personality & tactical alignment
    if (tech.exclusiveGroup) {
      const isTurtleDoctrine =
        tech.id === 'shared_doctrine_elite' ||
        tech.id === 'med_doctrine_bastion' ||
        tech.id === 'ani_doctrine_barrier' ||
        tech.id === 'fan_doctrine_overgrowth';
      const isTempoDoctrine =
        tech.id === 'shared_doctrine_blitz' ||
        tech.id === 'med_doctrine_crusade' ||
        tech.id === 'ani_doctrine_assassination' ||
        tech.id === 'fan_doctrine_cataclysm';

      if (isTurtleDoctrine) {
        score += isDefensiveAi ? 30 : enemyComposition.ranged >= 4 ? 14 : 6;
      } else if (isTempoDoctrine) {
        score += isAggressiveAi ? 30 : !isDefensiveAi ? 18 : 2;
      }
    }

    // 5. General combat power & sustain
    if (tech.effect.hpRegenPerSec) score += 18;
    if (tech.effect.attackRateMultiplier) score += 16;
    if (tech.effect.hpMultiplier) score += 14;
    if (tech.effect.trainTimeMultiplier) score += isAggressiveAi ? 20 : 10;

    // 6. Match targeted military upgrades to the AI's own actual force mix.
    // Counters include queued production at the call site, so research follows
    // the army the AI is actually building instead of treating all upgrades alike.
    const ownComposition = ctx.ownComposition;
    const targetedCount = (tech.targetCategories || []).reduce((total, category) => {
      if (category === 'melee') return total + Math.max(0, ownComposition?.melee || 0);
      if (category === 'ranged') return total + Math.max(0, ownComposition?.ranged || 0);
      if (category === 'cavalry') return total + Math.max(0, ownComposition?.cavalry || 0);
      if (category === 'siege') return total + Math.max(0, ownComposition?.siege || 0);
      return total;
    }, 0);
    const isMilitaryTargetedTech = (tech.targetCategories || []).some((category) =>
      category === 'melee' || category === 'ranged' || category === 'cavalry' || category === 'siege'
    );
    const hasDirectCombatBenefit =
      !!tech.effect.attackBonus ||
      !!tech.effect.defenseBonus ||
      !!tech.effect.rangedDefenseBonus ||
      !!tech.effect.hpMultiplier ||
      !!tech.effect.attackRateMultiplier ||
      !!tech.effect.speedMultiplier ||
      !!tech.effect.rangeBonus ||
      !!tech.effect.bonusVsCategory ||
      !!tech.effect.hpRegenPerSec;
    if (isMilitaryTargetedTech && hasDirectCombatBenefit && targetedCount > 0) {
      score += Math.min(24, 5 + targetedCount * 1.6);
    }

    // Slight cost-efficiency tie-breaker
    const totalCost = (tech.cost.food || 0) + (tech.cost.wood || 0) + (tech.cost.gold || 0) + (tech.cost.stone || 0);
    score -= totalCost * 0.015;

    if (score > bestScore) {
      bestScore = score;
      best = cand;
    }
  }

  return best;
}

export const INITIAL_POPULATION_CAP = 8;
export const HOUSE_POPULATION_BONUS = 5;

export interface FactionPopulationStats {
  used: number;
  queued: number;
  totalReserved: number;
  max: number;
}

/**
 * Pure population calculator shared across simulation engine, AI planner, and HUD.
 * Population capacity comes exclusively from constructed housing/citadel structures (Town Center = 8, House = +5, Castle = +10, Citadel = +20).
 */
export function getFactionPopulationStats(
  faction: FactionId,
  buildings: Array<{
    faction: FactionId;
    hp: number;
    isConstructed: boolean;
    buildingDef: { populationProvided?: number };
    queue?: string[];
  }>,
  units: Array<{ faction: FactionId; hp: number }>
): FactionPopulationStats {
  let used = 0;
  for (const u of units) {
    if (u.faction === faction && u.hp > 0) used++;
  }

  let queued = 0;
  let max = 0;
  for (const b of buildings) {
    if (b.faction !== faction || b.hp <= 0) continue;
    if (b.queue && b.queue.length > 0) {
      queued += b.queue.length;
    }
    if (b.isConstructed && b.buildingDef.populationProvided) {
      max += b.buildingDef.populationProvided;
    }
  }

  return {
    used,
    queued,
    totalReserved: used + queued,
    max,
  };
}

export interface ResourceIncomeRate {
  food: number;
  wood: number;
  gold: number;
  stone: number;
}

export interface FactionResourceTelemetry {
  workersByResource: {
    food: number;
    wood: number;
    gold: number;
    stone: number;
    building: number;
    idle: number;
  };
  totalWorkers: number;
  /** Theoretical gather speed + passive shrine income, before transport walking time. */
  incomePerMin: ResourceIncomeRate;
  /** Estimated resources actually deposited, after gather time and round-trip delivery travel. */
  deliveredIncomePerMin: ResourceIncomeRate;
}

export type ResourceDeliveryWorker = Pick<
  UnitEntity,
  'unitDef' | 'x' | 'z'
>;

export type ResourceDeliveryNode = Pick<
  ResourceNode,
  'id' | 'resourceType' | 'subtype' | 'nodeTier' | 'amount' | 'x' | 'z'
>;

export type EstimateResourceDeliveryTravel = (
  worker: ResourceDeliveryWorker,
  node: ResourceDeliveryNode
) => number | null;

/**
 * Computes real-time worker allocation counts and estimated per-minute income
 * (active gatherers + held strategic shrines) for the HUD and AI.
 */
export function computeFactionResourceTelemetry(
  faction: FactionId,
  units: Array<
    Pick<
      UnitEntity,
      'faction' | 'hp' | 'state' | 'unitDef' | 'targetResourceNodeId' | 'carryingResource'
    > & Partial<Pick<UnitEntity, 'x' | 'z'>>
  >,
  resourceNodes: Array<ResourceDeliveryNode>,
  contestedPoints: Array<Pick<ContestedPoint, 'ownerFaction' | 'shrineType' | 'siegeSupplyActive'>>,
  researchedTechs: string[],
  hasStarOath = false,
  estimateDeliveryTravel?: EstimateResourceDeliveryTravel,
  resourceNodeById?: ReadonlyMap<string, ResourceDeliveryNode>,
): FactionResourceTelemetry {
  let nodeById = resourceNodeById;
  if (!nodeById) {
    const fallbackNodeById = new Map<string, ResourceDeliveryNode>();
    for (const node of resourceNodes) {
      fallbackNodeById.set(node.id, node);
    }
    nodeById = fallbackNodeById;
  }

  const workersByResource = {
    food: 0,
    wood: 0,
    gold: 0,
    stone: 0,
    building: 0,
    idle: 0,
  };
  const incomeRaw: ResourceIncomeRate = { food: 0, wood: 0, gold: 0, stone: 0 };
  const deliveredRaw: ResourceIncomeRate = { food: 0, wood: 0, gold: 0, stone: 0 };
  let totalWorkers = 0;

  for (const u of units) {
    if (u.faction !== faction || u.hp <= 0 || u.unitDef.category !== 'worker') continue;
    totalWorkers++;

    if (u.state === 'building') {
      workersByResource.building++;
      continue;
    }

    if (u.state === 'gathering' || u.state === 'returning_resource') {
      const targetNode = u.targetResourceNodeId ? nodeById.get(u.targetResourceNodeId) : undefined;
      const resType: ResourceType | undefined =
        targetNode?.resourceType ?? u.carryingResource?.type;
      if (resType) {
        workersByResource[resType]++;
        const baseGatherPerSec = u.unitDef.stats.gatherSpeed || 0.5833;
        const mult = targetNode
          ? getEffectiveGatherMultiplier(targetNode, researchedTechs, hasStarOath)
          : getEffectiveGatherMultiplier(
              { resourceType: resType, subtype: resType === 'food' ? 'farm' : resType },
              researchedTechs,
              hasStarOath
            );
        const gatherPerSecond = baseGatherPerSec * mult;
        const theoreticalPerMin = gatherPerSecond * 60;
        incomeRaw[resType] += theoreticalPerMin;

        if (estimateDeliveryTravel) {
          if (targetNode && Number.isFinite(u.x) && Number.isFinite(u.z)) {
            const travelDistance = estimateDeliveryTravel(
              u as ResourceDeliveryWorker,
              targetNode
            );
            if (travelDistance !== null && Number.isFinite(travelDistance) && travelDistance >= 0) {
              deliveredRaw[resType] += estimateDeliveredResourcePerMinute(
                gatherPerSecond,
                u.unitDef.stats.carryCapacity,
                u.unitDef.stats.speed,
                travelDistance
              );
            }
          }
        } else {
          // Preserve theoretical telemetry for callers without a world/drop-off model.
          deliveredRaw[resType] += theoreticalPerMin;
        }
        continue;
      }
    }

    workersByResource.idle++;
  }

  // Add per-minute passive income from captured strategic shrines (shrine income ticks every 1s)
  for (const cp of contestedPoints) {
    if (cp.ownerFaction !== faction) continue;
    const perSec = getShrineIncome(cp.shrineType, cp.siegeSupplyActive);
    incomeRaw.food += perSec.food * 60;
    incomeRaw.wood += perSec.wood * 60;
    incomeRaw.gold += perSec.gold * 60;
    incomeRaw.stone += perSec.stone * 60;
    deliveredRaw.food += perSec.food * 60;
    deliveredRaw.wood += perSec.wood * 60;
    deliveredRaw.gold += perSec.gold * 60;
    deliveredRaw.stone += perSec.stone * 60;
  }

  return {
    workersByResource,
    totalWorkers,
    incomePerMin: {
      food: Math.round(incomeRaw.food),
      wood: Math.round(incomeRaw.wood),
      gold: Math.round(incomeRaw.gold),
      stone: Math.round(incomeRaw.stone),
    },
    deliveredIncomePerMin: {
      food: Math.round(deliveredRaw.food),
      wood: Math.round(deliveredRaw.wood),
      gold: Math.round(deliveredRaw.gold),
      stone: Math.round(deliveredRaw.stone),
    },
  };
}


