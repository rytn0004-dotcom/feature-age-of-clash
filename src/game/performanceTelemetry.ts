export interface PerformanceSample {
  elapsedSeconds: number;
  wallTime: string;
  fps: number;
  frameAverageMs: number;
  frameP95Ms: number;
  maxHitchMs: number;
  simulationUpdateAverageMs: number;
  simulationUpdateMaxMs: number;
  unitUpdateAverageMs: number;
  unitUpdatePreparationAverageMs: number;
  unitUpdateLoopAverageMs: number;
  unitUpdateCleanupAverageMs: number;
  unitUpdateMaintenanceAverageMs: number;
  unitUpdateBehaviorAverageMs: number;
  unitUpdateBadgeAverageMs: number;
  unitUpdateOtherAverageMs: number;
  fieldSiegeAverageMs: number;
  unitCollisionAverageMs: number;
  buildingCollisionAverageMs: number;
  resourceCollisionAverageMs: number;
  combatSpatialIndexAverageMs: number;
  wildlifeUpdateAverageMs: number;
  contestedUpdateAverageMs: number;
  unitVisualSyncAverageMs: number;
  simulationOtherAverageMs: number;
  renderCallAverageMs: number;
  renderCallMaxMs: number;
  pathSearchSamples: number;
  aiPathSearchSamples: number;
  emptyPathSearches: number;
  aiEmptyPathSearches: number;
  pathSearchAverageMs: number;
  pathSearchMaxMs: number;
  drawCalls: number;
  triangles: number;
  geometries: number;
  textures: number;
  aliveUnits: number;
  aiAliveUnits: number;
  aiStalledUnits: number;
  aiPathRecoveryCount: number;
  aiMaxStuckSeconds: number;
  aiIdleUnits: number;
  aiMovingUnits: number;
  aiAttackingUnits: number;
  aiGatheringUnits: number;
  aiReturningUnits: number;
  aiBuildingUnits: number;
  aiAssemblingUnits: number;
  aiGarrisoningUnits: number;
  aiQueuedUnits: number;
  aiResearchingBuildings: number;
  aiDecisionCount: number;
  aiDecisionAccumulatorSeconds: number;
  aiDecisionTimingSamples: number;
  aiDecisionLastMs: number;
  aiDecisionAverageMs: number;
  aiDecisionMaxMs: number;
  projectileCount: number;
  activeParticles: number;
  particleCapacity: number;
  pixelRatio: number;
  rendererMode: string;
  qualityLevel: number;
  stressUnitCount: number | null;
  stressSeed: number | null;
  mapPreset: string;
  gameDurationSeconds: number;
  gameSpeed: number;
  gameState: string;
  participantCount: number;
  aiParticipantCount: number;
  viewportWidth: number;
  viewportHeight: number;
}

export type RuntimeTelemetryUnitState =
  | 'idle'
  | 'moving'
  | 'attacking'
  | 'gathering'
  | 'returning_resource'
  | 'building'
  | 'assembling'
  | 'garrisoning';

export interface RuntimeTelemetryUnit {
  hp: number;
  faction: string;
  state: RuntimeTelemetryUnitState;
  stuckDuration?: number | null;
}

export interface RuntimeTelemetryBuilding {
  hp: number;
  faction: string;
  isConstructed: boolean;
  queue: readonly unknown[];
  activeTechId?: string | null;
}

export interface RuntimeEntityTelemetrySummary {
  aliveUnits: number;
  aiAliveUnits: number;
  aiStalledUnits: number;
  aiMaxStuckSeconds: number;
  aiStateCounts: Record<RuntimeTelemetryUnitState, number>;
  aiQueuedUnits: number;
  aiResearchingBuildings: number;
}

/**
 * Collects the F3 roster counters in one pass per entity type.
 * This avoids filtered AI roster arrays on every telemetry window and reuses
 * the engine's already-maintained AI faction set.
 */
export function summarizeRuntimeEntityTelemetry<
  Unit extends RuntimeTelemetryUnit,
  Building extends RuntimeTelemetryBuilding,
>(
  units: readonly Unit[],
  buildings: readonly Building[],
  aiFactionIds: ReadonlySet<string>,
  stalledThreshold: number,
): RuntimeEntityTelemetrySummary {
  let aliveUnits = 0;
  let aiAliveUnits = 0;
  let aiStalledUnits = 0;
  let aiMaxStuckSeconds = 0;
  let aiQueuedUnits = 0;
  let aiResearchingBuildings = 0;
  const aiStateCounts: Record<RuntimeTelemetryUnitState, number> = {
    idle: 0,
    moving: 0,
    attacking: 0,
    gathering: 0,
    returning_resource: 0,
    building: 0,
    assembling: 0,
    garrisoning: 0,
  };

  for (const unit of units) {
    if (!(unit.hp > 0)) continue;
    aliveUnits++;
    if (!aiFactionIds.has(unit.faction)) continue;

    aiAliveUnits++;
    aiStateCounts[unit.state]++;
    if (unit.state === 'moving' || unit.state === 'attacking') {
      const stuckDuration = unit.stuckDuration || 0;
      if (stuckDuration >= stalledThreshold) aiStalledUnits++;
      aiMaxStuckSeconds = Math.max(aiMaxStuckSeconds, stuckDuration);
    }
  }

  for (const building of buildings) {
    if (
      !(building.hp > 0) ||
      !building.isConstructed ||
      !aiFactionIds.has(building.faction)
    ) continue;

    aiQueuedUnits += building.queue.length;
    if (building.activeTechId) aiResearchingBuildings++;
  }

  return {
    aliveUnits,
    aiAliveUnits,
    aiStalledUnits,
    aiMaxStuckSeconds,
    aiStateCounts,
    aiQueuedUnits,
    aiResearchingBuildings,
  };
}

const CSV_COLUMNS: (keyof PerformanceSample)[] = [
  'elapsedSeconds',
  'wallTime',
  'fps',
  'frameAverageMs',
  'frameP95Ms',
  'maxHitchMs',
  'simulationUpdateAverageMs',
  'simulationUpdateMaxMs',
  'unitUpdateAverageMs',
  'unitUpdatePreparationAverageMs',
  'unitUpdateLoopAverageMs',
  'unitUpdateCleanupAverageMs',
  'unitUpdateMaintenanceAverageMs',
  'unitUpdateBehaviorAverageMs',
  'unitUpdateBadgeAverageMs',
  'unitUpdateOtherAverageMs',
  'fieldSiegeAverageMs',
  'unitCollisionAverageMs',
  'buildingCollisionAverageMs',
  'resourceCollisionAverageMs',
  'combatSpatialIndexAverageMs',
  'wildlifeUpdateAverageMs',
  'contestedUpdateAverageMs',
  'unitVisualSyncAverageMs',
  'simulationOtherAverageMs',
  'renderCallAverageMs',
  'renderCallMaxMs',
  'pathSearchSamples',
  'aiPathSearchSamples',
  'emptyPathSearches',
  'aiEmptyPathSearches',
  'pathSearchAverageMs',
  'pathSearchMaxMs',
  'drawCalls',
  'triangles',
  'geometries',
  'textures',
  'aliveUnits',
  'aiAliveUnits',
  'aiStalledUnits',
  'aiPathRecoveryCount',
  'aiMaxStuckSeconds',
  'aiIdleUnits',
  'aiMovingUnits',
  'aiAttackingUnits',
  'aiGatheringUnits',
  'aiReturningUnits',
  'aiBuildingUnits',
  'aiAssemblingUnits',
  'aiGarrisoningUnits',
  'aiQueuedUnits',
  'aiResearchingBuildings',
  'aiDecisionCount',
  'aiDecisionAccumulatorSeconds',
  'aiDecisionTimingSamples',
  'aiDecisionLastMs',
  'aiDecisionAverageMs',
  'aiDecisionMaxMs',
  'projectileCount',
  'activeParticles',
  'particleCapacity',
  'pixelRatio',
  'rendererMode',
  'qualityLevel',
  'stressUnitCount',
  'stressSeed',
  'mapPreset',
  'gameDurationSeconds',
  'gameSpeed',
  'gameState',
  'participantCount',
  'aiParticipantCount',
  'viewportWidth',
  'viewportHeight',
];

function escapeCsvValue(value: string | number | null): string {
  if (value === null) return '';
  if (typeof value === 'number') return Number.isFinite(value) ? String(value) : '';

  // Prevent spreadsheet formula execution when a text field is opened in Excel/Sheets.
  const safeValue = /^[\s]*[=+\-@]/.test(value) ? "'" + value : value;
  if (!/[",\r\n]/.test(safeValue)) return safeValue;
  return '"' + safeValue.replace(/"/g, '""') + '"';
}

/** Converts a bounded capture window into a spreadsheet-friendly UTF-8 CSV document. */
export function formatPerformanceTelemetryCsv(samples: readonly PerformanceSample[]): string {
  const header = CSV_COLUMNS.join(',');
  const rows = samples.map((sample) =>
    CSV_COLUMNS.map((column) => escapeCsvValue(sample[column])).join(','),
  );
  return '\uFEFF' + [header, ...rows].join('\r\n');
}

export interface AiDecisionTiming {
  sampleCount: number;
  totalMs: number;
  lastMs: number;
  maxMs: number;
}

export const EMPTY_AI_DECISION_TIMING: AiDecisionTiming = {
  sampleCount: 0,
  totalMs: 0,
  lastMs: 0,
  maxMs: 0,
};

/** Records wall-clock duration for one synchronous AI planning pass without keeping an unbounded history. */
export function recordAiDecisionTiming(
  previous: AiDecisionTiming,
  elapsedMs: number,
): AiDecisionTiming {
  if (!Number.isFinite(elapsedMs) || elapsedMs < 0) return previous;

  const lastMs = elapsedMs;
  const totalMs = previous.totalMs + elapsedMs;
  const sampleCount = previous.sampleCount + 1;
  return {
    sampleCount,
    totalMs,
    lastMs,
    maxMs: Math.max(previous.maxMs, elapsedMs),
  };
}

export function getAverageAiDecisionMs(timing: AiDecisionTiming): number {
  return timing.sampleCount > 0 ? timing.totalMs / timing.sampleCount : 0;
}

export interface PathSearchTiming {
  sampleCount: number;
  aiSampleCount: number;
  emptyPathCount: number;
  aiEmptyPathCount: number;
  totalMs: number;
  maxMs: number;
}

export const EMPTY_PATH_SEARCH_TIMING: PathSearchTiming = {
  sampleCount: 0,
  aiSampleCount: 0,
  emptyPathCount: 0,
  aiEmptyPathCount: 0,
  totalMs: 0,
  maxMs: 0,
};

/** Adds one path request to the current capture without storing per-search history. */
export function recordPathSearchTiming(
  previous: PathSearchTiming,
  elapsedMs: number,
  isAiPathSearch: boolean,
  hasPath: boolean,
): PathSearchTiming {
  if (!Number.isFinite(elapsedMs) || elapsedMs < 0) return previous;
  return {
    sampleCount: previous.sampleCount + 1,
    aiSampleCount: previous.aiSampleCount + (isAiPathSearch ? 1 : 0),
    emptyPathCount: previous.emptyPathCount + (hasPath ? 0 : 1),
    aiEmptyPathCount: previous.aiEmptyPathCount + (isAiPathSearch && !hasPath ? 1 : 0),
    totalMs: previous.totalMs + elapsedMs,
    maxMs: Math.max(previous.maxMs, elapsedMs),
  };
}

export function getAveragePathSearchMs(timing: PathSearchTiming): number {
  return timing.sampleCount > 0 ? timing.totalMs / timing.sampleCount : 0;
}
