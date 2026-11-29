export interface AiRosterUnitLike {
  hp: number;
  unitDefId: string;
  unitDef: {
    category: string;
    isNaval?: boolean;
  };
  garrisonedInBuildingId?: string | null;
}

export interface AiRosterBuildingLike {
  hp: number;
  buildingType: string;
  isConstructed?: boolean;
}

export interface AiFactionUnitRoster<Unit extends AiRosterUnitLike> {
  units: Unit[];
  navalBoats: Unit[];
  workers: Unit[];
  activeWorkers: Unit[];
  army: Unit[];
  nonSiegeArmy: Unit[];
  siegeArmy: Unit[];
  meleeArmyCount: number;
  hasBatteringRam: boolean;
  meleeCount: number;
  rangedSupportCount: number;
  cavalryCount: number;
  siegeCount: number;
  specialCount: number;
  militaryCount: number;
  mongolMountedArcherCount: number;
}

/** Classifies one faction's living units without rescanning the roster for each role. */
/** Creates reusable caller-owned storage for sequential faction evaluations. */
export function createAiFactionUnitRosterScratch<Unit extends AiRosterUnitLike>(): AiFactionUnitRoster<Unit> {
  return {
    units: [],
    navalBoats: [],
    workers: [],
    activeWorkers: [],
    army: [],
    nonSiegeArmy: [],
    siegeArmy: [],
    meleeArmyCount: 0,
    hasBatteringRam: false,
    meleeCount: 0,
    rangedSupportCount: 0,
    cavalryCount: 0,
    siegeCount: 0,
    specialCount: 0,
    militaryCount: 0,
    mongolMountedArcherCount: 0,
  };
}

/** Classifies one faction's living units without rescanning the roster for each role. */
export function classifyAiFactionUnits<Unit extends AiRosterUnitLike>(
  roster: readonly Unit[],
  isMilitaryArmyUnit: (unitDefId: string, category: string) => boolean,
  isMongolRangedSupport: (unit: Unit) => boolean = (unit) => unit.unitDef.category === 'ranged',
  reusableOutput?: AiFactionUnitRoster<Unit>,
): AiFactionUnitRoster<Unit> {
  const output = reusableOutput ?? createAiFactionUnitRosterScratch<Unit>();
  output.units.length = 0;
  output.navalBoats.length = 0;
  output.workers.length = 0;
  output.activeWorkers.length = 0;
  output.army.length = 0;
  output.nonSiegeArmy.length = 0;
  output.siegeArmy.length = 0;
  output.meleeArmyCount = 0;
  output.hasBatteringRam = false;
  output.meleeCount = 0;
  output.rangedSupportCount = 0;
  output.cavalryCount = 0;
  output.siegeCount = 0;
  output.specialCount = 0;
  output.militaryCount = 0;
  output.mongolMountedArcherCount = 0;

  for (const unit of roster) {
    if (unit.hp <= 0) continue;
    output.units.push(unit);

    if (unit.unitDef.category === 'worker') {
      if (unit.unitDef.isNaval || unit.unitDefId === 'fishing_boat') {
        output.navalBoats.push(unit);
      } else {
        output.workers.push(unit);
        if (!unit.garrisonedInBuildingId) output.activeWorkers.push(unit);
      }
    }

    const isMilitaryUnit = isMilitaryArmyUnit(unit.unitDefId, unit.unitDef.category);
    if (isMilitaryUnit) output.militaryCount++;
    if (unit.unitDef.category === 'melee') output.meleeCount++;
    if (unit.unitDef.category === 'cavalry') output.cavalryCount++;
    if (unit.unitDefId === 'battering_ram') output.hasBatteringRam = true;
    if (unit.unitDef.category === 'siege') output.siegeCount++;
    if (unit.unitDefId === 'mongol_mangudai') output.mongolMountedArcherCount++;
    if (isMongolRangedSupport(unit)) output.rangedSupportCount++;

    if (isMilitaryUnit && !unit.garrisonedInBuildingId) {
      output.army.push(unit);
      if (unit.unitDef.category === 'special') output.specialCount++;
      if (unit.unitDef.category === 'melee') output.meleeArmyCount++;
      if (unit.unitDef.category === 'siege') output.siegeArmy.push(unit);
      else output.nonSiegeArmy.push(unit);
    }
  }

  return output;
}

export interface AiFactionBuildingRoster<Building extends AiRosterBuildingLike> {
  buildings: Building[];
  farmCount: number;
  towerCount: number;
  castleCount: number;
  lumberCampCount: number;
  miningCampCount: number;
  townCenter: Building | undefined;
  barracks: Building[];
  archeryRanges: Building[];
  stables: Building[];
  siegeWorkshops: Building[];
  docks: Building[];
  ovooBuildings: Building[];
  uniqueBuilding: Building | undefined;
}

/** Classifies production and unique buildings in the source roster's stable order. */
/** Creates reusable caller-owned storage for sequential faction evaluations. */
export function createAiFactionBuildingRosterScratch<Building extends AiRosterBuildingLike>(): AiFactionBuildingRoster<Building> {
  return {
    buildings: [],
    farmCount: 0,
    towerCount: 0,
    castleCount: 0,
    lumberCampCount: 0,
    miningCampCount: 0,
    townCenter: undefined,
    barracks: [],
    archeryRanges: [],
    stables: [],
    siegeWorkshops: [],
    docks: [],
    ovooBuildings: [],
    uniqueBuilding: undefined,
  };
}

/** Classifies production and unique buildings in the source roster's stable order. */
export function classifyAiFactionBuildings<Building extends AiRosterBuildingLike>(
  roster: readonly Building[],
  uniqueBuildingType: string,
  reusableOutput?: AiFactionBuildingRoster<Building>,
): AiFactionBuildingRoster<Building> {
  const output = reusableOutput ?? createAiFactionBuildingRosterScratch<Building>();
  output.buildings.length = 0;
  output.barracks.length = 0;
  output.archeryRanges.length = 0;
  output.stables.length = 0;
  output.siegeWorkshops.length = 0;
  output.docks.length = 0;
  output.ovooBuildings.length = 0;
  output.farmCount = 0;
  output.towerCount = 0;
  output.castleCount = 0;
  output.lumberCampCount = 0;
  output.miningCampCount = 0;
  output.townCenter = undefined;
  output.uniqueBuilding = undefined;

  for (const building of roster) {
    if (building.hp <= 0) continue;
    output.buildings.push(building);

    if (!output.townCenter && building.buildingType === 'town_center') {
      output.townCenter = building;
    }
    if (!output.uniqueBuilding && building.buildingType === uniqueBuildingType) {
      output.uniqueBuilding = building;
    }

    switch (building.buildingType) {
      case 'farm':
        output.farmCount++;
        break;
      case 'tower':
        output.towerCount++;
        break;
      case 'castle':
        output.castleCount++;
        break;
      case 'lumber_camp':
        output.lumberCampCount++;
        break;
      case 'mining_camp':
        output.miningCampCount++;
        break;
      case 'barracks':
        output.barracks.push(building);
        break;
      case 'archery_range':
        output.archeryRanges.push(building);
        break;
      case 'stable':
        output.stables.push(building);
        break;
      case 'siege_workshop':
        output.siegeWorkshops.push(building);
        break;
      case 'dock':
        output.docks.push(building);
        break;
      case 'ovoo_relay':
        if (building.isConstructed) output.ovooBuildings.push(building);
        break;
    }
  }

  return output;
}



export interface AiFactionIdentity {
  faction: string;
  team?: number;
}

export interface AiHostileEntityLike extends AiFactionIdentity {
  hp: number;
}

/** Matches the engine's areHostile fallback rules without repeated participant lookups. */
export function isAiFactionHostile(
  referenceFaction: string,
  referenceTeam: number | undefined,
  entity: AiFactionIdentity,
  teamByFaction: ReadonlyMap<string, number | undefined>,
): boolean {
  if (referenceFaction === 'neutral' || entity.faction === 'neutral') return false;

  const teamA = referenceTeam ?? teamByFaction.get(referenceFaction);
  const teamB = entity.team ?? teamByFaction.get(entity.faction);
  if (teamA !== undefined && teamB !== undefined) return teamA !== teamB;
  return referenceFaction !== entity.faction;
}

/** Reuses caller-owned storage and preserves the source world's entity order. */
export function collectAiHostileEntitiesInOrder<Entity extends AiHostileEntityLike>(
  entities: readonly Entity[],
  referenceFaction: string,
  referenceTeam: number | undefined,
  teamByFaction: ReadonlyMap<string, number | undefined>,
  output: Entity[],
): Entity[] {
  output.length = 0;
  for (const entity of entities) {
    if (
      entity.hp > 0 &&
      isAiFactionHostile(referenceFaction, referenceTeam, entity, teamByFaction)
    ) {
      output.push(entity);
    }
  }
  return output;
}
