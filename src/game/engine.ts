import * as THREE from 'three';
import { createFrameTimeoutController } from './frameTimeoutController';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { groupEntitiesByFaction, rebuildEntityIdIndex } from './entityLookup';
import { activateNextUnitCommand, enqueueCommandsForUnits, enqueueUnitCommand, takeNextUnitCommand } from './commandQueue';
import {
  updateUnitLodHighDetailSet,
  createUnitVisualLodSnapshot,
  updateUnitVisualLodSnapshot,
  getUnitAnimationUpdateIntervalSeconds,
  getUnitAnimationPhaseOffsetSeconds,
} from './unitLodSelection';
import { getLodFocalPixels } from './unitVisualLodTransform';
import { hasMovementGoalShifted, setUnitVelocity, isWithinRadius2D, isBeyondRadius2D, isInsideRadius2D, isAtLeastRadius2D, compareDistance2D } from './unitMotion';
import {
  createUnitDecorationInstanceSnapshot,
  updateUnitDecorationInstanceSnapshot,
  createUnitRoleMarkerTransformSnapshot,
  updateUnitRoleMarkerTransformSnapshot,
  createUnitVisualChildTransformSnapshot,
  updateUnitVisualChildTransformSnapshot,
  updateUnitVisualChildWorldMatrix,
  UNIT_DECORATION_SHADOW_MATRIX_DIRTY,
  UNIT_DECORATION_RING_MATRIX_DIRTY,
  UNIT_DECORATION_RING_COLOR_DIRTY,
  type UnitDecorationInstanceSnapshot,
} from './unitDecorationBatch';
import {
  advanceUnitAttackWindup,
  advanceUnitAttackRecovery,
  getUnitAttackTiming,
  getUnitAttackRecoveryMovementModeFromSquared,
  isBeyondUnitAttackRangeSquared,
  isUnitAttackCommitmentValid,
  type AttackWindupProgress,
} from './unitAttackTiming';
import {
  consumeCombatTargetScanCooldown,
  getInitialCombatRetargetPhaseSeconds,
  COMBAT_RETARGET_SCAN_INTERVAL_SECONDS,
} from './combatTargetScan';
import {
  isCombatActionLabelCacheCurrent,
  updateCombatActionLabelCache,
  type CombatActionLabelCache,
} from './combatActionLabelCache';
import {
  BOMBARD_CANNON_SPLASH_RADIUS,
  getBombardCannonSplashDamage,
} from './artilleryBalance';
import { hasAmbientBuildingAnimation } from './ambientBuildingAnimation';
import { advanceVisualUpdateCadence, isFinalSimulationSubstep } from './visualUpdateCadence';
import { syncUnitMeshRootTransform, syncDyingUnitMeshRootTransform } from './unitFramePresentation';
import {
  activateParticlePoolEntry,
  deactivateParticlePoolEntry,
} from './activeParticlePool';
import {
  isCompletedBuildingConstructionVisualStable,
  shouldUpdateCompletedBuildingConstructionVisual,
} from './buildingConstructionVisualCache';
import {
  createBuildingDamageVisualSnapshot,
  hasBuildingDefenseCapability,
  shouldUpdateBuildingDamageVisual,
  createBuildingVisualInputSnapshot,
  updateBuildingVisualInputSnapshot,
  createConstructionActionLabelCache,
  updateConstructionActionLabel,
} from './buildingRuntimeWork';
import {
  createResourceDeliveryTargetCache,
  rememberResourceDeliveryTarget,
  resetResourceDeliveryTargetCache,
  shouldRefreshResourceDeliveryTarget,
} from './resourceDeliveryCache';
import {
  createGatherActionLabelCache,
  updateGatherActionLabel,
} from './gatherActionLabelCache';
import { hideActiveSelectionRings, showAndTrackSelectionRing } from './selectionRingTracking';
import {
  buildWallPatrolRoutes,
  findNearestWallPatrolRoute,
} from './wallPatrol';
import { removeBuildingScaffoldFromRoot } from './buildingScaffoldLifecycle';
import {
  applyBuildingDamage,
  applyBuildingRepair,
  applyConstructionWorkToHealth,
  calculateConstructionCancellationRefund,
  CONSTRUCTION_CANCELLATION_UNDO_WINDOW_MS,
  getConstructionCancellationUndoRemainingMs,
  getDeleteHoldProgress,
} from './entityActions';
import { isFishAnimationSubtype } from './fishAnimationRegistry';
import {
  getWildlifeBadgePresentation,
  shouldComputeWildlifeBadgePresentation,
} from './wildlifeBadge';
import {
  consumeUnitBadgeRefreshCadence,
  getUnitBadgeRefreshBudget,
  advanceUnitBadgeRefreshCursor,
  shouldSkipUnitBadgePresentationRefresh,
  hasUrgentUnitBadgeChange,
  getCachedUnitBadgeByName,
  isUnitBadgePresentationCacheCurrent,
  type UnitBadgePresentationCache,
  getUnitRoleBadgeIcon,
  getUnitBadgeHealthBucket,
  UNIT_BADGE_REFRESH_INTERVAL_MS,
  type UnitBadgeLookupCache,
} from './unitBadgeCache';
import { initializeWildlifeSimulationStateOnce } from './wildlifeInitialization';
import { rebuildWildlifeResourceNodeIndices } from './wildlifeResourceRoster';
import {
  getWildlifeHuntFallbackAngle,
  writeWildlifeIdleMotion,
  type WildlifeIdleMotion,
} from './wildlifeFacing';
import {
  applyWildlifeHunterAttacks,
  collectWildlifeUnitInteractions,
  assignWildlifeCarcassHarvestSlotIndices,
  assignWildlifeCarcassWaitingSlotIndices,
  getWildlifeCarcassHarvestCapacity,
  isWildlifeCarcassNode,
  shouldRebuildWildlifeCarcassAssignments,
  isWildlifeHuntTargetViable,
  WILDLIFE_CARCASS_ASSIGNMENT_REFRESH_SECONDS,
  getWildlifeInteractionQueryRadius,
  appendWildlifeAggroHunterCandidate,
  selectNearestWildlifeCarcassHarvesters,
  selectNearestWildlifeHuntParty,
  isWildlifeHuntLocationSafe,
  countActiveWildlifeHuntFrontliners,
  isAiWildlifeHuntFrontlinerCriticallyWounded,
  isAiWildlifeHuntHunterReadyForDeployment,
  shouldMangudaiAutoFireWhileMoving,
  shouldAiWildlifeHuntWithdraw,
  rebuildWildlifeHuntReservationIndex,
  recordWildlifeHuntNodeReservation,
  isWildlifeHuntNodeReservedByOtherFaction,
  writeWildlifeCarcassWaitingPoint,
  type WildlifeCarcassHarvestSelectionScratch,
  type WildlifeHuntPartySelectionScratch,
  type WildlifeUnitInteractionScratch,
} from './wildlifeQueries';
import {
  countNearbyCombatForces,
  createCombatSpatialIndex,
  queryCombatSpatialIndex,
  queryCombatSpatialTargetCandidates,
  queryCombatSpatialBuildings,
  queryCombatSpatialUnits,
  queryCombatAuraUnits,
  selectFarthestCombatVolleyTargets,
  rebuildCombatSpatialIndexInPlace,
  type CombatSpatialCandidates,
  type CombatSpatialIndex,
} from './combatSpatialIndex';
import {
  AgeLevel,
  BuildingEntity,
  AiRule,
  BuildingType,
  CivilizationId,
  FactionId,
  FloatingText,
  GroundZoneEffect,
  GameMod,
  GameStats,
  LandmarkType,
  MapPresetId,
  MatchParticipant,
  Projectile,
  ResourceNode,
  ResourceRichness,
  ResourceType,
  Resources,
  TechDefinition,
  UnitDefinition,
  UnitEntity,
  ContestedPoint,
} from '../types/game';
import {
  DEFAULT_BUILDINGS,
  INITIAL_MODS,
  SHARED_UNITS,
  DEFAULT_AI_RULES,
  DEFENSIVE_AI_RULES,
  EASY_AI_RULES,
  HARD_AI_RULES,
} from './mods';
import {
  applyCivilizationAndTechStats,
  canResearchTech,
  canUnitGainXp,
  computeUnitXpGain,
  dampAngle,
  dampScalar,
  findTechDef,
  getAllTechsForBuilding,
  getAvailableTechsForBuilding,
  getBuildableTypesForCiv,
  getCivilizationConfig,
  getCivilizationBuildSpeedMultiplier,
  getCappedProductionSpeedMultiplier,
  getEffectiveProductionDuration,
  getEffectiveUnitTrainingDuration,
  PRODUCTION_TIME_SCALE,
  getLandmarkTrainingSpeedMultiplier,
  isBuildingBuildableForCiv,
  getLevelTitle,
  getTrainableUnitsForBuilding,
  getTrainingTimeMultiplier,
} from './civilizations';
import { evaluateMongolOvooPolicy, findNearbyMongolMine, hasNearbyHostileUnit, isMongolRangedSupportUnit, scanMongolOvooNearbyState, shouldTrainMongolLancer, shouldTrainMongolShaman } from './mongolAi';
import {
  classifyAiFactionBuildings,
  classifyAiFactionUnits,
  collectAiHostileEntitiesInOrder,
  createAiFactionBuildingRosterScratch,
  createAiFactionUnitRosterScratch,
} from './aiFactionRoster';
import { getStableAiObjectiveOffset, isSameAiObjectiveOrder } from './aiObjectivePosition';
import { findNearestAiGoldResourceNode, findNearestAiHomeShrine } from './aiObjectiveSelection';
import { getMongolKitingRetreatGoal } from './mongolCombatTactics';
import {
  getDirectionalAttackModifierValues,
  writeMeleeCombatApproachPoint,
  type DirectionalAttackResult,
} from './combatTactics';
import {
  applyMoraleImpactValues,
  getMoraleCombatModifiers,
  getMoraleRoutGoal,
  selectNearestMoraleRoutThreat,
  shouldRecoverUnitMorale,
  shouldUnitRoutValues,
} from './combatMorale';
import { applySuppressionImpact, decaySuppression, getSuppressionCombatModifiers, getSuppressionImpact } from './combatSuppression';
import {
  createUnitCombatModifierCache,
  updateUnitCombatModifierCache,
  requiresUnitCombatModifierCache,
  NEUTRAL_UNIT_COMBAT_MODIFIER_CACHE,
  type UnitCombatModifierCache,
} from './combatModifierCache';
import {
  createResourceGatherTechMultiplierCache,
  getCachedResourceGatherTechMultiplier,
  invalidateResourceGatherTechMultiplierCache,
} from './resourceGatherMultiplierCache';
import {
  AGE_ADVANCE_HOTKEY,
  FIELD_ENGINEERING_HOTKEY,
  eventCodeToHotkeyLabel,
  findBuildingTypeByHotkey,
  findTechIdByHotkey,
  findTrainingUnitByHotkey,
  UNGARRISON_HOTKEY,
} from './hotkeys';
import {
  addResources,
  applyBalanceMultipliers,
  areHostile,
  calculateBuildingDamage,
  calculateDamage,
  getBuildingAssaultProfile,
  getSiegeChannelMultiplier,
  canAfford,
  canAssembleFieldRam,
  shouldPrioritizeAiFieldEngineering,
  shouldAiUnitSeekShelter,
  shouldAiUnitLeaveShelter,
  countPendingGarrisonReservations,
  hasPendingGarrisonReservationCapacity,
  countPendingGarrisonReservationsByBuilding,
  getAvailableGarrisonSlots,
  collectFriendlyGarrisonedWorkerShelters,
  selectNearestGarrisonShelter,
  selectAiConstructionResumeWorkers,
  selectAiTrainingBuilding,
  selectNearestStarRelicDeliveryShrine,
  selectNearestUnownedStarRelicShrine,
  resolveAiKnightUnitId,
  selectSiegeEscortAssignments,
  FIELD_RAM_COST,
  FIELD_RAM_ASSEMBLY_DURATION,
  FIELD_RAM_TECH_ID,
  canUnitGatherNode,
  canUnitReceiveGatherOrder,
  canUnitUseWildlifeMeleeHuntSlot,
  getWildlifeMeleeHuntApproachRange,
  getWildlifeHuntOrderSlotAngle,
  getWildlifeHuntPartySlotAngle,
  shouldRepositionWildlifeMeleeHunter,
  WILDLIFE_HUNT_SLOT_TOLERANCE,
  writeWildlifeMeleeHuntApproachPoint,
  computeAiWorkerAllocation,
  getAiMilitaryProductionCap,
  isAiMilitaryArmyUnit,
  shouldAiQueueMilitaryUnit,
  shouldAiQueueWorker,
  selectAiWorkerResourceFallbackOrder,
  selectBestForwardGoldNode,
  selectAiWorkerReassignment,
  selectAiWorkerReassignmentCandidateIndex,
  selectAiResourceNodeRelocation,
  estimateAiResourceCampPaybackSeconds,
  shouldAiSaveForNextAge,
  shouldAiStartNextAgeLandmark,
  getAiAgeUpReadinessTargets,
  shouldAiDeferOptionalMilitaryProduction,
  calculateWallChainCost,
  WALL_SEGMENT_SPACING,
  WallChainPoint,
  layoutWallChain,
  layoutWallChainSection,
  computeBuildingVisualState,
  computeFactionResourceTelemetry,
  estimateConstructionTimeRemaining,
  getConstructionWorkerMultiplier,
  computeGarrisonDefenseProfile,
  computeSimulationSubsteps,
  computeSpatialAudioGain,
  computeStridePhaseDelta,
  createDefaultParticipants,
  createAiPlanScratch,
  deductCost,
  evaluateAiPlan,
  evaluateAiTechChoice,
  FactionResourceTelemetry,
  FARM_RESEED_WOOD_COST,
  findBestFoodResourceNode,
  findClosestEnemy,
  findClosestResourceNode,
  generateSpawnPositions,
  getBuildingMaxGarrison,
  getDistance,
  getEffectiveBuildingArmor,
  getEffectiveGatherMultiplier,
  getFactionPopulationStats,
  getFoodGatherMultiplier,
  getFoodSourcePriority,
  getSafeResourceHarvestDelta,
  getNodeTierGatherMultiplier,
  getWildlifeMaxHealth,
  isDangerousWildlifeSubtype,
  isLiveDangerousWildlife,
  isHuntableWildlifeSubtype,
  canUnitHuntDangerousWildlife,
  shouldAiOrganizeWildlifeHunt,
  advanceStarRelicChannel,
  selectNearestStarRelicWorker,
  rebuildStarRelicAiWorkerRosterByFaction,
  pickStarRelicSite,
  resolveStarRelicDelivery,
  starRelicChannelComplete,
  starRelicShouldFall,
  STAR_RELIC_CHANNEL_SEC,
  STAR_RELIC_CARRY_SPEED,
  STAR_RELIC_OATH_GATHER,
  STAR_RELIC_OATH_SEC,
  STAR_RELIC_PICKUP_RANGE,
  getUnitVsUnitDamage,
  getShrineIncome,
  getShrineBlessingHoldTime,
  getTeamVisualColor,
  shouldShowUnitHealthBar,
  computeParticleBurstCount,
  summarizeFrameTimes,
  evaluateContestedPresence,
  createContestedPresenceScratch,
  getContestedShrineSummary,
  stepWildAnimalState,
  triggerWildAnimalPanic,
  stepWildBoarState,
  triggerWildBoarAggression,
  selectWildBoarAggroTarget,
  getWildlifeRangedHuntPlan,
  isAllAiMatch,
  areFactionTeamsHostile,
  MatchWinnerSummary,
  resolveMatchOutcome,
  assignRaidTargets,
  createRaidTargetAssignmentScratch,
  clearRaidTargetAssignmentScratch,
  createCombatFormationLayoutScratch,
  clearCombatFormationLayoutScratch,
  layoutCombatFormation,
  type CombatFormationSlot,
  selectClusterFocusTarget,
  selectOptimalCombatTarget,
  shouldSwitchCombatTarget,
  type CombatTargetContext,
  type CombatTargetSelectionScratch,
  isWallLinkedToTower,
  shouldBreachWallAfterSiegeHit,
  WALL_REPAIR_COST,
} from './rules';
import {
  estimateDeliveredResourcePerMinute,
  selectNearestResourceDropOffBuilding,
  selectNearestResourceCampNode,
} from './economyInsights';
import {
  createResourceNodeCandidateScratch,
  insertResourceNodeCandidate,
} from './resourceNodeSelection';
import {
  createCollisionResolutionScratch,
  type CollisionResolutionScratch,
  getBuildingCollisionRadius,
  extendMaximumBuildingCollisionRadius,
  filterTerrainObstaclesToBounds,
  createTerrainObstaclePointSpatialIndex,
  getTerrainObstaclePointQueryCandidates,
  getResourceColliderRadius,
  getUnitColliderRadius,
  isPlacementLocationValid,
  isPointInTerrainObstacle,
  isWallChainPreviewObstructed,
  type TerrainObstacleQueryCandidates,
  type TerrainObstaclePointSpatialIndex,
  resolveUnitBuildingCollisions,
  resolveUnitResourceCollisions,
  resolveUnitUnitCollisions,
} from './collision';
import { buildNavGrid, buildWaterNavGrid, createPathfindingScratch, findPath, isNavGridPointWalkable, NavGrid, TerrainNavObstacles, worldToGrid } from './pathfinding';
import { generateMapLayout, MapLayoutResult } from './mapGenerator';
import { BattleStressRole, BattleStressUnitCount, createBattleStressPlan } from './battleStress';
import { updateAmbientTreeWind } from './ambientTreeWind';
import { RoundRobinBatch } from './roundRobinBatch';
import {
  createResourceVisualLodCameraSnapshot,
  updateResourceVisualLodCameraSnapshot,
} from './resourceVisualLod';
import { advanceAiDecisionScheduler, type AiDecisionSchedulerState } from './aiDecisionScheduler';
import {
  formatPerformanceTelemetryCsv,
  getAverageAiDecisionMs,
  recordAiDecisionTiming,
  EMPTY_AI_DECISION_TIMING,
  getAveragePathSearchMs,
  recordPathSearchTiming,
  EMPTY_PATH_SEARCH_TIMING,
  summarizeRuntimeEntityTelemetry,
  type AiDecisionTiming,
  type PathSearchTiming,
  type PerformanceSample,
} from './performanceTelemetry';
import {
  advanceMovementStallDuration,
  getMovementStallSampleDistance,
  MOVEMENT_STALL_SAMPLE_INTERVAL_SECONDS,
  MOVEMENT_STALL_RECOVERY_COOLDOWN_SECONDS,
  MOVEMENT_STALL_RECOVERY_SECONDS,
  shouldRecoverStalledPath,
} from './movementDiagnostics';
import {
  findNarrowPassageOnRoute,
  hasFormationShieldWallComposition,
  getFormationCohesionSpeedScale,
  getFormationMoveProgress,
  getFormationNarrowPassageTrafficScale,
  getFormationTacticalSlot,
  measureFormationRegroup,
  FORMATION_REGROUP_STALL_SECONDS,
  FORMATION_REGROUP_ABANDON_STALL_SECONDS,
  shouldRefreshFormationTacticalSlot,
  shouldAiCavalryDisengage,
  type FormationMovementMember,
  type FormationTacticalMember,
  type FormationTacticalRole,
  type FormationTacticalSlot,
  type FormationTacticalSlotInput,
  type FormationNarrowPassage,
  type FormationRegroupState,
} from './formationMovement';
import {
  buildFormationNarrowPassageTrafficScales,
  clearFormationTrafficBatchScratch,
  createFormationTrafficBatchScratch,
} from './formationTrafficBatch';
const EMPTY_FORMATION_TRAFFIC_SCALES = new Map<string, number>();
type FormationRegroupRuntimeState = FormationRegroupState & {
  members: FormationMovementMember[];
  narrowPassage?: FormationNarrowPassage;
  trafficScaleByMemberId: Map<string, number>;
};

import {
  ControlGroupsMap,
  createEmptyControlGroups,
  pruneControlGroups,
  pruneControlGroupsByDeadUnitIds,
  updateControlGroup,
} from './controlGroups';
import { sound } from './audio';
import {
  applyBuildingConstructionVisuals,
  applyBuildingDamageVisuals,
  updateBuildingAgeVisuals,
  updateBuildingAgeEvolutionTransition,
  applyWallBreachVisuals,
  updateGateDoorAnimation,
  applyTerrainBiomeMaterial,
  createBerryBushMesh,
  createBuildingMesh,
  createContestedShrineMesh,
  createCommandRingMesh,
  createDeepFishMesh,
  createDeerMesh,
  createWildBoarMesh,
  createAurochsMesh,
  createEnvironmentFeaturesGroup,
  createGoldMineMesh,
  createRallyFlagMesh,
  createBuildingRubbleBatch,
  addBuildingRubbleDecal,
  setBuildingRubbleDecalScale,
  BuildingRubbleBatch,
  createResourceDepletionBatch,
  addResourceDepletionRemnant,
  ResourceDepletionBatch,
  createSettlementEnvironment,
  disposeSettlementEnvironment,
  createSelectionRing,
  createShoreFishMesh,
  createStoneQuarryMesh,
  createTreeMesh,
  createUnitMesh,
  createUnitContactShadowBatch,
  createUnitFactionRingBatch,
  createUnitRoleMarkerBatch,
  createUnitBuffRingBatch,
  updateUnitVisualLod,
  updateBuildingVisualLod,
  updateDistanceShadowLod,
  disposeBuildingVisualResources,
  disposeUnitVisualResources,
  registerFactionVisual,
  DeerAnimParts,
  WildBoarAnimParts,
  UnitAnimParts,
  updateBadgeSprite,
  updateFarmCropVisual,
  updateResourceNodeDepletionVisual,
} from './proceduralGraphics';
import {
  attachKayKitTreeLod,
  updateTreeVisualLod,
  attachDeerAssetLod,
  updateDeerVisualLod,
  updateDeerAssetAnimation,
  attachFishAssetLod,
  updateFishVisualLod,
  updateFishAssetAnimations,
} from './modelAssets';
import { getCraggyRockMaps, getFoliagePBRMaps, getTreeBarkMaps, getWaterRippleNormalMap } from './proceduralTextures';
import {
  clipWallChainPointsToSegmentCount,
  findNearestValidWallStartPoint,
  getAffordableWallSegmentCount,
  getWallSegmentPreviewStatus,
  shouldUseInstancedWallPreview,
  WALL_PREVIEW_DETAILED_SEGMENT_LIMIT,
  WALL_START_SEARCH_MAX_OFFSET,
  WALL_MODEL_HALF_LENGTH,
  WALL_MODEL_HALF_WIDTH,
} from './wallPlacement';
import {
  WallEndpointIndex,
  WallRepairIndex,
  isWallChainPointTooClose,
  planWallChainExtension,
  type WallEndpointSnap,
} from './wallSnapping';
import { WallPlacementSpatialIndex } from './wallPlacementIndex';
import {
  accumulateActiveConstructionWorkerCount,
  assignWorkersToConstructionTargets,
  ConstructionApproachSpatialIndex,
  CONSTRUCTION_APPROACH_PREFERRED_SPACING,
  writeConstructionApproachPoint,
  shouldDeferBlockedWallConstructionTarget,
  deferBlockedWallConstructionCommand,
  selectConstructionApproachCandidateIndex,
  selectConstructionHandoffWorker,
  getActiveConstructionHandoffFailureIds,
  recordConstructionHandoffFailure,
} from './constructionApproach';

type ParticleKind = 'hit' | 'spark' | 'wood' | 'gold' | 'stone' | 'leaf' | 'meat' | 'dust' | 'smoke' | 'ember';

type ParticleRenderLayer = 'solid' | 'smoke';

interface PooledParticle {
  instanceId: number;
  renderLayer: ParticleRenderLayer;
  kind: ParticleKind;
  x: number;
  y: number;
  z: number;
  rotationX: number;
  rotationY: number;
  vx: number;
  vy: number;
  vz: number;
  life: number;
  maxLife: number;
  baseScale: number;
  scale: number;
  active: boolean;
  activeListIndex: number;
}

interface FieldSiegeProject {
  id: string;
  faction: FactionId;
  x: number;
  z: number;
  progress: number;
  duration: number;
  builderUnitIds: string[];
  mesh: THREE.Group;
  progressRing: THREE.Mesh;
}

interface AiEconomyFlowState {
  sampledAt: number;
  resources: Resources;
  netRates: Partial<Record<ResourceType, number>>;
}

interface RuntimeGarrisonShelterCandidate {
  id: string;
  x: number;
  z: number;
  bldg: BuildingEntity;
  freeSlots: number;
  order?: number;
}

const AI_ECONOMY_FLOW_SAMPLE_INTERVAL_SECONDS = 12;
const AI_WORKER_REBALANCE_INTERVAL_SECONDS = 6;
/** Recheck resource-node relocation periodically, including when no safe replacement exists. */
const AI_NODE_RELOCATION_RETRY_INTERVAL_SECONDS = 4.8;
const MAX_WALL_CHAIN_SEGMENTS = 120;
const BUILD_APPROACH_CANDIDATE_COUNT = 8;
const BUILD_APPROACH_RETRY_DELAY_SECONDS = 1.6;
const BUILD_APPROACH_BLOCKED_RETRY_SECONDS = 10;
const MAX_PERFORMANCE_SAMPLES = 3600;

const RESOURCE_SUBTYPE_LABELS: Readonly<Record<string, string>> = Object.freeze({
  wood: '木材',
  gold: '黃金',
  stone: '石料',
  deep_fish: '深海魚',
  shore_fish: '沿岸魚',
  hunt: '山羌肉',
  boar: '野豬肉',
  aurochs: '原牛肉',
  berry: '漿果',
  farm: '農田',
  food: '糧食',
});

const RETURN_RESOURCE_ACTION_LABELS: Readonly<Record<ResourceType, string>> = Object.freeze({
  wood: '🏃 運送木材回基地',
  gold: '🏃 運送黃金回基地',
  stone: '🏃 運送石料回基地',
  food: '🏃 運送糧食回基地',
});

function getDisplayFirstWord(value: string): string {
  const firstSpace = value.indexOf(' ');
  return firstSpace < 0 ? value : value.slice(0, firstSpace);
}

export class RtsEngine {
  public container: HTMLElement;
  public renderer!: THREE.WebGLRenderer;
  public scene!: THREE.Scene;
  public camera!: THREE.PerspectiveCamera;
  public isSoftwareGl = false;

  private frameId = 0;
  private readonly frameTimeoutController = createFrameTimeoutController({
    setTimeout: (callback, delayMs) => window.setTimeout(callback, delayMs),
    clearTimeout: (timeoutId) => window.clearTimeout(timeoutId),
  });
  private pendingFrameSync: WebGLSync | null = null;
  private isDestroyed = false;
  private performanceOverlay: HTMLDivElement | null = null;
  private performanceOverlayVisible = false;
  private performanceFrameCount = 0;
  private performanceWindowStart = 0;
  private performanceLastFrameTime = 0;
  private performanceFrameTimes: number[] = [];
  private performanceSimulationTotalMs = 0;
  private performanceSimulationMaxMs = 0;
  /** Sub-phase timers run only while the F3 performance monitor is visible. */
  private performanceCurrentSimulationPhases = {
    unitUpdateMs: 0,
    unitUpdatePreparationMs: 0,
    unitUpdateLoopMs: 0,
    unitUpdateCleanupMs: 0,
    unitUpdateMaintenanceMs: 0,
    unitUpdateBehaviorMs: 0,
    unitUpdateBadgeMs: 0,
    fieldSiegeMs: 0,
    unitCollisionMs: 0,
    buildingCollisionMs: 0,
    resourceCollisionMs: 0,
    combatSpatialIndexMs: 0,
    wildlifeUpdateMs: 0,
    contestedUpdateMs: 0,
    unitVisualSyncMs: 0,
  };
  private performanceWindowSimulationPhases = {
    unitUpdateMs: 0,
    unitUpdatePreparationMs: 0,
    unitUpdateLoopMs: 0,
    unitUpdateCleanupMs: 0,
    unitUpdateMaintenanceMs: 0,
    unitUpdateBehaviorMs: 0,
    unitUpdateBadgeMs: 0,
    fieldSiegeMs: 0,
    unitCollisionMs: 0,
    buildingCollisionMs: 0,
    resourceCollisionMs: 0,
    combatSpatialIndexMs: 0,
    wildlifeUpdateMs: 0,
    contestedUpdateMs: 0,
    unitVisualSyncMs: 0,
  };
  private performanceRenderCallTotalMs = 0;
  private performanceRenderCallMaxMs = 0;
  private pathSearchTiming: PathSearchTiming = { ...EMPTY_PATH_SEARCH_TIMING };
  private performanceCaptureStartedAt = 0;
  private performanceSamples: PerformanceSample[] = [];
  private qualityWindowStart = 0;
  private qualityFrameCount = 0;
  private qualityLevel: 0 | 1 | 2 = 2;
  private lowFpsSamples = 0;
  private highFpsSamples = 0;
  private qualityCooldownUntil = 0;

  // RTS Multi-Participant & Team State
  public participants: MatchParticipant[] = createDefaultParticipants();
  /** Participant records are immutable by ID for a match; reuse O(1) faction lookups. */
  private participantLookupById = new Map<string, MatchParticipant>();
  private participantLookupSource: MatchParticipant[] | null = null;
  private participantLookupLength = -1;
  public isSpectatorMode = false;
  public battleStressInfo: { unitCount: number; seed: number; mapPreset: MapPresetId } | null = null;
  public humanPlayerId: string = 'player';
  public humanTeam: number = 1;
  public observedFactionId: FactionId = 'player';
  /** Observer label context is constant across one unit update pass; resolve it once, not per attacker. */
  private combatActionLabelObserverFactionId: FactionId = 'player';
  private combatActionLabelObserverTeam = 1;
  public resourcesByFaction: Record<string, Resources> = {};
  private aiEconomyFlowByFaction = new Map<string, AiEconomyFlowState>();
  private aiWorkerRebalanceReadyAt = new Map<string, number>();
  /** Round-robin cursor prevents one unreachable gatherer from starving later candidates. */
  private aiWorkerRebalanceCursorByFaction = new Map<string, number>();
  private aiPendingGarrisonReservationsScratch = new Map<string, number>();
  /** Shared, pooled shelter candidates for synchronous AI retreats and Town Bell evacuation. */
  private garrisonShelterCandidatePool: RuntimeGarrisonShelterCandidate[] = [];
  private garrisonShelterCandidatesScratch: RuntimeGarrisonShelterCandidate[] = [];
  /** Only workers ordered by the Town Bell are recalled when the bell is toggled off. */
  private townBellEvacuationWorkerIdsByFaction = new Map<string, Set<string>>();
  private townBellWorkerScratch: UnitEntity[] = [];
  /** Shelter buildings containing living workers, reused by Town Bell recall. */
  private townBellShelteredBuildingScratch: BuildingEntity[] = [];
  private aiFactionUnitRosterScratch = createAiFactionUnitRosterScratch<UnitEntity>();
  private aiFactionBuildingRosterScratch = createAiFactionBuildingRosterScratch<BuildingEntity>();
  /** Reusable combat-role and raid-target buffers for sequential AI planning passes. */
  private aiStrikeUnitScratch: UnitEntity[] = [];
  private aiRaiderUnitScratch: UnitEntity[] = [];
  /** Reused AI cavalry retreat candidates and short objective squads. */
  private aiDisengagingCavalryScratch: UnitEntity[] = [];
  /** Reused low-health retreat candidates; avoids filter-array allocation on every AI decision. */
  private aiVulnerableArmyScratch: UnitEntity[] = [];
  private aiObjectiveUnitScratch: UnitEntity[] = [];
  private aiRangedStrikeUnitScratch: UnitEntity[] = [];
  private aiRaidTargetAssignmentScratch = createRaidTargetAssignmentScratch<UnitEntity, UnitEntity>();
  private aiRaidTargetByUnitScratch = new Map<string, string>();
  /** Reusable AI formation roles, slots and unit-ID lookup for cluster assaults. */
  private aiCombatFormationLayoutScratch = createCombatFormationLayoutScratch();
  private aiCombatFormationSlotByUnitIdScratch = new Map<string, CombatFormationSlot>();
  private aiNodeRelocationReadyAt = new Map<string, number>();
  private aiCampPlacementReadyAt = new Map<string, number>();
  /** Per-faction economic planning buffers reused between sequential AI decisions. */
  private aiEconomicWorkerScratch: UnitEntity[] = [];
  /** Reused gatherer/node pairs and cluster/profile buffers for AI camp payback planning. */
  private aiAssignedGatherersScratch: Array<{ worker: UnitEntity; node: ResourceNode }> = [];
  private aiAssignedGathererEntryPool: Array<{ worker: UnitEntity; node: ResourceNode }> = [];
  private aiCampCandidateSeedByNodeScratch = new Map<string, { worker: UnitEntity; node: ResourceNode }>();
  private aiCampCandidateSeedsScratch: Array<{ worker: UnitEntity; node: ResourceNode }> = [];
  private aiCampProcessedClustersScratch = new Set<string>();
  private aiCampClusterNodeIdsScratch: string[] = [];
  private aiCampClusterNodeIdSetScratch = new Set<string>();
  private aiCampClusterGatherersScratch: Array<{ worker: UnitEntity; node: ResourceNode }> = [];
  private aiCampGathererProfilesScratch: Array<{
    gatherPerSecond: number;
    carryCapacity: number;
    moveSpeed: number;
    currentTravelDistance: number;
    proposedTravelDistance: number;
  }> = [];
  private aiCampGathererProfilePool: Array<{
    gatherPerSecond: number;
    carryCapacity: number;
    moveSpeed: number;
    currentTravelDistance: number;
    proposedTravelDistance: number;
  }> = [];
  /** Reused nearest-two selection for resuming orphaned AI construction sites. */
  private aiConstructionResumeCandidatesScratch: UnitEntity[] = [];
  private aiConstructionResumeSelectionScratch = {
    activeBuilderCount: 0,
    availableWorkerCount: 0,
  };
  /** Reused AI hunter candidates and nearest-party selection output. */
  private aiWildlifeHuntCandidatesScratch: UnitEntity[] = [];
  /** Cross-faction hunt reservations are rebuilt once per AI decision and reused. */
  private aiWildlifeHuntReservationFactionScratch = new Map<string, string>();
  private aiWildlifeHuntContestedNodeScratch = new Set<string>();
  private aiWildlifeHuntPartyScratch: WildlifeHuntPartySelectionScratch<UnitEntity> = {
    units: [],
    distances: [],
    frontlineUnits: [],
    frontlineDistances: [],
    rangedUnits: [],
    rangedDistances: [],
  };
  private aiNodeWorkerCountScratch = new Map<string, number>();
  private aiNodeGatherRateScratch = new Map<string, number>();
  /** Reusable worker-by-resource lookup for the O(workers + nodes) depletion scan. */
  private aiNodeRelocationWorkerByNodeScratch = new Map<string, UnitEntity>();
  private aiLandResourceNodeScratch: ResourceNode[] = [];
  private aiAvailableResourceTypeScratch: ResourceType[] = [];
  private aiAvailableResourceTypeSetScratch = new Set<ResourceType>();
  private aiWorkerResourceFallbackScratch: ResourceType[] = [];
  private aiWorkerFallbackExcludedTypesScratch = new Set<ResourceType>();
  private aiMergedRulesScratch: AiRule[] = [];
  /** Reuse rule-matching/training arrays across sequential AI faction evaluations. */
  private aiPlanScratch = createAiPlanScratch();
  public playerResources: Resources = { food: 250, wood: 200, gold: 120, stone: 60 };
  public enemyResources: Resources = { food: 250, wood: 200, gold: 120, stone: 60 };
  public activeMods: GameMod[] = JSON.parse(JSON.stringify(INITIAL_MODS));

  public units: UnitEntity[] = [];
  public buildings: BuildingEntity[] = [];
  // Conservative broad-phase radius for wildlife/building avoidance. Keep the
  // largest radius seen during this match; removed/opened/breached structures
  // may leave a harmlessly wider query, but never a missed obstacle.
  private maxBuildingCollisionRadius = 4.52;
  private combatSpatialIndex: CombatSpatialIndex<UnitEntity, BuildingEntity> | null = null;
  /** Persistent collision maps, entries and candidates reused across simulation steps. */
  private collisionResolutionScratch: CollisionResolutionScratch = createCollisionResolutionScratch();
  /** Best active commander and score per faction, rebuilt with construction reservations. */
  private battlefieldLeadershipUnitByFaction = new Map<string, UnitEntity>();
  private battlefieldLeadershipScoreByFaction = new Map<string, number>();
  private battlefieldLeadershipUnits: UnitEntity[] = [];
  private formationRegroupRefreshAccumulator = 0.15;
  /** Shared sequential result buffer for attack windups; avoids one object per attacking unit-step. */
  private attackWindupProgressScratch: AttackWindupProgress = { remainingSeconds: 0, ready: false, cancelled: false };
  private combatUnitLookupById = new Map<string, UnitEntity>();
  private combatUnitLookupSource: UnitEntity[] | null = null;
  private combatUnitLookupLength = -1;
  /** Stable insertion ranks preserve defensive volley target ordering after spatial preselection. */
  private combatUnitOrderById = new Map<string, number>();
  /** Reused nearby hostile candidates for tower / castle defensive volleys. */
  private buildingDefenseTargetsScratch: UnitEntity[] = [];
  /** Bounded top-K output for defensive volleys; at most nine targets per building. */
  private buildingDefenseVolleyTargetsScratch: UnitEntity[] = [];
  private buildingDefenseVolleyDistancesScratch: number[] = [];
  /** Reused neighboring building candidates for production-speed aura checks. */
  private buildingProximityCandidatesScratch: BuildingEntity[] = [];
  /** Reused aura candidate/result buffers; includes sheltered units without scanning the full roster. */
  private buildingAuraUnitsScratch: UnitEntity[] = [];
  private buildingAuraUnitCandidatesScratch: UnitEntity[] = [];
  private buildingAuraBuildingCandidatesScratch: BuildingEntity[] = [];
  private buildingAuraIncludedUnitIdsScratch = new Set<string>();
  private combatBuildingLookupById = new Map<string, BuildingEntity>();
  private combatBuildingLookupSource: BuildingEntity[] | null = null;
  private combatBuildingLookupLength = -1;
  /** Stable resource-node IDs are resolved in O(1) during every worker update. */
  private resourceNodeLookupById = new Map<string, ResourceNode>();
  private resourceNodeLookupSource: ResourceNode[] | null = null;
  private resourceNodeLookupLength = -1;
  /** Cached indices of huntable wildlife; mineral, crop and fish nodes are not rescanned every step. */
  private wildlifeResourceNodeIndices: number[] = [];
  private wildlifeResourceRosterSource: ResourceNode[] | null = null;
  /** Per-prey gathering rosters avoid rescanning every unit for each angry boar/aurochs. */
  private wildlifeAggroHunterCandidatesByNode = new Map<string, UnitEntity[]>();
  private wildlifeAggroHunterCandidateArrayPool: UnitEntity[][] = [];
  private emptyWildlifeAggroHunterCandidates: UnitEntity[] = [];
  /** Rebuilt only when the map layout changes; wildlife point checks reuse its cell buckets. */
  private wildlifeTerrainObstacleIndexLayout: MapLayoutResult | null = null;
  private wildlifeTerrainObstacleIndex: TerrainObstaclePointSpatialIndex | null = null;
  private wildlifeResourceRosterLength = -1;
  /** Wildlife health/motion defaults are sanitized once per resource-node object, never per step. */
  private initializedWildlifeNodes = new WeakSet<ResourceNode>();
  /** Reused delivery candidates, built once per faction/resource on each simulation step. */
  private returnDropOffBuildingsByKey = new Map<string, BuildingEntity[]>();
  private returnDropOffReadyKeys = new Set<string>();
  /** Candidate lists only change when the building roster changes or a foundation completes. */
  private returnDropOffBuildingsSource: BuildingEntity[] | null = null;
  private returnDropOffBuildingsLength = -1;
  /** Dedicated output avoids clobbering other nested unit-only spatial queries. */
  private mangudaiTargetQueryScratch: UnitEntity[] = [];
  /** Reused close-combat destination; avoids allocating an approach point per chase tick. */
  private meleeCombatApproachPointScratch = { x: 0, z: 0 };
  /** Shared result for synchronous melee directional-hit classification. */
  private directionalAttackResultScratch: DirectionalAttackResult = { zone: 'front', multiplier: 1 };
  /** Rebuilt once per simulation step; avoids one full unit scan per active builder. */
  private activeConstructionWorkerCountByBuilding = new Map<string, number>();
  /** Per-worker route failure cooldowns, scoped to one construction target. */
  private constructionApproachFailedWorkersByBuilding = new Map<string, Map<string, number>>();
  /** Reused work-ring reservations; valid only during the synchronous slot-selection call. */
  private constructionApproachOccupiedPointsScratch: Array<{ x: number; z: number }> = [];
  private constructionApproachOccupiedPointPool: Array<{ x: number; z: number }> = [];
  /** One planned-slot index rebuilt with worker counts and reused by all builder updates. */
  private constructionApproachSpatialIndex = new ConstructionApproachSpatialIndex<UnitEntity>();
  private constructionApproachSpatialCandidatesScratch: UnitEntity[] = [];
  private constructionApproachIndexPointScratch = { x: 0, z: 0 };
  private constructionApproachIndexCenterScratch = { x: 0, z: 0 };
  /** Reused output for the active builder's current approach waypoint. */
  private constructionApproachDestinationScratch = { x: 0, z: 0 };
  /** Local spatial-query output and exclusion IDs reused by blocked construction handoffs. */
  private constructionHandoffQueryScratch: CombatSpatialCandidates<UnitEntity, BuildingEntity> = {
    units: [],
    buildings: [],
  };
  private constructionHandoffExcludedWorkerIds = new Set<string>();
  private constructionHandoffTargetScratch: { x: number; z: number; faction: string } = {
    x: 0,
    z: 0,
    faction: '',
  };
  /** Buildings kept intact for a short, real-time cancellation undo window. */
  private pendingConstructionCancellations = new Map<string, { expiresAt: number; timerId: number }>();
  /** Synchronous caller-owned query outputs; target selection consumes them immediately. */
  private combatTargetQueryScratch: CombatSpatialCandidates<UnitEntity, BuildingEntity> = {
    units: [],
    buildings: [],
  };
  /** Shared read-only empty list for unit-only target scans. */
  private emptyCombatBuildingCandidates: BuildingEntity[] = [];
  /** Reused candidate/pressure buffers for frequent nearby combat target scans. */
  private combatTargetSelectionScratch: CombatTargetSelectionScratch = {
    hostileUnitCandidates: [],
    alliesOnTargetCounts: new Map(),
  };
  /** Reused context object for synchronous per-unit target scans; never escapes this engine. */
  private combatTargetContextScratch: CombatTargetContext = {};
  private cavalryRetreatQueryScratch: CombatSpatialCandidates<UnitEntity, BuildingEntity> = {
    units: [],
    buildings: [],
  };
  /** Separate unit-only outputs keep nested casualty-shock and rout queries re-entrant. */
  private moraleShockQueryScratch: UnitEntity[] = [];
  private moraleRoutQueryScratch: UnitEntity[] = [];
  /** Reused broad-phase candidates for cannon impact splash. */
  private artillerySplashQueryScratch: UnitEntity[] = [];
  /** Fixed top-K pool reused by worker resource-node preselection. */
  private resourceNodeCandidateScratch = createResourceNodeCandidateScratch<ResourceNode>(12);
  /** Reused local candidates for wildlife threat, attacker, and nearby-building queries. */
  private wildlifeUnitQueryScratch: CombatSpatialCandidates<UnitEntity, BuildingEntity> = {
    units: [],
    buildings: [],
  };
  private wildlifeBuildingQueryScratch: BuildingEntity[] = [];
  private wildlifeUnitInteractionScratch: WildlifeUnitInteractionScratch<UnitEntity> = {
    nearestThreat: null,
    attackers: [],
  };
  /** Candidate buckets and output buffers reused to cap carcass workers without per-hunter full-roster scans. */
  private wildlifeCarcassCandidatesByNode = new Map<string, UnitEntity[]>();
  private wildlifeCarcassCandidateArrayPool: UnitEntity[][] = [];
  private wildlifeCarcassCandidateArrayPoolCursor = 0;
  /** Slot refresh is intentionally slower than unit movement to prevent per-frame roster churn. */
  private wildlifeCarcassAssignmentRefreshAccumulator = WILDLIFE_CARCASS_ASSIGNMENT_REFRESH_SECONDS;
  /** Skip whole-unit roster scans when no carcass slots exist; start true to clean loaded stale markers once. */
  private wildlifeCarcassAssignmentsActive = true;
  private wildlifeCarcassHarvestSelectionScratch: WildlifeCarcassHarvestSelectionScratch<UnitEntity> = {
    units: [],
    distances: [],
  };
  /** Six is the largest supported wildlife carcass capacity; reuse this tiny slot bitmap. */
  private wildlifeCarcassSlotUsedScratch = Array(6).fill(false) as boolean[];
  /** Reused per carcass to preserve stable overflow staging lanes without per-refresh Sets. */
  private wildlifeCarcassWaitingSlotUsedScratch = new Set<number>();
  private wildlifeCarcassWaitingPointScratch = { x: 0, z: 0 };
  /** Shared output avoids allocating one idle-motion object for every animal per tick. */
  private wildlifeIdleMotionScratch: WildlifeIdleMotion = {
    breathing: 0,
    weightShift: 0,
    headNod: 0,
    headLook: 0,
    tailSway: 0,
    grazing: false,
    grazingAmount: 0,
  };
  public resourceNodes: ResourceNode[] = [];
  public contestedPoints: ContestedPoint[] = [];
  private starRelicPhase: 'waiting' | 'ground' | 'carried' | 'spent' = 'waiting';
  private starRelicX = 0;
  private starRelicZ = 0;
  private starRelicChannel = 0;
  private starRelicCarrierId: string | null = null;
  /** Local worker candidates and faction-first roster are reused while the relic is active. */
  private starRelicWorkerQueryScratch: UnitEntity[] = [];
  private starRelicAiWorkerByFactionScratch = new Map<string, UnitEntity>();
  private starRelicMesh: THREE.Group | null = null;
  /** Faction id -> simTime when the star-oath buff expires */
  private starOathUntil: Record<string, number> = {};
  public projectiles: Projectile[] = [];
  public groundZones: Array<GroundZoneEffect & { mesh: THREE.Group }> = [];
  public floatingTexts: FloatingText[] = [];
  private contestedMeshes = new Map<string, THREE.Group>();
  private contestedIncomeAcc = new Map<string, number>();
  /** Reused local presence candidates and entry objects for each contested shrine query. */
  private contestedUnitQueryScratch: UnitEntity[] = [];
  private contestedPresenceEntriesScratch: Array<{
    faction: FactionId;
    team: number;
    weight: number;
    order?: number;
  }> = [];
  private contestedPresenceScratch = createContestedPresenceScratch();
  /** Nearby owned-shrine aura candidates include garrisoned units and transport cargo. */
  private contestedAuraUnitsScratch: UnitEntity[] = [];
  private contestedAuraUnitCandidatesScratch: UnitEntity[] = [];
  private contestedAuraBuildingCandidatesScratch: BuildingEntity[] = [];
  private contestedAuraIncludedIdsScratch = new Set<string>();
  /** One-time stash claimed per shrine id on first capture this match */
  private contestedFirstLootClaimed = new Set<string>();

  // Map Preset & Terrain Obstacles
  public mapPreset: MapPresetId = 'river_valley';
  public resourceRichness: ResourceRichness = 'standard';
  public mapLayout: MapLayoutResult | null = null;
  private terrainNavObstaclesCacheLayout: MapLayoutResult | null = null;
  private terrainNavObstaclesCache: TerrainNavObstacles | undefined;
  private environmentGroup: THREE.Group | null = null;
  private settlementEnvironmentGroup: THREE.Group | null = null;
  private terrainMesh: THREE.Mesh | null = null;

  // Pathfinding Navigation Grid Cache (land + naval waterway)
  private navGrid: NavGrid | null = null;
  private navGridDirty = true;
  /** One synchronous A* workspace reused by movement, formation recovery and economy estimates. */
  private pathfindingScratch = createPathfindingScratch();
  private waterNavGrid: NavGrid | null = null;
  private waterNavGridDirty = true;
  /** Cached route lengths are tied to a specific immutable navigation-grid instance. */
  private economyDeliveryRouteCache = new WeakMap<NavGrid, Map<string, number>>();
  /** Nearest storage per faction/resource node; invalidated when a new depot completes. */
  private economyDeliveryNearestDropOffByKey = new Map<string, BuildingEntity | null>();

  // Reusable Raycaster & HUD Sync Throttle
  private raycaster = new THREE.Raycaster();
  private pointerNdc = new THREE.Vector2();
  private lastHudResSyncTime = 0;

  // Control Groups (1-9) & Quick Cycling Indices
  public controlGroups: ControlGroupsMap = createEmptyControlGroups();
  /** Reused casualty IDs for in-place roster compaction and selection/control-group cleanup. */
  private deadUnitIdsScratch = new Set<string>();
  /** Round-robin cursor and wall-clock baseline for adaptive CanvasTexture refresh budgeting. */
  private unitBadgeRefreshCursor = 0;
  private unitBadgeRefreshLastBudgetAtMs = Number.NaN;
  private lastGroupKeyTime: Record<number, number> = {};
  private movementGroupSequence = 0;
  private formationRegroupByGroup = new Map<string, FormationRegroupRuntimeState>();
  private formationMovementMembersByGroup = new Map<string, FormationMovementMember[]>();
  private formationTacticalMembersByGroup = new Map<string, FormationTacticalMember[]>();
  private formationStalledUnitsByGroup = new Map<string, UnitEntity[]>();
  private formationTacticalShieldWallByGroup = new Map<string, boolean>();
  /** Object/array pools keep the 6.7 Hz formation refresh from rebuilding group rosters. */
  private formationMovementMemberPool: FormationMovementMember[] = [];
  private formationTacticalMemberPool: FormationTacticalMember[] = [];
  private formationMovementMemberArrayPool: FormationMovementMember[][] = [];
  private formationTacticalMemberArrayPool: FormationTacticalMember[][] = [];
  private formationStalledUnitArrayPool: UnitEntity[][] = [];
  /** Synchronous combat-step output; avoids one wrapper allocation per attacking unit per tick. */
  private formationTacticalSlotInputScratch: FormationTacticalSlotInput = {
    unitId: '',
    members: [],
    category: 'melee',
    groupOrigin: { x: 0, z: 0 },
    memberPosition: { x: 0, z: 0 },
    target: { x: 0, z: 0, radius: 0 },
    attackRange: 0,
    unitRadius: 0.4,
  };
  private formationTacticalSlotCalculationScratch: FormationTacticalSlot = {
    x: 0,
    z: 0,
    role: 'frontline',
    lateralOffset: 0,
    distanceFromTarget: 0,
    shieldWall: false,
  };
  private formationTacticalSlotResultScratch: {
    x: number;
    z: number;
    role: FormationTacticalRole;
    shieldWall: boolean;
  } = { x: 0, z: 0, role: 'frontline', shieldWall: false };
  private formationTrafficBatchScratch = createFormationTrafficBatchScratch();
  private formationTrafficScaleByGroup = new Map<string, Map<string, number>>();
  private formationPassageCacheByGroup = new Map<
    string,
    { grid: NavGrid; scannedAt: number; passage: FormationNarrowPassage | null }
  >();
  private idleCycleIdx = 0;
  private militaryBldgCycleIdx = 0;

  // Minimap Direct Order Ping
  public lastMinimapPing: { x: number; z: number; type: 'move' | 'attack'; time: number } | null = null;

  // Meshes cache
  private unitMeshes = new Map<string, THREE.Group>();
  /** Reused O(1) membership set for units that must keep full-rate visual animation. */
  private unitAnimationHighDetailIds = new Set<string>();
  private unitContactShadowBatch: THREE.InstancedMesh | null = null;
  private unitFactionRingBatch: THREE.InstancedMesh | null = null;
  private unitRoleCrestBatch: THREE.InstancedMesh | null = null;
  private unitRoleSiegeBatch: THREE.InstancedMesh | null = null;
  private unitBuffRingBatch: THREE.InstancedMesh | null = null;
  private unitDecorationDummy = new THREE.Object3D();
  private unitDecorationInstanceCursor = 0;
  /** Per-slot primitive snapshots avoid rewriting unchanged shadow/ring instance data. */
  private unitDecorationInstanceSnapshots: UnitDecorationInstanceSnapshot[] = [];
  private unitDecorationMatrixDirty = false;
  private unitFactionRingColorDirty = false;
  private unitRoleCrestInstanceCursor = 0;
  private unitRoleSiegeInstanceCursor = 0;
  /** Slot-aligned transform snapshots keep stationary role markers off the matrix upload path. */
  private unitRoleCrestTransformSnapshots: Float64Array[] = [];
  private unitRoleSiegeTransformSnapshots: Float64Array[] = [];
  private unitRoleCrestMatrixDirty = false;
  private unitRoleSiegeMatrixDirty = false;
  private unitBuffRingInstanceCursor = 0;
  /** Active buff-ring slots reuse unchanged child transform matrices between ticks. */
  private unitBuffRingTransformSnapshots: Float64Array[] = [];
  private unitBuffRingMatrixDirty = false;
  private buildingMeshes = new Map<string, THREE.Group>();
  /** Camera-dependent building detail/shadow work is processed only while a refresh is pending. */
  private buildingVisualLodQueue = new RoundRobinBatch<BuildingEntity>((building) => building.id);
  private buildingVisualLodPendingCount = 0;
  private readonly buildingVisualLodCameraSnapshot = createResourceVisualLodCameraSnapshot();
  private buildingVisualLodSelectedBuildingId: string | null = null;
  private buildingVisualLodInspectedBuildingId: string | null = null;
  /** Building meshes with animated flags/crystals only; static buildings are omitted from the per-tick animation pass. */
  private animatedBuildingMeshes = new Set<THREE.Group>();
  /** Only buildings currently revealing a new era ornament are visited for transition easing. */
  private ageEvolutionTransitionMeshes = new Set<THREE.Group>();
  private nodeMeshes = new Map<string, THREE.Group>();
  /** Static membership index for tree-only ambient animation; excludes animals and resource nodes. */
  private windAnimatedNodeMeshes = new Set<THREE.Group>();
  /** Only fish resource roots are visited by the per-frame external swim-animation pass. */
  private fishAnimatedNodeMeshes = new Set<THREE.Group>();
  /** Bounded round-robin queue for resource-node distance LOD and shadow updates. */
  private resourceVisualLodQueue = new RoundRobinBatch<THREE.Group>((mesh) => String(mesh.userData.id ?? ''));
  /** Remaining items in the latest camera-dependent LOD pass; zero means no static-node work is needed. */
  private resourceVisualLodPendingCount = 0;
  private readonly resourceVisualLodCameraSnapshot = createResourceVisualLodCameraSnapshot();
  private depletedResourceBatch: ResourceDepletionBatch | null = null;
  private projectileMeshes = new Map<string, { mesh: THREE.Mesh; type: Projectile['type'] }>();
  private projectilePool: Record<Projectile['type'], THREE.Mesh[]> = {
    arrow: [],
    fireball: [],
    ki_blast: [],
    slash: [],
  };
  private projectileAssets: Record<Projectile['type'], { geo: THREE.BufferGeometry; mat: THREE.Material }> | null = null;
  private selectionRings = new Map<string, THREE.Mesh>();
  /** Only currently visible rings are revisited; the map remains a reusable cache. */
  private activeSelectionRings: THREE.Mesh[] = [];
  private ambientVisualCadence = { accumulatedSeconds: 0 };
  private fishAnimationCadence = { accumulatedSeconds: 0 };
  private commandIndicators: Array<{ mesh: THREE.Mesh; age: number; maxAge: number }> = [];
  private fieldSiegeProjects: FieldSiegeProject[] = [];
  private rallyFlagMesh: THREE.Group | null = null;
  private rallyLineMesh: THREE.Line | null = null;

  // Civilization Progression & Research State
  public researchedTechsByFaction: Record<string, string[]> = {};
  /** Gather-rate bonuses only change when a faction completes a research. */
  private resourceGatherTechMultiplierCache = createResourceGatherTechMultiplierCache();
  public autoReseedFarmsByFaction: Record<string, boolean> = {};
  public pendingCommandMode: 'normal' | 'attack_move' = 'normal';

  // Pooled 3D Particle VFX, KO Topples, Shockwaves & World Animation Clock
  private simTime = 0;
  private lastHudSelectionSyncTime = 0;
  private lastTimerSec = -1;
  private particlePool: PooledParticle[] = [];
  /** Dense list of only the live particle slots; the fixed pool is not rescanned every tick. */
  private activeParticlePoolIndices: number[] = [];
  private particleCursor = 0;
  private particleSolidBatch: THREE.InstancedMesh | null = null;
  private particleSmokeBatch: THREE.InstancedMesh | null = null;
  private particleColors: Record<ParticleKind, THREE.Color> | null = null;
  private particleDummy = new THREE.Object3D();
  private dyingEffects: Array<{ mesh: THREE.Group; age: number; duration: number; startY: number }> = [];
  private collapsingBuildings: Array<{
    mesh: THREE.Group;
    age: number;
    duration: number;
    footprint: number;
    startX: number;
    startZ: number;
    dustTimer: number;
  }> = [];
  private rubbleDecalBatch: BuildingRubbleBatch | null = null;
  private rubbleDecals: Array<{ slot: number; age: number; maxAge: number }> = [];
  private shockwaveRings: Array<{ mesh: THREE.Mesh; age: number; maxAge: number; maxScale: number }> = [];

  // Tactical Event Alert State (Enemy spotted / Under attack / Resource depleted)
  public lastAttackAlert: { x: number; z: number; time: number; active: boolean } | null = null;
  public lastTacticalBroadcast: {
    kind: 'enemy_spotted' | 'under_attack' | 'resource_depleted' | 'relic';
    message: string;
    x: number;
    z: number;
    time: number;
  } | null = null;
  private lastAttackSoundTime = 0;
  private lastAttackBroadcastTime = 0;
  private lastEnemySpottedBroadcastTime = 0;
  private enemySpottedCheckAccumulator = 0;

  // Age Advancement (世紀帝國4 時代升級系統)
  public ageByFaction: Record<string, AgeLevel> = {};
  public landmarksByFaction: Record<string, LandmarkType[]> = {};
  public playerAge: AgeLevel = 1;
  public enemyAge: AgeLevel = 1;
  public playerLandmarks: LandmarkType[] = [];
  public enemyLandmarks: LandmarkType[] = [];

  // Selection & Inspection (Player can command only human units; others are inspect-only)
  public selectedUnitIds: string[] = [];
  public selectedBuildingId: string | null = null;
  public deleteHoldProgress = 0;
  private deleteHoldIntervalId: number | null = null;
  private deleteHoldStartedAt = 0;
  private deleteHoldSelectionKey: string | null = null;
  public selectedNodeId: string | null = null;
  public selectedContestedPointId: string | null = null;
  public inspectedEntity: { type: 'unit' | 'building'; id: string; faction: FactionId } | null = null;
  public showOverheadBadges = true;
  private contestedUiRefreshAcc = 0;

  // Placement mode
  public placementBuildingType: BuildingType | null = null;
  private wallPlacementSessionToken = 0;
  private placementGhostMesh: THREE.Group | null = null;
  public wallPlacementPoints: WallChainPoint[] = [];
  private wallPlacementCursor: WallChainPoint | null = null;
  private wallPlacementPreviewGroup: THREE.Group | null = null;
  private wallPlacementPreviewGhosts: THREE.Group[] = [];
  private wallPlacementPreviewMarkers: THREE.Mesh[] = [];
  private wallPlacementPreviewPointsCache: WallChainPoint[] = [];
  private wallPlacementPreviewPlacementsCache: ReturnType<typeof layoutWallChain> = [];
  private wallPlacementPreviewActiveSectionCache: ReturnType<typeof layoutWallChainSection> = [];
  private wallPlacementPreviewInstancedGhost: THREE.InstancedMesh | null = null;
  private wallPlacementPreviewInstanceTransform = new THREE.Object3D();
  private wallPlacementPreviewInstanceColor = new THREE.Color();
  private wallPlacementPreviewInstancedFixedCount = 0;
  private wallPlacementPreviewUsingInstancedGhost = false;
  private wallPlacementPreviewFixedPlacementCount = 0;
  private wallPlacementPreviewFixedDistance = 0;
  private wallPlacementPreviewFixedGhostsPlaced = 0;
  private wallPlacementPreviewDistanceCache = 0;
  private wallPlacementPreviewTintSignature = '';
  private wallPlacementPreviewOriginalMaterials = new WeakMap<THREE.Mesh, THREE.Material | THREE.Material[]>();
  private wallPlacementPreviewMaterialVariants = new Map<number, Map<THREE.Material, THREE.Material>>();
  private wallPlacementPreviewLine: THREE.Line | null = null;
  private wallPlacementPreviewIsValid = false;
  private wallPlacementPreviewBlocked = false;
  private wallPlacementPreviewTint = 0x38bdf8;
  private wallPlacementPreviewAffordableSegmentCount = 0;
  private wallPlacementGhostTemplate: THREE.Group | null = null;
  private wallPlacementSnapTargetId: string | null = null;
  private wallEndpointIndex = new WallEndpointIndex<BuildingEntity>();
  private wallRepairIndex = new WallRepairIndex<BuildingEntity>();
  private wallEndpointIndexDirty = true;
  private wallEndpointIndexBuildingSource: BuildingEntity[] | null = null;
  private wallEndpointIndexBuildingCount = -1;
  private wallEndpointIndexFaction: FactionId | null = null;
  private wallPlacementPointSnaps: Array<WallEndpointSnap<BuildingEntity> | null> = [];
  private wallPlacementBuildingIndex = new WallPlacementSpatialIndex<BuildingEntity>();
  private wallPlacementResourceIndex = new WallPlacementSpatialIndex<ResourceNode>();
  private wallPlacementStaticResourceNodes: ResourceNode[] = [];
  private wallPlacementDynamicResourceNodes: ResourceNode[] = [];
  private wallPlacementBuildingCandidates: BuildingEntity[] = [];
  private wallPlacementResourceCandidates: ResourceNode[] = [];
  private wallPlacementCollisionPlacements: ReturnType<typeof layoutWallChain> = [];
  private wallPlacementCollisionPoints: WallChainPoint[] = [];
  private wallPlacementConnectedEndpointIds: string[] = [];
  private wallPlacementTerrainCandidates: TerrainObstacleQueryCandidates = {
    rects: [],
    discs: [],
    bridges: [],
  };
  private wallPlacementObstacleBuildingSource: BuildingEntity[] | null = null;
  private wallPlacementObstacleBuildingCount = -1;
  private wallPlacementObstacleResourceSource: ResourceNode[] | null = null;
  private wallPlacementObstacleResourceCount = -1;
  private wallRepairPreviewMesh: THREE.Group | null = null;
  private wallRepairPreviewTargetId: string | null = null;
  private wallRepairPreviewRing: THREE.Mesh | null = null;

  // Camera navigation (zoom + keyboard + screen edge panning)
  public cameraTarget = new THREE.Vector3(0, 0, 0);
  public cameraZoom = 1.0;
  private cameraTargetZoom = 1.0;
  private cameraDesiredTarget: THREE.Vector3 | null = null;
  private cameraPanVelX = 0;
  private cameraPanVelZ = 0;
  private unitLodAccumulator = 0;
  private readonly unitVisualLodCameraSnapshot = createResourceVisualLodCameraSnapshot();
  private unitRoleMarkerDyingEffectCount = -1;
  private buildingLodAccumulator = 0;
  private resourceLodAccumulator = 0;
  private edgeScrollDirX = 0;
  private edgeScrollDirZ = 0;
  private keysHeld = new Set<string>();
  private cleanupWindowListeners: Array<() => void> = [];

  // Game stats
  public stats: GameStats = {
    resourcesGathered: { food: 0, wood: 0, gold: 0, stone: 0 },
    unitsTrained: 0,
    unitsLost: 0,
    enemiesKilled: 0,
    buildingsConstructed: 0,
    gameDuration: 0,
  };

  // State
  public gameState: 'title' | 'playing' | 'paused' | 'gameover' = 'title';
  public gameOverResult: 'victory' | 'defeat' | null = null;
  public gameOverWinner: MatchWinnerSummary | null = null;
  public gameSpeed = 1.0;

  // AI Timer
  private aiUnitGroupsSource: UnitEntity[] | null = null;
  private aiUnitGroupsLength = -1;
  private aiUnitGroupsByFaction = new Map<string, UnitEntity[]>();
  private aiBuildingGroupsSource: BuildingEntity[] | null = null;
  private aiBuildingGroupsLength = -1;
  private aiBuildingGroupsByFaction = new Map<string, BuildingEntity[]>();
  /** Reusable enemy-team lookup and ordered hostile entity rosters for AI planning. */
  private aiFactionTeamByIdScratch = new Map<string, number | undefined>();
  private aiHostileUnitRosterScratch: UnitEntity[] = [];
  private aiHostileWorkerRosterScratch: UnitEntity[] = [];
  private aiHostileBuildingRosterScratch: BuildingEntity[] = [];
  private aiDecisionFactionIds: FactionId[] = [];
  /** Match-scoped lookup avoids rescanning participants for per-unit path telemetry. */
  private aiFactionIds = new Set<FactionId>();
  private aiDecisionSchedulerState: AiDecisionSchedulerState = { accumulatorSeconds: 0, cursor: 0 };
  private aiDecisionCount = 0;
  private aiDecisionTiming: AiDecisionTiming = { ...EMPTY_AI_DECISION_TIMING };
  private aiPathRecoveryTotal = 0;

  // Callbacks for UI updates
  public onStateChange?: () => void;
  public onResourcesChange?: (res: Resources) => void;
  public onSelectionChange?: () => void;
  public onRequestOpenAgeModal?: () => void;

  constructor(container: HTMLElement) {
    this.container = container;
    this.initThree();
    this.setupWorld();
    this.bindEvents();
    this.startLoop();
  }

  private initThree() {
    this.isSoftwareGl = (() => {
      const gl = document.createElement('canvas').getContext('webgl2');
      if (!gl) return true;
      const ext = gl.getExtension('WEBGL_debug_renderer_info');
      const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
      const gpu = String(gl.getParameter(param));
      gl.getExtension('WEBGL_lose_context')?.loseContext();
      return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
    })();

    this.renderer = new THREE.WebGLRenderer({
      antialias: !this.isSoftwareGl,
      powerPreference: 'high-performance',
    });
    this.renderer.setSize(this.container.clientWidth, this.container.clientHeight);
    this.renderer.setPixelRatio(this.isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.15;
    this.renderer.shadowMap.enabled = !this.isSoftwareGl;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    this.container.appendChild(this.renderer.domElement);
    this.createPerformanceOverlay();

    this.scene = new THREE.Scene();
    this.unitContactShadowBatch = createUnitContactShadowBatch();
    this.unitFactionRingBatch = createUnitFactionRingBatch();
    this.unitRoleCrestBatch = createUnitRoleMarkerBatch('crest');
    this.unitRoleSiegeBatch = createUnitRoleMarkerBatch('siege');
    this.unitBuffRingBatch = createUnitBuffRingBatch();
    this.scene.add(
      this.unitContactShadowBatch,
      this.unitFactionRingBatch,
      this.unitRoleCrestBatch,
      this.unitRoleSiegeBatch,
      this.unitBuffRingBatch,
    );
    this.scene.background = new THREE.Color(0xc4e0f2);
    this.scene.fog = new THREE.FogExp2(0xc4e0f2, 0.0044);

    // Procedural Sky Dome with Horizon-to-Zenith Atmospheric Gradient
    const skyGeo = new THREE.SphereGeometry(260, 28, 16);
    const skyPos = skyGeo.attributes.position;
    const skyColors = new Float32Array(skyPos.count * 3);
    const horizonCol = new THREE.Color(0xd2e9f7);
    const midSkyCol = new THREE.Color(0x7ac0ea);
    const zenithCol = new THREE.Color(0x3677bd);
    const tmpSkyCol = new THREE.Color();
    for (let i = 0; i < skyPos.count; i++) {
      const py = skyPos.getY(i);
      const t = Math.max(0, Math.min(1, py / 210));
      if (t < 0.35) {
        tmpSkyCol.lerpColors(horizonCol, midSkyCol, t / 0.35);
      } else {
        tmpSkyCol.lerpColors(midSkyCol, zenithCol, (t - 0.35) / 0.65);
      }
      skyColors[i * 3] = tmpSkyCol.r;
      skyColors[i * 3 + 1] = tmpSkyCol.g;
      skyColors[i * 3 + 2] = tmpSkyCol.b;
    }
    skyGeo.setAttribute('color', new THREE.BufferAttribute(skyColors, 3));
    const skyDome = new THREE.Mesh(
      skyGeo,
      new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide, fog: false, depthWrite: false })
    );
    skyDome.name = 'skyDome';
    this.scene.add(skyDome);

    // Studio Environment map
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    pmrem.dispose();

    // Isometric tilt RTS camera
    const aspect = this.container.clientWidth / this.container.clientHeight;
    this.camera = new THREE.PerspectiveCamera(42, aspect, 1, 380);
    this.updateCameraPosition();

    // Lighting: Warm golden key sun + cool sky/earth hemisphere + atmospheric rim backlight
    const sunLight = new THREE.DirectionalLight(0xfff1d2, 2.05);
    sunLight.position.set(44, 62, 32);
    sunLight.castShadow = !this.isSoftwareGl;
    const shadowRes = this.isSoftwareGl ? 1024 : 2048;
    sunLight.shadow.mapSize.width = shadowRes;
    sunLight.shadow.mapSize.height = shadowRes;
    sunLight.shadow.camera.near = 10;
    sunLight.shadow.camera.far = 160;
    const d = 48;
    sunLight.shadow.camera.left = -d;
    sunLight.shadow.camera.right = d;
    sunLight.shadow.camera.top = d;
    sunLight.shadow.camera.bottom = -d;
    sunLight.shadow.bias = -0.0004;
    sunLight.shadow.normalBias = 0.025;
    this.scene.add(sunLight);

    const hemiLight = new THREE.HemisphereLight(0xaad8ff, 0x3b4e24, 0.96);
    this.scene.add(hemiLight);

    const rimLight = new THREE.DirectionalLight(0x93c5fd, 0.64);
    rimLight.position.set(-38, 40, -34);
    rimLight.castShadow = false;
    this.scene.add(rimLight);

    // Terrain Plane with level playable arena [-90..90] and sculpted rolling outer hills
    const terrainGeo = new THREE.PlaneGeometry(240, 240, 56, 56);
    terrainGeo.rotateX(-Math.PI / 2);
    const posAttr = terrainGeo.attributes.position;
    for (let i = 0; i < posAttr.count; i++) {
      const vx = posAttr.getX(i);
      const vz = posAttr.getZ(i);
      const edgeDist = Math.max(Math.abs(vx), Math.abs(vz)) - 90;
      if (edgeDist > 0) {
        const ridge =
          Math.sin(vx * 0.14) * Math.cos(vz * 0.14) * 1.4 +
          Math.sin((vx + vz) * 0.08) * 1.1;
        const elev = Math.min(8.5, edgeDist * 0.24 + Math.max(0, ridge) * (edgeDist / 16));
        posAttr.setY(i, elev);
      }
    }
    terrainGeo.computeVertexNormals();
    this.applyTerrainVertexColors(terrainGeo, this.mapPreset);

    const terrainMat = new THREE.MeshStandardMaterial({
      roughness: 0.9,
      metalness: 0.03,
      vertexColors: true,
    });
    applyTerrainBiomeMaterial(terrainMat, this.mapPreset);
    const terrain = new THREE.Mesh(terrainGeo, terrainMat);
    terrain.receiveShadow = !this.isSoftwareGl;
    terrain.name = 'terrain';
    this.terrainMesh = terrain;
    this.scene.add(terrain);

    // Pre-allocate lightweight pooled 3D particle & projectile meshes
    this.initParticlePool();
    this.initProjectilePool();

    // Natural perimeter mountains & jagged cliffs
    this.createMountainPerimeter();
  }

  private applyTerrainVertexColors(geo: THREE.BufferGeometry, preset: MapPresetId) {
    const pos = geo.attributes.position;
    const colors = new Float32Array(pos.count * 3);
    const baseR = preset === 'highland_basin' ? 0.94 : preset === 'twin_lakes' ? 0.88 : 0.92;
    const baseG = preset === 'highland_basin' ? 0.92 : preset === 'twin_lakes' ? 0.96 : 0.96;
    const baseB = preset === 'highland_basin' ? 0.84 : preset === 'twin_lakes' ? 0.9 : 0.88;

    for (let i = 0; i < pos.count; i++) {
      const vx = pos.getX(i);
      const vz = pos.getZ(i);
      // Multi-scale world-space biome variation (eliminates any visible texture tiling!)
      const macro = Math.sin(vx * 0.065) * Math.cos(vz * 0.065);
      const meso = Math.sin((vx + vz) * 0.14) * Math.cos((vx - vz) * 0.11);
      const edgeDist = Math.max(0, Math.max(Math.abs(vx), Math.abs(vz)) - 88);
      const ridgeShade = Math.max(0.74, 1 - edgeDist * 0.016);

      const r = Math.min(1.08, Math.max(0.68, (baseR + macro * 0.07 - meso * 0.03) * ridgeShade));
      const g = Math.min(1.1, Math.max(0.7, (baseG + macro * 0.05 + meso * 0.05) * ridgeShade));
      const b = Math.min(1.02, Math.max(0.64, (baseB - macro * 0.04 + meso * 0.02) * ridgeShade));
      colors[i * 3] = r;
      colors[i * 3 + 1] = g;
      colors[i * 3 + 2] = b;
    }
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  }

  private initProjectilePool() {
    const arrowGeo = new THREE.CylinderGeometry(0.045, 0.045, 0.85, 5);
    arrowGeo.rotateZ(Math.PI / 2);
    const slashGeo = new THREE.OctahedronGeometry(0.28, 0);
    slashGeo.scale(1.3, 0.25, 1.3);

    this.projectileAssets = {
      arrow: {
        geo: arrowGeo,
        mat: new THREE.MeshBasicMaterial({ color: 0xf8fafc }),
      },
      fireball: {
        geo: new THREE.SphereGeometry(0.34, 8, 8),
        mat: new THREE.MeshBasicMaterial({ color: 0xf97316 }),
      },
      ki_blast: {
        geo: new THREE.SphereGeometry(0.38, 8, 8),
        mat: new THREE.MeshBasicMaterial({ color: 0x38bdf8 }),
      },
      slash: {
        geo: slashGeo,
        mat: new THREE.MeshBasicMaterial({ color: 0xa5f3fc }),
      },
    };
  }

  private acquireProjectileMesh(type: Projectile['type']): THREE.Mesh {
    const pool = this.projectilePool[type] || this.projectilePool.arrow;
    let mesh = pool.pop();
    if (!mesh) {
      const assets = (this.projectileAssets && this.projectileAssets[type]) || this.projectileAssets!.arrow;
      mesh = new THREE.Mesh(assets.geo, assets.mat);
      this.scene.add(mesh);
    }
    mesh.visible = true;
    return mesh;
  }

  private releaseProjectileMesh(id: string) {
    const entry = this.projectileMeshes.get(id);
    if (!entry) return;
    entry.mesh.visible = false;
    (this.projectilePool[entry.type] || this.projectilePool.arrow).push(entry.mesh);
    this.projectileMeshes.delete(id);
  }

  private initParticlePool() {
    const count = 112;
    const geometry = new THREE.BoxGeometry(0.18, 0.18, 0.18);
    this.particleColors = {
      hit: new THREE.Color(0xef4444),
      spark: new THREE.Color(0xfef08a),
      wood: new THREE.Color(0x92400e),
      gold: new THREE.Color(0xfbbf24),
      stone: new THREE.Color(0x94a3b8),
      leaf: new THREE.Color(0x22c55e),
      meat: new THREE.Color(0x9f1239),
      dust: new THREE.Color(0xe2e8f0),
      smoke: new THREE.Color(0x475569),
      ember: new THREE.Color(0xf97316),
    };

    const solidMaterial = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      vertexColors: true,
      toneMapped: false,
    });
    const smokeMaterial = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      vertexColors: true,
      transparent: true,
      opacity: 0.72,
      depthWrite: false,
      toneMapped: false,
    });
    this.particleSolidBatch = new THREE.InstancedMesh(geometry, solidMaterial, count);
    this.particleSolidBatch.name = 'instancedCombatParticles';
    this.particleSolidBatch.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.particleSolidBatch.frustumCulled = false;
    this.particleSolidBatch.visible = false;
    this.particleSmokeBatch = new THREE.InstancedMesh(geometry, smokeMaterial, count);
    this.particleSmokeBatch.name = 'instancedSmokeParticles';
    this.particleSmokeBatch.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.particleSmokeBatch.frustumCulled = false;
    this.particleSmokeBatch.visible = false;

    const hiddenMatrix = new THREE.Matrix4().makeScale(0, 0, 0);
    this.particlePool = [];
    this.activeParticlePoolIndices.length = 0;
    for (let i = 0; i < count; i++) {
      this.particleSolidBatch.setMatrixAt(i, hiddenMatrix);
      this.particleSmokeBatch.setMatrixAt(i, hiddenMatrix);
      this.particleSolidBatch.setColorAt(i, this.particleColors.spark);
      this.particleSmokeBatch.setColorAt(i, this.particleColors.smoke);
      this.particlePool.push({
        instanceId: i,
        renderLayer: 'solid',
        kind: 'spark',
        x: 0,
        y: 0,
        z: 0,
        rotationX: 0,
        rotationY: 0,
        vx: 0,
        vy: 0,
        vz: 0,
        life: 0,
        maxLife: 0.4,
        baseScale: 1,
        scale: 0,
        active: false,
        activeListIndex: -1,
      });
    }
    this.markParticleBatchesDirty(true, true, true);
    this.scene.add(this.particleSolidBatch, this.particleSmokeBatch);
  }

  private writeParticleInstance(particle: PooledParticle, visible: boolean): void {
    const batch = particle.renderLayer === 'smoke' ? this.particleSmokeBatch : this.particleSolidBatch;
    if (!batch) return;
    this.particleDummy.position.set(particle.x, particle.y, particle.z);
    this.particleDummy.rotation.set(particle.rotationX, particle.rotationY, 0);
    this.particleDummy.scale.setScalar(visible ? particle.scale : 0);
    this.particleDummy.updateMatrix();
    batch.setMatrixAt(particle.instanceId, this.particleDummy.matrix);
  }

  private markParticleBatchesDirty(solid: boolean, smoke: boolean, colors = false): void {
    if (solid && this.particleSolidBatch) {
      this.particleSolidBatch.instanceMatrix.needsUpdate = true;
      if (colors && this.particleSolidBatch.instanceColor) this.particleSolidBatch.instanceColor.needsUpdate = true;
    }
    if (smoke && this.particleSmokeBatch) {
      this.particleSmokeBatch.instanceMatrix.needsUpdate = true;
      if (colors && this.particleSmokeBatch.instanceColor) this.particleSmokeBatch.instanceColor.needsUpdate = true;
    }
  }

  private getSpatialAudioScale(x: number, z: number): number {
    const dist = Math.hypot(x - this.cameraTarget.x, z - this.cameraTarget.z);
    return computeSpatialAudioGain(dist, 42);
  }

  public spawnParticleBurst(x: number, y: number, z: number, kind: ParticleKind, count = 6) {
    if (!this.particleColors || this.particlePool.length === 0) return;
    const isBuoyant = kind === 'smoke' || kind === 'ember';
    const targetLayer: ParticleRenderLayer = kind === 'smoke' ? 'smoke' : 'solid';
    const budgetedCount = computeParticleBurstCount(count, this.qualityLevel, this.units.length, kind);
    let solidChanged = false;
    let smokeChanged = false;
    let colorsChanged = false;

    for (let i = 0; i < budgetedCount; i++) {
      const p = this.particlePool[this.particleCursor];
      this.particleCursor = (this.particleCursor + 1) % this.particlePool.length;
      this.writeParticleInstance(p, false);
      if (p.renderLayer === 'smoke') smokeChanged = true;
      else solidChanged = true;
      p.renderLayer = targetLayer;

      const angle = (i / budgetedCount) * Math.PI * 2 + Math.random() * 0.65;
      const speed = isBuoyant
        ? 0.35 + Math.random() * 0.85
        : kind === 'meat'
          ? 0.45 + Math.random() * 0.95
          : 1.6 + Math.random() * 2.6;
      const baseScale = kind === 'smoke'
        ? 2.1 + Math.random() * 1.4
        : kind === 'ember'
          ? 0.75 + Math.random() * 0.5
          : kind === 'meat'
            ? 0.34 + Math.random() * 0.28
            : 0.8 + Math.random() * 0.6;
      p.kind = kind;
      p.x = x + (isBuoyant ? (Math.random() - 0.5) * 1.2 : 0);
      p.y = y;
      p.z = z + (isBuoyant ? (Math.random() - 0.5) * 1.2 : 0);
      p.rotationX = 0;
      p.rotationY = 0;
      p.scale = baseScale;
      p.baseScale = baseScale;
      p.vx = Math.cos(angle) * speed;
      p.vy = kind === 'smoke'
        ? 1.8 + Math.random() * 1.2
        : kind === 'ember'
          ? 2.6 + Math.random() * 1.8
          : kind === 'meat'
            ? 0.35 + Math.random() * 0.75
            : 2.4 + Math.random() * 2.5;
      p.vz = Math.sin(angle) * speed;
      p.life = 0;
      p.maxLife = kind === 'smoke'
        ? 0.85 + Math.random() * 0.45
        : kind === 'ember'
          ? 0.55 + Math.random() * 0.35
          : kind === 'meat'
            ? 0.2 + Math.random() * 0.18
            : 0.32 + Math.random() * 0.24;
      activateParticlePoolEntry(p, this.activeParticlePoolIndices);

      const batch = targetLayer === 'smoke' ? this.particleSmokeBatch : this.particleSolidBatch;
      if (batch) batch.visible = true;
      batch?.setColorAt(p.instanceId, this.particleColors[kind]);
      this.writeParticleInstance(p, true);
      if (targetLayer === 'smoke') smokeChanged = true;
      else solidChanged = true;
      colorsChanged = true;
    }
    this.markParticleBatchesDirty(solidChanged, smokeChanged, colorsChanged);
  }

  private updateParticles(dt: number) {
    let solidChanged = false;
    let smokeChanged = false;
    let solidActive = false;
    let smokeActive = false;
    const activeIndices = this.activeParticlePoolIndices;
    let activeCursor = 0;
    while (activeCursor < activeIndices.length) {
      const p = this.particlePool[activeIndices[activeCursor]];
      p.life += dt;
      if (p.life >= p.maxLife) {
        deactivateParticlePoolEntry(p, this.particlePool, activeIndices);
        this.writeParticleInstance(p, false);
        if (p.renderLayer === 'smoke') smokeChanged = true;
        else solidChanged = true;
        // Swap-removal places the last live particle into this cursor.
        continue;
      }
      const prog = p.life / p.maxLife;
      if (p.kind === 'smoke') {
        p.vy += 1.2 * dt;
        p.vx *= Math.max(0, 1 - 1.5 * dt);
        p.vz *= Math.max(0, 1 - 1.5 * dt);
        p.scale = p.baseScale * (0.85 + prog * 1.15) * (1 - prog * 0.65);
      } else if (p.kind === 'ember') {
        p.vy += 0.8 * dt;
        p.scale = Math.max(0.08, p.baseScale * (1 - prog));
      } else {
        p.vy -= 9.5 * dt;
        p.scale = Math.max(0.05, p.baseScale * (1 - prog));
      }
      p.x += p.vx * dt;
      p.y = Math.max(0.05, p.y + p.vy * dt);
      p.z += p.vz * dt;
      p.rotationX += (p.kind === 'smoke' ? 1.6 : p.kind === 'meat' ? 10 : 6) * dt;
      p.rotationY += (p.kind === 'smoke' ? 1.4 : p.kind === 'meat' ? 8 : 5) * dt;
      this.writeParticleInstance(p, true);
      if (p.renderLayer === 'smoke') {
        smokeChanged = true;
        smokeActive = true;
      } else {
        solidChanged = true;
        solidActive = true;
      }
      activeCursor++;
    }
    if (this.particleSolidBatch) this.particleSolidBatch.visible = solidActive;
    if (this.particleSmokeBatch) this.particleSmokeBatch.visible = smokeActive;
    this.markParticleBatchesDirty(solidChanged, smokeChanged);
  }

  private createMountainPerimeter() {
    const rockMaps = getCraggyRockMaps();
    const foliageMaps = getFoliagePBRMaps();
    const barkMaps = getTreeBarkMaps();

    const rockMat = new THREE.MeshStandardMaterial({
      color: 0x64748b,
      map: rockMaps.map,
      normalMap: rockMaps.normalMap,
      normalScale: new THREE.Vector2(1.4, 1.4),
      roughness: 0.93,
      metalness: 0.05,
    });
    const darkRockMat = new THREE.MeshStandardMaterial({
      color: 0x475569,
      map: rockMaps.map,
      normalMap: rockMaps.normalMap,
      normalScale: new THREE.Vector2(1.3, 1.3),
      roughness: 0.96,
    });
    const snowCapMat = new THREE.MeshStandardMaterial({
      color: 0xe2e8f0,
      map: rockMaps.map,
      normalMap: rockMaps.normalMap,
      roughness: 0.74,
    });
    const ridgeGeo = new THREE.ConeGeometry(1, 1, 7);
    const cragGeo = new THREE.DodecahedronGeometry(1, 1);
    const count = 64;
    const radius = 115;
    for (let i = 0; i < count; i++) {
      const angle = (i / count) * Math.PI * 2;
      const dist = radius + Math.sin(i * 1.9) * 3.8;
      const x = Math.cos(angle) * dist;
      const z = Math.sin(angle) * dist;
      const w = 6.8 + (i % 4) * 1.8;
      const h = 11.5 + ((i * 7) % 9) * 1.45;

      const peak = new THREE.Mesh(i % 3 === 0 ? cragGeo : ridgeGeo, i % 2 === 0 ? rockMat : darkRockMat);
      peak.scale.set(w, h, w * 0.88);
      peak.rotation.set(0, angle + i * 0.5, 0);
      peak.position.set(x, h * 0.44, z);
      this.scene.add(peak);

      // Snow / pale limestone summit cap on tallest peaks
      if (i % 3 !== 0 && h > 15) {
        const cap = new THREE.Mesh(ridgeGeo, snowCapMat);
        cap.scale.set(w * 0.38, h * 0.32, w * 0.34);
        cap.rotation.y = angle + i * 0.5;
        cap.position.set(x, h * 0.78, z);
        this.scene.add(cap);
      }

      // Foothill spur
      const spur = new THREE.Mesh(cragGeo, darkRockMat);
      spur.scale.set(w * 0.75, h * 0.42, w * 0.75);
      spur.rotation.y = angle + 1.1;
      spur.position.set(x - Math.cos(angle) * 4.4, h * 0.16, z - Math.sin(angle) * 4.4);
      this.scene.add(spur);
    }

    // Distant Foothill Alpine Forest Ring (grounded 2-tier layered conifers framing the valley)
    const pineCount = 136;
    const trunkGeo = new THREE.CylinderGeometry(0.18, 0.28, 2.4, 6);
    const crownLowerGeo = new THREE.ConeGeometry(1.75, 3.0, 9);
    const crownUpperGeo = new THREE.ConeGeometry(1.25, 2.6, 9);
    const pineTrunkMat = new THREE.MeshStandardMaterial({
      color: 0x5c3a21,
      map: barkMaps.map,
      roughness: 0.94,
    });
    const pineCrownMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: foliageMaps.map,
      normalMap: foliageMaps.normalMap,
      roughness: 0.88,
    });
    const instTrunks = new THREE.InstancedMesh(trunkGeo, pineTrunkMat, pineCount);
    const instCrownsLower = new THREE.InstancedMesh(crownLowerGeo, pineCrownMat, pineCount);
    const instCrownsUpper = new THREE.InstancedMesh(crownUpperGeo, pineCrownMat, pineCount);
    const dummy = new THREE.Object3D();
    const tint = new THREE.Color();
    for (let i = 0; i < pineCount; i++) {
      const a = (i / pineCount) * Math.PI * 2 + Math.sin(i * 3.1) * 0.03;
      const r = 95 + (i % 5) * 3.2 + Math.cos(i * 2.3) * 1.6;
      const px = Math.cos(a) * r;
      const pz = Math.sin(a) * r;
      const sc = 0.88 + ((i * 11) % 7) * 0.1;

      dummy.position.set(px, 1.15 * sc, pz);
      dummy.scale.set(sc, sc, sc);
      dummy.rotation.set(0, i * 0.7, 0);
      dummy.updateMatrix();
      instTrunks.setMatrixAt(i, dummy.matrix);

      dummy.position.set(px, 2.55 * sc, pz);
      dummy.scale.set(sc * 1.04, sc, sc * 1.04);
      dummy.updateMatrix();
      instCrownsLower.setMatrixAt(i, dummy.matrix);

      dummy.position.set(px, 3.85 * sc, pz);
      dummy.scale.set(sc * 0.98, sc, sc * 0.98);
      dummy.rotation.set(0, i * 0.7 + 0.45, 0);
      dummy.updateMatrix();
      instCrownsUpper.setMatrixAt(i, dummy.matrix);

      tint.setHex(i % 3 === 0 ? 0x165329 : i % 3 === 1 ? 0x1f6b36 : 0x285e33);
      instCrownsLower.setColorAt(i, tint);
      instCrownsUpper.setColorAt(i, tint);
    }
    instTrunks.instanceMatrix.needsUpdate = true;
    instCrownsLower.instanceMatrix.needsUpdate = true;
    instCrownsUpper.instanceMatrix.needsUpdate = true;
    if (instCrownsLower.instanceColor) instCrownsLower.instanceColor.needsUpdate = true;
    if (instCrownsUpper.instanceColor) instCrownsUpper.instanceColor.needsUpdate = true;
    instTrunks.computeBoundingSphere();
    instCrownsLower.computeBoundingSphere();
    instCrownsUpper.computeBoundingSphere();
    this.scene.add(instTrunks, instCrownsLower, instCrownsUpper);
  }

  public getParticipant(factionId: FactionId): MatchParticipant | undefined {
    if (
      this.participantLookupSource !== this.participants ||
      this.participantLookupLength !== this.participants.length
    ) {
      // Preserve Array.find's first-match behavior if a malformed custom roster
      // contains duplicate faction IDs.
      rebuildEntityIdIndex(this.participantLookupById, this.participants);
      this.participantLookupSource = this.participants;
      this.participantLookupLength = this.participants.length;
    }
    return this.participantLookupById.get(factionId);
  }

  public getCivilizationForFaction(factionId: FactionId): CivilizationId {
    return getCivilizationConfig(this.getParticipant(factionId)?.civilization).id;
  }

  public getResearchedTechs(factionId: FactionId): string[] {
    return this.researchedTechsByFaction[factionId] || [];
  }

  public getObservedFactionId(): FactionId {
    return this.isSpectatorMode ? this.observedFactionId : this.humanPlayerId;
  }

  public setObservedFaction(factionId: FactionId, focusCamera = true) {
    if (!this.participants.some((p) => p.id === factionId)) return;
    this.observedFactionId = factionId;
    if (focusCamera) {
      const tc = this.buildings.find((b) => b.faction === factionId && b.buildingType === 'town_center');
      const anyEnt =
        tc ||
        this.buildings.find((b) => b.faction === factionId && b.hp > 0) ||
        this.units.find((u) => u.faction === factionId && u.hp > 0);
      if (anyEnt) {
        this.setCameraFocus(anyEnt.x, anyEnt.z);
      }
    }
    this.syncHumanResourcesAlias();
    this.onSelectionChange?.();
  }

  public isHumanControlled(factionId: FactionId): boolean {
    if (this.isSpectatorMode) return false;
    return factionId === this.humanPlayerId;
  }

  public isHostile(a: { faction: FactionId; team?: number }, b: { faction: FactionId; team?: number }): boolean {
    const teamA = a.team ?? this.getParticipant(a.faction)?.team;
    const teamB = b.team ?? this.getParticipant(b.faction)?.team;
    return areFactionTeamsHostile(a.faction, teamA, b.faction, teamB);
  }

  public isHostileToPlayer(entity: { faction: FactionId; team?: number }): boolean {
    const refFaction = this.getObservedFactionId();
    const refTeam = this.getParticipant(refFaction)?.team ?? this.humanTeam;
    const entityTeam = entity.team ?? this.getParticipant(entity.faction)?.team;
    return areFactionTeamsHostile(refFaction, refTeam, entity.faction, entityTeam);
  }

  public getResourcesForFaction(faction: FactionId): Resources {
    if (!this.resourcesByFaction[faction]) {
      this.resourcesByFaction[faction] = { food: 250, wood: 200, gold: 120, stone: 60 };
    }
    return this.resourcesByFaction[faction];
  }

  private syncHumanResourcesAlias() {
    this.playerResources = this.getResourcesForFaction(this.getObservedFactionId());
    const firstAi = this.participants.find((p) => p.controller === 'ai');
    if (firstAi) {
      this.enemyResources = this.getResourcesForFaction(firstAi.id);
    }
  }

  public getTerrainNavObstacles(): TerrainNavObstacles | undefined {
    const layout = this.mapLayout;
    if (!layout) {
      this.terrainNavObstaclesCacheLayout = null;
      this.terrainNavObstaclesCache = undefined;
      return undefined;
    }
    if (this.terrainNavObstaclesCacheLayout !== layout || !this.terrainNavObstaclesCache) {
      this.terrainNavObstaclesCacheLayout = layout;
      this.terrainNavObstaclesCache = {
        rects: layout.waterRects,
        discs: [...layout.waterDiscs, ...layout.cliffDiscs],
        bridges: layout.bridges,
      };
    }
    return this.terrainNavObstaclesCache;
  }

  public getNavGrid(): NavGrid {
    if (!this.navGrid || this.navGridDirty) {
      this.navGrid = buildNavGrid(this.buildings, this.resourceNodes, this.getTerrainNavObstacles());
      this.navGridDirty = false;
    }
    return this.navGrid;
  }

  public getWaterNavGrid(): NavGrid {
    if (!this.waterNavGrid || this.waterNavGridDirty) {
      this.waterNavGrid = buildWaterNavGrid(this.buildings, this.resourceNodes, this.getTerrainNavObstacles());
      this.waterNavGridDirty = false;
    }
    return this.waterNavGrid;
  }

  public setupWorld(
    customParticipants?: MatchParticipant[],
    mapPreset?: MapPresetId,
    resourceRichness?: ResourceRichness,
    seed?: number
  ) {
    this.battleStressInfo = null;
    this.combatTargetContextScratch.defendAnchor = undefined;
    this.combatTargetContextScratch.clusterFocusTargetId = undefined;
    this.combatTargetContextScratch.maxSearchRange = undefined;
    this.aiEconomyFlowByFaction.clear();
    this.aiWorkerRebalanceReadyAt.clear();
    this.aiWorkerRebalanceCursorByFaction.clear();
    this.aiNodeRelocationReadyAt.clear();
    this.aiCampPlacementReadyAt.clear();
    this.aiAssignedGatherersScratch.length = 0;
    this.aiAssignedGathererEntryPool.length = 0;
    this.aiCampCandidateSeedByNodeScratch.clear();
    this.aiCampCandidateSeedsScratch.length = 0;
    this.aiCampProcessedClustersScratch.clear();
    this.aiCampClusterNodeIdsScratch.length = 0;
    this.aiCampClusterNodeIdSetScratch.clear();
    this.aiCampClusterGatherersScratch.length = 0;
    this.aiCampGathererProfilesScratch.length = 0;
    this.aiCampGathererProfilePool.length = 0;
    this.aiPendingGarrisonReservationsScratch.clear();
    this.garrisonShelterCandidatesScratch.length = 0;
    this.garrisonShelterCandidatePool.length = 0;
    this.townBellEvacuationWorkerIdsByFaction.clear();
    this.townBellWorkerScratch.length = 0;
    this.townBellShelteredBuildingScratch.length = 0;
    this.cancelPlacement();
    if (mapPreset) this.mapPreset = mapPreset;
    if (resourceRichness) this.resourceRichness = resourceRichness;

    if (customParticipants && customParticipants.length >= 2) {
      this.participants = customParticipants.map((p) => ({ ...p }));
    } else if (!this.participants || this.participants.length < 2) {
      this.participants = createDefaultParticipants();
    }

    this.isSpectatorMode = isAllAiMatch(this.participants);
    const human = this.participants.find((p) => p.controller === 'player') || this.participants[0];
    this.humanPlayerId = human.id;
    this.humanTeam = human.team;
    this.observedFactionId = human.id;
    this.gameOverWinner = null;

    // Clear old objects
    this.fieldSiegeProjects.forEach((project) => this.disposeFieldSiegeProject(project));
    this.fieldSiegeProjects = [];
    this.unitMeshes.forEach((m) => {
      disposeUnitVisualResources(m);
      this.scene.remove(m);
    });
    this.buildingMeshes.forEach((m) => {
      disposeBuildingVisualResources(m);
      this.scene.remove(m);
    });
    this.nodeMeshes.forEach((m) => this.scene.remove(m));
    if (this.depletedResourceBatch) {
      this.scene.remove(this.depletedResourceBatch.group);
      this.depletedResourceBatch = null;
    }
    this.selectionRings.forEach((r) => this.scene.remove(r));
    this.selectionRings.clear();
    this.activeSelectionRings.length = 0;
    this.ambientVisualCadence.accumulatedSeconds = 0;
    this.fishAnimationCadence.accumulatedSeconds = 0;
    this.commandIndicators.forEach((c) => this.scene.remove(c.mesh));
    this.commandIndicators = [];
    this.activeParticlePoolIndices.length = 0;
    this.particlePool.forEach((p) => {
      p.active = false;
      p.activeListIndex = -1;
      this.writeParticleInstance(p, false);
    });
    this.markParticleBatchesDirty(true, true);
    if (this.particleSolidBatch) this.particleSolidBatch.visible = false;
    if (this.particleSmokeBatch) this.particleSmokeBatch.visible = false;
    this.dyingEffects.forEach((d) => {
      disposeUnitVisualResources(d.mesh);
      this.scene.remove(d.mesh);
    });
    this.dyingEffects = [];
    this.collapsingBuildings.forEach((cb) => {
      disposeBuildingVisualResources(cb.mesh);
      this.scene.remove(cb.mesh);
    });
    this.collapsingBuildings = [];
    if (this.rubbleDecalBatch) {
      this.scene.remove(this.rubbleDecalBatch.group);
      this.rubbleDecalBatch = null;
    }
    this.rubbleDecals = [];
    this.shockwaveRings.forEach((s) => {
      this.scene.remove(s.mesh);
      (s.mesh.material as THREE.Material).dispose();
    });
    this.shockwaveRings = [];
    this.groundZones.forEach((zone) => {
      this.scene.remove(zone.mesh);
      zone.mesh.traverse((child) => {
        const mesh = child as THREE.Mesh;
        if (!mesh.isMesh) return;
        mesh.geometry?.dispose();
        if (Array.isArray(mesh.material)) mesh.material.forEach((material) => material.dispose());
        else mesh.material?.dispose();
      });
    });
    this.groundZones = [];
    if (this.environmentGroup) {
      this.scene.remove(this.environmentGroup);
      this.environmentGroup = null;
    }
    if (this.rallyFlagMesh) {
      this.scene.remove(this.rallyFlagMesh);
      this.rallyFlagMesh = null;
    }
    if (this.rallyLineMesh) {
      this.scene.remove(this.rallyLineMesh);
      this.rallyLineMesh = null;
    }
    this.unitMeshes.clear();
    this.unitDecorationInstanceSnapshots.length = 0;
    this.unitDecorationMatrixDirty = false;
    this.unitFactionRingColorDirty = false;
    this.unitRoleCrestTransformSnapshots.length = 0;
    this.unitRoleSiegeTransformSnapshots.length = 0;
    this.unitRoleCrestMatrixDirty = false;
    this.unitRoleSiegeMatrixDirty = false;
    this.unitBuffRingTransformSnapshots.length = 0;
    this.unitBuffRingMatrixDirty = false;
    this.buildingMeshes.clear();
    this.buildingVisualLodQueue.clear();
    this.buildingVisualLodPendingCount = 0;
    this.buildingVisualLodSelectedBuildingId = null;
    this.buildingVisualLodInspectedBuildingId = null;
    this.animatedBuildingMeshes.clear();
    this.ageEvolutionTransitionMeshes.clear();
    this.nodeMeshes.clear();
    this.windAnimatedNodeMeshes.clear();
    this.fishAnimatedNodeMeshes.clear();
    this.resourceVisualLodQueue.clear();
    this.resourceVisualLodPendingCount = 0;
    this.unitLodAccumulator = 0;
    this.unitRoleMarkerDyingEffectCount = -1;
    this.buildingLodAccumulator = 0;
    this.resourceLodAccumulator = 0;
    this.projectileMeshes.forEach((entry) => {
      entry.mesh.visible = false;
      (this.projectilePool[entry.type] || this.projectilePool.arrow).push(entry.mesh);
    });
    this.projectileMeshes.clear();
    this.clearPendingConstructionCancellations();
    this.units = [];
    this.buildings = [];
    this.maxBuildingCollisionRadius = 4.52;
    this.activeConstructionWorkerCountByBuilding.clear();
    this.constructionApproachFailedWorkersByBuilding.clear();
    this.constructionHandoffQueryScratch.units.length = 0;
    this.constructionHandoffQueryScratch.buildings.length = 0;
    this.constructionHandoffExcludedWorkerIds.clear();
    this.constructionApproachOccupiedPointsScratch.length = 0;
    this.constructionApproachOccupiedPointPool.length = 0;
    this.constructionApproachSpatialIndex.beginRebuild();
    this.constructionApproachSpatialCandidatesScratch.length = 0;
    // Drop cached wall endpoint references from the previous match immediately.
    this.wallEndpointIndex.clear();
    this.wallRepairIndex.clear();
    this.wallEndpointIndexDirty = true;
    this.wallEndpointIndexBuildingSource = null;
    this.wallEndpointIndexBuildingCount = -1;
    this.wallEndpointIndexFaction = null;
    // Release previous-match faction roster groups even when the next match has
    // no AI and therefore will not ask the scheduler to rebuild them.
    this.aiUnitGroupsSource = null;
    this.aiUnitGroupsLength = -1;
    this.aiUnitGroupsByFaction.clear();
    this.aiFactionTeamByIdScratch.clear();
    this.aiStrikeUnitScratch.length = 0;
    this.aiRaiderUnitScratch.length = 0;
    this.aiRangedStrikeUnitScratch.length = 0;
    clearRaidTargetAssignmentScratch(this.aiRaidTargetAssignmentScratch);
    this.aiRaidTargetByUnitScratch.clear();
    clearCombatFormationLayoutScratch(this.aiCombatFormationLayoutScratch);
    this.aiCombatFormationSlotByUnitIdScratch.clear();
    this.aiEconomicWorkerScratch.length = 0;
    this.aiConstructionResumeCandidatesScratch.length = 0;
    this.aiConstructionResumeSelectionScratch.activeBuilderCount = 0;
    this.aiConstructionResumeSelectionScratch.availableWorkerCount = 0;
    this.aiWildlifeHuntCandidatesScratch.length = 0;
    this.aiWildlifeHuntPartyScratch.units.length = 0;
    this.aiWildlifeHuntPartyScratch.distances.length = 0;
    this.aiWildlifeHuntPartyScratch.frontlineUnits.length = 0;
    this.aiWildlifeHuntPartyScratch.frontlineDistances.length = 0;
    this.aiWildlifeHuntPartyScratch.rangedUnits.length = 0;
    this.aiWildlifeHuntPartyScratch.rangedDistances.length = 0;
    this.aiNodeWorkerCountScratch.clear();
    this.aiNodeGatherRateScratch.clear();
    this.aiNodeRelocationWorkerByNodeScratch.clear();
    this.aiLandResourceNodeScratch.length = 0;
    this.aiAvailableResourceTypeScratch.length = 0;
    this.aiAvailableResourceTypeSetScratch.clear();
    this.aiHostileUnitRosterScratch.length = 0;
    this.aiHostileWorkerRosterScratch.length = 0;
    this.aiHostileBuildingRosterScratch.length = 0;

    this.battlefieldLeadershipUnitByFaction.clear();
    this.battlefieldLeadershipScoreByFaction.clear();
    this.battlefieldLeadershipUnits.length = 0;
    this.formationRegroupRefreshAccumulator = 0.15;
    this.aiBuildingGroupsSource = null;
    this.aiBuildingGroupsLength = -1;
    this.aiBuildingGroupsByFaction.clear();
    this.combatSpatialIndex = null;
    this.combatUnitLookupById.clear();
    this.combatUnitLookupSource = null;
    this.combatUnitLookupLength = -1;
    this.combatBuildingLookupById.clear();
    this.combatBuildingLookupSource = null;
    this.combatBuildingLookupLength = -1;
    this.resourceNodeLookupById.clear();
    this.resourceNodeLookupSource = null;
    for (const candidates of this.wildlifeAggroHunterCandidatesByNode.values()) {
      candidates.length = 0;
      this.wildlifeAggroHunterCandidateArrayPool.push(candidates);
    }
    this.wildlifeAggroHunterCandidatesByNode.clear();
    this.emptyWildlifeAggroHunterCandidates.length = 0;
    this.resourceNodeLookupLength = -1;
    this.returnDropOffBuildingsByKey.clear();
    this.returnDropOffReadyKeys.clear();
    this.returnDropOffBuildingsSource = null;
    this.returnDropOffBuildingsLength = -1;
    this.economyDeliveryNearestDropOffByKey.clear();
    this.mangudaiTargetQueryScratch.length = 0;
    this.combatTargetQueryScratch.units.length = 0;
    this.combatTargetQueryScratch.buildings.length = 0;
    this.cavalryRetreatQueryScratch.units.length = 0;
    this.cavalryRetreatQueryScratch.buildings.length = 0;
    this.formationRegroupByGroup.clear();
    for (const members of this.formationMovementMembersByGroup.values()) members.length = 0;
    for (const members of this.formationTacticalMembersByGroup.values()) members.length = 0;
    for (const members of this.formationStalledUnitsByGroup.values()) members.length = 0;
    this.formationMovementMembersByGroup.clear();
    this.formationTacticalMembersByGroup.clear();
    this.formationStalledUnitsByGroup.clear();
    this.formationTacticalShieldWallByGroup.clear();
    this.formationTrafficScaleByGroup.clear();
    this.formationPassageCacheByGroup.clear();
    this.formationMovementMemberPool.length = 0;
    this.formationTacticalMemberPool.length = 0;
    this.formationMovementMemberArrayPool.length = 0;
    this.formationTacticalMemberArrayPool.length = 0;
    this.formationStalledUnitArrayPool.length = 0;
    clearFormationTrafficBatchScratch(this.formationTrafficBatchScratch);
    this.moraleShockQueryScratch.length = 0;
    this.moraleRoutQueryScratch.length = 0;
    this.resourceNodes = [];
    this.wildlifeResourceNodeIndices.length = 0;
    this.wildlifeResourceRosterSource = null;
    this.wildlifeResourceRosterLength = -1;
    this.contestedPoints = [];
    this.contestedUnitQueryScratch.length = 0;
    this.contestedPresenceEntriesScratch.length = 0;
    this.contestedPresenceScratch.factionWeightsById.clear();
    this.contestedPresenceScratch.teamWeightsById.clear();
    this.contestedPresenceScratch.factionEntries.length = 0;
    this.contestedPresenceScratch.result.activeFactions.length = 0;
    this.contestedAuraUnitsScratch.length = 0;
    this.contestedAuraUnitCandidatesScratch.length = 0;
    this.contestedAuraBuildingCandidatesScratch.length = 0;
    this.contestedAuraIncludedIdsScratch.clear();
    this.starRelicPhase = 'waiting';
    this.starRelicChannel = 0;
    this.starRelicCarrierId = null;
    this.starRelicWorkerQueryScratch.length = 0;
    this.starRelicAiWorkerByFactionScratch.clear();
    this.starOathUntil = {};
    if (this.starRelicMesh) {
      this.scene.remove(this.starRelicMesh);
      this.starRelicMesh = null;
    }
    this.contestedMeshes.forEach((mesh) => this.scene.remove(mesh));
    this.contestedMeshes.clear();
    this.contestedIncomeAcc.clear();
    this.contestedFirstLootClaimed.clear();
    this.projectiles = [];
    this.floatingTexts = [];
    this.selectedUnitIds = [];
    this.selectedBuildingId = null;
    this.selectedNodeId = null;
    this.selectedContestedPointId = null;
    this.inspectedEntity = null;
    this.lastAttackAlert = null;
    this.lastTacticalBroadcast = null;
    this.lastAttackBroadcastTime = 0;
    this.lastEnemySpottedBroadcastTime = 0;
    this.enemySpottedCheckAccumulator = 0;
    this.lastMinimapPing = null;
    this.pendingCommandMode = 'normal';
    this.cameraDesiredTarget = null;
    this.cameraPanVelX = 0;
    this.cameraPanVelZ = 0;
    this.controlGroups = createEmptyControlGroups();
    this.navGridDirty = true;
    this.waterNavGridDirty = true;
    this.cameraZoom = 1.0;
    this.cameraTargetZoom = 1.0;
    this.edgeScrollDirX = 0;
    this.edgeScrollDirZ = 0;

    // Update terrain biome PBR material & world-space vertex colors
    if (this.terrainMesh) {
      const mat = this.terrainMesh.material as THREE.MeshStandardMaterial;
      applyTerrainBiomeMaterial(mat, this.mapPreset);
      this.applyTerrainVertexColors(this.terrainMesh.geometry, this.mapPreset);
    }

    // Reset stats & per-faction resources/ages/techs
    this.resourcesByFaction = {};
    this.ageByFaction = {};
    this.landmarksByFaction = {};
    this.researchedTechsByFaction = {};
    this.resourceGatherTechMultiplierCache.clear();
    this.aiDecisionFactionIds = this.participants
      .filter((participant) => participant.controller === 'ai')
      .map((participant) => participant.id);
    this.aiFactionIds.clear();
    for (const factionId of this.aiDecisionFactionIds) this.aiFactionIds.add(factionId);
    this.aiDecisionSchedulerState.accumulatorSeconds = this.aiDecisionFactionIds.length > 0
      ? 1.2 / this.aiDecisionFactionIds.length
      : 0;
    this.aiDecisionSchedulerState.cursor = 0;
    this.aiDecisionCount = 0;
    this.aiDecisionTiming = { ...EMPTY_AI_DECISION_TIMING };
    this.aiPathRecoveryTotal = 0;
    this.playerAge = 1;
    this.enemyAge = 1;
    this.playerLandmarks = [];
    this.enemyLandmarks = [];

    this.participants.forEach((p) => {
      const civId = getCivilizationConfig(p.civilization).id;
      p.civilization = civId;
      // AI difficulty economy bias (player always standard start)
      let startRes = { food: 250, wood: 200, gold: 120, stone: 60 };
      if (p.controller === 'ai') {
        if (p.aiPersonality === 'easy') {
          startRes = { food: 200, wood: 160, gold: 80, stone: 40 };
        } else if (p.aiPersonality === 'hard') {
          startRes = { food: 320, wood: 260, gold: 160, stone: 90 };
        }
      }
      this.resourcesByFaction[p.id] = startRes;
      this.ageByFaction[p.id] = 1;
      this.landmarksByFaction[p.id] = [];
      this.researchedTechsByFaction[p.id] = [];

      const hostile = this.isSpectatorMode ? false : p.team !== this.humanTeam;
      registerFactionVisual(p.id, {
        primary: p.colorHex,
        banner: p.accentHex,
        ring: getTeamVisualColor(p.team).colorHex,
        isHostile: hostile,
        labelPrefix: this.isSpectatorMode
          ? `${p.name}·`
          : p.id === this.humanPlayerId
          ? ''
          : hostile
          ? `${p.name}·`
          : `友軍·`,
        civilization: civId,
      });
      this.autoReseedFarmsByFaction[p.id] = true;
    });
    this.syncHumanResourcesAlias();

    this.stats = {
      resourcesGathered: { food: 0, wood: 0, gold: 0, stone: 0 },
      unitsTrained: 0,
      unitsLost: 0,
      enemiesKilled: 0,
      buildingsConstructed: 0,
      gameDuration: 0,
    };

    const spawns = generateSpawnPositions(this.participants.length, 58);
    const matchSeed = Number.isFinite(seed)
      ? (Math.floor(Math.abs(seed as number)) >>> 0) || 1
      : Math.floor(Math.random() * 900000) + 1000;
    const layout = generateMapLayout(
      this.mapPreset,
      this.resourceRichness,
      this.participants.map((p, idx) => ({ id: p.id, x: spawns[idx].x, z: spawns[idx].z })),
      matchSeed
    );
    this.mapLayout = layout;
    this.rubbleDecalBatch = createBuildingRubbleBatch(64);
    this.scene.add(this.rubbleDecalBatch.group);
    this.depletedResourceBatch = createResourceDepletionBatch(layout.resourceNodes.length + 32);
    this.scene.add(this.depletedResourceBatch.group);

    this.environmentGroup = createEnvironmentFeaturesGroup(layout);
    this.scene.add(this.environmentGroup);
    this.applySceneDetailQuality(this.qualityLevel);

    const fallbackWorker = this.findUnitDef('villager')!;
    const fallbackWarrior = this.findUnitDef('swordsman') || fallbackWorker;
    const terrainObs = this.getTerrainNavObstacles();

    const findValidStarterSpot = (tx: number, tz: number, size: number): { x: number; z: number } => {
      if (
        isPlacementLocationValid(
          tx,
          tz,
          size,
          this.buildings,
          this.resourceNodes,
          false,
          terrainObs?.rects,
          terrainObs?.discs,
          terrainObs?.bridges
        )
      ) {
        return { x: tx, z: tz };
      }
      for (let r = 2.5; r <= 14; r += 2.5) {
        for (let a = 0; a < 12; a++) {
          const ang = (a / 12) * Math.PI * 2;
          const cx = Math.max(-86, Math.min(86, tx + Math.cos(ang) * r));
          const cz = Math.max(-86, Math.min(86, tz + Math.sin(ang) * r));
          if (
            isPlacementLocationValid(
              cx,
              cz,
              size,
              this.buildings,
              this.resourceNodes,
              false,
              terrainObs?.rects,
              terrainObs?.discs,
              terrainObs?.bridges
            )
          ) {
            return { x: cx, z: cz };
          }
        }
      }
      return { x: tx, z: tz };
    };

    let humanCameraTarget = { x: -46, z: -40 };

    // Phase A: Place every participant's Town Center first so no resource can ever overlap any TC footprint
    this.participants.forEach((p, idx) => {
      const sp = spawns[idx];
      const len = Math.hypot(sp.x, sp.z) || 1;
      const inX = -sp.x / len;
      const inZ = -sp.z / len;

      const tc = this.addBuilding('town_center', p.id, sp.x, sp.z, true);
      tc.rallyPoint = { x: sp.x + inX * 6, z: sp.z + inZ * 6 };

      if (p.id === this.humanPlayerId) {
        humanCameraTarget = { x: sp.x, z: sp.z };
      }
    });

    // Phase B: Spawn all natural resource nodes outside Town Centers before starter buildings find free footprints
    const groveBadgeFlags = new Set<string>();
    layout.resourceNodes.forEach((rn) => {
      // Extra runtime safety guard: never drop a resource node inside any Town Center courtyard
      const nearTc = this.buildings.some((b) => isInsideRadius2D(rn.x, rn.z, b.x, b.z, 10.5));
      if (nearTc) return;

      let showBadge = true;
      if (rn.subtype === 'wood' || rn.subtype === 'berry' || rn.subtype === 'hunt') {
        const prefix = rn.id.replace(/_\d+$/, '');
        if (groveBadgeFlags.has(prefix)) {
          showBadge = false;
        } else {
          groveBadgeFlags.add(prefix);
        }
      }
      this.addResourceNode(rn.id, rn.resourceType, rn.x, rn.z, rn.amount, showBadge, rn.subtype, rn.nodeTier);
    });


    // Neutral contested shrines
    (layout.contestedPoints || []).forEach((cp, shrineIndex) => {
      const shrineType = (['war', 'harvest', 'forge'] as const)[shrineIndex % 3];
      const point: ContestedPoint = {
        id: cp.id,
        x: cp.x,
        z: cp.z,
        radius: cp.radius,
        ownerFaction: 'neutral',
        captureProgress: 0,
        label: cp.label,
        shrineType,
        holdTime: 0,
        siegeSupplyActive: false,
        isContested: false,
        contestingFactions: [],
      };
      this.contestedPoints.push(point);
      const mesh = createContestedShrineMesh(cp.label, shrineType);
      mesh.position.set(cp.x, 0, cp.z);
      mesh.userData = {
        ...mesh.userData,
        type: 'contested',
        id: cp.id,
        contestedVisualParts: {
          banner: mesh.getObjectByName('shrineBanner') as THREE.Mesh | undefined,
          crystal: mesh.getObjectByName('shrineCrystal') as THREE.Mesh | undefined,
          ownerRing: mesh.getObjectByName('ownerRing') as THREE.Mesh | undefined,
          captureRing: mesh.getObjectByName('captureRing') as THREE.Mesh | undefined,
          contestedRing: mesh.getObjectByName('contestedRing') as THREE.Mesh | undefined,
          badge: mesh.getObjectByName('shrineBadge') as THREE.Sprite | undefined,
        },
      };
      this.scene.add(mesh);
      this.contestedMeshes.set(cp.id, mesh);
    });

    // Phase C: Place starter Farm & Initial Units (3 workers + 1 shared Scout) around each TC cleanly avoiding all natural resource nodes
    this.participants.forEach((p, idx) => {
      const sp = spawns[idx];
      const len = Math.hypot(sp.x, sp.z) || 1;
      const inX = -sp.x / len;
      const inZ = -sp.z / len;
      const tanX = -inZ;
      const tanZ = inX;

      const civCfg = getCivilizationConfig(p.civilization);
      const workerDef = this.findUnitDef(civCfg.workerUnitId, p.id) || fallbackWorker;
      const scoutDef = this.findUnitDef('scout_rider', p.id) || SHARED_UNITS[0] || fallbackWarrior;

      const farmSpot = findValidStarterSpot(sp.x - tanX * 8.5, sp.z - tanZ * 8.5, DEFAULT_BUILDINGS.farm.size);
      const farmBldg = this.addBuilding('farm', p.id, farmSpot.x, farmSpot.z, true);
      this.addResourceNode(`food_${farmBldg.id}`, 'food', farmSpot.x, farmSpot.z, 2500, true, 'farm');

      // Initial Civilization Units (3 unique workers + 1 shared Scout Rider -> 4/8 pop)
      this.addUnit(workerDef, p.id, sp.x + inX * 5.8 - tanX * 2, sp.z + inZ * 5.8 - tanZ * 2);
      this.addUnit(workerDef, p.id, sp.x + inX * 5.8, sp.z + inZ * 5.8);
      this.addUnit(workerDef, p.id, sp.x + inX * 5.8 + tanX * 2, sp.z + inZ * 5.8 + tanZ * 2);
      this.addUnit(scoutDef, p.id, sp.x + inX * 7.6 + tanX * 4.5, sp.z + inZ * 7.6 + tanZ * 4.5);
    });

    this.navGridDirty = true;

    // Center camera on Human Player Town Center
    this.cameraTarget.set(humanCameraTarget.x, 0, humanCameraTarget.z);
    this.updateCameraPosition();
  }

  /**
   * Starts a deterministic, all-AI four-faction battle used only by the Vite
   * development stress-test URL. Normal matches never call this method.
   */
  public setupBattleStressTest(
    unitCount: BattleStressUnitCount,
    seed: number,
    mapPreset: MapPresetId = 'highland_basin'
  ): void {
    const plan = createBattleStressPlan(unitCount, seed);
    this.setupWorld(plan.participants, mapPreset, 'abundant', plan.seed);

    const rosterByFaction = new Map<string, UnitDefinition[]>();
    for (const participant of plan.participants) {
      this.ageByFaction[participant.id] = 3;
      this.resourcesByFaction[participant.id] = {
        food: 5000,
        wood: 5000,
        gold: 5000,
        stone: 2500,
      };
      this.refreshFactionUnitStats(participant.id);
      rosterByFaction.set(
        participant.id,
        this.getAvailableUnitDefs(participant.id).filter(
          (definition) =>
            definition.category !== 'worker' &&
            !definition.isNaval &&
            (definition.requiredAge ?? 1) <= 3
        )
      );
    }
    this.syncHumanResourcesAlias();

    const fallbackRoles: Record<BattleStressRole, BattleStressRole[]> = {
      melee: ['melee', 'special', 'ranged', 'cavalry', 'siege'],
      ranged: ['ranged', 'special', 'melee', 'siege', 'cavalry'],
      cavalry: ['cavalry', 'melee', 'special', 'ranged', 'siege'],
      siege: ['siege', 'ranged', 'melee', 'special', 'cavalry'],
      special: ['special', 'ranged', 'melee', 'cavalry', 'siege'],
    };
    const roleUsage = new Map<string, number>();

    for (const spawn of plan.units) {
      const roster = rosterByFaction.get(spawn.factionId) || [];
      const preferred = fallbackRoles[spawn.role]
        .map((role) => roster.filter((definition) => definition.category === role))
        .find((definitions) => definitions.length > 0);
      if (!preferred?.length) {
        throw new Error(`No combat units are available for stress faction ${spawn.factionId}.`);
      }

      const usageKey = `${spawn.factionId}:${spawn.role}`;
      const roleIndex = roleUsage.get(usageKey) || 0;
      roleUsage.set(usageKey, roleIndex + 1);
      const definition = preferred[roleIndex % preferred.length];
      const unit = this.addUnit(definition, spawn.factionId, spawn.x, spawn.z, spawn.id);
      unit.targetX = spawn.targetX;
      unit.targetZ = spawn.targetZ;
      unit.targetEntityId = undefined;
      unit.attackMoveGoal = { x: spawn.targetX, z: spawn.targetZ };
      unit.waypoints = undefined;
      unit.pathGoal = undefined;
      unit.pathCooldown = 0;
      unit.state = 'moving';
      unit.currentActionText = '⚔️ 壓測推進';
    }

    this.navGridDirty = true;
    this.waterNavGridDirty = true;
    this.gameSpeed = 1;
    this.gameState = 'playing';
    this.battleStressInfo = {
      unitCount: plan.unitCount,
      seed: plan.seed,
      mapPreset: this.mapPreset,
    };
    // Capture the initial pathfinding burst from the first stress-test frame.
    this.togglePerformanceOverlay();
    this.onResourcesChange?.(this.playerResources);
    this.onStateChange?.();
    this.onSelectionChange?.();
  }

  public hasUniqueBuildingAura(faction: FactionId): boolean {
    const uniqueType = getCivilizationConfig(this.getCivilizationForFaction(faction)).uniqueBuildingType;
    return this.buildings.some(
      (b) => b.faction === faction && b.hp > 0 && b.isConstructed && b.buildingType === uniqueType
    );
  }

  private applyLandmarkPerksToStats(
    stats: UnitDefinition['stats'],
    category: UnitDefinition['category'],
    faction: FactionId
  ): UnitDefinition['stats'] {
    const landmarks = this.landmarksByFaction[faction] || [];
    if (landmarks.length === 0) return stats;
    const out = { ...stats };
    if (landmarks.includes('landmark_aachen') && category === 'worker') {
      out.gatherSpeed = +(out.gatherSpeed * 1.25).toFixed(4);
      out.speed = +(out.speed * 1.15).toFixed(2);
    }
    if (landmarks.includes('landmark_barracks') && category !== 'worker') {
      out.attack += 3;
    }
    if (landmarks.includes('landmark_observatory')) {
      out.defense += 4;
      out.maxHp = Math.round(out.maxHp * 1.2);
    }
    return out;
  }

  public findUnitDef(id: string, faction?: FactionId): UnitDefinition | undefined {
    const resolveDef = (found: UnitDefinition, mult?: GameMod['balanceMultipliers']): UnitDefinition => {
      const modStats = mult ? applyBalanceMultipliers(found.stats, mult) : { ...found.stats };
      if (faction) {
        const civ = this.getCivilizationForFaction(faction);
        const techs = this.getResearchedTechs(faction);
        const age = this.ageByFaction[faction] || 1;
        const hasAura = this.hasUniqueBuildingAura(faction);
        const progressed = applyCivilizationAndTechStats(modStats, found.category, civ, techs, age, hasAura);
        return {
          ...found,
          stats: this.applyLandmarkPerksToStats(progressed, found.category, faction),
        };
      }
      return {
        ...found,
        stats: modStats,
      };
    };

    for (const mod of this.activeMods) {
      if (!mod.enabled) continue;
      const found = mod.unitDefinitions.find((u) => u.id === id);
      if (found) return resolveDef(found, mod.balanceMultipliers);
    }

    const shared = SHARED_UNITS.find((u) => u.id === id);
    if (shared) return resolveDef(shared);

    return undefined;
  }

  public getPopulationStats(faction: FactionId) {
    return getFactionPopulationStats(faction, this.buildings, this.units);
  }

  /**
   * Shared live estimate for the selected-building HUD. Uses the same range,
   * forge aura and production modifiers as the simulation update.
   */
  public getBuildingTimingEstimate(buildingId: string): {
    constructionWorkers: number;
    constructionWorkerMultiplier: number;
    constructionRemainingSeconds: number | null;
    researchRemainingSeconds: number | null;
    trainingRemainingSeconds: number | null;
    queueRemainingSeconds: number | null;
  } {
    const building = this.getBuildingById(buildingId);
    const empty = {
      constructionWorkers: 0,
      constructionWorkerMultiplier: 0,
      constructionRemainingSeconds: null,
      researchRemainingSeconds: null,
      trainingRemainingSeconds: null,
      queueRemainingSeconds: null,
    };
    if (!building || building.hp <= 0) return empty;

    const repairingWall =
      !!building.wallBreached && !!building.buildingDef.isWall && building.isConstructed;
    const constructionSpeedMultiplier = getCappedProductionSpeedMultiplier(
      getCivilizationBuildSpeedMultiplier(this.getCivilizationForFaction(building.faction), this.activeMods)
    );
    const buildingRadius = Math.max(
      getBuildingCollisionRadius(building),
      repairingWall ? building.buildingDef.size : 0
    );
    const buildReach = Math.max(2.2, buildingRadius + 1.55);
    const constructionWorkers =
      !building.isConstructed || repairingWall
        ? this.units.filter(
            (worker) =>
              worker.hp > 0 &&
              worker.faction === building.faction &&
              worker.state === 'building' &&
              worker.targetBuildingId === building.id &&
              !worker.garrisonedInBuildingId &&
              isWithinRadius2D(worker.x, worker.z, building.x, building.z, buildReach)
          ).length
        : 0;
    const constructionWorkerMultiplier = getConstructionWorkerMultiplier(constructionWorkers);

    let constructionRemainingSeconds: number | null = null;
    if (repairingWall && constructionWorkerMultiplier > 0) {
      const repairRate =
        (building.maxHp / (building.buildingDef.buildTime * 0.65)) *
        (constructionSpeedMultiplier / PRODUCTION_TIME_SCALE) *
        constructionWorkerMultiplier;
      constructionRemainingSeconds =
        repairRate > 0 ? Math.max(0, building.maxHp - building.hp) / repairRate : null;
    } else if (!building.isConstructed) {
      constructionRemainingSeconds = estimateConstructionTimeRemaining(
        building.buildingDef.buildTime,
        building.buildProgress,
        constructionWorkers,
        constructionSpeedMultiplier
      );
    }

    const hasNearbyForge =
      building.buildingType !== 'armory_forge' &&
      this.buildings.some(
        (forge) =>
          forge.faction === building.faction &&
          forge.isConstructed &&
          forge.buildingType === 'armory_forge' &&
          isWithinRadius2D(building.x, building.z, forge.x, forge.z, 16)
      );
    const productionSpeedMultiplier = getCappedProductionSpeedMultiplier(hasNearbyForge ? 1.25 : 1);
    let researchRemainingSeconds: number | null = null;
    if (building.activeTechId) {
      const tech = findTechDef(building.activeTechId);
      if (tech) {
        researchRemainingSeconds =
          (Math.max(0, 1 - (building.researchProgress || 0)) * tech.researchTime) /
          productionSpeedMultiplier;
      }
    }

    let trainingRemainingSeconds: number | null = null;
    let queueRemainingSeconds: number | null = null;
    if (building.queue.length > 0) {
      const researched = this.getResearchedTechs(building.faction);
      const landmarks = this.landmarksByFaction[building.faction] || [];
      let totalSeconds = 0;
      building.queue.forEach((unitId, index) => {
        const unitDef = this.findUnitDef(unitId, building.faction);
        if (!unitDef) return;
        const techMultiplier = getTrainingTimeMultiplier(researched, unitDef.category);
        const landmarkMultiplier = getLandmarkTrainingSpeedMultiplier(landmarks, unitDef.category);
        const duration = getEffectiveUnitTrainingDuration(
          unitDef.stats.trainTime,
          techMultiplier,
          productionSpeedMultiplier,
          landmarkMultiplier
        );
        const remaining = index === 0
          ? duration * (1 - Math.max(0, Math.min(1, building.queueProgress)))
          : duration;
        totalSeconds += remaining;
        if (index === 0) trainingRemainingSeconds = remaining;
      });
      queueRemainingSeconds = totalSeconds;
    }

    return {
      constructionWorkers,
      constructionWorkerMultiplier,
      constructionRemainingSeconds,
      researchRemainingSeconds,
      trainingRemainingSeconds,
      queueRemainingSeconds,
    };
  }

  /** One-builder construction estimate used by build-menu hover tooltips. */
  public getBuildingConstructionDuration(buildingType: BuildingType, faction: FactionId): number {
    const definition = DEFAULT_BUILDINGS[buildingType];
    const civilizationSpeed = getCivilizationBuildSpeedMultiplier(
      this.getCivilizationForFaction(faction),
      this.activeMods
    );
    return getEffectiveProductionDuration(
      definition.buildTime * 0.9,
      getCappedProductionSpeedMultiplier(civilizationSpeed)
    );
  }

  /** Exact unit queue duration using the same live bonuses as the production simulation. */
  public getUnitTrainingDuration(buildingId: string, unitDefId: string): number | null {
    const building = this.getBuildingById(buildingId);
    if (!building || building.hp <= 0) return null;
    const unit = this.findUnitDef(unitDefId, building.faction);
    if (!unit) return null;
    const hasNearbyForge =
      building.buildingType !== 'armory_forge' &&
      this.buildings.some(
        (forge) =>
          forge.faction === building.faction &&
          forge.isConstructed &&
          forge.buildingType === 'armory_forge' &&
          isWithinRadius2D(building.x, building.z, forge.x, forge.z, 16)
      );
    const technologyTimeMultiplier = getTrainingTimeMultiplier(
      this.getResearchedTechs(building.faction),
      unit.category
    );
    const landmarkSpeed = getLandmarkTrainingSpeedMultiplier(
      this.landmarksByFaction[building.faction] || [],
      unit.category
    );
    return getEffectiveUnitTrainingDuration(
      unit.stats.trainTime,
      technologyTimeMultiplier,
      hasNearbyForge ? 1.25 : 1,
      landmarkSpeed
    );
  }

  /** Current research duration; the Royal Foundry aura is subject to the shared speed ceiling. */
  public getTechResearchDuration(buildingId: string, techId: string): number | null {
    const building = this.getBuildingById(buildingId);
    const tech = findTechDef(techId);
    if (!building || building.hp <= 0 || !tech) return null;
    const hasNearbyForge =
      building.buildingType !== 'armory_forge' &&
      this.buildings.some(
        (forge) =>
          forge.faction === building.faction &&
          forge.isConstructed &&
          forge.buildingType === 'armory_forge' &&
          isWithinRadius2D(building.x, building.z, forge.x, forge.z, 16)
      );
    return tech.researchTime / getCappedProductionSpeedMultiplier(hasNearbyForge ? 1.25 : 1);
  }

  public getAvailableUnitDefs(faction: FactionId): UnitDefinition[] {
    const list: UnitDefinition[] = [...SHARED_UNITS.map((u) => this.findUnitDef(u.id, faction)!).filter(Boolean)];
    const civ = this.getCivilizationForFaction(faction);
    const techs = this.getResearchedTechs(faction);
    const age = this.ageByFaction[faction] || 1;
    const hasAura = this.hasUniqueBuildingAura(faction);
    for (const mod of this.activeMods) {
      if (!mod.enabled) continue;
      for (const u of mod.unitDefinitions) {
        const modStats = applyBalanceMultipliers(u.stats, mod.balanceMultipliers);
        const progressed = applyCivilizationAndTechStats(modStats, u.category, civ, techs, age, hasAura);
        list.push({
          ...u,
          stats: this.applyLandmarkPerksToStats(progressed, u.category, faction),
        });
      }
    }
    return list;
  }

  public refreshFactionUnitStats(faction: FactionId) {
    const civ = this.getCivilizationForFaction(faction);
    this.units.forEach((u) => {
      if (u.faction !== faction || u.hp <= 0) return;
      const fresh = this.findUnitDef(u.unitDefId, faction);
      if (!fresh) return;
      const s = { ...fresh.stats };
      const lvl = canUnitGainXp(u.unitDefId, civ) ? u.level || 1 : 1;
      for (let i = 1; i < lvl; i++) {
        s.maxHp = Math.round(s.maxHp * 1.14);
        s.attack = Math.round(s.attack * 1.12 + 2);
        s.defense += 1;
      }
      const oldMax = Math.max(1, u.maxHp);
      u.maxHp = s.maxHp;
      u.hp = Math.min(u.maxHp, Math.max(1, Math.round(u.hp * (s.maxHp / oldMax))));
      u.unitDef.stats = s;
    });
  }

  private prepareUnitMeshForDecorationBatch(mesh: THREE.Group): void {
    const shadow = mesh.getObjectByName('contactShadow') as THREE.Mesh | undefined;
    const factionRing = mesh.getObjectByName('unitFactionRing') as THREE.Mesh | undefined;
    const roleMarker = mesh.userData.battlefieldRoleMarker as THREE.Mesh | undefined;
    const buffRing = mesh.getObjectByName('unitBuffRing') as THREE.Mesh | undefined;
    mesh.userData.unitContactShadowMesh = shadow;
    mesh.userData.unitFactionRingMesh = factionRing;
    mesh.userData.unitRoleMarkerMesh = roleMarker;
    mesh.userData.unitBuffRingMesh = buffRing;
    if (shadow) shadow.visible = false;
    if (factionRing) factionRing.visible = false;
    if (roleMarker && this.unitRoleCrestBatch && this.unitRoleSiegeBatch) {
      roleMarker.userData.instancedBatch = true;
      roleMarker.userData.lodVisible = roleMarker.visible;
      roleMarker.visible = false;
    }
    if (buffRing && this.unitBuffRingBatch) {
      buffRing.userData.instancedBatch = true;
      buffRing.userData.batchVisible = false;
      buffRing.visible = false;
    }
  }

  private writeUnitRoleMarkerInstance(mesh: THREE.Group, worldMatrixReady = false): boolean {
    const roleMarker = mesh.userData.unitRoleMarkerMesh as THREE.Mesh | undefined;
    if (!roleMarker) return false;

    const shouldShow = roleMarker.userData.lodVisible !== false;
    const kind = mesh.userData.battlefieldRoleMarkerKind as 'crest' | 'siege' | undefined;
    const batch = kind === 'crest'
      ? this.unitRoleCrestBatch
      : kind === 'siege'
        ? this.unitRoleSiegeBatch
        : null;
    if (!roleMarker.userData.instancedBatch || !batch) {
      roleMarker.visible = shouldShow;
      return false;
    }
    if (!shouldShow) {
      roleMarker.visible = false;
      return false;
    }

    const isCrest = kind === 'crest';
    const cursor = isCrest
      ? this.unitRoleCrestInstanceCursor
      : this.unitRoleSiegeInstanceCursor;
    if (cursor >= batch.instanceMatrix.count) {
      // Preserve the original child mesh when a custom battle exceeds the batch capacity.
      roleMarker.visible = true;
      return false;
    }

    const snapshots = isCrest
      ? this.unitRoleCrestTransformSnapshots
      : this.unitRoleSiegeTransformSnapshots;
    let snapshot = snapshots[cursor];
    if (!snapshot) {
      snapshot = createUnitRoleMarkerTransformSnapshot();
      snapshots[cursor] = snapshot;
    }
    const transformChanged = updateUnitRoleMarkerTransformSnapshot(snapshot, mesh, roleMarker);
    let refreshedWorldMatrix = false;
    if (transformChanged) {
      updateUnitVisualChildWorldMatrix(mesh, roleMarker, worldMatrixReady);
      refreshedWorldMatrix = !worldMatrixReady;
      batch.setMatrixAt(cursor, roleMarker.matrixWorld);
      if (isCrest) this.unitRoleCrestMatrixDirty = true;
      else this.unitRoleSiegeMatrixDirty = true;
    }
    roleMarker.visible = false;
    if (isCrest) this.unitRoleCrestInstanceCursor++;
    else this.unitRoleSiegeInstanceCursor++;
    return refreshedWorldMatrix;
  }

  private writeUnitBuffRingInstance(mesh: THREE.Group, worldMatrixReady = false): boolean {
    const buffRing = mesh.userData.unitBuffRingMesh as THREE.Mesh | undefined;
    if (!buffRing) return false;

    const shouldShow = buffRing.userData.batchVisible === true;
    if (!buffRing.userData.instancedBatch || !this.unitBuffRingBatch) {
      buffRing.visible = shouldShow;
      return false;
    }
    if (!shouldShow) {
      buffRing.visible = false;
      return false;
    }

    const cursor = this.unitBuffRingInstanceCursor;
    if (cursor >= this.unitBuffRingBatch.instanceMatrix.count) {
      buffRing.visible = true;
      return false;
    }

    let snapshot = this.unitBuffRingTransformSnapshots[cursor];
    if (!snapshot) {
      snapshot = createUnitVisualChildTransformSnapshot();
      this.unitBuffRingTransformSnapshots[cursor] = snapshot;
    }
    const transformChanged = updateUnitVisualChildTransformSnapshot(snapshot, mesh, buffRing);
    let refreshedWorldMatrix = false;
    if (transformChanged) {
      updateUnitVisualChildWorldMatrix(mesh, buffRing, worldMatrixReady);
      refreshedWorldMatrix = !worldMatrixReady;
      this.unitBuffRingBatch.setMatrixAt(cursor, buffRing.matrixWorld);
      this.unitBuffRingMatrixDirty = true;
    }

    this.unitBuffRingInstanceCursor++;
    buffRing.visible = false;
    return refreshedWorldMatrix;
  }

  private writeUnitRoleAndBuffInstances(mesh: THREE.Group): void {
    // A stationary role marker reuses its previous instance matrix. If the
    // marker moved, its writer refreshes the hierarchy and the active buff ring
    // can share that exact world-matrix update.
    const worldMatrixReady = this.writeUnitRoleMarkerInstance(mesh);
    this.writeUnitBuffRingInstance(mesh, worldMatrixReady);
  }

  private rebuildUnitRoleMarkerInstances(): void {
    this.unitRoleCrestInstanceCursor = 0;
    this.unitRoleSiegeInstanceCursor = 0;
    for (const mesh of this.unitMeshes.values()) {
      if (mesh.visible) this.writeUnitRoleMarkerInstance(mesh);
    }
    for (const effect of this.dyingEffects) {
      this.writeUnitRoleMarkerInstance(effect.mesh);
    }
    this.finalizeUnitRoleMarkerInstances();
  }

  private finalizeUnitRoleMarkerInstances(): void {
    if (this.unitRoleCrestBatch) {
      this.unitRoleCrestBatch.count = this.unitRoleCrestInstanceCursor;
      if (this.unitRoleCrestInstanceCursor > 0 && this.unitRoleCrestMatrixDirty) {
        this.unitRoleCrestBatch.instanceMatrix.needsUpdate = true;
      }
    }
    if (this.unitRoleSiegeBatch) {
      this.unitRoleSiegeBatch.count = this.unitRoleSiegeInstanceCursor;
      if (this.unitRoleSiegeInstanceCursor > 0 && this.unitRoleSiegeMatrixDirty) {
        this.unitRoleSiegeBatch.instanceMatrix.needsUpdate = true;
      }
    }
    this.unitRoleCrestMatrixDirty = false;
    this.unitRoleSiegeMatrixDirty = false;
  }

  private writeUnitDecorationInstances(mesh: THREE.Group): void {
    const shadow = mesh.userData.unitContactShadowMesh as THREE.Mesh | undefined;
    const factionRing = mesh.userData.unitFactionRingMesh as THREE.Mesh | undefined;
    const shadowBatch = this.unitContactShadowBatch;
    const ringBatch = this.unitFactionRingBatch;
    if (!shadow || !factionRing || !shadowBatch || !ringBatch) {
      if (shadow) shadow.visible = true;
      if (factionRing) factionRing.visible = true;
      return;
    }

    const instanceIndex = this.unitDecorationInstanceCursor;
    if (instanceIndex >= shadowBatch.instanceMatrix.count || instanceIndex >= ringBatch.instanceMatrix.count) {
      // Keep decoration visible if a custom scenario exceeds the preallocated instancing capacity.
      shadow.visible = true;
      factionRing.visible = true;
      return;
    }

    shadow.visible = false;
    factionRing.visible = false;
    const rootScale = mesh.scale.x;
    const shadowX = mesh.position.x;
    const shadowY = mesh.position.y + shadow.position.y * mesh.scale.y;
    const shadowZ = mesh.position.z;
    const shadowScale = Math.abs(shadow.scale.x * rootScale);
    const ringY = mesh.position.y + factionRing.position.y * mesh.scale.y;
    const ringScale = Math.abs(factionRing.scale.x * rootScale);
    const ringMaterial = factionRing.material as THREE.MeshBasicMaterial;
    let snapshot = this.unitDecorationInstanceSnapshots[instanceIndex];
    if (!snapshot) {
      snapshot = createUnitDecorationInstanceSnapshot();
      this.unitDecorationInstanceSnapshots[instanceIndex] = snapshot;
    }
    const dirty = updateUnitDecorationInstanceSnapshot(
      snapshot,
      shadowX,
      shadowY,
      shadowZ,
      shadowScale,
      ringY,
      ringScale,
      ringMaterial.color.r,
      ringMaterial.color.g,
      ringMaterial.color.b,
    );

    if (dirty & UNIT_DECORATION_SHADOW_MATRIX_DIRTY) {
      this.unitDecorationDummy.position.set(shadowX, shadowY, shadowZ);
      this.unitDecorationDummy.scale.set(shadowScale, shadowScale, shadowScale);
      this.unitDecorationDummy.updateMatrix();
      shadowBatch.setMatrixAt(instanceIndex, this.unitDecorationDummy.matrix);
      this.unitDecorationMatrixDirty = true;
    }

    if (dirty & UNIT_DECORATION_RING_MATRIX_DIRTY) {
      this.unitDecorationDummy.position.set(shadowX, ringY, shadowZ);
      this.unitDecorationDummy.scale.set(ringScale, ringScale, ringScale);
      this.unitDecorationDummy.updateMatrix();
      ringBatch.setMatrixAt(instanceIndex, this.unitDecorationDummy.matrix);
      this.unitDecorationMatrixDirty = true;
    }

    if (dirty & UNIT_DECORATION_RING_COLOR_DIRTY) {
      ringBatch.setColorAt(instanceIndex, ringMaterial.color);
      this.unitFactionRingColorDirty = true;
    }
    this.unitDecorationInstanceCursor++;
  }

  private finalizeUnitDecorationInstances(): void {
    const count = this.unitDecorationInstanceCursor;
    if (this.unitContactShadowBatch) {
      this.unitContactShadowBatch.count = count;
      if (count > 0 && this.unitDecorationMatrixDirty) {
        this.unitContactShadowBatch.instanceMatrix.needsUpdate = true;
      }
    }
    if (this.unitFactionRingBatch) {
      this.unitFactionRingBatch.count = count;
      if (count > 0) {
        if (this.unitDecorationMatrixDirty) this.unitFactionRingBatch.instanceMatrix.needsUpdate = true;
        if (this.unitFactionRingColorDirty && this.unitFactionRingBatch.instanceColor) {
          this.unitFactionRingBatch.instanceColor.needsUpdate = true;
        }
      }
    }
    this.unitDecorationMatrixDirty = false;
    this.unitFactionRingColorDirty = false;
    this.finalizeUnitRoleMarkerInstances();
    if (this.unitBuffRingBatch) {
      this.unitBuffRingBatch.count = this.unitBuffRingInstanceCursor;
      if (this.unitBuffRingInstanceCursor > 0 && this.unitBuffRingMatrixDirty) {
        this.unitBuffRingBatch.instanceMatrix.needsUpdate = true;
      }
    }
    this.unitBuffRingMatrixDirty = false;
  }

  public addUnit(def: UnitDefinition, faction: FactionId, x: number, z: number, stableId?: string): UnitEntity {
    const id = stableId || `unit_${Date.now()}_${Math.random().toString(36).substr(2, 5)}`;
    const team = this.getParticipant(faction)?.team ?? (faction === 'player' ? 1 : 2);
    const age = this.ageByFaction[faction] || 1;
    const hasAura = this.hasUniqueBuildingAura(faction);
    const effectiveDef = this.findUnitDef(def.id, faction) || {
      ...def,
      stats: this.applyLandmarkPerksToStats(
        applyCivilizationAndTechStats(
          def.stats,
          def.category,
          this.getCivilizationForFaction(faction),
          this.getResearchedTechs(faction),
          age,
          hasAura
        ),
        def.category,
        faction
      ),
    };

    const unitCiv = this.getCivilizationForFaction(faction);
    const xpEligible = canUnitGainXp(effectiveDef.id, unitCiv);
    const unit: UnitEntity = {
      id,
      type: 'unit',
      faction,
      team,
      unitDefId: effectiveDef.id,
      unitDef: JSON.parse(JSON.stringify(effectiveDef)),
      x,
      z,
      hp: effectiveDef.stats.maxHp,
      maxHp: effectiveDef.stats.maxHp,
      state: 'idle',
      attackCooldown: 0,
      abilityCooldown: 0,
      velocity: { x: 0, z: 0 },
      morale: 100,
      suppression: 0,
      kills: 0,
      xp: xpEligible ? 0 : undefined,
      level: xpEligible ? 1 : undefined,
      attackMoveGoal: null,
    };
    this.units.push(unit);

    const mesh = createUnitMesh(unit.unitDef, faction, {
      age: this.ageByFaction[faction] || 1,
      researchedTechIds: this.getResearchedTechs(faction),
      unitId: unit.unitDefId,
      level: unit.level || 1,
      visualSeed: unit.id,
    });
    this.prepareUnitMeshForDecorationBatch(mesh);
    mesh.userData.unitAnimationAccumulator = 0;
    mesh.position.set(x, 0, z);
    Object.assign(mesh.userData, { type: 'unit', id, faction, team });
    this.scene.add(mesh);
    this.unitMeshes.set(id, mesh);

    if (this.isHumanControlled(faction)) {
      this.stats.unitsTrained++;
    }

    return unit;
  }

  private refreshSettlementEnvironment(): void {
    if (this.settlementEnvironmentGroup) {
      this.scene.remove(this.settlementEnvironmentGroup);
      disposeSettlementEnvironment(this.settlementEnvironmentGroup);
    }

    this.settlementEnvironmentGroup = createSettlementEnvironment(
      this.buildings.map((building) => ({
        id: building.id,
        faction: building.faction,
        buildingType: building.buildingType,
        x: building.x,
        z: building.z,
        hp: building.hp,
      })),
      this.mapLayout
    );
    this.scene.add(this.settlementEnvironmentGroup);
  }

  private refreshWallTowerConnections(): void {
    const towers = this.buildings.filter(
      (building) => building.buildingType === 'tower' && building.hp > 0 && building.isConstructed
    );
    for (const building of this.buildings) {
      if (!building.buildingDef.isWall) continue;
      building.wallTowerLinked = isWallLinkedToTower(building, towers);
    }
  }

  public toggleGate(buildingId: string): boolean {
    const gate = this.getBuildingById(buildingId);
    if (!gate || gate.buildingType !== 'gate' || gate.hp <= 0 || !gate.isConstructed || gate.wallBreached || !this.isHumanControlled(gate.faction)) return false;
    gate.gateOpen = !gate.gateOpen;
    this.refreshWallTowerConnections();
    this.navGridDirty = true;
    this.waterNavGridDirty = true;
    sound.playOrder();
    this.addFloatingText(gate.x, 3.0, gate.z, gate.gateOpen ? '🚪 城門開啟 · 友軍可通行' : '🛡️ 城門關閉 · 防線封鎖', gate.gateOpen ? '#86efac' : '#fbbf24');
    this.onSelectionChange?.();
    return true;
  }

  /** Assign selected infantry/cavalry/ranged guards to patrol their nearest friendly wall chain. */
  public issueWallPatrolOrder(): number {
    const selected = this.selectedUnitIds
      .map((id) => this.getUnitById(id))
      .filter((unit): unit is UnitEntity => !!unit && unit.hp > 0 && !unit.garrisonedInBuildingId && !unit.unitDef.isNaval && unit.unitDef.category !== 'worker' && unit.unitDef.category !== 'siege' && this.isHumanControlled(unit.faction));
    const availableWalls = this.buildings.filter((building) => building.faction === this.humanPlayerId && building.buildingDef.isWall && building.hp > 0 && building.isConstructed && !building.wallBreached && !(building.buildingType === 'gate' && building.gateOpen));
    if (selected.length === 0 || availableWalls.length === 0) {
      sound.playInvalid();
      return 0;
    }

    const townCenter = this.buildings.find((building) => building.faction === this.humanPlayerId && building.buildingType === 'town_center' && building.hp > 0);
    const patrolRoutes = buildWallPatrolRoutes(
      availableWalls,
      townCenter ? { x: townCenter.x, z: townCenter.z } : null,
    );
    let assigned = 0;
    for (const unit of selected) {
      const route = findNearestWallPatrolRoute(unit.x, unit.z, availableWalls, patrolRoutes);
      if (!route || route.length < 2) continue;
      let nearestIndex = 0;
      let nearestDistance = Infinity;
      route.forEach((point, index) => {
        const distance = getDistance(unit.x, unit.z, point.x, point.z);
        if (distance < nearestDistance) { nearestDistance = distance; nearestIndex = index; }
      });
      unit.wallPatrolRoute = route;
      unit.wallPatrolIndex = nearestIndex;
      unit.commandQueue = undefined;
      unit.queuedGatherStopAfterDeposit = false;
      unit.targetEntityId = undefined;
      unit.targetResourceNodeId = undefined;
      unit.targetBuildingId = undefined;
      unit.attackMoveGoal = null;
      unit.waypoints = undefined;
      unit.pathGoal = undefined;
      unit.pathCooldown = 0;
      unit.targetX = route[nearestIndex].x;
      unit.targetZ = route[nearestIndex].z;
      unit.state = 'moving';
      unit.currentActionText = '🛡️ 沿城牆巡邏';
      assigned++;
    }
    if (assigned > 0) { sound.playOrder(); this.onSelectionChange?.(); }
    return assigned;
  }

  public addBuilding(
    type: BuildingType,
    faction: FactionId,
    x: number,
    z: number,
    instant = false,
    rotationY = 0,
    refreshEnvironment = true
  ): BuildingEntity {
    const baseDef = DEFAULT_BUILDINGS[type];
    const civ = this.getCivilizationForFaction(faction);
    const civCfg = getCivilizationConfig(civ);
    const customName = civCfg.buildingNames[type]
      ? `${civCfg.buildingNames[type]} (${baseDef.name.split('(')[1] || `${type})`}`
      : baseDef.name;
    const bDef = {
      ...baseDef,
      name: customName,
      trainableUnits: getTrainableUnitsForBuilding(type, civ, baseDef.trainableUnits),
    };
    const researchedTechs = this.getResearchedTechs(faction);
    let hpMult = 1;
    researchedTechs.forEach((tId) => {
      const t = findTechDef(tId);
      if (t?.effect.buildingHpMultiplier) hpMult *= t.effect.buildingHpMultiplier;
    });
    const finalMaxHp = Math.round(bDef.maxHp * hpMult);
    const id = `bldg_${Date.now()}_${Math.random().toString(36).substr(2, 5)}`;
    const team = this.getParticipant(faction)?.team ?? (faction === 'player' ? 1 : 2);
    const building: BuildingEntity = {
      id,
      type: 'building',
      faction,
      team,
      civilization: civ,
      buildingType: type,
      buildingDef: bDef,
      x,
      z,
      rotationY,
      gateOpen: false,
      wallBreached: false,
      wallRepairPaid: false,
      hp: instant ? finalMaxHp : Math.round(finalMaxHp * 0.1),
      maxHp: finalMaxHp,
      isConstructed: instant,
      constructionDamageTaken: 0,
      buildProgress: instant ? 1 : 0.1,
      queue: [],
      queueProgress: 0,
      activeTechId: null,
      researchProgress: 0,
      attackCooldown: 0,
      garrisonedUnitIds: [],
      ovooMode: type === 'ovoo_relay' ? 'yam_relay' : undefined,
      ovooHornCooldown: type === 'ovoo_relay' ? 0 : undefined,
    };
    this.buildings.push(building);
    this.maxBuildingCollisionRadius = extendMaximumBuildingCollisionRadius(
      this.maxBuildingCollisionRadius,
      building,
    );
    if (type === 'wall') this.wallEndpointIndexDirty = true;
    this.navGridDirty = true;
    this.waterNavGridDirty = true;

    const mesh = createBuildingMesh(type, faction, civ, this.ageByFaction[faction] || 1);
    mesh.position.set(x, 0, z);
    mesh.rotation.y = rotationY;
    mesh.userData = { ...mesh.userData, type: 'building', id, faction, team };
    applyBuildingConstructionVisuals(
      mesh,
      computeBuildingVisualState(instant, building.buildProgress, building.hp, building.maxHp)
    );
    this.scene.add(mesh);
    this.buildingMeshes.set(id, mesh);
    this.buildingVisualLodQueue.add(building);
    this.markBuildingVisualLodsDirty();
    if (hasAmbientBuildingAnimation(mesh.userData)) this.animatedBuildingMeshes.add(mesh);
    if (refreshEnvironment) {
      this.refreshSettlementEnvironment();
      this.refreshWallTowerConnections();
    }

    if (this.isHumanControlled(faction) && instant) {
      this.stats.buildingsConstructed++;
    }

    return building;
  }

  public addResourceNode(
    id: string,
    type: ResourceType,
    x: number,
    z: number,
    amount: number,
    hasBadge = true,
    subtype?: ResourceNode['subtype'],
    nodeTier: ResourceNode['nodeTier'] = 'standard'
  ): ResourceNode {
    const resolvedSubtype: ResourceNode['subtype'] =
      subtype || (type === 'food' ? 'farm' : type);
    const node: ResourceNode = {
      id,
      resourceType: type,
      subtype: resolvedSubtype,
      nodeTier,
      x,
      z,
      amount,
      maxAmount: amount,
    };
    if (isHuntableWildlifeSubtype(resolvedSubtype)) {
      node.animalMaxHp = getWildlifeMaxHealth(resolvedSubtype);
      node.animalHp = node.animalMaxHp;
      node.animalAlive = true;
    }
    const previousResourceNodeCount = this.resourceNodes.length;
    this.resourceNodes.push(node);
    if (
      this.resourceNodeLookupSource === this.resourceNodes &&
      this.resourceNodeLookupLength === previousResourceNodeCount
    ) {
      if (!this.resourceNodeLookupById.has(node.id)) {
        this.resourceNodeLookupById.set(node.id, node);
      }
      this.resourceNodeLookupLength = this.resourceNodes.length;
    } else {
      this.resourceNodeLookupSource = null;
      this.resourceNodeLookupLength = -1;
    }
    this.navGridDirty = true;

    let mesh: THREE.Group;
    if (type === 'wood') {
      mesh = createTreeMesh(hasBadge, nodeTier, amount, id);
    } else if (type === 'gold') {
      mesh = createGoldMineMesh(amount, nodeTier);
    } else if (type === 'stone') {
      mesh = createStoneQuarryMesh(amount, nodeTier);
    } else if (resolvedSubtype === 'berry') {
      mesh = createBerryBushMesh(amount, hasBadge);
    } else if (resolvedSubtype === 'hunt') {
      mesh = createDeerMesh(amount, hasBadge);
    } else if (resolvedSubtype === 'boar') {
      mesh = createWildBoarMesh(amount, hasBadge);
    } else if (resolvedSubtype === 'aurochs') {
      mesh = createAurochsMesh(amount, hasBadge);
    } else if (resolvedSubtype === 'shore_fish') {
      mesh = createShoreFishMesh(amount, hasBadge);
    } else if (resolvedSubtype === 'deep_fish') {
      mesh = createDeepFishMesh(amount, hasBadge);
    } else {
      // Farm food nodes sit inside Farms, which provide the visual crop building mesh
      mesh = new THREE.Group();
      const hitDisc = new THREE.Mesh(
        new THREE.CircleGeometry(2.1, 12),
        new THREE.MeshBasicMaterial({ visible: false })
      );
      hitDisc.rotation.x = -Math.PI / 2;
      hitDisc.position.y = 0.25;
      mesh.add(hitDisc);
    }
    mesh.position.set(x, 0, z);
    mesh.userData = { ...mesh.userData, type: 'resource', id, resourceType: type, subtype: resolvedSubtype };
    this.scene.add(mesh);
    this.nodeMeshes.set(id, mesh);
    this.resourceVisualLodQueue.add(mesh);
    this.markResourceVisualLodsDirty();
    if (isFishAnimationSubtype(resolvedSubtype)) this.fishAnimatedNodeMeshes.add(mesh);
    if (mesh.userData.treeWind) this.windAnimatedNodeMeshes.add(mesh);
    const refreshResourceVisualLods = () => this.markResourceVisualLodsDirty();
    if (resolvedSubtype === 'hunt') attachDeerAssetLod(mesh, refreshResourceVisualLods);
    if (isFishAnimationSubtype(resolvedSubtype)) attachFishAssetLod(mesh, refreshResourceVisualLods);
    if (isHuntableWildlifeSubtype(resolvedSubtype)) this.updateWildlifeOverheadBadge(node, mesh);
    if (type === 'wood' && nodeTier === 'standard') {
      const variantSeed = Array.from(id).reduce((sum, char) => sum + char.charCodeAt(0), 0);
      attachKayKitTreeLod(mesh, variantSeed % 2 === 0 ? 'A' : 'B', refreshResourceVisualLods);
    }

    return node;
  }

  public isAutoReseedFarmsEnabled(faction?: FactionId): boolean {
    const f = faction || this.humanPlayerId;
    return this.autoReseedFarmsByFaction[f] !== false;
  }

  public toggleAutoReseedFarms(faction?: FactionId): boolean {
    const f = faction || this.humanPlayerId;
    const next = !this.isAutoReseedFarmsEnabled(f);
    this.autoReseedFarmsByFaction[f] = next;
    sound.playSelect();
    this.onStateChange?.();
    return next;
  }

  private getResourceDropOffCandidates(
    faction: FactionId,
    resourceType: ResourceType,
    isNaval: boolean,
  ): BuildingEntity[] {
    if (
      this.returnDropOffBuildingsSource !== this.buildings ||
      this.returnDropOffBuildingsLength !== this.buildings.length
    ) {
      this.returnDropOffBuildingsSource = this.buildings;
      this.returnDropOffBuildingsLength = this.buildings.length;
      this.returnDropOffReadyKeys.clear();
      this.economyDeliveryNearestDropOffByKey.clear();
    }

    const cacheKey = `${faction}:${isNaval ? 'naval' : resourceType}`;
    let candidates = this.returnDropOffBuildingsByKey.get(cacheKey);
    if (!candidates) {
      candidates = [];
      this.returnDropOffBuildingsByKey.set(cacheKey, candidates);
    }

    if (!this.returnDropOffReadyKeys.has(cacheKey)) {
      candidates.length = 0;
      for (const building of this.buildings) {
        if (
          building.hp <= 0 ||
          building.faction !== faction ||
          !building.isConstructed
        ) continue;
        const acceptsResource = isNaval
          ? building.buildingType === 'dock'
          : building.buildingType === 'town_center' ||
            (resourceType === 'food' &&
              (building.buildingType === 'dock' ||
                building.buildingType === 'granary' ||
                building.buildingType === 'farm')) ||
            (resourceType === 'wood' && building.buildingType === 'lumber_camp') ||
            ((resourceType === 'gold' || resourceType === 'stone') &&
              building.buildingType === 'mining_camp');
        if (acceptsResource) candidates.push(building);
      }
      this.returnDropOffReadyKeys.add(cacheKey);
    }

    return candidates;
  }

  private getNearestResourceDeliveryDropOff(
    faction: FactionId,
    node: Pick<ResourceNode, 'id' | 'resourceType' | 'x' | 'z'>,
    isNaval: boolean,
  ): BuildingEntity | null {
    const candidates = this.getResourceDropOffCandidates(faction, node.resourceType, isNaval);
    const cacheKey = `${faction}:${isNaval ? 'naval' : node.resourceType}:${node.id}`;
    if (this.economyDeliveryNearestDropOffByKey.has(cacheKey)) {
      const cached = this.economyDeliveryNearestDropOffByKey.get(cacheKey) ?? null;
      // A cached miss remains valid while the candidate roster is unchanged.
      // New depots invalidate this map via the roster stamp or construction completion.
      if (!cached) return null;

      const cachedType = cached.buildingType;
      const cachedStillEligible =
        cached.hp > 0 &&
        cached.isConstructed &&
        cached.faction === faction &&
        Number.isFinite(cached.x) &&
        Number.isFinite(cached.z) &&
        (isNaval
          ? cachedType === 'dock'
          : cachedType === 'town_center' ||
            (node.resourceType === 'food' &&
              (cachedType === 'dock' || cachedType === 'granary' || cachedType === 'farm')) ||
            (node.resourceType === 'wood' && cachedType === 'lumber_camp') ||
            ((node.resourceType === 'gold' || node.resourceType === 'stone') &&
              cachedType === 'mining_camp'));
      if (cachedStillEligible) return cached;
    }

    const nearest = selectNearestResourceDropOffBuilding(
      candidates,
      faction,
      node.resourceType,
      isNaval,
      node.x,
      node.z,
    );
    this.economyDeliveryNearestDropOffByKey.set(cacheKey, nearest);
    return nearest;
  }

  private estimateResourceDeliveryTravelDistance(
    faction: FactionId,
    worker: { unitDef: UnitEntity['unitDef']; x: number; z: number },
    node: Pick<ResourceNode, 'id' | 'resourceType' | 'subtype' | 'x' | 'z'>
  ): number | null {
    const isNaval = !!worker.unitDef.isNaval || worker.unitDef.id === 'fishing_boat';
    const resourceType = node.resourceType;
    // The candidate list is cached per faction/resource, then the nearest
    // depot is cached per resource node until a new depot completes or the
    // previously selected building becomes invalid.
    const nearest = this.getNearestResourceDeliveryDropOff(faction, node, isNaval);
    if (!nearest) return null;

    const grid = isNaval ? this.getWaterNavGrid() : this.getNavGrid();
    let cache = this.economyDeliveryRouteCache.get(grid);
    if (!cache) {
      cache = new Map<string, number>();
      this.economyDeliveryRouteCache.set(grid, cache);
    }
    const cacheKey = `${node.id}:${nearest.id}:${isNaval ? 'water' : 'land'}`;
    const cached = cache.get(cacheKey);
    if (cached !== undefined) return cached;

    const nodeRadius = getResourceColliderRadius(node.resourceType, node.subtype);
    const gatherRange =
      node.subtype === 'deep_fish'
        ? Math.max(5.5, nodeRadius + 4.4)
        : node.subtype === 'shore_fish'
          ? Math.max(3.6, nodeRadius + 2.65)
          : nodeRadius + 1.35;
    const depositRange = Math.max(
      2.6,
      getBuildingCollisionRadius(nearest) + (nearest.buildingType === 'dock' ? 3.6 : 1.85)
    );
    const dx = nearest.x - node.x;
    const dz = nearest.z - node.z;
    const centerDistance = Math.hypot(dx, dz);
    if (centerDistance <= gatherRange + depositRange || centerDistance <= 0.001) {
      cache.set(cacheKey, 0);
      return 0;
    }

    // Path from the actual harvesting interaction ring to the actual drop-off
    // interaction ring, rather than center-to-center distance. A* therefore
    // includes terrain, buildings, walls, bridges and naval/land route rules.
    const dirX = dx / centerDistance;
    const dirZ = dz / centerDistance;
    const startX = node.x + dirX * gatherRange;
    const startZ = node.z + dirZ * gatherRange;
    const goalX = nearest.x - dirX * depositRange;
    const goalZ = nearest.z - dirZ * depositRange;
    const points = findPath(startX, startZ, goalX, goalZ, grid, this.pathfindingScratch);
    let routeDistance = 0;
    let previous = { x: startX, z: startZ };
    for (const point of points) {
      routeDistance += getDistance(previous.x, previous.z, point.x, point.z);
      previous = point;
    }
    const result = Number.isFinite(routeDistance) ? Math.max(0, routeDistance) : centerDistance - gatherRange - depositRange;
    cache.set(cacheKey, result);
    return result;
  }

  public getFactionResourceTelemetry(faction?: FactionId): FactionResourceTelemetry {
    const f = faction || this.humanPlayerId;
    const hasOath = (this.starOathUntil[f] || 0) > this.simTime;
    // Reuse the engine-owned resource-node index; telemetry is queried by HUD
    // renders and should not rebuild an ID map across the full node roster.
    this.rebuildResourceNodeLookup();
    return computeFactionResourceTelemetry(
      f,
      this.units,
      this.resourceNodes,
      this.contestedPoints,
      this.getResearchedTechs(f),
      hasOath,
      (worker, node) => this.estimateResourceDeliveryTravelDistance(f, worker, node),
      this.resourceNodeLookupById,
    );
  }

  public assignAllIdleWorkersToNode(nodeId: string): number {
    const node = this.getResourceNodeById(nodeId);
    if (!node || node.amount <= 0) return 0;
    const idleWorkers = this.units.filter(
      (u) =>
        this.isHumanControlled(u.faction) &&
        u.hp > 0 &&
        u.unitDef.category === 'worker' &&
        u.state === 'idle' &&
        !u.garrisonedInBuildingId &&
        canUnitGatherNode(u.unitDef, node)
    );
    if (idleWorkers.length === 0) {
      sound.playInvalid();
      return 0;
    }
    this.selectedUnitIds = idleWorkers.map((u) => u.id);
    this.issueGatherOrder(nodeId);
    this.onSelectionChange?.();
    return idleWorkers.length;
  }

  public selectNextResourceOfType(type: ResourceType, fromNodeId?: string): ResourceNode | null {
    const pool = this.resourceNodes.filter((n) => n.resourceType === type && n.amount > 0);
    if (pool.length === 0) return null;
    const curIdx = fromNodeId ? pool.findIndex((n) => n.id === fromNodeId) : -1;
    const next = pool[(curIdx + 1) % pool.length];
    this.selectedNodeId = next.id;
    this.selectedBuildingId = null;
    this.selectedUnitIds = [];
    this.selectedContestedPointId = null;
    this.cameraTarget.set(next.x, 0, next.z);
    this.cameraDesiredTarget = null;
    this.updateCameraPosition();
    sound.playSelect();
    this.onSelectionChange?.();
    return next;
  }

  public getOrCreateFarmFoodNode(building: BuildingEntity): ResourceNode | null {
    if (building.buildingType !== 'farm' || !building.isConstructed) return null;
    let node = this.resourceNodes.find(
      (n) =>
        n.resourceType === 'food' &&
        n.amount > 0 &&
        (n.id === `food_${building.id}` || isInsideRadius2D(n.x, n.z, building.x, building.z, 2.5))
    );
    if (!node) {
      node = this.addResourceNode(`food_${building.id}`, 'food', building.x, building.z, 2500, true, 'farm');
    }
    return node;
  }

  private refreshFarmCropDepletionVisual(node: ResourceNode): void {
    if (node.subtype !== 'farm') return;

    const bucket = Math.ceil((node.amount / Math.max(1, node.maxAmount)) * 20);
    if ((node as any)._lastFarmCropBucket === bucket) return;
    (node as any)._lastFarmCropBucket = bucket;

    const farmId = node.id.startsWith('food_') ? node.id.slice(5) : '';
    const exactFarm = farmId ? this.getBuildingById(farmId) : undefined;
    let farm = exactFarm?.buildingType === 'farm' ? exactFarm : undefined;
    if (!farm) {
      let nearestDistanceSquared = Number.POSITIVE_INFINITY;
      for (const candidate of this.buildings) {
        if (candidate.buildingType !== 'farm' || !(candidate.hp > 0)) continue;
        const dx = candidate.x - node.x;
        const dz = candidate.z - node.z;
        const distanceSquared = dx * dx + dz * dz;
        if (distanceSquared < nearestDistanceSquared) {
          nearestDistanceSquared = distanceSquared;
          farm = candidate;
        }
      }
    }
    if (!farm) return;

    const farmMesh = this.buildingMeshes.get(farm.id);
    if (farmMesh) updateFarmCropVisual(farmMesh, node.amount, node.maxAmount);
  }

  public spawnCommandIndicator(x: number, z: number, kind: 'move' | 'attack' | 'gather' | 'build' | 'rally') {
    const colorMap = {
      move: 0x4ade80,
      attack: 0xef4444,
      gather: 0xfbbf24,
      build: 0x38bdf8,
      rally: 0xf59e0b,
    };
    const mesh = createCommandRingMesh(colorMap[kind]);
    mesh.position.set(x, 0.06, z);
    this.scene.add(mesh);
    this.commandIndicators.push({ mesh, age: 0, maxAge: 0.65 });
  }

  // ------------------ PLAYER COMMANDS & CONTROL GROUPS ------------------

  public assignControlGroup(groupNum: number, append = false) {
    if (groupNum < 1 || groupNum > 9) return;
    const validIds = this.selectedUnitIds.filter((uid) => {
      const u = this.getUnitById(uid);
      return !!u && u.hp > 0 && this.isHumanControlled(u.faction);
    });
    if (validIds.length === 0) return;

    this.controlGroups = updateControlGroup(this.controlGroups, groupNum, validIds, append);
    sound.playSelect();
    const first = this.getUnitById(validIds[0]);
    if (first) {
      this.addFloatingText(
        first.x,
        2.8,
        first.z,
        append ? `➕ 已編入第 ${groupNum} 隊列 (${this.controlGroups[groupNum].length})` : `🔢 編組第 ${groupNum} 隊列 (${this.controlGroups[groupNum].length})`,
        '#fbbf24'
      );
    }
    this.onSelectionChange?.();
  }

  public addUnitIdsToControlGroup(groupNum: number, unitIds: string[]) {
    if (groupNum < 1 || groupNum > 9 || unitIds.length === 0) return;
    this.controlGroups = updateControlGroup(this.controlGroups, groupNum, unitIds, true);
    sound.playSelect();
    this.onSelectionChange?.();
  }

  public setCameraFocus(x: number, z: number) {
    this.cameraDesiredTarget = new THREE.Vector3(
      Math.max(-84, Math.min(84, x)),
      0,
      Math.max(-84, Math.min(84, z))
    );
  }

  public spawnShockwaveRing(x: number, z: number, colorHex: number, maxScale = 4.5) {
    const geo = new THREE.RingGeometry(0.4, 0.72, 28);
    geo.rotateX(-Math.PI / 2);
    const mat = new THREE.MeshBasicMaterial({
      color: colorHex,
      transparent: true,
      opacity: 0.9,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(x, 0.14, z);
    this.scene.add(mesh);
    this.shockwaveRings.push({ mesh, age: 0, maxAge: 0.55, maxScale });
  }

  public awardUnitXp(unit: UnitEntity, gainedXp: number) {
    if (!unit || unit.hp <= 0 || gainedXp <= 0) return;
    if (!canUnitGainXp(unit.unitDefId, this.getCivilizationForFaction(unit.faction))) return;

    const prevLvl = unit.level || 1;
    const res = computeUnitXpGain(unit.xp || 0, prevLvl, gainedXp);
    unit.xp = res.xp;
    unit.level = res.level;

    if (res.levelsGained > 0) {
      for (let i = 0; i < res.levelsGained; i++) {
        unit.maxHp = Math.round(unit.maxHp * 1.14);
        unit.hp = Math.min(unit.maxHp, unit.hp + Math.round(unit.maxHp * 0.3));
        unit.unitDef.stats.attack = Math.round(unit.unitDef.stats.attack * 1.12 + 2);
        unit.unitDef.stats.defense += 1;
        if (unit.unitDef.specialAbility) {
          unit.unitDef.specialAbility.potency = Math.round(unit.unitDef.specialAbility.potency * 1.18);
        }
      }
      this.spawnParticleBurst(unit.x, 1.4, unit.z, 'gold', 12);
      this.spawnShockwaveRing(unit.x, unit.z, 0xfbbf24, 3.4);
      this.addFloatingText(unit.x, 2.7, unit.z, `⭐ 覺醒 Lv.${res.level} ${getLevelTitle(res.level)}！`, '#facc15');
      if (this.isHumanControlled(unit.faction)) {
        sound.playAgeUp();
        this.onSelectionChange?.();
      }
    }
  }

  public startResearch(buildingId: string, techId: string): boolean {
    const bldg = this.getBuildingById(buildingId);
    if (!bldg || !bldg.isConstructed || bldg.activeTechId) return false;

    const tech = findTechDef(techId);
    if (!tech) return false;
    if (tech.buildingType !== bldg.buildingType) return false;
    if (this.buildings.some((other) => other.faction === bldg.faction && other.activeTechId === techId)) return false;

    const researched = this.getResearchedTechs(bldg.faction);
    const age = (this.ageByFaction[bldg.faction] || 1) as AgeLevel;
    const researchCheck = canResearchTech(tech, researched, age);
    if (!researchCheck.ok) {
      if (this.isHumanControlled(bldg.faction) && researchCheck.reason) {
        sound.playInvalid();
        this.addFloatingText(bldg.x, 3.0, bldg.z, `🔒 ${researchCheck.reason}`, '#f59e0b');
      }
      return false;
    }

    const res = this.getResourcesForFaction(bldg.faction);
    if (!canAfford(res, tech.cost)) return false;

    this.resourcesByFaction[bldg.faction] = deductCost(res, tech.cost);
    this.syncHumanResourcesAlias();
    if (this.isHumanControlled(bldg.faction)) {
      this.onResourcesChange?.(this.playerResources);
      sound.playConstruct();
    }

    bldg.activeTechId = techId;
    bldg.researchProgress = 0;
    this.onSelectionChange?.();
    return true;
  }

  private applyCompletedTech(faction: FactionId, tech: TechDefinition) {
    if (!this.researchedTechsByFaction[faction]) {
      this.researchedTechsByFaction[faction] = [];
    }
    if (!this.researchedTechsByFaction[faction].includes(tech.id)) {
      this.researchedTechsByFaction[faction].push(tech.id);
      invalidateResourceGatherTechMultiplierCache(this.resourceGatherTechMultiplierCache, faction);
    }

    const cooldownMult = tech.effect.cooldownMultiplier || 1;
    if (cooldownMult !== 1) {
      this.units.forEach((u) => {
        if (u.faction !== faction || u.hp <= 0) return;
        if (tech.targetCategories && !tech.targetCategories.includes(u.unitDef.category)) return;
        if (u.unitDef.specialAbility) {
          u.unitDef.specialAbility.cooldown = Math.max(3, Math.round(u.unitDef.specialAbility.cooldown * cooldownMult));
        }
      });
    }

    this.refreshFactionUnitStats(faction);

    if (tech.effect.buildingHpMultiplier) {
      const bHpMult = tech.effect.buildingHpMultiplier;
      this.buildings.forEach((b) => {
        if (b.faction !== faction || b.hp <= 0) return;
        const oldMax = b.maxHp;
        b.maxHp = Math.round(b.maxHp * bHpMult);
        b.hp = Math.min(b.maxHp, b.hp + Math.max(0, b.maxHp - oldMax));
      });
    }

    this.refreshFactionUnitMeshes(faction);
    if (this.isHumanControlled(faction)) {
      sound.playAgeUp();
      this.addFloatingText(
        this.cameraTarget.x,
        4.0,
        this.cameraTarget.z,
        `🔬 科技完成：${tech.name} (${tech.effectLabel})`,
        '#38bdf8'
      );
    }
    const researchedBldg = this.buildings.find((b) => b.faction === faction && b.buildingType === tech.buildingType);
    if (researchedBldg) {
      this.spawnParticleBurst(researchedBldg.x, 2.2, researchedBldg.z, 'spark', 10);
      this.spawnShockwaveRing(researchedBldg.x, researchedBldg.z, 0x38bdf8, researchedBldg.buildingDef.size + 1.2);
    }
    this.onStateChange?.();
  }

  private isLandPointClear(x: number, z: number, radius = 0.7): boolean {
    if (Math.abs(x) > 94 || Math.abs(z) > 94) return false;
    if (this.mapLayout) {
      if (
        isPointInTerrainObstacle(
          x,
          z,
          this.mapLayout.waterRects,
          this.mapLayout.waterDiscs,
          this.mapLayout.bridges
        )
      ) return false;
      for (const cliff of this.mapLayout.cliffDiscs) {
        if (isWithinRadius2D(x, z, cliff.x, cliff.z, cliff.radius + radius)) return false;
      }
    }
    for (const building of this.buildings) {
      if (building.hp <= 0) continue;
      const buildingRadius = getBuildingCollisionRadius(building);
      if (buildingRadius > 0 &&
        isWithinRadius2D(x, z, building.x, building.z, buildingRadius + radius)) return false;
    }
    return true;
  }

  public toggleOvooMode(buildingId: string): boolean {
    const building = this.getBuildingById(buildingId);
    if (!building || building.hp <= 0 || building.buildingType !== 'ovoo_relay') return false;
    const nextMode = building.ovooMode === 'sacred_extraction' ? 'yam_relay' : 'sacred_extraction';
    building.ovooMode = nextMode;
    this.spawnShockwaveRing(building.x, building.z, nextMode === 'yam_relay' ? 0xf59e0b : 0x38bdf8, 6.5);
    this.spawnParticleBurst(building.x, 2, building.z, 'spark', 12);
    this.addFloatingText(
      building.x, 3.8, building.z,
      nextMode === 'yam_relay' ? '🐎 驛馬軍令：加速訓練與治療騎兵' : '🗿 敖包聚靈：無損採礦與靈箭防衛',
      nextMode === 'yam_relay' ? '#fbbf24' : '#38bdf8'
    );
    const mesh = this.buildingMeshes.get(building.id);
    if (mesh) {
      const modeColor = nextMode === 'yam_relay' ? 0xf59e0b : 0x38bdf8;
      const animCrystals = mesh.userData.animCrystals as Array<{ obj: THREE.Object3D }> | undefined;
      animCrystals?.forEach((entry) => {
        const material = (entry.obj as THREE.Mesh).material as THREE.MeshBasicMaterial | undefined;
        material?.color?.setHex(modeColor);
      });
      const aura = mesh.userData.activeAuraRing as THREE.Mesh | undefined;
      if (aura && !Array.isArray(aura.material)) (aura.material as THREE.MeshBasicMaterial).color.setHex(modeColor);
    }
    this.onSelectionChange?.();
    return true;
  }

  public triggerOvooWarHorn(buildingId: string): boolean {
    const building = this.getBuildingById(buildingId);
    if (!building || building.hp <= 0 || !building.isConstructed || building.buildingType !== 'ovoo_relay' || (building.ovooHornCooldown || 0) > 0) return false;
    building.ovooHornCooldown = 45;
    this.spawnShockwaveRing(building.x, building.z, 0xf59e0b, 16);
    this.spawnParticleBurst(building.x, 2.4, building.z, 'ember', 24);
    this.spawnParticleBurst(building.x, 2.8, building.z, 'spark', 16);
    let buffed = 0;
    for (const ally of this.units) {
      if (ally.hp <= 0 || ally.garrisonedInBuildingId || this.isHostile(building, ally)) continue;
      if (isBeyondRadius2D(building.x, building.z, ally.x, ally.z, 16)) continue;
      ally.buffSpeedUntil = Math.max(ally.buffSpeedUntil || 0, this.simTime + 8);
      ally.buffAttackRateUntil = Math.max(ally.buffAttackRateUntil || 0, this.simTime + 8);
      buffed++;
    }
    this.addFloatingText(building.x, 4.4, building.z, `🔥 長生天狼煙（${buffed} 軍受鼓舞）`, '#fde047');
    this.onSelectionChange?.();
    return true;
  }

  private creditMongolRaidTribute(
    attacker: UnitEntity | undefined,
    victimType: 'unit' | 'building',
    isKillOrRaze: boolean,
  ): void {
    if (!attacker || this.getCivilizationForFaction(attacker.faction) !== 'mongol') return;
    const multiplier = this.getResearchedTechs(attacker.faction).includes('mon_sulde_banner') ? 1.5 : 1;
    let gold = 0;
    let food = 0;
    if (victimType === 'unit') {
      if (!isKillOrRaze) return;
      gold = Math.round(12 * multiplier);
      food = Math.round(8 * multiplier);
    } else if (isKillOrRaze) {
      gold = Math.round(35 * multiplier);
      food = Math.round(25 * multiplier);
    } else {
      const lastTime = (attacker as any)._lastRaidTributeTime || -99;
      if (this.simTime - lastTime < 3) return;
      (attacker as any)._lastRaidTributeTime = this.simTime;
      gold = Math.round(4 * multiplier);
      food = Math.round(3 * multiplier);
    }
    const resources = this.getResourcesForFaction(attacker.faction);
    resources.gold += gold;
    resources.food += food;
    this.syncHumanResourcesAlias();
    if (this.isHumanControlled(attacker.faction)) {
      this.onResourcesChange?.(this.playerResources);
      if (isKillOrRaze || gold >= 6) this.addFloatingText(attacker.x, 2.7, attacker.z, `+${gold}🪙 +${food}🌾 劫掠`, '#fde047');
    }
  }

  private spawnGroundZone(
    faction: FactionId,
    team: number | undefined,
    x: number,
    z: number,
    radius: number,
    duration: number,
    damagePerTick: number,
    casterId?: string,
  ): void {
    const mesh = new THREE.Group();
    mesh.position.set(x, 0.08, z);
    const outer = new THREE.Mesh(
      new THREE.RingGeometry(radius - 0.35, radius, 40),
      new THREE.MeshBasicMaterial({ color: 0x38bdf8, side: THREE.DoubleSide, transparent: true, opacity: 0.72, depthWrite: false })
    );
    outer.rotation.x = -Math.PI / 2;
    const inner = new THREE.Mesh(
      new THREE.CircleGeometry(radius * 0.96, 36),
      new THREE.MeshBasicMaterial({ color: 0x0284c7, transparent: true, opacity: 0.16, depthWrite: false })
    );
    inner.rotation.x = -Math.PI / 2;
    const pillar = new THREE.Mesh(
      new THREE.CylinderGeometry(0.45, 0.85, 5.2, 16, 1, true),
      new THREE.MeshBasicMaterial({ color: 0x7dd3fc, side: THREE.DoubleSide, transparent: true, opacity: 0.28, depthWrite: false })
    );
    pillar.position.y = 2.6;
    mesh.add(outer, inner, pillar);
    this.scene.add(mesh);
    this.groundZones.push({
      id: `gz_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      kind: 'sky_storm', faction, team, casterId, x, z, radius,
      remaining: duration, duration, tickAccum: 0.85, damagePerTick,
      slowFactor: 0.65, mesh,
    });
  }

  private updateGroundZones(dt: number): void {
    for (let i = this.groundZones.length - 1; i >= 0; i--) {
      const zone = this.groundZones[i];
      zone.remaining -= dt;
      zone.tickAccum += dt;
      zone.mesh.rotation.y += dt * 1.65;
      const pulse = 0.96 + Math.sin(this.simTime * 8 + i) * 0.05;
      zone.mesh.scale.set(pulse, 1, pulse);
      if (zone.tickAccum >= 1) {
        zone.tickAccum -= 1;
        this.spawnParticleBurst(
          zone.x + (Math.random() - 0.5) * zone.radius * 0.9, 2.2,
          zone.z + (Math.random() - 0.5) * zone.radius * 0.9, 'spark', 8
        );
        for (const enemy of this.units) {
          if (enemy.hp <= 0 || enemy.garrisonedInBuildingId ||
            !areHostile({ faction: zone.faction, team: zone.team }, enemy) ||
            isBeyondRadius2D(zone.x, zone.z, enemy.x, enemy.z, zone.radius)) continue;
          const damage = Math.max(6, Math.round(zone.damagePerTick - enemy.unitDef.stats.defense * 0.2));
          enemy.hp -= damage;
          enemy.lastDamagedTime = performance.now();
          enemy.hitFlashTimer = 0.1;
          enemy.slowUntil = this.simTime + 1.35;
          enemy.slowFactor = zone.slowFactor;
          this.addFloatingText(enemy.x, 2.2, enemy.z, `⚡-${damage}`, '#38bdf8');
          if (enemy.hp <= 0 && zone.casterId) {
            const caster = this.getUnitById(zone.casterId);
            if (caster) {
              caster.kills++;
              this.awardUnitXp(caster, 35);
              this.creditMongolRaidTribute(caster, 'unit', true);
            }
          }
        }
      }
      if (zone.remaining <= 0) {
        this.scene.remove(zone.mesh);
        zone.mesh.traverse((object) => {
          const mesh = object as THREE.Mesh;
          if (!mesh.isMesh) return;
          mesh.geometry.dispose();
          if (Array.isArray(mesh.material)) mesh.material.forEach((material) => material.dispose());
          else mesh.material.dispose();
        });
        this.groundZones.splice(i, 1);
      }
    }
  }

  public activateUnitAbility(unit: UnitEntity): boolean {
    if (!unit || unit.hp <= 0 || !unit.unitDef.specialAbility || unit.abilityCooldown > 0) return false;
    const ab = unit.unitDef.specialAbility;
    const researched = this.getResearchedTechs(unit.faction);
    let cdMult = 1;
    researched.forEach((tId) => {
      const t = findTechDef(tId);
      if (t?.effect.cooldownMultiplier) cdMult *= t.effect.cooldownMultiplier;
    });
    unit.abilityCooldown = Math.max(3, ab.cooldown * cdMult);

    const gScale = this.getSpatialAudioScale(unit.x, unit.z);
    if (ab.type === 'heal') {
      sound.playConstruct(gScale);
      this.spawnShockwaveRing(unit.x, unit.z, 0x34d399, 6.5);
      this.spawnParticleBurst(unit.x, 1.3, unit.z, 'leaf', 14);
      let healedCount = 0;
      this.units.forEach((ally) => {
        if (ally.hp > 0 && !this.isHostile(unit, ally) && isWithinRadius2D(unit.x, unit.z, ally.x, ally.z, 8.5)) {
          ally.hp = Math.min(ally.maxHp, ally.hp + ab.potency);
          healedCount++;
        }
      });
      // 古樹：癒合時藤蔓纏足——附近敵軍短暫大幅降速
      if (unit.unitDef.factionPack === 'fantasy' || unit.unitDefId.includes('paladin') || unit.unitDefId.includes('treant')) {
        this.spawnParticleBurst(unit.x, 0.6, unit.z, 'leaf', 10);
        this.units.forEach((enemy) => {
          if (enemy.hp <= 0 || !this.isHostile(unit, enemy)) return;
          if (isBeyondRadius2D(unit.x, unit.z, enemy.x, enemy.z, 9)) return;
          (enemy as any)._rootSlowUntil = this.simTime + 4.5;
        });
        this.addFloatingText(unit.x, 2.8, unit.z, `癒合·纏足`, '#86efac');
      } else {
        this.addFloatingText(unit.x, 2.8, unit.z, `治療 ${healedCount}`, '#34d399');
      }
    } else if (ab.type === 'haste') {
      if (gScale > 0.15) sound.playOrder();
      this.spawnShockwaveRing(unit.x, unit.z, 0xfbbf24, 5.5);
      this.spawnParticleBurst(unit.x, 1.0, unit.z, 'spark', 12);
      this.units.forEach((ally) => {
        if (ally.hp > 0 && !this.isHostile(unit, ally) && isWithinRadius2D(unit.x, unit.z, ally.x, ally.z, 7.5)) {
          ally.buffSpeedUntil = this.simTime + 6.0;
          ally.buffDefenseBonus = Math.max(ally.buffDefenseBonus || 0, 2);
        }
      });
      // 忍界煙幕：清除附近敵方對己方的鎖定
      if (unit.unitDef.factionPack === 'anime' || unit.unitDefId.includes('ninja')) {
        this.spawnParticleBurst(unit.x, 1.4, unit.z, 'smoke', 16);
        this.units.forEach((enemy) => {
          if (enemy.hp <= 0 || !this.isHostile(unit, enemy)) return;
          if (isBeyondRadius2D(unit.x, unit.z, enemy.x, enemy.z, 10)) return;
          if (enemy.targetEntityId) {
            const locked = this.getUnitById(enemy.targetEntityId);
            if (locked && locked.faction === unit.faction) {
              enemy.targetEntityId = undefined;
              if (enemy.state === 'attacking') enemy.state = 'idle';
            }
          }
        });
        this.addFloatingText(unit.x, 2.8, unit.z, '煙幕', '#94a3b8');
      } else {
        this.addFloatingText(unit.x, 2.8, unit.z, `⚡ ${ab.name}`, '#fbbf24');
      }
    } else if (ab.type === 'kiting_volley') {
      sound.playArrowShot(gScale);
      this.spawnShockwaveRing(unit.x, unit.z, 0xfbbf24, 3.8);
      this.spawnParticleBurst(unit.x, 1.3, unit.z, 'spark', 10);
      (unit as any)._attackSwing = 0.36;
      const targets = this.units
        .filter((enemy) => enemy.hp > 0 && !enemy.garrisonedInBuildingId &&
          this.isHostile(unit, enemy) &&
          isWithinRadius2D(unit.x, unit.z, enemy.x, enemy.z, unit.unitDef.stats.range + 4))
        .sort((a, b) => {
          const aDx = a.x - unit.x;
          const aDz = a.z - unit.z;
          const bDx = b.x - unit.x;
          const bDz = b.z - unit.z;
          return aDx * aDx + aDz * aDz - (bDx * bDx + bDz * bDz);
        })
        .slice(0, 3);
      for (const enemy of targets) {
        enemy.armorShredUntil = this.simTime + 6;
        enemy.armorShredAmount = 3;
        this.spawnProjectile(
          unit.x, 1.45, unit.z, enemy.id, 'arrow',
          Math.round(unit.unitDef.stats.attack * 0.85 + ab.potency), '#fbbf24', unit.id
        );
      }
      this.addFloatingText(unit.x, 2.9, unit.z, targets.length ? `🏹 連環破甲箭（${targets.length}）` : '🏹 蓄勢待發', '#fbbf24');
    } else if (ab.type === 'trample_charge') {
      sound.playOrder();
      let nearest: UnitEntity | null = null;
      let nearestDistance = 12;
      for (const enemy of this.units) {
        if (enemy.hp <= 0 || enemy.garrisonedInBuildingId || !this.isHostile(unit, enemy)) continue;
        const distance = getDistance(unit.x, unit.z, enemy.x, enemy.z);
        if (distance < nearestDistance) { nearest = enemy; nearestDistance = distance; }
      }
      const yaw = (unit as any)._desiredYaw || 0;
      let dirX = Math.sin(yaw), dirZ = Math.cos(yaw);
      if (nearest && nearestDistance > 0.25) {
        dirX = (nearest.x - unit.x) / nearestDistance;
        dirZ = (nearest.z - unit.z) / nearestDistance;
      }
      const destX = unit.x + dirX * 3.8;
      const destZ = unit.z + dirZ * 3.8;
      if (this.isLandPointClear(destX, destZ, 0.7)) {
        unit.x = destX;
        unit.z = destZ;
      }
      (unit as any)._attackSwing = 0.42;
      this.spawnShockwaveRing(unit.x, unit.z, 0xf59e0b, 5);
      this.spawnParticleBurst(unit.x, 0.8, unit.z, 'dust', 16);
      this.spawnParticleBurst(unit.x, 1.1, unit.z, 'spark', 10);
      let hitCount = 0;
      for (const enemy of this.units) {
        if (enemy.hp <= 0 || enemy.garrisonedInBuildingId || !this.isHostile(unit, enemy) ||
          isBeyondRadius2D(unit.x, unit.z, enemy.x, enemy.z, 4.6)) continue;
        const damage = getUnitVsUnitDamage(
          ab.potency + Math.round(unit.unitDef.stats.attack * 0.8), enemy, false,
          this.simTime, unit.unitDef.stats.bonusVsCategory
        );
        enemy.hp -= damage;
        enemy.lastDamagedTime = performance.now();
        enemy.hitFlashTimer = 0.12;
        enemy.recoilTimer = 0.18;
        enemy.slowUntil = this.simTime + 3;
        enemy.slowFactor = 0.65;
        const dist = Math.max(0.1, getDistance(unit.x, unit.z, enemy.x, enemy.z));
        const pushX = enemy.x + ((enemy.x - unit.x) / dist) * 1.1;
        const pushZ = enemy.z + ((enemy.z - unit.z) / dist) * 1.1;
        if (this.isLandPointClear(pushX, pushZ, 0.6)) { enemy.x = pushX; enemy.z = pushZ; }
        this.addFloatingText(enemy.x, 2.3, enemy.z, `-${damage} 踐踏`, '#f59e0b');
        hitCount++;
        if (enemy.hp <= 0) {
          unit.kills++;
          this.awardUnitXp(unit, 35);
          this.creditMongolRaidTribute(unit, 'unit', true);
        }
      }
      if (hitCount > 0) {
        const heal = Math.min(36, hitCount * 8);
        unit.hp = Math.min(unit.maxHp, unit.hp + heal);
        this.addFloatingText(unit.x, 3, unit.z, `🐎 怯薛衝鋒 +${heal}HP`, '#fbbf24');
      } else {
        this.addFloatingText(unit.x, 2.9, unit.z, '🐎 戰馬突擊', '#fbbf24');
      }
    } else if (ab.type === 'sky_storm') {
      sound.playMagicShot(gScale);
      let x = unit.x, z = unit.z;
      let nearest: UnitEntity | null = null;
      let distance = unit.unitDef.stats.range + 4;
      for (const enemy of this.units) {
        if (enemy.hp <= 0 || enemy.garrisonedInBuildingId || !this.isHostile(unit, enemy)) continue;
        const d = getDistance(unit.x, unit.z, enemy.x, enemy.z);
        if (d < distance) { nearest = enemy; distance = d; }
      }
      if (nearest) { x = nearest.x; z = nearest.z; }
      else if (unit.targetX !== undefined && unit.targetZ !== undefined &&
        isWithinRadius2D(unit.x, unit.z, unit.targetX, unit.targetZ, unit.unitDef.stats.range + 4)) {
        x = unit.targetX; z = unit.targetZ;
      }
      this.spawnGroundZone(unit.faction, unit.team, x, z, 5.5, 5, ab.potency, unit.id);
      this.spawnParticleBurst(x, 1.5, z, 'spark', 18);
      this.addFloatingText(x, 3.2, z, '🌩️ 長生天雷暴', '#38bdf8');
    } else {
      // 'whirlwind' or 'ki_burst' AOE burst
      sound.playMagicShot(gScale);
      const ringColor = ab.type === 'ki_burst' ? 0x38bdf8 : 0xef4444;
      this.spawnShockwaveRing(unit.x, unit.z, ringColor, 6.0);
      this.spawnParticleBurst(unit.x, 1.2, unit.z, 'spark', 18);
      (unit as any)._attackSwing = 0.45;

      let hitCount = 0;
      this.units.forEach((enemy) => {
        if (enemy.hp <= 0 || !this.isHostile(unit, enemy)) return;
        if (isWithinRadius2D(unit.x, unit.z, enemy.x, enemy.z, 6.0)) {
          const dmg = calculateDamage(ab.potency + Math.round(unit.unitDef.stats.attack * 0.6), enemy.unitDef.stats.defense);
          enemy.hp -= dmg;
          enemy.lastDamagedTime = performance.now();
          enemy.hitFlashTimer = 0.1;
          enemy.recoilTimer = 0.16;
          this.addFloatingText(enemy.x, 2.4, enemy.z, `-${dmg} 奧義`, '#f43f5e');
          hitCount++;
          if (enemy.hp <= 0) {
            unit.kills++;
            this.awardUnitXp(unit, 35);
          }
        }
      });
      this.buildings.forEach((b) => {
        if (b.hp <= 0 || !this.isHostile(unit, b)) return;
        if (isWithinRadius2D(unit.x, unit.z, b.x, b.z, 6.0 + getBuildingCollisionRadius(b))) {
          const dmg = Math.max(10, Math.round(ab.potency * 0.8));
          applyBuildingDamage(b, dmg);
          if (b.hp <= 0 && b.buildingDef.isWall) this.wallEndpointIndexDirty = true;
          b.hitFlashTimer = 0.08;
        }
      });
      this.addFloatingText(unit.x, 3.0, unit.z, `💥 ${ab.name} (${hitCount} 目標)`, ab.type === 'ki_burst' ? '#38bdf8' : '#fb923c');
    }

    this.awardUnitXp(unit, 12);
    return true;
  }

  public activateSelectedUnitsAbility(): number {
    let triggered = 0;
    this.selectedUnitIds.forEach((uid) => {
      const u = this.getUnitById(uid);
      if (u && this.isHumanControlled(u.faction) && this.activateUnitAbility(u)) {
        triggered++;
      }
    });
    if (triggered > 0) this.onSelectionChange?.();
    return triggered;
  }

  public stopSelectedUnits() {
    const units = this.selectedUnitIds
      .map((uid) => this.getUnitById(uid))
      .filter((u): u is UnitEntity => !!u && u.hp > 0 && this.isHumanControlled(u.faction));
    if (units.length === 0) return;

    this.pendingCommandMode = 'normal';
    units.forEach((u) => {
      u.targetEntityId = undefined;
      u.targetResourceNodeId = undefined;
      u.targetBuildingId = undefined;
      u.attackMoveGoal = null;
      this.clearFormationMovement(u);
      u.wallPatrolRoute = undefined;
      u.wallPatrolIndex = undefined;
      u.waypoints = undefined;
      u.pathGoal = undefined;
      setUnitVelocity(u, 0, 0);
      u.state = 'idle';
      u.currentActionText = '🛑 停止待命';
    });
    sound.playSelect();
    this.onSelectionChange?.();
  }


  public boardTransport(boat: UnitEntity, passengers: UnitEntity[]) {
    if (boat.unitDefId !== 'transport_boat' || boat.hp <= 0) return;
    if (!boat.transportCargoIds) boat.transportCargoIds = [];
    const cap = boat.unitDef.stats.carryCapacity || 5;
    let loaded = 0;
    for (const u of passengers) {
      if (boat.transportCargoIds.length >= cap) break;
      if (u.id === boat.id || u.unitDef.isNaval) continue;
      if (u.unitDef.category === 'siege') continue;
      if (isBeyondRadius2D(u.x, u.z, boat.x, boat.z, 18)) {
        // Walk toward boat first
        u.targetX = boat.x;
        u.targetZ = boat.z;
        u.targetEntityId = boat.id;
        u.state = 'moving';
        u.currentActionText = '登船中';
        continue;
      }
      if (boat.transportCargoIds.includes(u.id)) continue;
      boat.transportCargoIds.push(u.id);
      u.garrisonedInBuildingId = `transport:${boat.id}`;
      u.state = 'idle';
      setUnitVelocity(u, 0, 0);
      const mesh = this.unitMeshes.get(u.id);
      if (mesh) mesh.visible = false;
      loaded++;
    }
    if (loaded > 0) {
      sound.playOrder();
      this.addFloatingText(boat.x, 2.6, boat.z, `登船 ${boat.transportCargoIds.length}/${cap}`, '#38bdf8');
      this.onSelectionChange?.();
    }
  }

  public unloadSelectedTransports() {
    const boats = this.selectedUnitIds
      .map((id) => this.getUnitById(id))
      .filter((u): u is UnitEntity => !!u && u.unitDefId === 'transport_boat' && (u.transportCargoIds?.length || 0) > 0);
    boats.forEach((b) => this.unloadTransport(b));
  }

  public unloadTransport(boat: UnitEntity) {
    if (!boat.transportCargoIds || boat.transportCargoIds.length === 0) return;
    const ids = [...boat.transportCargoIds];
    boat.transportCargoIds = [];
    (boat as any)._unloadOnArrive = false;
    ids.forEach((uid, idx) => {
      const u = this.getUnitById(uid);
      if (!u) return;
      u.garrisonedInBuildingId = undefined;
      const ang = (idx / Math.max(1, ids.length)) * Math.PI * 2;
      let ux = boat.x + Math.cos(ang) * 2.8;
      let uz = boat.z + Math.sin(ang) * 2.8;
      // Nudge inland if spawn is in water
      const layout = this.mapLayout;
      if (layout) {
        for (let step = 0; step < 6; step++) {
          const wet = isPointInTerrainObstacle(ux, uz, layout.waterRects, layout.waterDiscs, layout.bridges);
          if (!wet) break;
          const len = Math.hypot(ux, uz) || 1;
          ux -= (ux / len) * 1.2;
          uz -= (uz / len) * 1.2;
        }
      }
      u.x = ux;
      u.z = uz;
      u.state = 'idle';
      u.currentActionText = '登陸';
      u.targetEntityId = undefined;
      u.waypoints = undefined;
      const mesh = this.unitMeshes.get(u.id);
      if (mesh) {
        mesh.visible = true;
        mesh.position.set(u.x, 0, u.z);
      }
    });
    this.addFloatingText(boat.x, 2.6, boat.z, `卸載 ${ids.length}`, '#4ade80');
    this.onSelectionChange?.();
  }

  public issueAttackMoveOrder(x: number, z: number, queue = false) {
    const playerUnits = this.selectedUnitIds
      .map((uid) => this.getUnitById(uid))
      .filter((u): u is UnitEntity => !!u && u.hp > 0 && this.isHumanControlled(u.faction));
    if (playerUnits.length === 0) return;

    this.pendingCommandMode = 'normal';
    sound.playAttackOrder();
    this.spawnCommandIndicator(x, z, 'attack');
    this.addFloatingText(x, 2.5, z, queue ? '⚔️ 已加入攻擊推進佇列' : '⚔️ 攻擊推進指令', '#f87171');

    const count = playerUnits.length;
    const spacing = 1.6;
    const cols = Math.ceil(Math.sqrt(count));
    playerUnits.forEach((unit, idx) => {
      const row = Math.floor(idx / cols);
      const col = idx % cols;
      const ox = (col - (cols - 1) / 2) * spacing;
      const oz = (row - Math.floor((count - 1) / cols) / 2) * spacing;
      const gx = Math.max(-95, Math.min(95, x + ox));
      const gz = Math.max(-95, Math.min(95, z + oz));

      if (queue) {
        enqueueUnitCommand(unit, { type: 'attackMove', x: gx, z: gz });
        unit.currentActionText = (unit.currentActionText || '') + ' ⋯佇列';
        return;
      }

      unit.commandQueue = undefined;
      unit.queuedGatherStopAfterDeposit = false;
      unit.targetX = gx;
      unit.targetZ = gz;
      unit.attackMoveGoal = { x: gx, z: gz };
      unit.wallPatrolRoute = undefined;
      unit.wallPatrolIndex = undefined;
      unit.targetEntityId = undefined;
      unit.targetResourceNodeId = undefined;
      unit.targetBuildingId = undefined;
      unit.waypoints = undefined;
      unit.pathGoal = undefined;
      unit.pathCooldown = 0;
      unit.state = 'moving';
      unit.currentActionText = '⚔️ 警戒推進中';
    });
    this.onSelectionChange?.();
  }
  public selectControlGroup(groupNum: number, centerCamera = false) {
    if (groupNum < 1 || groupNum > 9) return;
    const ids = (this.controlGroups[groupNum] || []).filter((uid) => {
      const unit = this.getUnitById(uid);
      return !!unit && unit.hp > 0 && this.isHumanControlled(unit.faction);
    });
    this.controlGroups[groupNum] = ids;
    if (ids.length === 0) return;

    this.selectedUnitIds = [...ids];
    this.selectedBuildingId = null;
    this.selectedNodeId = null;
    this.selectedContestedPointId = null;
    this.inspectedEntity = null;
    sound.playSelect();

    if (centerCamera) {
      const members = ids
        .map((id) => this.getUnitById(id))
        .filter((u): u is UnitEntity => !!u);
      if (members.length > 0) {
        const avgX = members.reduce((s, m) => s + m.x, 0) / members.length;
        const avgZ = members.reduce((s, m) => s + m.z, 0) / members.length;
        this.setCameraFocus(avgX, avgZ);
      }
    }

    this.onSelectionChange?.();
  }

  public selectAllMilitary(): number {
    const military = this.units.filter(
      (u) => u.hp > 0 && this.isHumanControlled(u.faction) && u.unitDef.category !== 'worker'
    );
    if (military.length === 0) return 0;
    this.selectedUnitIds = military.map((u) => u.id);
    this.selectedBuildingId = null;
    this.selectedNodeId = null;
    this.selectedContestedPointId = null;
    this.inspectedEntity = null;
    sound.playSelect();
    this.onSelectionChange?.();
    return military.length;
  }

  public selectUnitsOfSameType(unitDefId: string): number {
    const matches = this.units.filter(
      (u) => u.hp > 0 && this.isHumanControlled(u.faction) && u.unitDefId === unitDefId
    );
    if (matches.length === 0) return 0;
    this.selectedUnitIds = matches.map((u) => u.id);
    this.selectedBuildingId = null;
    this.selectedNodeId = null;
    this.selectedContestedPointId = null;
    this.inspectedEntity = null;
    sound.playSelect();
    this.onSelectionChange?.();
    return matches.length;
  }

  public cycleIdleWorker(): boolean {
    const idleWorkers = this.units.filter(
      (u) => u.hp > 0 && this.isHumanControlled(u.faction) && u.unitDef.category === 'worker' && u.state === 'idle'
    );
    if (idleWorkers.length === 0) return false;
    const worker = idleWorkers[this.idleCycleIdx % idleWorkers.length];
    this.idleCycleIdx = (this.idleCycleIdx + 1) % idleWorkers.length;
    this.selectedUnitIds = [worker.id];
    this.selectedBuildingId = null;
    this.selectedNodeId = null;
    this.selectedContestedPointId = null;
    this.inspectedEntity = null;
    this.setCameraFocus(worker.x, worker.z);
    sound.playSelect();
    this.onSelectionChange?.();
    return true;
  }

  public cycleBuildingByKind(kind: 'town_center' | 'military'): boolean {
    const humanCiv = getCivilizationConfig(this.getCivilizationForFaction(this.humanPlayerId));
    const candidates = this.buildings.filter((b) => {
      if (b.hp <= 0 || !b.isConstructed || !this.isHumanControlled(b.faction)) return false;
      if (kind === 'town_center') return b.buildingType === 'town_center';
      return (
        b.buildingType === 'barracks' ||
        b.buildingType === 'archery_range' ||
        b.buildingType === humanCiv.uniqueBuildingType ||
        b.buildingType === 'castle'
      );
    });
    if (candidates.length === 0) return false;

    let target: BuildingEntity;
    if (kind === 'town_center') {
      target = candidates[0];
    } else {
      target = candidates[this.militaryBldgCycleIdx % candidates.length];
      this.militaryBldgCycleIdx = (this.militaryBldgCycleIdx + 1) % candidates.length;
    }

    this.selectedBuildingId = target.id;
    this.selectedUnitIds = [];
    this.selectedNodeId = null;
    this.selectedContestedPointId = null;
    this.inspectedEntity = null;
    this.setCameraFocus(target.x, target.z);
    sound.playSelect();
    this.onSelectionChange?.();
    return true;
  }

  public selectContestedPoint(pointId: string, centerCamera = false): boolean {
    const point = this.contestedPoints.find((p) => p.id === pointId);
    if (!point) return false;
    this.selectedContestedPointId = point.id;
    this.selectedUnitIds = [];
    this.selectedBuildingId = null;
    this.selectedNodeId = null;
    this.inspectedEntity = null;
    if (centerCamera) {
      this.setCameraFocus(point.x, point.z);
    }
    sound.playSelect();
    this.onSelectionChange?.();
    return true;
  }

  public issueMinimapOrder(worldX: number, worldZ: number) {
    const humanUnits = this.selectedUnitIds
      .map((uid) => this.getUnitById(uid))
      .filter((u): u is UnitEntity => !!u && u.hp > 0 && this.isHumanControlled(u.faction));

    if (humanUnits.length === 0) return;

    // Check if right-clicked near any hostile unit or building on the minimap
    let closestHostile: { id: string; x: number; z: number } | null = null;
    let bestDist = 5.5;

    for (const u of this.units) {
      if (u.hp <= 0 || !this.isHostileToPlayer(u)) continue;
      const d = getDistance(worldX, worldZ, u.x, u.z);
      if (d < bestDist) {
        bestDist = d;
        closestHostile = u;
      }
    }
    if (!closestHostile) {
      for (const b of this.buildings) {
        if (b.hp <= 0 || !this.isHostileToPlayer(b)) continue;
        const d = getDistance(worldX, worldZ, b.x, b.z);
        if (d < bestDist + b.buildingDef.size * 0.5) {
          bestDist = d;
          closestHostile = b;
        }
      }
    }

    if (closestHostile) {
      this.issueAttackOrder(closestHostile.id);
      this.lastMinimapPing = {
        x: closestHostile.x,
        z: closestHostile.z,
        type: 'attack',
        time: performance.now(),
      };
      this.addFloatingText(closestHostile.x, 3.0, closestHostile.z, '⚔️ 小地圖突擊指令', '#ef4444');
    } else {
      const clampedX = Math.max(-86, Math.min(86, worldX));
      const clampedZ = Math.max(-86, Math.min(86, worldZ));
      this.issueMoveOrder(clampedX, clampedZ);
      this.lastMinimapPing = {
        x: clampedX,
        z: clampedZ,
        type: 'move',
        time: performance.now(),
      };
      this.addFloatingText(clampedX, 2.5, clampedZ, '📍 小地圖行軍', '#4ade80');
    }
    this.onSelectionChange?.();
  }

  public issueMoveOrder(x: number, z: number, queue = false) {
    const playerUnits = this.selectedUnitIds
      .map((uid) => this.getUnitById(uid))
      .filter((u): u is UnitEntity => !!u && this.isHumanControlled(u.faction))
      .sort((a, b) => a.id.localeCompare(b.id));
    if (playerUnits.length === 0) return;
    this.pendingCommandMode = 'normal';
    sound.playOrder();
    this.spawnCommandIndicator(x, z, 'move');

    const goal = {
      x: Math.max(-95, Math.min(95, x)),
      z: Math.max(-95, Math.min(95, z)),
    };

    // Transport with cargo: move then unload near destination.
    const transports = playerUnits.filter((u) => u.unitDefId === 'transport_boat');
    if (transports.length > 0 && transports.every((t) => (t.transportCargoIds?.length || 0) > 0)) {
      if (queue) {
        enqueueCommandsForUnits(transports, () => ({ type: 'move', x: goal.x, z: goal.z, unload: true }));
        transports.forEach((boat) => {
          boat.currentActionText = (boat.currentActionText || '') + ' ⋯佇列卸載';
        });
        this.onSelectionChange?.();
        return;
      }
      const nearSelf = transports.every((boat) => isInsideRadius2D(boat.x, boat.z, x, z, 5));
      if (nearSelf) {
        transports.forEach((boat) => {
          boat.commandQueue = undefined;
          boat.queuedGatherStopAfterDeposit = false;
          this.unloadTransport(boat);
        });
        return;
      }
      transports.forEach((boat) => {
        this.clearFormationMovement(boat);
        boat.commandQueue = undefined;
        boat.queuedGatherStopAfterDeposit = false;
        boat.targetX = goal.x;
        boat.targetZ = goal.z;
        boat.attackMoveGoal = null;
        boat.targetEntityId = undefined;
        boat.waypoints = undefined;
        boat.state = 'moving';
        boat.currentActionText = '卸載航向';
        (boat as any)._unloadOnArrive = true;
      });
      return;
    }

    // Combat groups use the same role lanes as AI: melee screens the front, cavalry
    // spreads to the flanks, ranged/special units stay protected, and siege remains rearward.
    const combatUnits = playerUnits.filter(
      (unit) =>
        unit.unitDef.category !== 'worker' &&
        !unit.unitDef.isNaval &&
        unit.unitDefId !== 'transport_boat',
    );
    const groupOrigin = combatUnits.length > 0
      ? {
          x: combatUnits.reduce((sum, unit) => sum + unit.x, 0) / combatUnits.length,
          z: combatUnits.reduce((sum, unit) => sum + unit.z, 0) / combatUnits.length,
        }
      : goal;
    const dx = goal.x - groupOrigin.x;
    const dz = goal.z - groupOrigin.z;
    const length = Math.hypot(dx, dz);
    const dirX = length > 0.001 ? dx / length : 1;
    const dirZ = length > 0.001 ? dz / length : 0;
    const sideX = -dirZ;
    const sideZ = dirX;
    // Centre the whole role formation on the clicked destination. The required
    // forward offset depends on the selected composition: a pure melee group is
    // shallower than a siege-heavy column.
    let cavalryFormationIndex = 0;
    const averageFormationDepth = combatUnits.length > 0
      ? combatUnits.reduce((total, unit) => {
          let depth = 9;
          if (unit.unitDef.category === 'melee') depth = 5.2;
          else if (unit.unitDef.category === 'ranged') depth = 11.2;
          else if (unit.unitDef.category === 'siege') depth = 18.5;
          else if (unit.unitDef.category === 'cavalry') {
            depth = 8.2 + Math.floor(cavalryFormationIndex / 2) * 1.4;
            cavalryFormationIndex += 1;
          }
          return total + depth;
        }, 0) / combatUnits.length
      : 0;
    const formationSpacingScale = Math.min(1.55, 1 + Math.max(0, combatUnits.length - 8) * 0.006);
    const formationAnchor = {
      x: goal.x + dirX * averageFormationDepth * formationSpacingScale,
      z: goal.z + dirZ * averageFormationDepth * formationSpacingScale,
    };
    const formationSlots = new Map(
      (combatUnits.length > 1
        ? layoutCombatFormation(combatUnits, formationAnchor)
        : []).map((slot) => [slot.unitId, slot] as const),
    );
    const groupId = combatUnits.length > 1
      ? `player:${combatUnits[0].faction}:${++this.movementGroupSequence}`
      : undefined;
    const soloCombatIds = new Set(combatUnits.length === 1 ? combatUnits.map((unit) => unit.id) : []);
    const reserveUnits = playerUnits.filter(
      (unit) => !formationSlots.has(unit.id) && !soloCombatIds.has(unit.id),
    );
    const reserveCols = Math.max(1, Math.ceil(Math.sqrt(reserveUnits.length)));

    playerUnits.forEach((unit) => {
      const slot = formationSlots.get(unit.id);
      const reserveIndex = reserveUnits.findIndex((entry) => entry.id === unit.id);
      const reserveRow = Math.floor(Math.max(0, reserveIndex) / reserveCols);
      const reserveCol = Math.max(0, reserveIndex) % reserveCols;
      const reserveSpacing = 1.7;
      const reserveLateral = (reserveCol - (reserveCols - 1) / 2) * reserveSpacing;
      const reserveDepth = 11 + reserveRow * reserveSpacing;
      const reserveTarget = combatUnits.length === 0
        ? {
            x: goal.x + reserveLateral,
            z: goal.z + (reserveRow - (Math.ceil(reserveUnits.length / reserveCols) - 1) / 2) * reserveSpacing,
          }
        : {
            x: goal.x - dirX * reserveDepth + sideX * reserveLateral,
            z: goal.z - dirZ * reserveDepth + sideZ * reserveLateral,
          };
      const target = slot
        ? { x: slot.x, z: slot.z }
        : soloCombatIds.has(unit.id)
          ? goal
          : {
              x: Math.max(-95, Math.min(95, reserveTarget.x)),
              z: Math.max(-95, Math.min(95, reserveTarget.z)),
            };

      if (queue) {
        enqueueUnitCommand(unit, { type: 'move', x: target.x, z: target.z });
        unit.currentActionText = (unit.currentActionText || '') + ' ⋯佇列';
        return;
      }

      // A direct move interrupts an unreleased swing immediately, but intentionally
      // leaves attackCooldown and post-hit recovery untouched.
      this.cancelUnitAttackWindup(unit);
      unit.commandQueue = undefined;
      unit.queuedGatherStopAfterDeposit = false;
      unit.wildlifeHuntRetreating = undefined;
      unit.moraleRoutGoal = undefined;
      unit.wallPatrolRoute = undefined;
      unit.wallPatrolIndex = undefined;
      unit.targetX = target.x;
      unit.targetZ = target.z;
      unit.attackMoveGoal = null;
      unit.targetEntityId = undefined;
      unit.targetResourceNodeId = undefined;
      unit.targetBuildingId = undefined;
      unit.waypoints = undefined;
      unit.pathGoal = undefined;
      unit.pathCooldown = 0;
      if (groupId && slot) this.assignFormationMovement(unit, groupId, groupOrigin, goal);
      else this.clearFormationMovement(unit);
      unit.state = 'moving';
      unit.currentActionText = slot
        ? `👣 陣形行軍 · ${slot.role === 'frontline' ? '前排' : slot.role === 'backline' ? '遠程' : slot.role === 'flank' ? '側翼' : slot.role === 'siege' ? '攻城' : '支援'}`
        : '👣 行軍移動中';
    });
  }

  public issueAttackOrder(targetId: string, queue = false) {
    const playerUnits = this.selectedUnitIds
      .map((uid) => this.getUnitById(uid))
      .filter((u): u is UnitEntity => !!u && u.hp > 0 && this.isHumanControlled(u.faction));
    if (playerUnits.length === 0) return;
    this.pendingCommandMode = 'normal';

    // An attack command aimed at an animal becomes a dedicated hunt order.
    const wildlifeTarget = this.getResourceNodeById(targetId);
    if (wildlifeTarget && isHuntableWildlifeSubtype(wildlifeTarget.subtype)) {
      this.issueGatherOrder(targetId, queue);
      return;
    }

    const targetUnit = this.getUnitById(targetId);
    // Board friendly transport boat
    if (
      targetUnit &&
      targetUnit.unitDefId === 'transport_boat' &&
      targetUnit.faction === playerUnits[0].faction
    ) {
      const boarders = playerUnits.filter((u) => !u.unitDef.isNaval && u.unitDef.category !== 'siege');
      if (queue) {
        enqueueCommandsForUnits(boarders, () => ({ type: 'board', targetId: targetUnit!.id }));
        boarders.forEach((unit) => {
          unit.currentActionText = (unit.currentActionText || '') + ' ⋯佇列登船';
        });
        this.onSelectionChange?.();
      } else {
        boarders.forEach((unit) => {
          unit.commandQueue = undefined;
          unit.queuedGatherStopAfterDeposit = false;
        });
        this.boardTransport(targetUnit, boarders);
      }
      return;
    }

    sound.playAttackOrder();
    const target = targetUnit || this.getBuildingById(targetId);
    if (queue) {
      if (!target || target.hp <= 0 || !this.isHostile(playerUnits[0], target)) {
        sound.playInvalid();
        return;
      }
      const queuedCount = enqueueCommandsForUnits(playerUnits, () => ({ type: 'attack', targetId }));
      if (queuedCount > 0) {
        playerUnits.forEach((unit) => {
          unit.currentActionText = (unit.currentActionText || '') + ' ⋯佇列攻擊';
        });
        this.spawnCommandIndicator(target.x, target.z, 'attack');
        this.onSelectionChange?.();
      }
      return;
    }
    if (target) {
      this.spawnCommandIndicator(target.x, target.z, 'attack');
    }

    const targetAnchor = target ? { x: target.x, z: target.z } : null;
    const combatGroups = new Map<string, UnitEntity[]>();
    for (const unit of playerUnits) {
      if (unit.unitDef.category === 'worker' || unit.unitDef.isNaval || unit.unitDefId === 'transport_boat') continue;
      const group = combatGroups.get(unit.faction) || [];
      group.push(unit);
      combatGroups.set(unit.faction, group);
    }

    playerUnits.forEach((unit) => {
      this.cancelUnitAttackWindup(unit);
      this.clearFormationMovement(unit);
      unit.commandQueue = undefined;
      unit.queuedGatherStopAfterDeposit = false;
      unit.wildlifeHuntRetreating = undefined;
      unit.moraleRoutGoal = undefined;
      unit.attackMoveGoal = null;
      unit.wallPatrolRoute = undefined;
      unit.wallPatrolIndex = undefined;
      unit.targetEntityId = targetId;
      unit.targetResourceNodeId = undefined;
      unit.targetBuildingId = undefined;
      unit.waypoints = undefined;
      unit.pathGoal = undefined;
      unit.pathCooldown = 0;
      unit.state = 'attacking';
      unit.currentActionText = '⚔️ 奔赴交戰';
    });

    if (targetAnchor) {
      for (const [faction, members] of combatGroups) {
        members.sort((a, b) => a.id.localeCompare(b.id));
        if (members.length < 2) continue;
        const origin = {
          x: members.reduce((sum, unit) => sum + unit.x, 0) / members.length,
          z: members.reduce((sum, unit) => sum + unit.z, 0) / members.length,
        };
        const groupId = `player-attack:${faction}:${++this.movementGroupSequence}`;
        members.forEach((unit) => this.assignFormationMovement(unit, groupId, origin, targetAnchor));
      }
    }
  }

  private getResourceDisplayMeta(node: ResourceNode): { icon: string; action: string; name: string } {
    switch (node.subtype || node.resourceType) {
      case 'farm':
        return { icon: '🌾', action: '耕作', name: '農田糧食' };
      case 'berry':
        return { icon: '🫐', action: '採集漿果', name: '漿果' };
      case 'hunt':
        return { icon: '🦌', action: '狩獵山羌', name: '山羌肉' };
      case 'boar':
        return { icon: '🐗', action: '圍獵野豬', name: '野豬肉' };
      case 'aurochs':
        return { icon: '🦬', action: '多人圍獵原牛', name: '原牛肉' };
      case 'shore_fish':
      case 'deep_fish':
        return { icon: '🐟', action: '捕魚', name: '魚群' };
      case 'wood':
        return { icon: '🪵', action: '伐木', name: '木材' };
      case 'gold':
        return { icon: '🪙', action: '採金', name: '黃金' };
      case 'stone':
        return { icon: '🪨', action: '採石', name: '石料' };
      case 'food':
        return { icon: '🍎', action: '採集糧食', name: '糧食' };
      default:
        return { icon: '📦', action: '採集資源', name: '資源' };
    }
  }

  public issueGatherOrder(nodeId: string, queue = false) {
    const node = this.getResourceNodeById(nodeId);
    if (!node) return;

    const selectedUnits = this.selectedUnitIds
      .map((id) => this.getUnitById(id))
      .filter((unit): unit is UnitEntity =>
        !!unit &&
        unit.hp > 0 &&
        !unit.garrisonedInBuildingId &&
        this.isHumanControlled(unit.faction)
      );
    if (selectedUnits.length === 0) return;

    // Workers keep their economy role; armed ground units can explicitly hunt
    // deer, boars and aurochs. Siege, naval and field-assembly units stay excluded.
    const eligibleUnits = selectedUnits.filter((unit) =>
      canUnitReceiveGatherOrder(unit.unitDef, node) &&
      (
        unit.unitDef.category === 'worker' ||
        (queue || (!unit.fieldAssemblyProjectId && unit.state !== 'assembling'))
      )
    );
    const isWildlifeOrder = isHuntableWildlifeSubtype(node.subtype);
    let wildlifeHunterCount = 0;
    if (isWildlifeOrder) {
      for (const unit of eligibleUnits) {
        if (canUnitUseWildlifeMeleeHuntSlot(unit.unitDef.category)) wildlifeHunterCount++;
      }
    }
    const wildlifeHuntPhase = getWildlifeHuntFallbackAngle(node.id);
    let wildlifeHunterIndex = 0;
    if (eligibleUnits.length === 0) {
      sound.playInvalid();
      if (node.subtype === 'deep_fish') {
        this.addFloatingText(node.x, 2.5, node.z, '⛵ 深海魚群距離海岸太遠，村民無法採集！請建造【碼頭】並訓練【漁船】捕撈！', '#f59e0b');
      } else if (isHuntableWildlifeSubtype(node.subtype)) {
        this.addFloatingText(node.x, 2.5, node.z, '⚠️ 狩獵需要村民或近戰、遠程、騎兵、特殊地面單位；攻城器、船隻與正在組裝的部隊無法參與。', '#f59e0b');
      } else {
        this.addFloatingText(node.x, 2.5, node.z, '⚠️ 一般資源需要村民採集；漁船只能捕撈魚群。', '#f59e0b');
      }
      return;
    }

    sound.playOrder();
    this.spawnCommandIndicator(node.x, node.z, 'gather');
    const meta = this.getResourceDisplayMeta(node);

    eligibleUnits.forEach((unit) => {
      if (queue) {
        if (!unit.commandQueue) unit.commandQueue = [];
        const queuedCommand = isWildlifeOrder && canUnitUseWildlifeMeleeHuntSlot(unit.unitDef.category)
          ? {
              type: 'gather' as const,
              nodeId,
              wildlifeHuntApproachAngle: getWildlifeHuntOrderSlotAngle(
                wildlifeHunterIndex++,
                wildlifeHunterCount,
                wildlifeHuntPhase,
                getWildlifeHuntFallbackAngle(unit.id),
              ),
            }
          : { type: 'gather' as const, nodeId };
        enqueueUnitCommand(unit, queuedCommand);
        unit.currentActionText = (unit.currentActionText || '') + ' ⋯佇列';
        return;
      }
      unit.commandQueue = undefined;
      unit.queuedGatherStopAfterDeposit = false;
      unit.wildlifeHuntRetreating = undefined;
      if (isWildlifeOrder && canUnitUseWildlifeMeleeHuntSlot(unit.unitDef.category)) {
        unit.wildlifeHuntApproachAngle = getWildlifeHuntOrderSlotAngle(
          wildlifeHunterIndex,
          wildlifeHunterCount,
          wildlifeHuntPhase,
          getWildlifeHuntFallbackAngle(unit.id),
        );
        unit.wildlifeHuntApproachTargetNodeId = nodeId;
        wildlifeHunterIndex++;
      } else {
        unit.wildlifeHuntApproachAngle = undefined;
        unit.wildlifeHuntApproachTargetNodeId = undefined;
      }
      unit.targetResourceNodeId = nodeId;
      unit.targetEntityId = undefined;
      unit.targetBuildingId = undefined;
      unit.targetGarrisonBuildingId = undefined;
      unit.targetX = undefined;
      unit.targetZ = undefined;
      unit.attackMoveGoal = null;
      unit.formationGroupId = undefined;
      unit.wallPatrolRoute = undefined;
      unit.wallPatrolIndex = undefined;
      unit.buildApproachBuildingId = undefined;
      unit.buildApproachIndex = undefined;
      unit.buildApproachAngle = undefined;
      unit.buildApproachRetryAt = undefined;
      unit.buildApproachRecoveryCount = undefined;
      unit.waypoints = undefined;
      unit.pathGoal = undefined;
      unit.pathCooldown = 0;
      unit.wildlifeCarcassHarvestNodeId = undefined;
      unit.wildlifeCarcassHarvestActive = undefined;
      unit.wildlifeCarcassHarvestSlotIndex = undefined;
      unit.wildlifeCarcassWaitNodeId = undefined;
      unit.wildlifeCarcassWaitSlotIndex = undefined;
      unit.state = 'gathering';
      unit.currentActionText = `${meta.icon} 前往${meta.action}`;
    });
  }

  /** Consume next Shift-queued order when a unit finishes its current task. */
  private tryDequeueCommand(unit: UnitEntity): boolean {
    while (unit.commandQueue?.length) {
      const next = unit.commandQueue[0];
      let isValid = true;

      if (next.type === 'move' || next.type === 'attackMove') {
        isValid = Number.isFinite(next.x) && Number.isFinite(next.z);
      } else if (next.type === 'gather') {
        const node = this.getResourceNodeById(next.nodeId);
        isValid = !!node && node.amount > 0 && canUnitReceiveGatherOrder(unit.unitDef, node);
      } else if (next.type === 'attack') {
        const targetUnit = this.getUnitById(next.targetId);
        const targetBuilding = this.getBuildingById(next.targetId);
        const target = targetUnit || targetBuilding;
        isValid = !!target && target.hp > 0 && this.isHostile(unit, target);
      } else if (next.type === 'board') {
        const boat = this.getUnitById(next.targetId);
        isValid = !!boat &&
          boat.hp > 0 &&
          boat.unitDefId === 'transport_boat' &&
          boat.faction === unit.faction &&
          !unit.unitDef.isNaval &&
          unit.unitDef.category !== 'siege';
      } else if (next.type === 'build' || next.type === 'repair') {
        const building = this.getBuildingById(next.buildingId);
        isValid = !!building &&
          building.hp > 0 &&
          building.faction === unit.faction &&
          (
            next.type === 'build'
              ? !building.isConstructed
              : building.isConstructed && (
                  (!!building.wallBreached && !!building.buildingDef.isWall) ||
                  building.hp < building.maxHp
                )
          );
      } else if (next.type === 'garrison') {
        const building = this.getBuildingById(next.buildingId);
        isValid = !!building &&
          building.hp > 0 &&
          building.isConstructed &&
          building.faction === unit.faction &&
          getBuildingMaxGarrison(building) > 0 &&
          unit.unitDef.category !== 'siege' &&
          !unit.garrisonedInBuildingId;
      }

      if (!isValid) {
        // Drop stale commands without activating their side effects, then inspect the next entry.
        takeNextUnitCommand(unit);
        continue;
      }

      this.clearFormationMovement(unit);
      unit.wallPatrolRoute = undefined;
      unit.wallPatrolIndex = undefined;
      unit.moraleRoutGoal = undefined;
      unit.wildlifeHuntRetreating = undefined;
      const activated = activateNextUnitCommand(unit);
      if (!activated) return false;
      (unit as any)._unloadOnArrive = activated.type === 'move' && !!activated.unload;
      return true;
    }
    unit.commandQueue = undefined;
    return false;
  }

  public issueBuildOrder(buildingId: string, queue = false) {
    const bldg = this.getBuildingById(buildingId);
    if (bldg && this.isConstructionCancellationPending(bldg.id)) return;
    const isWallRepair = !!bldg?.wallBreached && !!bldg.buildingDef.isWall && bldg.isConstructed;
    const isDamagedStructure = !!bldg && bldg.isConstructed && bldg.hp < bldg.maxHp;
    if (!bldg || (bldg.isConstructed && !isWallRepair && !isDamagedStructure) || bldg.hp <= 0) return;
    const workers = this.selectedUnitIds
      .map((id) => this.getUnitById(id))
      .filter((u): u is UnitEntity => !!u && u.hp > 0 && !u.garrisonedInBuildingId && this.isHumanControlled(u.faction) && u.unitDef.category === 'worker');

    if (workers.length === 0) return;

    if (isWallRepair && !bldg.wallRepairPaid) {
      const resources = this.getResourcesForFaction(bldg.faction);
      if (!canAfford(resources, WALL_REPAIR_COST)) {
        this.addFloatingText(bldg.x, 2.7, bldg.z, `⚠️ 修復城牆需要木材 ${WALL_REPAIR_COST.wood}、石料 ${WALL_REPAIR_COST.stone}`, '#ef4444');
        sound.playInvalid();
        return;
      }
      this.resourcesByFaction[bldg.faction] = deductCost(resources, WALL_REPAIR_COST);
      this.syncHumanResourcesAlias();
      if (this.isHumanControlled(bldg.faction)) this.onResourcesChange?.(this.playerResources);
      bldg.wallRepairPaid = true;
    }
    sound.playOrder();
    this.spawnCommandIndicator(bldg.x, bldg.z, 'build');

    const bName = bldg.buildingDef.name.split(' ')[0];
    if (queue) {
      const queuedCount = enqueueCommandsForUnits(workers, () => ({
        type: isWallRepair || isDamagedStructure ? 'repair' : 'build',
        buildingId,
      }));
      if (queuedCount > 0) {
        workers.forEach((worker) => {
          if (worker.commandQueue?.length) worker.currentActionText = (worker.currentActionText || '') + ' ⋯佇列';
        });
        this.onSelectionChange?.();
      }
      return;
    }

    workers.forEach((worker) => {
      worker.wallPatrolRoute = undefined;
      worker.wallPatrolIndex = undefined;
      worker.targetBuildingId = buildingId;
      worker.targetResourceNodeId = undefined;
      worker.targetEntityId = undefined;
      worker.commandQueue = undefined;
      worker.queuedGatherStopAfterDeposit = false;
      worker.waypoints = undefined;
      worker.pathGoal = undefined;
      worker.pathCooldown = 0;
      worker.state = 'building';
      worker.currentActionText = isWallRepair
        ? '🧱 前往修復城牆'
        : isDamagedStructure
          ? `🔧 前往修復${bName}`
          : `🔨 前往建造${bName}`;
    });
    this.onSelectionChange?.();
  }

  public setBuildingRallyPoint(
    buildingId: string,
    x: number,
    z: number,
    target?: {
      targetResourceNodeId?: string;
      targetBuildingId?: string;
      resourceType?: ResourceType;
      resourceSubtype?: ResourceNode['subtype'];
      label?: string;
    }
  ) {
    const bldg = this.getBuildingById(buildingId);
    if (!bldg) return;

    const targetNodeCandidate = target?.targetResourceNodeId
      ? this.getResourceNodeById(target.targetResourceNodeId)
      : undefined;
    const targetNode = targetNodeCandidate && targetNodeCandidate.amount > 0
      ? targetNodeCandidate
      : undefined;
    const targetBuildingCandidate = !targetNode && target?.targetBuildingId
      ? this.getBuildingById(target.targetBuildingId)
      : undefined;
    const targetBldg = targetBuildingCandidate &&
      !targetBuildingCandidate.isConstructed &&
      targetBuildingCandidate.hp > 0
      ? targetBuildingCandidate
      : undefined;

    if (targetNode) {
      if (targetNode.subtype === 'deep_fish' && bldg.buildingType !== 'dock') {
        sound.playInvalid();
        this.addFloatingText(targetNode.x, 2.5, targetNode.z, '⛵ 村民無法集結採集深海魚！請使用碼頭訓練漁船', '#f59e0b');
        return;
      }
      if (bldg.buildingType === 'dock' && targetNode.subtype !== 'deep_fish' && targetNode.subtype !== 'shore_fish') {
        sound.playInvalid();
        this.addFloatingText(targetNode.x, 2.5, targetNode.z, '⛵ 碼頭僅能對水域魚群設定採集集結點', '#f59e0b');
        return;
      }
      const meta = this.getResourceDisplayMeta(targetNode);
      bldg.rallyPoint = {
        x: targetNode.x,
        z: targetNode.z,
        targetResourceNodeId: targetNode.id,
        resourceType: targetNode.resourceType,
        resourceSubtype: targetNode.subtype,
        label: `${meta.icon} 集結${meta.action}`,
      };
      sound.playRallyPoint();
      this.spawnCommandIndicator(targetNode.x, targetNode.z, 'gather');
      this.addFloatingText(targetNode.x, 2.5, targetNode.z, `${meta.icon} 集結${meta.action}點已設定`, '#4ade80');
    } else if (targetBldg) {
      const bName = targetBldg.buildingDef.name.split(' ')[0];
      bldg.rallyPoint = {
        x: targetBldg.x,
        z: targetBldg.z,
        targetBuildingId: targetBldg.id,
        label: `🔨 集結協建${bName}`,
      };
      sound.playRallyPoint();
      this.spawnCommandIndicator(targetBldg.x, targetBldg.z, 'build');
      this.addFloatingText(targetBldg.x, 2.5, targetBldg.z, `🔨 集結協建${bName}已設定`, '#38bdf8');
    } else {
      bldg.rallyPoint = { x, z };
      sound.playRallyPoint();
      this.spawnCommandIndicator(x, z, 'rally');
      this.addFloatingText(x, 2.5, z, '📍 集結點已設定', '#f59e0b');
    }

    this.updateRallyVisuals(bldg);
    this.onSelectionChange?.();
  }

  public updateRallyVisuals(bldg?: BuildingEntity | null) {
    const targetBldg = bldg || (this.selectedBuildingId ? this.getBuildingById(this.selectedBuildingId) : null);
    if (targetBldg && targetBldg.rallyPoint) {
      const rp = targetBldg.rallyPoint;
      const lineColor = rp.targetResourceNodeId
        ? rp.resourceType === 'gold' || rp.resourceType === 'stone'
          ? 0xfacc15
          : 0x22c55e
        : rp.targetBuildingId
        ? 0x38bdf8
        : 0xfbbf24;

      if (!this.rallyFlagMesh) {
        this.rallyFlagMesh = createRallyFlagMesh('player');
        this.scene.add(this.rallyFlagMesh);
      }
      this.rallyFlagMesh.position.set(rp.x, 0, rp.z);
      this.rallyFlagMesh.visible = true;

      // Dashed connection line from building center to rally point
      if (!this.rallyLineMesh) {
        const lineGeo = new THREE.BufferGeometry().setFromPoints([
          new THREE.Vector3(targetBldg.x, 0.25, targetBldg.z),
          new THREE.Vector3(rp.x, 0.25, rp.z),
        ]);
        const lineMat = new THREE.LineDashedMaterial({
          color: lineColor,
          dashSize: 0.8,
          gapSize: 0.4,
          scale: 1,
        });
        this.rallyLineMesh = new THREE.Line(lineGeo, lineMat);
        this.rallyLineMesh.computeLineDistances();
        this.scene.add(this.rallyLineMesh);
      } else {
        const positions = new Float32Array([
          targetBldg.x, 0.25, targetBldg.z,
          rp.x, 0.25, rp.z,
        ]);
        this.rallyLineMesh.geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
        (this.rallyLineMesh.material as THREE.LineDashedMaterial).color.setHex(lineColor);
        this.rallyLineMesh.computeLineDistances();
        this.rallyLineMesh.visible = true;
      }
    } else {
      if (this.rallyFlagMesh) this.rallyFlagMesh.visible = false;
      if (this.rallyLineMesh) this.rallyLineMesh.visible = false;
    }
  }

  public triggerUnderAttackAlert(x: number, z: number) {
    if (this.isSpectatorMode) return;
    const now = performance.now();
    if (now - this.lastAttackSoundTime > 11000) {
      this.lastAttackSoundTime = now;
      sound.playUnderAttackAlert();
    }
    this.lastAttackAlert = {
      x,
      z,
      time: now,
      active: true,
    };
    if (now - this.lastAttackBroadcastTime > 7500) {
      this.lastAttackBroadcastTime = now;
      this.lastTacticalBroadcast = {
        kind: 'under_attack',
        message: '⚠️ 警報：基地或部隊正在遭受敵軍攻擊！',
        x,
        z,
        time: now,
      };
    }
    this.onStateChange?.();
  }

  private evaluateEnemySpottedAlert(dt: number) {
    if (this.isSpectatorMode) return;
    this.enemySpottedCheckAccumulator += dt;
    if (this.enemySpottedCheckAccumulator < 0.85) return;
    this.enemySpottedCheckAccumulator = 0;

    const now = performance.now();
    if (now - this.lastEnemySpottedBroadcastTime < 18000) return;
    if (now - this.lastAttackBroadcastTime < 5000) return;

    const friendlyUnits = this.units.filter(
      (u) => u.hp > 0 && !u.garrisonedInBuildingId && this.isHumanControlled(u.faction)
    );
    const friendlyBuildings = this.buildings.filter(
      (b) => b.hp > 0 && this.isHumanControlled(b.faction)
    );
    if (friendlyUnits.length === 0 && friendlyBuildings.length === 0) return;

    for (const enemy of this.units) {
      if (enemy.hp <= 0 || enemy.garrisonedInBuildingId || !this.isHostileToPlayer(enemy)) continue;
      const nearUnit = friendlyUnits.some((fu) => isWithinRadius2D(fu.x, fu.z, enemy.x, enemy.z, 17));
      const nearBldg =
        !nearUnit && friendlyBuildings.some((fb) => isWithinRadius2D(fb.x, fb.z, enemy.x, enemy.z, 20));

      if (nearUnit || nearBldg) {
        this.lastEnemySpottedBroadcastTime = now;
        sound.playEnemySpotted();
        this.lastTacticalBroadcast = {
          kind: 'enemy_spotted',
          message: `👁️ 警戒：偵測範圍內發現敵軍（${enemy.unitDef.name.split(' ')[0]}）逼近！`,
          x: enemy.x,
          z: enemy.z,
          time: now,
        };
        this.onStateChange?.();
        return;
      }
    }
  }

  public findSafeExteriorSpot(
    cx: number,
    cz: number,
    baseRadius: number,
    unitRadius: number,
    indexOffset = 0,
    ignoreBuildingId?: string,
    preferredAngle?: number,
    isNaval = false
  ): { x: number; z: number } {
    const obs = this.getTerrainNavObstacles();
    const minDistBase = Math.max(2.0, baseRadius + unitRadius + 0.75);
    const hasPreferred = preferredAngle !== undefined && Number.isFinite(preferredAngle);
    const anchorAngle = hasPreferred
      ? preferredAngle! + (indexOffset === 0 ? 0 : (indexOffset % 2 === 0 ? 1 : -1) * Math.ceil(indexOffset / 2) * 0.42)
      : Math.PI * 0.5;
    const sweepOffsets = [0, 1, -1, 2, -2, 3, -3, 4, -4, 5, -5, 6];
    const waterRects = (obs?.rects || []).filter((r) => r.kind === 'water');
    const waterDiscs = (obs?.discs || []).filter((d) => d.kind === 'water');

    for (let ring = 0; ring < 5; ring++) {
      const r = minDistBase + ring * 1.15;
      for (let step = 0; step < 12; step++) {
        const ang = hasPreferred
          ? anchorAngle + (sweepOffsets[step] / 12) * Math.PI * 2
          : anchorAngle + ((step + indexOffset) / 12) * Math.PI * 2;
        const candX = Math.max(-88, Math.min(88, cx + Math.cos(ang) * r));
        const candZ = Math.max(-88, Math.min(88, cz + Math.sin(ang) * r));

        if (isNaval) {
          if (!isPointInTerrainObstacle(candX, candZ, waterRects, waterDiscs, [])) continue;
        } else {
          if (isPointInTerrainObstacle(candX, candZ, obs?.rects, obs?.discs, obs?.bridges)) continue;
        }

        const hitsBuilding = this.buildings.some((b) => {
          if (b.hp <= 0 || b.id === ignoreBuildingId) return false;
          const bRad = getBuildingCollisionRadius(b);
          if (bRad <= 0) return false;
          return isInsideRadius2D(candX, candZ, b.x, b.z, bRad + unitRadius + 0.2);
        });
        if (hitsBuilding) continue;

        const hitsNode = this.resourceNodes.some((n) => {
          if (n.amount <= 0 || (n.resourceType === 'food' && (!n.subtype || n.subtype === 'farm'))) return false;
          const nRad = getResourceColliderRadius(n.resourceType, n.subtype);
          return isInsideRadius2D(candX, candZ, n.x, n.z, nRad + unitRadius + 0.15);
        });
        if (hitsNode) continue;

        return { x: candX, z: candZ };
      }
    }

    return {
      x: Math.max(-88, Math.min(88, cx + Math.cos(anchorAngle) * minDistBase)),
      z: Math.max(-88, Math.min(88, cz + Math.sin(anchorAngle) * minDistBase)),
    };
  }

  public canGarrisonInBuilding(unit: UnitEntity, bldg: BuildingEntity): boolean {
    if (!unit || unit.hp <= 0 || unit.garrisonedInBuildingId) return false;
    if (unit.unitDef.category === 'siege') return false;
    if (!bldg || bldg.hp <= 0 || !bldg.isConstructed || bldg.faction !== unit.faction) return false;
    const maxCap = getBuildingMaxGarrison(bldg);
    if (maxCap <= 0) return false;
    const availableSlots = getAvailableGarrisonSlots(
      maxCap,
      bldg.garrisonedUnitIds?.length || 0,
      0,
    );
    return hasPendingGarrisonReservationCapacity(
      bldg.id,
      bldg.faction,
      this.units,
      availableSlots,
      undefined,
      unit.id,
    );
  }

  public issueGarrisonOrder(buildingId: string, queue = false): boolean {
    const bldg = this.getBuildingById(buildingId);
    if (!bldg || !bldg.isConstructed || bldg.hp <= 0) return false;
    const maxCap = getBuildingMaxGarrison(bldg);
    if (maxCap <= 0) return false;

    const selected = this.selectedUnitIds
      .map((uid) => this.getUnitById(uid))
      .filter((u): u is UnitEntity => !!u && u.hp > 0 && !u.garrisonedInBuildingId && u.faction === bldg.faction);
    if (selected.length === 0) return false;

    const eligible = selected.filter((u) => u.unitDef.category !== 'siege');
    if (eligible.length === 0) {
      this.addFloatingText(bldg.x, 2.8, bldg.z, '⚠️ 攻城器械無法進駐建築！', '#f59e0b');
      sound.playInvalid();
      return false;
    }

    const currentCount = bldg.garrisonedUnitIds?.length || 0;
    const selectedEligibleIds = new Set(eligible.map((unit) => unit.id));
    const incoming = countPendingGarrisonReservations(
      bldg.id,
      bldg.faction,
      this.units,
      selectedEligibleIds
    );
    const availableSlots = getAvailableGarrisonSlots(maxCap, currentCount, incoming);
    if (availableSlots <= 0) {
      this.addFloatingText(bldg.x, 3.0, bldg.z, `🛡️ 駐防已滿 (${currentCount}/${maxCap})`, '#f59e0b');
      sound.playInvalid();
      return false;
    }

    const chosen = [...eligible]
      .sort((a, b) => {
        const aDx = a.x - bldg.x;
        const aDz = a.z - bldg.z;
        const bDx = b.x - bldg.x;
        const bDz = b.z - bldg.z;
        return (
          aDx * aDx + aDz * aDz -
          (bDx * bDx + bDz * bDz)
        ) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
      })
      .slice(0, availableSlots);

    const bName = bldg.buildingDef.name.split(' ')[0];
    if (queue) {
      const queuedCount = enqueueCommandsForUnits(chosen, () => ({ type: 'garrison', buildingId: bldg.id }));
      if (queuedCount > 0) {
        chosen.forEach((unit) => {
          unit.currentActionText = (unit.currentActionText || '') + ' ⋯佇列進駐';
        });
        sound.playOrder();
        this.spawnCommandIndicator(bldg.x, bldg.z, 'build');
        this.onSelectionChange?.();
      }
      return queuedCount > 0;
    }

    chosen.forEach((u) => {
      u.commandQueue = undefined;
      u.queuedGatherStopAfterDeposit = false;
      u.targetGarrisonBuildingId = bldg.id;
      u.targetEntityId = undefined;
      u.targetResourceNodeId = undefined;
      u.targetBuildingId = undefined;
      u.attackMoveGoal = null;
      u.waypoints = undefined;
      u.pathGoal = undefined;
      u.pathCooldown = 0;
      u.state = 'garrisoning';
      u.currentActionText = `🛡️ 前往進駐${bName}`;
    });

    sound.playOrder();
    this.spawnCommandIndicator(bldg.x, bldg.z, 'build');
    this.onSelectionChange?.();
    return true;
  }

  private releaseGarrisonedUnitEntity(bldg: BuildingEntity, unit: UnitEntity, idx: number) {
    unit.garrisonedInBuildingId = undefined;
    unit.targetGarrisonBuildingId = undefined;

    const rp = bldg.rallyPoint;
    const preferredAngle = rp ? Math.atan2(rp.z - bldg.z, rp.x - bldg.x) : undefined;
    const uRadius = getUnitColliderRadius(unit.unitDef.category, unit.unitDef.visual.scale);
    const spot = this.findSafeExteriorSpot(
      bldg.x,
      bldg.z,
      getBuildingCollisionRadius(bldg),
      uRadius,
      idx,
      bldg.id,
      preferredAngle
    );
    unit.x = spot.x;
    unit.z = spot.z;
    setUnitVelocity(unit, 0, 0);
    unit.waypoints = undefined;
    unit.pathGoal = undefined;
    unit.pathCooldown = 0;
    unit.state = 'idle';
    unit.currentActionText = '🚪 撤出建築待命';

    const mesh = this.unitMeshes.get(unit.id);
    if (mesh) {
      mesh.position.set(unit.x, 0, unit.z);
      mesh.visible = true;
    }

    if (rp) {
      if (unit.unitDef.category === 'worker' && rp.targetResourceNodeId) {
        const exactNode = this.resourceNodes.find(
          (n) => n.id === rp.targetResourceNodeId && n.amount > 0
        );
        const gatherNode =
          exactNode || findClosestResourceNode(rp.x, rp.z, this.resourceNodes, rp.resourceType, 14);
        if (gatherNode) {
          unit.targetResourceNodeId = gatherNode.id;
          unit.state = 'gathering';
          const meta = this.getResourceDisplayMeta(gatherNode);
          unit.currentActionText = `${meta.icon} 前往${meta.action}`;
          return;
        }
      } else if (unit.unitDef.category === 'worker' && rp.targetBuildingId) {
        const targetBuild = this.buildings.find(
          (b) => b.id === rp.targetBuildingId && !b.isConstructed && b.hp > 0
        );
        if (targetBuild) {
          unit.targetBuildingId = targetBuild.id;
          unit.state = 'building';
          unit.currentActionText = `🔨 前往建造${targetBuild.buildingDef.name.split(' ')[0]}`;
          return;
        }
      }
      unit.targetX = rp.x;
      unit.targetZ = rp.z;
      unit.targetEntityId = undefined;
      unit.state = 'moving';
      unit.currentActionText = '👣 撤出前往集結點';
    }
  }

  public ungarrisonUnit(buildingId: string, unitId: string): boolean {
    const bldg = this.getBuildingById(buildingId);
    if (!bldg || !bldg.garrisonedUnitIds || !bldg.garrisonedUnitIds.includes(unitId)) return false;

    bldg.garrisonedUnitIds = bldg.garrisonedUnitIds.filter((id) => id !== unitId);
    const unit = this.getUnitById(unitId);
    if (!unit || unit.hp <= 0) {
      this.onSelectionChange?.();
      return false;
    }

    this.releaseGarrisonedUnitEntity(bldg, unit, 0);
    if (this.isHumanControlled(bldg.faction)) {
      sound.playGarrison();
      this.addFloatingText(unit.x, 2.5, unit.z, `🚪 ${unit.unitDef.name.split(' ')[0]} 撤出`, '#38bdf8');
    }
    this.onSelectionChange?.();
    return true;
  }

  /**
   * AI workers return to work as soon as danger clears, while wounded military
   * garrison members remain sheltered until they recover to the requested ratio.
   */
  private ungarrisonRecoveredAiUnits(buildingId: string, recoveryRatio = 0.72): number {
    const bldg = this.getBuildingById(buildingId);
    if (!bldg || !bldg.garrisonedUnitIds?.length) return 0;

    const ids = [...bldg.garrisonedUnitIds];
    const remaining: string[] = [];
    let released = 0;
    ids.forEach((unitId, index) => {
      const unit = this.getUnitById(unitId);
      if (!unit || unit.hp <= 0) return;

      if (!shouldAiUnitLeaveShelter(unit.hp, unit.maxHp, unit.unitDef.category, recoveryRatio)) {
        remaining.push(unitId);
        return;
      }

      this.releaseGarrisonedUnitEntity(bldg, unit, index);
      released++;
    });

    bldg.garrisonedUnitIds = remaining;
    return released;
  }

  public ungarrisonAll(buildingId: string): number {
    const bldg = this.getBuildingById(buildingId);
    if (!bldg || !bldg.garrisonedUnitIds || bldg.garrisonedUnitIds.length === 0) return 0;

    const ids = bldg.garrisonedUnitIds;
    bldg.garrisonedUnitIds = [];
    let released = 0;

    ids.forEach((uid, idx) => {
      const unit = this.getUnitById(uid);
      if (!unit || unit.hp <= 0) return;
      this.releaseGarrisonedUnitEntity(bldg, unit, idx);
      released++;
    });

    if (released > 0) {
      if (this.isHumanControlled(bldg.faction)) {
        sound.playGarrison();
        this.addFloatingText(bldg.x, 3.0, bldg.z, `🚪 撤出駐軍 (${released} 名)`, '#38bdf8');
      }
      this.onSelectionChange?.();
    }
    return released;
  }

  public ringTownBell(tcId: string): 'garrisoned' | 'ungarrisoned' | 'none' {
    const tc = this.getBuildingById(tcId);
    if (!tc || !tc.isConstructed || tc.hp <= 0) return 'none';
    const faction = tc.faction;

    // One pass determines whether a live worker is already sheltered and
    // remembers every worker-containing shelter for the recall branch.
    // Damaged/unfinished shelters remain in the output to preserve recall behavior.
    const shelteredBuildings = this.townBellShelteredBuildingScratch;
    const hasShelteredWorkers = collectFriendlyGarrisonedWorkerShelters(
      this.buildings,
      faction,
      this.combatUnitLookupById,
      shelteredBuildings,
    );

    const evacuationWorkerIds = this.townBellEvacuationWorkerIdsByFaction.get(faction);
    if (evacuationWorkerIds || hasShelteredWorkers) {
      this.townBellEvacuationWorkerIdsByFaction.delete(faction);
      let totalReleased = 0;

      // Release every friendly shelter found in the single detection pass,
      // including damaged/unfinished buildings containing living workers.
      for (const building of shelteredBuildings) {
        totalReleased += this.ungarrisonAll(building.id);
      }
      shelteredBuildings.length = 0;

      // Cancel only the still-travelling workers that this Town Bell ordered.
      let recalledInTransit = 0;
      if (evacuationWorkerIds) {
        for (const unitId of evacuationWorkerIds) {
          const worker = this.getUnitById(unitId);
          if (
            !worker ||
            worker.hp <= 0 ||
            worker.garrisonedInBuildingId ||
            worker.state !== 'garrisoning' ||
            !worker.targetGarrisonBuildingId
          ) continue;

          worker.targetGarrisonBuildingId = undefined;
          worker.targetEntityId = undefined;
          worker.targetResourceNodeId = undefined;
          worker.targetBuildingId = undefined;
          worker.commandQueue = undefined;
          worker.queuedGatherStopAfterDeposit = false;
          worker.attackMoveGoal = null;
          worker.wallPatrolRoute = undefined;
          worker.wallPatrolIndex = undefined;
          worker.waypoints = undefined;
          worker.pathGoal = undefined;
          worker.pathCooldown = 0;
          worker.pathRecoveryCooldown = 0;
          worker.targetX = undefined;
          worker.targetZ = undefined;
          worker.velocity.x = 0;
          worker.velocity.z = 0;
          worker.state = 'idle';
          worker.currentActionText = '🚶 取消緊急避難';
          recalledInTransit++;
        }
      }

      // Put idle released workers back on their closest nearby resource.
      for (const worker of this.units) {
        if (
          worker.faction !== faction ||
          worker.hp <= 0 ||
          worker.garrisonedInBuildingId ||
          worker.unitDef.category !== 'worker' ||
          worker.state !== 'idle'
        ) continue;

        const node = findClosestResourceNode(worker.x, worker.z, this.resourceNodes, undefined, 26);
        if (node) {
          const meta = this.getResourceDisplayMeta(node);
          worker.targetResourceNodeId = node.id;
          worker.state = 'gathering';
          worker.currentActionText = `${meta.icon} 復工${meta.action}`;
        }
      }

      const totalRecalled = totalReleased + recalledInTransit;
      if (totalRecalled > 0 && this.isHumanControlled(faction)) {
        if (recalledInTransit > 0 && totalReleased === 0) sound.playGarrison();
        this.addFloatingText(tc.x, 3.4, tc.z, `🔔 解除避難：${totalRecalled} 名村民復工`, '#4ade80');
        if (recalledInTransit > 0) this.onSelectionChange?.();
      }
      return totalRecalled > 0 ? 'ungarrisoned' : 'none';
    }

    // No recall was needed; discard any non-active shelters from the scan above.
    shelteredBuildings.length = 0;

    // Count incoming orders as occupied capacity. This prevents rapid repeated
    // orders from overbooking a tower before the first villagers arrive.
    const pendingByBuilding = countPendingGarrisonReservationsByBuilding(
      faction,
      this.units,
      this.aiPendingGarrisonReservationsScratch,
    );
    const shelters = this.garrisonShelterCandidatesScratch;
    shelters.length = 0;
    let candidateIndex = 0;

    for (let buildingIndex = 0; buildingIndex < this.buildings.length; buildingIndex++) {
      const building = this.buildings[buildingIndex];
      if (
        building.faction !== faction ||
        building.hp <= 0 ||
        !building.isConstructed
      ) continue;

      const maxCapacity = getBuildingMaxGarrison(building);
      if (maxCapacity <= 0) continue;
      const freeSlots = getAvailableGarrisonSlots(
        maxCapacity,
        building.garrisonedUnitIds?.length || 0,
        pendingByBuilding.get(building.id) || 0,
      );
      if (freeSlots <= 0) continue;

      let candidate = this.garrisonShelterCandidatePool[candidateIndex];
      if (!candidate) {
        candidate = {
          id: building.id,
          x: building.x,
          z: building.z,
          bldg: building,
          freeSlots,
          order: buildingIndex,
        };
        this.garrisonShelterCandidatePool.push(candidate);
      }
      candidate.id = building.id;
      candidate.x = building.x;
      candidate.z = building.z;
      candidate.bldg = building;
      candidate.freeSlots = freeSlots;
      candidate.order = buildingIndex;
      shelters.push(candidate);
      candidateIndex++;
    }

    if (shelters.length === 0) return 'none';

    const nearbyWorkers = this.townBellWorkerScratch;
    nearbyWorkers.length = 0;
    for (const worker of this.units) {
      if (
        worker.faction !== faction ||
        worker.hp <= 0 ||
        worker.garrisonedInBuildingId ||
        worker.unitDef.category !== 'worker' ||
        worker.state === 'garrisoning' ||
        worker.targetGarrisonBuildingId ||
        isBeyondRadius2D(tc.x, tc.z, worker.x, worker.z, 28)
      ) continue;
      nearbyWorkers.push(worker);
    }

    if (nearbyWorkers.length === 0) {
      shelters.length = 0;
      return 'none';
    }

    const orderedWorkerIds = new Set<string>();
    let ordered = 0;
    for (const worker of nearbyWorkers) {
      const shelter = selectNearestGarrisonShelter(worker.x, worker.z, shelters);
      if (!shelter) break;
      shelter.freeSlots--;
      orderedWorkerIds.add(worker.id);

      // Clear stale work/combat/path commands so evacuation takes immediate priority.
      worker.commandQueue = undefined;
      worker.queuedGatherStopAfterDeposit = false;
      worker.targetGarrisonBuildingId = shelter.bldg.id;
      worker.targetEntityId = undefined;
      worker.targetResourceNodeId = undefined;
      worker.targetBuildingId = undefined;
      worker.attackMoveGoal = null;
      worker.wallPatrolRoute = undefined;
      worker.wallPatrolIndex = undefined;
      worker.waypoints = undefined;
      worker.pathGoal = undefined;
      worker.pathCooldown = 0;
      worker.pathRecoveryCooldown = 0;
      worker.targetX = undefined;
      worker.targetZ = undefined;
      worker.state = 'garrisoning';
      worker.currentActionText = `🔔 緊急避難前往${shelter.bldg.buildingDef.name.split(' ')[0]}`;
      ordered++;
    }

    nearbyWorkers.length = 0;
    shelters.length = 0;
    if (ordered > 0) {
      this.townBellEvacuationWorkerIdsByFaction.set(faction, orderedWorkerIds);
      if (this.isHumanControlled(faction)) {
        sound.playGarrison();
        this.addFloatingText(tc.x, 3.4, tc.z, `🔔 鳴鐘避難：${ordered} 名村民進入掩體`, '#fbbf24');
        this.onSelectionChange?.();
      }
    }
    return ordered > 0 ? 'garrisoned' : 'none';
  }

  public trainUnit(buildingId: string, unitDefId: string): boolean {
    const bldg = this.getBuildingById(buildingId);
    if (!bldg || !bldg.isConstructed) return false;
    const def = this.findUnitDef(unitDefId, bldg.faction);
    if (!def) return false;

    const currentAge = this.ageByFaction[bldg.faction] || 1;
    if (!bldg.buildingDef.trainableUnits.includes(unitDefId) || unitDefId === 'battering_ram') {
      if (this.isHumanControlled(bldg.faction)) {
        sound.playInvalid();
        this.addFloatingText(bldg.x, 3.0, bldg.z, '🔒 此兵種必須由對應時代的軍事建築或野戰工程解鎖', '#f59e0b');
      }
      return false;
    }
    const minimumRoleAge = def.category === 'ranged' || def.category === 'cavalry' ? 2 : def.category === 'siege' ? 3 : 1;
    const requiredUnitAge = Math.max(def.requiredAge || 1, minimumRoleAge);
    if (currentAge < requiredUnitAge) {
      if (this.isHumanControlled(bldg.faction)) {
        sound.playInvalid();
        this.addFloatingText(bldg.x, 3.0, bldg.z, `🔒 需先晉升至時代 ${requiredUnitAge} 才能訓練此兵種`, '#ef4444');
      }
      return false;
    }

    const pop = this.getPopulationStats(bldg.faction);
    if (pop.totalReserved >= pop.max) {
      if (this.isHumanControlled(bldg.faction)) {
        sound.playInvalid();
        this.addFloatingText(
          bldg.x,
          3.1,
          bldg.z,
          `🏠 人口已達上限 (${pop.used}/${pop.max})！請建造「房屋」提升人口`,
          '#f87171'
        );
      }
      return false;
    }

    const res = this.getResourcesForFaction(bldg.faction);
    if (!canAfford(res, def.stats.cost)) return false;

    // Deduct cost
    this.resourcesByFaction[bldg.faction] = deductCost(res, def.stats.cost);
    this.syncHumanResourcesAlias();
    if (this.isHumanControlled(bldg.faction)) {
      this.onResourcesChange?.(this.playerResources);
    }

    bldg.queue.push(unitDefId);
    sound.playConstruct();
    this.onSelectionChange?.();
    return true;
  }

  public cancelTrainingAt(buildingId: string, queueIndex: number): boolean {
    const bldg = this.getBuildingById(buildingId);
    if (!bldg || bldg.hp <= 0 || queueIndex < 0 || queueIndex >= bldg.queue.length) return false;

    const unitDefId = bldg.queue[queueIndex];
    const def = this.findUnitDef(unitDefId, bldg.faction);
    bldg.queue.splice(queueIndex, 1);
    if (queueIndex === 0) {
      bldg.queueProgress = 0;
    }

    if (def) {
      const res = this.getResourcesForFaction(bldg.faction);
      this.resourcesByFaction[bldg.faction] = {
        food: res.food + (def.stats.cost.food || 0),
        wood: res.wood + (def.stats.cost.wood || 0),
        gold: res.gold + (def.stats.cost.gold || 0),
        stone: res.stone + (def.stats.cost.stone || 0),
      };
      this.syncHumanResourcesAlias();
      if (this.isHumanControlled(bldg.faction)) {
        this.onResourcesChange?.(this.playerResources);
      }
    }

    if (this.isHumanControlled(bldg.faction)) {
      sound.playOrder();
      this.addFloatingText(bldg.x, 2.8, bldg.z, '↩️ 已取消訓練並全額退還資源', '#cbd5e1');
    }
    this.onSelectionChange?.();
    return true;
  }

  private getDeletableSelectionKey(): string | null {
    if (this.selectedUnitIds.length === 0 && this.selectedBuildingId) {
      const building = this.buildings.find(
        (candidate) =>
          candidate.id === this.selectedBuildingId &&
          candidate.hp > 0 &&
          this.isHumanControlled(candidate.faction),
      );
      return building ? `building:${building.id}` : null;
    }

    if (this.selectedUnitIds.length > 0 && !this.selectedBuildingId) {
      const selected = this.selectedUnitIds
        .map((id) => this.getUnitById(id))
        .filter(
          (unit): unit is UnitEntity =>
            !!unit && unit.hp > 0 && this.isHumanControlled(unit.faction),
        );
      if (selected.length === 0) return null;
      return `units:${selected.map((unit) => unit.id).sort().join(',')}`;
    }
    return null;
  }

  private cancelDeleteHold(notify = true): void {
    const hadHold = this.deleteHoldIntervalId !== null || this.deleteHoldProgress > 0;
    if (this.deleteHoldIntervalId !== null) {
      window.clearInterval(this.deleteHoldIntervalId);
      this.deleteHoldIntervalId = null;
    }
    this.deleteHoldStartedAt = 0;
    this.deleteHoldSelectionKey = null;
    this.deleteHoldProgress = 0;
    if (hadHold && notify && !this.isDestroyed) this.onSelectionChange?.();
  }

  private beginDeleteHold(): void {
    if (this.deleteHoldIntervalId !== null) return;
    const selectionKey = this.getDeletableSelectionKey();
    if (!selectionKey) return;

    this.deleteHoldStartedAt = performance.now();
    this.deleteHoldSelectionKey = selectionKey;
    this.deleteHoldProgress = 0;
    this.onSelectionChange?.();

    this.deleteHoldIntervalId = window.setInterval(() => {
      if (
        this.isDestroyed ||
        this.gameState !== 'playing' ||
        !this.keysHeld.has('Delete') ||
        this.getDeletableSelectionKey() !== selectionKey
      ) {
        this.cancelDeleteHold();
        return;
      }

      this.deleteHoldProgress = getDeleteHoldProgress(this.deleteHoldStartedAt, performance.now());
      this.onSelectionChange?.();
      if (this.deleteHoldProgress < 1) return;

      this.cancelDeleteHold(false);
      this.deleteSelectedEntities(selectionKey);
      this.onSelectionChange?.();
    }, 50);
  }

  private removeBuildingEntity(building: BuildingEntity): boolean {
    if (!this.buildings.some((candidate) => candidate.id === building.id)) return false;
    const pendingCancellation = this.pendingConstructionCancellations.get(building.id);
    if (pendingCancellation) {
      window.clearTimeout(pendingCancellation.timerId);
      this.pendingConstructionCancellations.delete(building.id);
    }

    // Demolition must not strand garrisoned units inside the removed building.
    const garrisonIds = new Set(building.garrisonedUnitIds || []);
    for (const unit of this.units) {
      if (unit.garrisonedInBuildingId === building.id) garrisonIds.add(unit.id);
    }
    let ejectIndex = 0;
    for (const unitId of garrisonIds) {
      const unit = this.getUnitById(unitId);
      if (!unit || unit.hp <= 0) continue;
      unit.garrisonedInBuildingId = undefined;
      unit.targetGarrisonBuildingId = undefined;
      const radius = getUnitColliderRadius(unit.unitDef.category, unit.unitDef.visual.scale);
      const spot = this.findSafeExteriorSpot(
        building.x,
        building.z,
        getBuildingCollisionRadius(building),
        radius,
        ejectIndex++,
        building.id,
      );
      unit.x = spot.x;
      unit.z = spot.z;
      setUnitVelocity(unit, 0, 0);
      unit.state = 'idle';
      unit.currentActionText = '🚪 建築拆除，已撤出';
      const unitMesh = this.unitMeshes.get(unit.id);
      if (unitMesh) {
        unitMesh.position.set(unit.x, 0, unit.z);
        unitMesh.visible = true;
      }
    }
    building.garrisonedUnitIds = [];

    this.buildings = this.buildings.filter((candidate) => candidate.id !== building.id);
    this.activeConstructionWorkerCountByBuilding.delete(building.id);
    this.constructionApproachFailedWorkersByBuilding.delete(building.id);
    if (building.buildingDef.isWall) this.wallEndpointIndexDirty = true;

    for (const unit of this.units) {
      if (unit.targetBuildingId === building.id) {
        unit.targetBuildingId = undefined;
        unit.buildApproachBuildingId = undefined;
        unit.buildApproachIndex = undefined;
        unit.buildApproachAngle = undefined;
        unit.buildApproachRetryAt = undefined;
        unit.buildApproachRecoveryCount = undefined;
        unit.waypoints = undefined;
        unit.pathGoal = undefined;
        unit.pathCooldown = 0;
        unit.commandQueue = unit.commandQueue?.filter(
          (command) => command.type !== 'build' || command.buildingId !== building.id,
        );
        if (!this.tryDequeueCommand(unit)) {
          unit.state = 'idle';
          unit.currentActionText = '💤 建造目標已移除';
        }
      }
      if (unit.targetGarrisonBuildingId === building.id) {
        unit.targetGarrisonBuildingId = undefined;
      }
      if (unit.commandQueue?.some(
        (command) => command.type === 'build' && command.buildingId === building.id,
      )) {
        unit.commandQueue = unit.commandQueue.filter(
          (command) => command.type !== 'build' || command.buildingId !== building.id,
        );
      }
    }

    for (const otherBuilding of this.buildings) {
      if (otherBuilding.rallyPoint?.targetBuildingId === building.id) {
        otherBuilding.rallyPoint.targetBuildingId = undefined;
      }
    }

    // Remove only this farm's own crop node; nearby farms may share visual proximity.
    const farmNodeId = building.buildingType === 'farm' ? `food_${building.id}` : null;
    if (farmNodeId) {
      const farmNode = this.getResourceNodeById(farmNodeId);
      if (farmNode) {
        this.resourceNodes = this.resourceNodes.filter((node) => node.id !== farmNodeId);
        this.resourceNodeLookupSource = null;
        this.resourceNodeLookupLength = -1;
        const nodeMesh = this.nodeMeshes.get(farmNodeId);
        if (nodeMesh) {
          this.scene.remove(nodeMesh);
          this.nodeMeshes.delete(farmNodeId);
          this.windAnimatedNodeMeshes.delete(nodeMesh);
          this.fishAnimatedNodeMeshes.delete(nodeMesh);
          this.resourceVisualLodQueue.remove(farmNodeId);
          this.markResourceVisualLodsDirty();
        }
        for (const unit of this.units) {
          if (unit.targetResourceNodeId !== farmNodeId) continue;
          unit.targetResourceNodeId = undefined;
          unit.waypoints = undefined;
          unit.pathGoal = undefined;
          if (!this.tryDequeueCommand(unit)) {
            unit.state = 'idle';
            unit.currentActionText = '💤 農田已移除';
          }
        }
        if (this.selectedNodeId === farmNodeId) this.selectedNodeId = null;
      }
    }

    if (this.selectedBuildingId === building.id) this.selectedBuildingId = null;
    const mesh = this.buildingMeshes.get(building.id);
    if (mesh) {
      this.scene.remove(mesh);
      this.buildingMeshes.delete(building.id);
      this.buildingVisualLodQueue.remove(building.id);
      this.markBuildingVisualLodsDirty();
      this.animatedBuildingMeshes.delete(mesh);
      this.ageEvolutionTransitionMeshes.delete(mesh);
    }

    this.navGridDirty = true;
    this.waterNavGridDirty = true;
    this.refreshSettlementEnvironment();
    this.refreshWallTowerConnections();

    const civ = getCivilizationConfig(this.getCivilizationForFaction(building.faction));
    if (building.buildingType === civ.uniqueBuildingType) {
      this.refreshFactionUnitStats(building.faction);
    }
    return true;
  }

  private clearPendingConstructionCancellations(): void {
    for (const pending of this.pendingConstructionCancellations.values()) {
      window.clearTimeout(pending.timerId);
    }
    this.pendingConstructionCancellations.clear();
  }

  private finalizeConstructionCancellation(buildingId: string): boolean {
    const building = this.getBuildingById(buildingId);
    if (
      !building ||
      building.hp <= 0 ||
      building.isConstructed ||
      !this.isHumanControlled(building.faction)
    ) {
      this.onSelectionChange?.();
      return false;
    }

    // Refund against the live HP/progress at the end of the grace period, so
    // any damage received while the undo option is visible is counted fairly.
    const refund = calculateConstructionCancellationRefund(
      building.buildingDef.cost,
      building.hp,
      building.maxHp,
      building.buildProgress,
      building.constructionDamageTaken,
    );
    if (!this.removeBuildingEntity(building)) return false;

    const current = this.getResourcesForFaction(building.faction);
    this.resourcesByFaction[building.faction] = {
      food: current.food + refund.food,
      wood: current.wood + refund.wood,
      gold: current.gold + refund.gold,
      stone: current.stone + refund.stone,
    };
    this.syncHumanResourcesAlias();
    this.onResourcesChange?.(this.playerResources);
    this.addFloatingText(
      building.x,
      2.8,
      building.z,
      `↩️ 施工已取消 · 退還食物 ${refund.food}、木材 ${refund.wood}、黃金 ${refund.gold}、石料 ${refund.stone}`,
      '#86efac',
    );
    sound.playOrder();
    this.onSelectionChange?.();
    return true;
  }

  /** Begin cancellation; the foundation remains recoverable for five real-time seconds. */
  public cancelBuildingConstruction(buildingId: string): boolean {
    const building = this.getBuildingById(buildingId);
    if (
      !building ||
      building.hp <= 0 ||
      building.isConstructed ||
      !this.isHumanControlled(building.faction) ||
      this.pendingConstructionCancellations.has(buildingId)
    ) {
      return false;
    }

    const expiresAt = performance.now() + CONSTRUCTION_CANCELLATION_UNDO_WINDOW_MS;
    const timerId = window.setTimeout(() => {
      this.pendingConstructionCancellations.delete(buildingId);
      if (this.isDestroyed) return;
      this.finalizeConstructionCancellation(buildingId);
    }, CONSTRUCTION_CANCELLATION_UNDO_WINDOW_MS);
    this.pendingConstructionCancellations.set(buildingId, { expiresAt, timerId });

    this.addFloatingText(
      building.x,
      2.8,
      building.z,
      `⏳ 施工已暫停 · ${Math.ceil(CONSTRUCTION_CANCELLATION_UNDO_WINDOW_MS / 1000)} 秒內可撤銷`,
      '#fbbf24',
    );
    this.onSelectionChange?.();
    return true;
  }

  /** Restore the still-present foundation and resume its original worker orders. */
  public undoBuildingConstructionCancellation(buildingId: string): boolean {
    const pending = this.pendingConstructionCancellations.get(buildingId);
    if (!pending || getConstructionCancellationUndoRemainingMs(pending.expiresAt, performance.now()) <= 0) {
      return false;
    }

    window.clearTimeout(pending.timerId);
    this.pendingConstructionCancellations.delete(buildingId);
    const building = this.getBuildingById(buildingId);
    if (!building || building.hp <= 0 || building.isConstructed) {
      this.onSelectionChange?.();
      return false;
    }

    this.addFloatingText(
      building.x,
      2.8,
      building.z,
      '↩️ 已撤銷取消施工 · 原工地與村民命令已保留',
      '#86efac',
    );
    sound.playOrder();
    this.onSelectionChange?.();
    return true;
  }

  public isConstructionCancellationPending(buildingId: string): boolean {
    const pending = this.pendingConstructionCancellations.get(buildingId);
    return !!pending &&
      getConstructionCancellationUndoRemainingMs(pending.expiresAt, performance.now()) > 0;
  }

  public getPendingConstructionCancellationRemainingMs(buildingId: string): number {
    const pending = this.pendingConstructionCancellations.get(buildingId);
    return pending
      ? getConstructionCancellationUndoRemainingMs(pending.expiresAt, performance.now())
      : 0;
  }

  public getPendingConstructionCancellationEntries(): Array<{
    buildingId: string;
    buildingName: string;
    x: number;
    z: number;
    remainingMs: number;
  }> {
    const entries: Array<{
      buildingId: string;
      buildingName: string;
      x: number;
      z: number;
      remainingMs: number;
    }> = [];
    for (const [buildingId, pending] of this.pendingConstructionCancellations) {
      const remainingMs = getConstructionCancellationUndoRemainingMs(pending.expiresAt, performance.now());
      const building = this.getBuildingById(buildingId);
      if (!building || building.hp <= 0 || building.isConstructed || remainingMs <= 0) continue;
      entries.push({
        buildingId,
        buildingName: building.buildingDef.name.split(' ')[0],
        x: building.x,
        z: building.z,
        remainingMs,
      });
    }
    return entries.sort((a, b) => a.remainingMs - b.remainingMs);
  }

  /** Delete the current owned selection without refund; Delete must be held for three seconds. */
  public deleteSelectedEntities(expectedSelectionKey?: string): boolean {
    const selectionKey = this.getDeletableSelectionKey();
    if (!selectionKey || (expectedSelectionKey && selectionKey !== expectedSelectionKey)) return false;

    if (selectionKey.startsWith('building:')) {
      const buildingId = selectionKey.slice('building:'.length);
      const building = this.getBuildingById(buildingId);
      if (!building || !this.isHumanControlled(building.faction)) return false;
      const x = building.x;
      const z = building.z;
      const name = building.buildingDef.name.split(' ')[0];
      if (!this.removeBuildingEntity(building)) return false;
      this.spawnParticleBurst(x, 0.9, z, 'dust', 8);
      this.addFloatingText(x, 2.6, z, `🗑️ 已拆除${name}（不退還資源）`, '#cbd5e1');
    } else {
      const ids = new Set(selectionKey.slice('units:'.length).split(',').filter(Boolean));
      const selected = this.units.filter(
        (unit) => ids.has(unit.id) && unit.hp > 0 && this.isHumanControlled(unit.faction),
      );
      if (selected.length === 0) return false;

      // Passengers are safely unloaded before a selected transport is removed.
      for (const unit of selected) {
        if (unit.unitDefId === 'transport_boat' && unit.transportCargoIds?.length) {
          this.unloadTransport(unit);
        }
      }

      for (const unit of selected) {
        if (unit.garrisonedInBuildingId && !unit.garrisonedInBuildingId.startsWith('transport:')) {
          const host = this.getBuildingById(unit.garrisonedInBuildingId);
          if (host) {
            host.garrisonedUnitIds = (host.garrisonedUnitIds || []).filter((id) => id !== unit.id);
          }
        }
        if (unit.garrisonedInBuildingId?.startsWith('transport:')) {
          const boatId = unit.garrisonedInBuildingId.slice('transport:'.length);
          const boat = this.getUnitById(boatId);
          if (boat?.transportCargoIds) {
            boat.transportCargoIds = boat.transportCargoIds.filter((id) => id !== unit.id);
          }
        }
      }

      const removedIds = new Set(selected.map((unit) => unit.id));
      for (const unit of selected) {
        const mesh = this.unitMeshes.get(unit.id);
        if (mesh) {
          this.scene.remove(mesh);
          disposeUnitVisualResources(mesh);
          this.unitMeshes.delete(unit.id);
        }
      }
      this.units = this.units.filter((unit) => !removedIds.has(unit.id));
      for (const unit of this.units) {
        if (unit.targetEntityId && removedIds.has(unit.targetEntityId)) {
          unit.targetEntityId = undefined;
        }
      }
      const aliveIds = new Set(this.units.filter((unit) => unit.hp > 0).map((unit) => unit.id));
      this.controlGroups = pruneControlGroups(this.controlGroups, aliveIds);
      this.selectedUnitIds = [];
      const first = selected[0];
      this.spawnParticleBurst(first.x, 0.8, first.z, 'dust', Math.min(12, selected.length * 2));
      this.addFloatingText(
        first.x,
        2.4,
        first.z,
        `🗑️ 已解散 ${selected.length} 名單位（不退還資源）`,
        '#cbd5e1',
      );
    }

    this.selectedBuildingId = null;
    this.selectedNodeId = null;
    this.selectedContestedPointId = null;
    this.inspectedEntity = null;
    sound.playOrder();
    this.onSelectionChange?.();
    return true;
  }

  /** Monotonic token used to reject delayed previews from an earlier placement session. */
  public getWallPlacementSessionToken(): number {
    return this.wallPlacementSessionToken;
  }

  public startPlacement(type: BuildingType) {
    const bDef = DEFAULT_BUILDINGS[type];
    const currentAge = this.ageByFaction[this.humanPlayerId] || 1;
    const civ = getCivilizationConfig(this.getCivilizationForFaction(this.humanPlayerId));
    if (!isBuildingBuildableForCiv(type, civ.id, currentAge)) {
      sound.playInvalid();
      const requiredAge = bDef.requiredAge ?? 1;
      const message = currentAge < requiredAge
        ? `🔒 需先晉升至時代 ${requiredAge} 才能建造`
        : '🔒 此建築不屬於目前文明的可建造清單';
      this.addFloatingText(this.cameraTarget.x, 2.5, this.cameraTarget.z, message, '#ef4444');
      return;
    }
    if (!canAfford(this.playerResources, bDef.cost)) {
      sound.playInvalid();
      this.addFloatingText(this.cameraTarget.x, 2.5, this.cameraTarget.z, '⚠️ 資源不足，無法開始建造', '#ef4444');
      return;
    }

    this.cancelPlacement();
    this.placementBuildingType = type;
    if (type === 'wall') {
      this.wallPlacementPoints = [];
      this.wallPlacementCursor = null;
      this.wallPlacementSnapTargetId = null;
      this.wallPlacementPreviewBlocked = false;
      this.wallPlacementPreviewTint = 0x38bdf8;
      this.wallPlacementPreviewAffordableSegmentCount = 0;
      this.wallPlacementPreviewPlacementsCache.length = 0;
      this.wallPlacementPreviewFixedPlacementCount = 0;
      this.wallPlacementPreviewFixedDistance = 0;
      this.wallPlacementPreviewFixedGhostsPlaced = 0;
      this.wallPlacementPreviewDistanceCache = 0;
      this.wallPlacementPointSnaps = [];
      this.wallPlacementGhostTemplate = this.createTranslucentBuildingPreview('wall', this.humanPlayerId, 0.42, 0x38bdf8);
      this.rebuildWallPlacementPreview();
      this.onSelectionChange?.();
      return;
    }

    this.placementGhostMesh = createBuildingMesh(type, this.humanPlayerId, this.getCivilizationForFaction(this.humanPlayerId), this.playerAge);
    const clonedGhostMats = new Map<THREE.Material, THREE.Material>();
    this.placementGhostMesh.traverse((child) => {
      if (child.name === 'bldgBadge' || child.name === 'scaffoldGroup') {
        child.visible = false;
        return;
      }
      const meshObj = child as THREE.Mesh;
      if (meshObj.isMesh && meshObj.material && !Array.isArray(meshObj.material)) {
        let m = clonedGhostMats.get(meshObj.material);
        if (!m) {
          m = meshObj.material.clone();
          m.transparent = true;
          m.opacity = 0.56;
          m.depthWrite = false;
          clonedGhostMats.set(meshObj.material, m);
        }
        meshObj.material = m;
      }
    });
    this.scene.add(this.placementGhostMesh);
    this.onSelectionChange?.();
  }

  private createTranslucentBuildingPreview(
    type: BuildingType,
    faction: FactionId,
    opacity: number,
    tintColor: number
  ): THREE.Group {
    const preview = createBuildingMesh(type, faction, this.getCivilizationForFaction(faction), this.ageByFaction[faction] || 1);
    // Contact shadows are presentation-only discs, not part of the wall model.
    // Remove them before Box3 measures the long-route InstancedMesh template.
    if (type === 'wall') {
      const contactShadow = preview.getObjectByName('contactShadow');
      if (contactShadow) preview.remove(contactShadow);
    }
    const materialClones = new Map<THREE.Material, THREE.Material>();
    const tint = new THREE.Color(tintColor);
    preview.traverse((child) => {
      if (child.name === 'bldgBadge' || child.name === 'scaffoldGroup') {
        child.visible = false;
        return;
      }
      const mesh = child as THREE.Mesh;
      if (!mesh.isMesh || !mesh.material) return;
      const cloneMaterial = (source: THREE.Material): THREE.Material => {
        let cloned = materialClones.get(source);
        if (!cloned) {
          cloned = source.clone();
          cloned.transparent = true;
          cloned.opacity = opacity;
          cloned.depthWrite = false;
          cloned.polygonOffset = true;
          cloned.polygonOffsetFactor = -1;
          const colored = cloned as THREE.Material & { color?: THREE.Color };
          if (colored.color) colored.color.lerp(tint, 0.16);
          materialClones.set(source, cloned);
        }
        return cloned;
      };
      mesh.material = Array.isArray(mesh.material)
        ? mesh.material.map((material) => cloneMaterial(material))
        : cloneMaterial(mesh.material);
      mesh.castShadow = false;
      mesh.receiveShadow = false;
      mesh.renderOrder = 5;
    });
    return preview;
  }

  private disposeWallPreviewObject(root: THREE.Object3D): void {
    const geometries = new Set<THREE.BufferGeometry>();
    const materials = new Set<THREE.Material>();
    root.traverse((object) => {
      const mesh = object as THREE.Mesh;
      if (!mesh.isMesh && !(object as THREE.Line).isLine) return;
      if (mesh.geometry) geometries.add(mesh.geometry);
      if (Array.isArray(mesh.material)) mesh.material.forEach((material) => materials.add(material));
      else if (mesh.material) materials.add(mesh.material);
    });
    geometries.forEach((geometry) => geometry.dispose());
    materials.forEach((material) => material.dispose());
  }

  /** Refresh both reusable wall spatial indexes only when wall topology changes. */
  private refreshWallSpatialIndexesIfNeeded(): void {
    const shouldRefresh =
      this.wallEndpointIndexDirty ||
      this.wallEndpointIndexBuildingSource !== this.buildings ||
      this.wallEndpointIndexBuildingCount !== this.buildings.length ||
      this.wallEndpointIndexFaction !== this.humanPlayerId ||
      this.wallPlacementObstacleBuildingSource !== this.buildings ||
      this.wallPlacementObstacleBuildingCount !== this.buildings.length ||
      this.wallPlacementObstacleResourceSource !== this.resourceNodes ||
      this.wallPlacementObstacleResourceCount !== this.resourceNodes.length;

    if (!shouldRefresh) return;

    const ownedConstructedWalls = this.buildings.filter(
      (building) =>
        building.faction === this.humanPlayerId &&
        building.buildingDef.isWall &&
        building.hp > 0 &&
        building.isConstructed
    );
    this.wallEndpointIndex.rebuild(ownedConstructedWalls);
    // Repair lookup indexes all constructed walls once; faction and damage state
    // are checked live per query, so combat/repair updates do not rebuild buckets.
    this.wallRepairIndex.rebuild(this.buildings);
    this.wallPlacementBuildingIndex.rebuild(this.buildings, (building) =>
      building.buildingDef.isWall
        ? Math.hypot(WALL_MODEL_HALF_LENGTH, WALL_MODEL_HALF_WIDTH)
        : Math.max(0, building.buildingDef.size),
    );
    this.wallPlacementStaticResourceNodes.length = 0;
    this.wallPlacementDynamicResourceNodes.length = 0;
    for (const node of this.resourceNodes) {
      if (node.subtype === 'hunt' || node.subtype === 'boar' || node.subtype === 'aurochs') {
        this.wallPlacementDynamicResourceNodes.push(node);
      } else {
        this.wallPlacementStaticResourceNodes.push(node);
      }
    }
    this.wallPlacementResourceIndex.rebuild(this.wallPlacementStaticResourceNodes, (node) =>
      getResourceColliderRadius(node.resourceType, node.subtype) + 0.5,
    );

    this.wallPlacementObstacleBuildingSource = this.buildings;
    this.wallPlacementObstacleBuildingCount = this.buildings.length;
    this.wallPlacementObstacleResourceSource = this.resourceNodes;
    this.wallPlacementObstacleResourceCount = this.resourceNodes.length;
    this.wallEndpointIndexDirty = false;
    this.wallEndpointIndexBuildingSource = this.buildings;
    this.wallEndpointIndexBuildingCount = this.buildings.length;
    this.wallEndpointIndexFaction = this.humanPlayerId;
  }

  private collectWallPlacementCollisionCandidates(
    placements: readonly ReturnType<typeof layoutWallChain>[number][],
  ): void {
    this.refreshWallSpatialIndexesIfNeeded();
    this.wallPlacementBuildingIndex.collect(placements, this.wallPlacementBuildingCandidates);
    this.wallPlacementResourceIndex.collect(placements, this.wallPlacementResourceCandidates);
    // Wildlife moves between pointer previews, so its node positions must remain live.
    for (const node of this.wallPlacementDynamicResourceNodes) {
      this.wallPlacementResourceCandidates.push(node);
    }
  }

  private findWallPlacementSnap(
    point: WallChainPoint,
  ): WallEndpointSnap<BuildingEntity> | null {
    this.refreshWallSpatialIndexesIfNeeded();
    return this.wallEndpointIndex.findNearest(point);
  }

  public getNearestRepairableWallAt(x: number, z: number): BuildingEntity | null {
    // The reusable grid limits each pointer query to nearby wall buckets instead
    // of scanning every building in the match.
    this.refreshWallSpatialIndexesIfNeeded();
    return this.wallRepairIndex.findNearest(
      { x, z },
      undefined,
      this.humanPlayerId,
    ) as BuildingEntity | null;
  }

  public updateWallRepairPreview(x: number, z: number, enabled = true): BuildingEntity | null {
    const target = enabled ? this.getNearestRepairableWallAt(x, z) : null;
    if (!target) {
      this.clearWallRepairPreview();
      return null;
    }

    if (this.wallRepairPreviewTargetId !== target.id || !this.wallRepairPreviewMesh) {
      this.clearWallRepairPreview();
      this.wallRepairPreviewMesh = this.createTranslucentBuildingPreview(
        target.buildingType,
        target.faction,
        0.48,
        0x4ade80
      );
      this.wallRepairPreviewTargetId = target.id;
      this.scene.add(this.wallRepairPreviewMesh);
      this.wallRepairPreviewRing = new THREE.Mesh(
        new THREE.RingGeometry(1.5, 1.72, 36),
        new THREE.MeshBasicMaterial({
          color: 0x4ade80,
          transparent: true,
          opacity: 0.88,
          side: THREE.DoubleSide,
          depthWrite: false,
        })
      );
      this.wallRepairPreviewRing.rotation.x = -Math.PI / 2;
      this.scene.add(this.wallRepairPreviewRing);
    }

    this.wallRepairPreviewMesh.position.set(target.x, 0.02, target.z);
    this.wallRepairPreviewMesh.rotation.y = target.rotationY ?? 0;
    if (this.wallRepairPreviewRing) {
      this.wallRepairPreviewRing.position.set(target.x, 0.18, target.z);
    }
    return target;
  }

  public clearWallRepairPreview(): void {
    if (this.wallRepairPreviewMesh) {
      this.scene.remove(this.wallRepairPreviewMesh);
      this.disposeWallPreviewObject(this.wallRepairPreviewMesh);
      this.wallRepairPreviewMesh = null;
    }
    if (this.wallRepairPreviewRing) {
      this.scene.remove(this.wallRepairPreviewRing);
      this.wallRepairPreviewRing.geometry.dispose();
      const material = this.wallRepairPreviewRing.material;
      if (Array.isArray(material)) material.forEach((entry) => entry.dispose());
      else material.dispose();
      this.wallRepairPreviewRing = null;
    }
    this.wallRepairPreviewTargetId = null;
  }

  private buildWallPlacementPreviewPoints(): WallChainPoint[] {
    const points = this.wallPlacementPreviewPointsCache;
    points.length = 0;
    for (const point of this.wallPlacementPoints) points.push(point);
    if (this.wallPlacementCursor && points.length > 0) {
      const last = points[points.length - 1];
      if (isAtLeastRadius2D(last.x, last.z, this.wallPlacementCursor.x, this.wallPlacementCursor.z, 0.1)) {
        points.push(this.wallPlacementCursor);
      }
    }
    return points;
  }

  private applyWallPlacementPreviewTint(color: number): void {
    if (this.wallPlacementPreviewTint === color) return;
    this.wallPlacementPreviewTint = color;
    if (this.wallPlacementPreviewLine) {
      (this.wallPlacementPreviewLine.material as THREE.LineBasicMaterial).color.setHex(color);
    }
    for (const marker of this.wallPlacementPreviewMarkers) {
      if (marker.userData.wallPreviewCursor && !marker.userData.wallPreviewSnappedCursor) {
        (marker.material as THREE.MeshBasicMaterial).color.setHex(color);
      }
    }

    // Segment ghosts use shared, pooled material variants. The template itself
    // stays untouched so adding a new segment never triggers another model tint pass.
  }

  private getWallPlacementConnectedEndpointWallIds(
    snaps: readonly (WallEndpointSnap<BuildingEntity> | null)[],
  ): string[] {
    const ids = this.wallPlacementConnectedEndpointIds;
    ids.length = 0;
    for (const snap of snaps) {
      const id = snap?.wall.id;
      if (id && !ids.includes(id)) ids.push(id);
    }
    return ids;
  }

  /** Formal commit validation runs once; explicitly connected endpoints are not treated as blockers. */
  private validateWallPlacementSection(
    points: readonly WallChainPoint[],
    placements: readonly ReturnType<typeof layoutWallChain>[number][] = layoutWallChain(points),
    pointSnaps: readonly (WallEndpointSnap<BuildingEntity> | null)[] = [],
  ): boolean {
    if (placements.length === 0 || placements.length > MAX_WALL_CHAIN_SEGMENTS) return false;

    const obstacles = this.getTerrainNavObstacles();
    this.collectWallPlacementCollisionCandidates(placements);
    return !isWallChainPreviewObstructed(
      placements,
      DEFAULT_BUILDINGS.wall.size,
      this.wallPlacementBuildingCandidates,
      this.wallPlacementResourceCandidates,
      obstacles?.rects,
      obstacles?.discs,
      obstacles?.bridges,
      points,
      this.getWallPlacementConnectedEndpointWallIds(pointSnaps),
      this.wallPlacementTerrainCandidates,
    );
  }

  public updateWallPlacementPreview(x: number, z: number) {
    if (this.placementBuildingType !== 'wall') return;
    const snap = this.findWallPlacementSnap({ x, z });
    const nextCursor = snap?.point ?? { x, z };
    const nextSnapTargetId = snap?.wall.id ?? null;
    const previous = this.wallPlacementCursor;
    const unchangedPosition = !!previous &&
      Math.abs(previous.x - nextCursor.x) < 0.035 &&
      Math.abs(previous.z - nextCursor.z) < 0.035;
    if (unchangedPosition && this.wallPlacementSnapTargetId === nextSnapTargetId) return;

    this.wallPlacementCursor = nextCursor;
    this.wallPlacementSnapTargetId = nextSnapTargetId;
    // A rejected click remains red until the user changes the route.
    this.wallPlacementPreviewBlocked = false;
    this.rebuildWallPlacementPreview();
  }

  /** First click resolves a safe start; Shift clicks validate each batch; final click validates and commits the last batch. */
  public handleWallPlacementClick(x: number, z: number, addWaypoint = false): 'started' | 'waypoint' | 'committed' | 'invalid' {
    if (this.placementBuildingType !== 'wall') return 'invalid';

    const inputPoint = { x, z };
    const snap = this.findWallPlacementSnap(inputPoint);
    let point = snap?.point ?? inputPoint;

    if (this.wallPlacementPoints.length === 0) {
      if (!snap) {
        const startObstacles = this.getTerrainNavObstacles();
        const wallFootprint = DEFAULT_BUILDINGS.wall.size;
        const maxSearchOffset = WALL_START_SEARCH_MAX_OFFSET;
        const localTerrainObstacles = filterTerrainObstaclesToBounds(
          {
            minX: inputPoint.x - maxSearchOffset,
            maxX: inputPoint.x + maxSearchOffset,
            minZ: inputPoint.z - maxSearchOffset,
            maxZ: inputPoint.z + maxSearchOffset,
          },
          startObstacles?.rects,
          startObstacles?.discs,
          startObstacles?.bridges,
          wallFootprint * 0.55,
        );

        // Only entities that can intersect the bounded start-search area are
        // passed to every ring probe. This changes up to 160 full-map scans
        // into one broad-phase filter plus small local exact checks.
        const startValidationBuildings = this.buildings.filter((building) => {
          if (building.hp <= 0) return false;
          const minimumDistance = building.buildingDef.isWall
            ? Math.max(2.15, (wallFootprint + building.buildingDef.size) * 0.72)
            : wallFootprint + building.buildingDef.size;
          const reach = maxSearchOffset + minimumDistance;
          const dx = building.x - inputPoint.x;
          const dz = building.z - inputPoint.z;
          return dx * dx + dz * dz <= reach * reach;
        });
        const startValidationNodes = this.resourceNodes.filter((node) => {
          if (node.amount <= 0) return false;
          const minimumDistance = wallFootprint + getResourceColliderRadius(node.resourceType, node.subtype) + 0.5;
          const reach = maxSearchOffset + minimumDistance;
          const dx = node.x - inputPoint.x;
          const dz = node.z - inputPoint.z;
          return dx * dx + dz * dz <= reach * reach;
        });

        const startResolution = findNearestValidWallStartPoint(
          inputPoint,
          (candidate) => isPlacementLocationValid(
            candidate.x,
            candidate.z,
            wallFootprint,
            startValidationBuildings,
            startValidationNodes,
            true,
            localTerrainObstacles.rects,
            localTerrainObstacles.discs,
            localTerrainObstacles.bridges,
            'wall',
          ),
          maxSearchOffset,
        );
        if (!startResolution) {
          this.addFloatingText(x, 2.5, z, '⚠️ 起點附近沒有可建造位置，請稍微移到空地', '#ef4444');
          sound.playInvalid();
          return 'invalid';
        }
        point = startResolution.point;
        if (startResolution.offset >= 0.2) {
          this.addFloatingText(point.x, 2.4, point.z, '🧭 起點已微調至可建造區域', '#67e8f9');
        }
      }

      this.wallPlacementSnapTargetId = snap?.wall.id ?? null;
      this.wallPlacementPoints = [point];
      this.wallPlacementPointSnaps = [snap];
      this.wallPlacementPreviewPlacementsCache.length = 0;
      this.wallPlacementPreviewFixedPlacementCount = 0;
      this.wallPlacementPreviewFixedDistance = 0;
      this.wallPlacementPreviewFixedGhostsPlaced = 0;
      this.wallPlacementCursor = point;
      this.wallPlacementPreviewBlocked = false;
      this.rebuildWallPlacementPreview();
      this.spawnCommandIndicator(point.x, point.z, 'build');
      this.addFloatingText(point.x, 2.4, point.z, '📍 起點已設定，移動滑鼠預覽城牆', '#67e8f9');
      sound.playOrder();
      this.onSelectionChange?.();
      return 'started';
    }

    this.wallPlacementSnapTargetId = snap?.wall.id ?? null;
    const previous = this.wallPlacementPoints[this.wallPlacementPoints.length - 1];
    if (isWallChainPointTooClose(previous, point)) {
      this.addFloatingText(x, 2.4, z, '⚠️ 牆段太短，請拉開至少 0.75 單位', '#ef4444');
      sound.playInvalid();
      return 'invalid';
    }

    if (addWaypoint) {
      // Shift is a construction scheduling modifier, not a deferred waypoint:
      // commit the checked section now and queue its work on selected villagers.
      const previousSnap = this.wallPlacementPointSnaps[this.wallPlacementPointSnaps.length - 1] ?? null;
      const committed = this.commitWallChain([previous, point], [previousSnap, snap], true);
      if (!committed) {
        this.wallPlacementCursor = point;
        this.wallPlacementPreviewBlocked = true;
        this.rebuildWallPlacementPreview();
        return 'invalid';
      }

      // The new pieces are unfinished, so create a direct endpoint snap rather
      // than rebuilding the public index (which intentionally indexes only
      // constructed walls). This preserves chain identity across queued batches.
      const lastWall = committed.lastSegment;
      const continuationPoint = committed.endPoint;
      const continuationSnap = lastWall
        ? { point: continuationPoint, wall: lastWall, distance: 0, side: 'end' as const }
        : null;
      this.wallPlacementPoints = [continuationPoint];
      this.wallPlacementPointSnaps = [continuationSnap];
      this.wallPlacementCursor = continuationPoint;
      this.wallPlacementSnapTargetId = continuationSnap?.wall.id ?? null;
      this.wallPlacementPreviewPlacementsCache.length = 0;
      this.wallPlacementPreviewActiveSectionCache.length = 0;
      this.wallPlacementPreviewFixedPlacementCount = 0;
      this.wallPlacementPreviewFixedDistance = 0;
      this.wallPlacementPreviewFixedGhostsPlaced = 0;
      this.wallPlacementPreviewDistanceCache = 0;
      this.wallPlacementPreviewBlocked = false;
      this.rebuildWallPlacementPreview();
      this.addFloatingText(
        continuationPoint.x,
        2.4,
        continuationPoint.z,
        committed.partiallyAffordable
          ? '🧱 可負擔牆段已建造；村民工作已排程，從此處繼續'
          : '🧱 本段已建造；村民工作已排程，從此處繼續',
        '#67e8f9',
      );
      sound.playOrder();
      this.onSelectionChange?.();
      return 'waypoint';
    }

    const completedPoints = [...this.wallPlacementPoints, point];
    const completedSnaps = [...this.wallPlacementPointSnaps, snap];
    const committed = this.commitWallChain(completedPoints, completedSnaps, false);
    if (!committed) {
      this.wallPlacementCursor = point;
      this.wallPlacementPreviewBlocked = true;
      this.rebuildWallPlacementPreview();
      return 'invalid';
    }

    this.cancelPlacement();
    this.onSelectionChange?.();
    return 'committed';
  }

  public getWallPlacementPreviewInfo() {
    // This is a read-only HUD snapshot. Terrain/building/resource validation is
    // intentionally deferred to an explicit click so HUD refreshes stay cheap.
    const placements = this.wallPlacementPreviewPlacementsCache;
    const previousAffordable = this.wallPlacementPreviewAffordableSegmentCount;

    const cost = calculateWallChainCost(placements.length, DEFAULT_BUILDINGS.wall.cost);
    const resources = this.getResourcesForFaction(this.humanPlayerId);
    const affordableSegmentCount = getAffordableWallSegmentCount(
      resources,
      DEFAULT_BUILDINGS.wall.cost,
      placements.length,
    );
    this.wallPlacementPreviewAffordableSegmentCount = affordableSegmentCount;

    if (previousAffordable !== affordableSegmentCount) {
      this.refreshWallPlacementPreviewGhostTints(placements.length);
      if (this.placementBuildingType === 'wall') this.rebuildWallPlacementPreview();
    }

    return {
      pointCount: this.wallPlacementPoints.length,
      segmentCount: placements.length,
      distance: this.wallPlacementPreviewDistanceCache,
      cost,
      canAfford: affordableSegmentCount >= placements.length,
      affordableSegmentCount,
      blocked: this.wallPlacementPreviewBlocked,
      // The cursor preview is not collision-validated; this flag remains false
      // until a click performs the authoritative commit check.
      collisionChecked: false,
      isValid: false,
      snapped: !!this.wallPlacementSnapTargetId,
      snapTargetId: this.wallPlacementSnapTargetId,
    };
  }

  private commitWallChain(
    points: readonly WallChainPoint[],
    pointSnaps: readonly (WallEndpointSnap<BuildingEntity> | null)[] = [],
    queueBuilders = false,
  ): { endPoint: WallChainPoint; partiallyAffordable: boolean; lastSegment: BuildingEntity } | null {
    const bDef = DEFAULT_BUILDINGS.wall;
    const currentAge = this.ageByFaction[this.humanPlayerId] || 1;
    if (bDef.requiredAge && currentAge < bDef.requiredAge) return null;

    const requestedPlacements = layoutWallChain(points);
    if (requestedPlacements.length === 0) {
      this.addFloatingText(this.cameraTarget.x, 2.5, this.cameraTarget.z, '⚠️ 請先設定起點，再設定足夠長度的終點', '#ef4444');
      sound.playInvalid();
      return null;
    }
    if (requestedPlacements.length > MAX_WALL_CHAIN_SEGMENTS) {
      this.addFloatingText(this.cameraTarget.x, 2.5, this.cameraTarget.z, `⚠️ 單次最多規劃 ${MAX_WALL_CHAIN_SEGMENTS} 個牆段，請分批建造`, '#ef4444');
      sound.playInvalid();
      return null;
    }

    // Compute affordability before collision validation. Unaffordable tail
    // segments are neither rendered as 3D models nor sent through collision checks.
    const humanRes = this.getResourcesForFaction(this.humanPlayerId);
    const requestedSegmentCount = requestedPlacements.length;
    const affordableSegmentCount = getAffordableWallSegmentCount(
      humanRes,
      bDef.cost,
      requestedSegmentCount,
    );
    if (affordableSegmentCount <= 0) {
      this.addFloatingText(
        this.cameraTarget.x,
        2.8,
        this.cameraTarget.z,
        `⚠️ 資源不足，至少需要木材 ${bDef.cost.wood || 0}、石料 ${bDef.cost.stone || 0} 才能建造第一段`,
        '#ef4444',
      );
      sound.playInvalid();
      return null;
    }

    const partiallyAffordable = affordableSegmentCount < requestedSegmentCount;
    const committedPoints = partiallyAffordable
      ? clipWallChainPointsToSegmentCount(points, affordableSegmentCount, WALL_SEGMENT_SPACING)
      : points;
    const placements = partiallyAffordable
      ? layoutWallChain(committedPoints)
      : requestedPlacements;
    if (placements.length !== affordableSegmentCount) {
      this.addFloatingText(this.cameraTarget.x, 2.5, this.cameraTarget.z, '⚠️ 城牆路線無法正確分段，請重新設定', '#ef4444');
      sound.playInvalid();
      return null;
    }

    // One pass checks the continuous terrain path and every affordable
    // footprint against terrain, existing buildings, and resource nodes.
    if (!this.validateWallPlacementSection(committedPoints, placements, partiallyAffordable ? pointSnaps.slice(0, 1) : pointSnaps)) {
      this.addFloatingText(
        this.cameraTarget.x,
        2.5,
        this.cameraTarget.z,
        '⚠️ 城牆路線穿過水域、山崖、礦點或既有建築，請調整轉折點',
        '#ef4444',
      );
      sound.playInvalid();
      return null;
    }

    const cost = calculateWallChainCost(placements.length, bDef.cost);
    this.resourcesByFaction[this.humanPlayerId] = deductCost(humanRes, cost);
    this.syncHumanResourcesAlias();
    this.onResourcesChange?.(this.playerResources);

    const generatedChainId = `wall_chain_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    const startSnap = pointSnaps.length === points.length ? pointSnaps[0] : null;
    const endSnap = !partiallyAffordable && pointSnaps.length === points.length
      ? pointSnaps[pointSnaps.length - 1]
      : null;
    const hasIntermediateSnap = pointSnaps.slice(1, -1).some(Boolean);
    const canExtendAtSingleEndpoint =
      !hasIntermediateSnap &&
      (!!startSnap !== !!endSnap) &&
      (startSnap || endSnap);
    const extensionSnap = canExtendAtSingleEndpoint ? (startSnap || endSnap) : null;
    const extensionPlan = extensionSnap
      ? planWallChainExtension(
          this.buildings.filter(
            (building) =>
              building.faction === this.humanPlayerId &&
              building.buildingDef.isWall &&
              building.hp > 0
          ),
          extensionSnap,
          placements.length,
          startSnap ? 'start' : 'end',
          generatedChainId
        )
      : null;
    const chainId = extensionPlan?.chainId ?? generatedChainId;

    if (extensionPlan) {
      for (const assignment of extensionPlan.existingAssignments) {
        assignment.wall.wallChainId = extensionPlan.chainId;
        assignment.wall.wallChainIndex = assignment.index;
        assignment.wall.wallChainSize = extensionPlan.totalSize;
      }
    }

    const segments = placements.map((placement, index) => {
      const building = this.addBuilding('wall', this.humanPlayerId, placement.x, placement.z, false, placement.rotationY, false);
      building.wallChainId = chainId;
      building.wallChainIndex = extensionPlan?.newIndices[index] ?? index;
      building.wallChainSize = extensionPlan?.totalSize ?? placements.length;
      return building;
    });
    this.refreshSettlementEnvironment();
    this.refreshWallTowerConnections();

    const workers = this.selectedUnitIds
      .map((id) => this.getUnitById(id))
      .filter((unit): unit is UnitEntity =>
        !!unit &&
        unit.hp > 0 &&
        unit.unitDef.category === 'worker' &&
        !unit.garrisonedInBuildingId &&
        this.isHumanControlled(unit.faction)
      );

    const builderCount = Math.min(workers.length, segments.length);
    if (builderCount > 0) {
      const workChunks = Array.from({ length: builderCount }, (_, index) => {
        const startIndex = Math.floor((index * segments.length) / builderCount);
        const endIndex = Math.floor(((index + 1) * segments.length) / builderCount);
        const assignedSegments = segments.slice(startIndex, endIndex);
        return { startIndex, assignedSegments, first: assignedSegments[0] };
      });
      const workerAssignments = assignWorkersToConstructionTargets(
        workers,
        workChunks.map((chunk) => chunk.first),
      );
      for (let index = 0; index < workChunks.length; index++) {
        const { startIndex, assignedSegments, first } = workChunks[index];
        const worker = workers[workerAssignments[index]];
        if (!worker) continue;

        if (queueBuilders) {
          for (const segment of assignedSegments) {
            enqueueUnitCommand(worker, { type: 'build', buildingId: segment.id });
          }
          worker.currentActionText = (worker.currentActionText || '👷 村民') + ' ⋯佇列建造';
          continue;
        }

        worker.buildApproachBuildingId = undefined;
        worker.buildApproachIndex = undefined;
        worker.buildApproachRetryAt = undefined;
        worker.buildApproachRecoveryCount = undefined;
        worker.targetBuildingId = first.id;
        worker.targetResourceNodeId = undefined;
        worker.targetEntityId = undefined;
        worker.targetGarrisonBuildingId = undefined;
        worker.waypoints = undefined;
        worker.pathGoal = undefined;
        worker.pathCooldown = 0;
        worker.commandQueue = assignedSegments.slice(1).map((segment) => ({ type: 'build' as const, buildingId: segment.id }));
        worker.state = 'building';
        worker.currentActionText = `🔨 前往建造城牆（${startIndex + 1}/${segments.length}）`;
      }
    }

    sound.playConstruct();
    this.spawnCommandIndicator(committedPoints[0].x, committedPoints[0].z, 'build');
    const endPoint = committedPoints[committedPoints.length - 1];
    this.spawnCommandIndicator(endPoint.x, endPoint.z, 'build');
    const lastCommittedSegment = segments[segments.length - 1];
    this.addFloatingText(
      lastCommittedSegment.x,
      3.0,
      lastCommittedSegment.z,
      partiallyAffordable
        ? `🧱 資源有限，已規劃可負擔的 ${segments.length}/${requestedSegmentCount} 段 · 木材 ${cost.wood} · 石料 ${cost.stone}`
        : queueBuilders
          ? `🧱 已提交 ${segments.length} 段城牆 · 村民工作已排程`
          : `🧱 已規劃 ${segments.length} 段城牆 · 木材 ${cost.wood} · 石料 ${cost.stone}`,
      partiallyAffordable ? '#fbbf24' : '#86efac'
    );
    return { endPoint, partiallyAffordable, lastSegment: segments[segments.length - 1] };
  }

  private registerWallPlacementPreviewMaterials(ghost: THREE.Group): void {
    // Cloned wall meshes share the template's source materials. Remember those
    // sources once; each visual state gets one pooled material per source, not
    // a fresh set of materials for every wall segment.
    ghost.traverse((object) => {
      const mesh = object as THREE.Mesh;
      if (!mesh.isMesh || !mesh.material) return;
      this.wallPlacementPreviewOriginalMaterials.set(mesh, mesh.material);
    });
  }

  private getWallPlacementPreviewMaterialVariant(source: THREE.Material, color: number): THREE.Material {
    let variants = this.wallPlacementPreviewMaterialVariants.get(color);
    if (!variants) {
      variants = new Map<THREE.Material, THREE.Material>();
      this.wallPlacementPreviewMaterialVariants.set(color, variants);
    }

    let variant = variants.get(source);
    if (!variant) {
      variant = source.clone();
      const colored = variant as THREE.Material & { color?: THREE.Color };
      colored.color?.setHex(color);
      variants.set(source, variant);
    }
    return variant;
  }

  private setWallPlacementPreviewGhostTint(ghost: THREE.Group, color: number): void {
    if (ghost.userData.wallPreviewTint === color) return;

    ghost.traverse((object) => {
      const mesh = object as THREE.Mesh;
      if (!mesh.isMesh || !mesh.material) return;
      const original = this.wallPlacementPreviewOriginalMaterials.get(mesh) ?? mesh.material;
      this.wallPlacementPreviewOriginalMaterials.set(mesh, original);
      mesh.material = Array.isArray(original)
        ? original.map((material) => this.getWallPlacementPreviewMaterialVariant(material, color))
        : this.getWallPlacementPreviewMaterialVariant(original, color);
    });

    ghost.userData.wallPreviewTint = color;
  }

  private refreshWallPlacementPreviewGhostTints(segmentCount: number): void {
    const overflow = segmentCount > MAX_WALL_CHAIN_SEGMENTS;
    const affordable = this.wallPlacementPreviewAffordableSegmentCount;
    const blocked = this.wallPlacementPreviewBlocked || overflow;
    const tint = blocked
      ? 0xef4444
      : segmentCount === 0
        ? 0x38bdf8
        : affordable === 0 || affordable < segmentCount
          ? 0xf59e0b
          : 0x38bdf8;

    // Geometry and budget are known during preview; collision is not confirmed
    // until the player clicks, so never advertise the route as fully valid here.
    this.wallPlacementPreviewIsValid = false;
    this.applyWallPlacementPreviewTint(tint);

    const signature = String(segmentCount) + ':' + String(affordable) + ':' + (blocked ? '1' : '0');
    if (signature === this.wallPlacementPreviewTintSignature) return;
    this.wallPlacementPreviewTintSignature = signature;

    for (let index = 0; index < this.wallPlacementPreviewGhosts.length; index++) {
      const status = getWallSegmentPreviewStatus(index, segmentCount, affordable, blocked);
      const color = status === 'buildable'
        ? 0x38bdf8
        : status === 'unaffordable'
          ? 0xf59e0b
          : 0xef4444;
      this.setWallPlacementPreviewGhostTint(this.wallPlacementPreviewGhosts[index], color);
    }

    const instanced = this.wallPlacementPreviewInstancedGhost;
    if (instanced) {
      const instanceCount = Math.min(segmentCount, instanced.instanceMatrix.count);
      for (let index = 0; index < instanceCount; index++) {
        const status = getWallSegmentPreviewStatus(index, segmentCount, affordable, blocked);
        const color = status === 'buildable'
          ? 0x38bdf8
          : status === 'unaffordable'
            ? 0xf59e0b
            : 0xef4444;
        this.wallPlacementPreviewInstanceColor.setHex(color);
        instanced.setColorAt(index, this.wallPlacementPreviewInstanceColor);
      }
      if (instanced.instanceColor) instanced.instanceColor.needsUpdate = true;
    }
  }

  private ensureInstancedWallPlacementPreview(group: THREE.Group): THREE.InstancedMesh | null {
    if (this.wallPlacementPreviewInstancedGhost) return this.wallPlacementPreviewInstancedGhost;
    const template = this.wallPlacementGhostTemplate;
    if (!template) return null;

    template.updateMatrixWorld(true);
    const bounds = new THREE.Box3().setFromObject(template);
    if (bounds.isEmpty()) return null;
    const size = bounds.getSize(new THREE.Vector3());
    const center = bounds.getCenter(new THREE.Vector3());
    if (size.x <= 0.05 || size.y <= 0.05 || size.z <= 0.05) return null;

    // Long routes use one lightweight ghost batch rather than dozens of
    // complete multi-mesh wall models, reducing both draw calls and scene nodes.
    const geometry = new THREE.BoxGeometry(size.x, size.y, size.z);
    geometry.translate(center.x, center.y, center.z);
    const material = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.42,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const instanced = new THREE.InstancedMesh(geometry, material, MAX_WALL_CHAIN_SEGMENTS);
    instanced.name = 'wallPlacementInstancedPreview';
    instanced.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    instanced.frustumCulled = false;
    instanced.renderOrder = 5;
    instanced.count = 0;
    group.add(instanced);
    this.wallPlacementPreviewInstancedGhost = instanced;
    this.wallPlacementPreviewTintSignature = '';
    return instanced;
  }

  private rebuildWallPlacementPreview() {
    if (this.placementBuildingType !== 'wall') {
      if (this.wallPlacementPreviewGroup) this.wallPlacementPreviewGroup.visible = false;
      return;
    }

    if (!this.wallPlacementPreviewGroup) {
      this.wallPlacementPreviewGroup = new THREE.Group();
      this.scene.add(this.wallPlacementPreviewGroup);
    }
    const group = this.wallPlacementPreviewGroup;
    group.visible = true;

    const previewPoints = this.buildWallPlacementPreviewPoints();
    const placements = this.wallPlacementPreviewPlacementsCache;
    // Fixed sections are retained in-place. Recalculate only the active section
    // between the final Shift waypoint and the current pointer.
    placements.length = this.wallPlacementPreviewFixedPlacementCount;

    const activeStart = this.wallPlacementPoints[this.wallPlacementPoints.length - 1];
    const activeCursor = this.wallPlacementCursor;
    let activeDistance = 0;
    if (
      activeStart &&
      activeCursor &&
      isAtLeastRadius2D(activeStart.x, activeStart.z, activeCursor.x, activeCursor.z, 0.1)
    ) {
      const activeSection = layoutWallChainSection(
        activeStart,
        activeCursor,
        this.wallPlacementPoints.length - 1,
        undefined,
        this.wallPlacementPreviewActiveSectionCache,
      );
      // Copy the active records into the retained route buffer by index. Avoid
      // a spread-argument list on every pointer-driven preview refresh.
      const activeStartIndex = this.wallPlacementPreviewFixedPlacementCount;
      for (let index = 0; index < activeSection.length; index++) {
        placements[activeStartIndex + index] = activeSection[index];
      }
      placements.length = activeStartIndex + activeSection.length;
      activeDistance = getDistance(activeStart.x, activeStart.z, activeCursor.x, activeCursor.z);
    }
    this.wallPlacementPreviewDistanceCache = this.wallPlacementPreviewFixedDistance + activeDistance;
    this.wallPlacementPreviewAffordableSegmentCount = getAffordableWallSegmentCount(
      this.getResourcesForFaction(this.humanPlayerId),
      DEFAULT_BUILDINGS.wall.cost,
      placements.length,
    );
    // Only the affordable prefix gets 3D preview geometry; the full route
    // remains visible through the low-cost polyline.
    const previewLimit = Math.min(
      placements.length,
      this.wallPlacementPreviewAffordableSegmentCount,
      MAX_WALL_CHAIN_SEGMENTS,
    );
    // Pointer previews are geometry-only. Full terrain/building/resource collision
    // validation is intentionally performed once by commitWallChain() on an
    // explicit click (including Shift waypoint commits), never during hover.
    // A failed confirmation remains red until the pointer moves to a new route.
    const useInstancedPreview = shouldUseInstancedWallPreview(previewLimit);
    const instancedPreview = useInstancedPreview
      ? this.ensureInstancedWallPlacementPreview(group)
      : null;
    const useInstancedGhost = instancedPreview !== null;
    // If instancing cannot be built from the current wall template, fall back
    // to the full models rather than leaving the route with no visible preview.
    const detailedPreviewLimit = useInstancedGhost
      ? Math.min(WALL_PREVIEW_DETAILED_SEGMENT_LIMIT, previewLimit)
      : previewLimit;

    // Short routes keep full 3D models. Long routes prefer one InstancedMesh,
    // but retain a correctness-first detailed fallback if instancing is unavailable.
    while (
      !useInstancedGhost &&
      this.wallPlacementPreviewGhosts.length < detailedPreviewLimit &&
      this.wallPlacementGhostTemplate
    ) {
      const ghost = this.wallPlacementGhostTemplate.clone(true);
      ghost.userData.wallPreviewSharedAssets = true;
      this.registerWallPlacementPreviewMaterials(ghost);
      this.wallPlacementPreviewGhosts.push(ghost);
      group.add(ghost);
    }
    // Resource balances can fall while a long preview is active. Drop no-longer
    // affordable detailed clones instead of retaining dozens of hidden models
    // until the user exits placement mode; the shared template/material pool stays.
    if (this.wallPlacementPreviewGhosts.length > detailedPreviewLimit) {
      const unusedGhosts = this.wallPlacementPreviewGhosts.splice(detailedPreviewLimit);
      for (const ghost of unusedGhosts) group.remove(ghost);
    }
    const fixedGhostsPlaced = Math.min(this.wallPlacementPreviewFixedGhostsPlaced, this.wallPlacementPreviewFixedPlacementCount);
    for (let index = 0; index < this.wallPlacementPreviewGhosts.length; index++) {
      const ghost = this.wallPlacementPreviewGhosts[index];
      const placement = placements[index];
      ghost.visible = !useInstancedGhost && !!placement && index < detailedPreviewLimit;
      if (!ghost.visible || !placement || index < fixedGhostsPlaced) continue;
      ghost.position.set(placement.x, 0, placement.z);
      ghost.rotation.y = placement.rotationY;
    }
    this.wallPlacementPreviewFixedGhostsPlaced = this.wallPlacementPreviewFixedPlacementCount;

    if (instancedPreview) {
      if (!this.wallPlacementPreviewUsingInstancedGhost) this.wallPlacementPreviewInstancedFixedCount = 0;
      instancedPreview.visible = true;
      instancedPreview.count = previewLimit;
      const startIndex = Math.min(this.wallPlacementPreviewInstancedFixedCount, previewLimit);
      const transform = this.wallPlacementPreviewInstanceTransform;
      for (let index = startIndex; index < previewLimit; index++) {
        const placement = placements[index];
        transform.position.set(placement.x, 0, placement.z);
        transform.rotation.set(0, placement.rotationY, 0);
        transform.scale.set(1, 1, 1);
        transform.updateMatrix();
        instancedPreview.setMatrixAt(index, transform.matrix);
      }
      if (previewLimit > startIndex) instancedPreview.instanceMatrix.needsUpdate = true;
      this.wallPlacementPreviewInstancedFixedCount = Math.min(this.wallPlacementPreviewFixedPlacementCount, previewLimit);
      this.wallPlacementPreviewUsingInstancedGhost = true;
    } else {
      if (this.wallPlacementPreviewInstancedGhost) this.wallPlacementPreviewInstancedGhost.visible = false;
      this.wallPlacementPreviewUsingInstancedGhost = false;
      this.wallPlacementPreviewInstancedFixedCount = 0;
    }
    this.refreshWallPlacementPreviewGhostTints(placements.length);

    if (!this.wallPlacementPreviewLine) {
      const geometry = new THREE.BufferGeometry();
      const initialPositions = new THREE.BufferAttribute(new Float32Array(12 * 3), 3);
      initialPositions.setUsage(THREE.DynamicDrawUsage);
      geometry.setAttribute('position', initialPositions);
      const material = new THREE.LineBasicMaterial({
        color: this.wallPlacementPreviewTint,
        transparent: true,
        opacity: 0.95,
        depthWrite: false,
      });
      this.wallPlacementPreviewLine = new THREE.Line(geometry, material);
      this.wallPlacementPreviewLine.name = 'wallPlacementLine';
      this.wallPlacementPreviewLine.frustumCulled = false;
      group.add(this.wallPlacementPreviewLine);
    }
    const line = this.wallPlacementPreviewLine;
    line.visible = previewPoints.length >= 2;
    if (line.visible) {
      const geometry = line.geometry as THREE.BufferGeometry;
      let position = geometry.getAttribute('position') as THREE.BufferAttribute;
      if (position.count < previewPoints.length) {
        const capacity = Math.max(previewPoints.length, position.count * 2);
        position = new THREE.BufferAttribute(new Float32Array(capacity * 3), 3);
        position.setUsage(THREE.DynamicDrawUsage);
        geometry.setAttribute('position', position);
      }
      const values = position.array as Float32Array;
      // Pointer-driven previews run every display frame. Use an indexed loop
      // here instead of allocating a forEach callback on every mouse update.
      for (let index = 0; index < previewPoints.length; index++) {
        const point = previewPoints[index];
        const offset = index * 3;
        values[offset] = point.x;
        values[offset + 1] = 0.13;
        values[offset + 2] = point.z;
      }
      position.needsUpdate = true;
      geometry.setDrawRange(0, previewPoints.length);
      (line.material as THREE.LineBasicMaterial).color.setHex(
        this.wallPlacementPreviewTint
      );
    }

    // Marker meshes are pooled as waypoints are added and reused while the cursor moves.
    while (this.wallPlacementPreviewMarkers.length < previewPoints.length) {
      const markerIndex = this.wallPlacementPreviewMarkers.length;
      const geometry = new THREE.CircleGeometry(0.42, 20);
      const material = new THREE.MeshBasicMaterial({
        color: markerIndex === 0 ? 0xfbbf24 : 0x38bdf8,
        transparent: true,
        opacity: 0.92,
        side: THREE.DoubleSide,
        depthWrite: false,
      });
      const marker = new THREE.Mesh(geometry, material);
      marker.rotation.x = -Math.PI / 2;
      this.wallPlacementPreviewMarkers.push(marker);
      group.add(marker);
    }
    for (let index = 0; index < this.wallPlacementPreviewMarkers.length; index++) {
      const marker = this.wallPlacementPreviewMarkers[index];
      const point = previewPoints[index];
      const isCursor =
        index === previewPoints.length - 1 &&
        this.wallPlacementCursor !== null &&
        previewPoints.length > this.wallPlacementPoints.length;
      const isSnappedCursor = isCursor && !!this.wallPlacementSnapTargetId;
      marker.visible = !!point;
      marker.userData.wallPreviewCursor = isCursor;
      marker.userData.wallPreviewSnappedCursor = isSnappedCursor;
      if (!point) continue;
      marker.scale.setScalar(isCursor ? 0.32 / 0.42 : 1);
      marker.position.set(point.x, 0.15, point.z);
      (marker.material as THREE.MeshBasicMaterial).color.setHex(
        isSnappedCursor
          ? 0x22d3ee
          : isCursor
            ? this.wallPlacementPreviewTint
            : index === 0 ? 0xfbbf24 : 0x38bdf8
      );
    }
  }

  public confirmPlacement(x: number, z: number, queueWorkers = false): boolean {
    if (!this.placementBuildingType) return false;
    if (this.placementBuildingType === 'wall') {
      return this.handleWallPlacementClick(x, z, false) === 'committed';
    }
    const bDef = DEFAULT_BUILDINGS[this.placementBuildingType];
    const currentAge = this.ageByFaction[this.humanPlayerId] || 1;
    const humanCiv = getCivilizationConfig(this.getCivilizationForFaction(this.humanPlayerId));
    if (!isBuildingBuildableForCiv(this.placementBuildingType, humanCiv.id, currentAge)) {
      const requiredAge = bDef.requiredAge ?? 1;
      const message = currentAge < requiredAge
        ? `🔒 需先晉升至時代 ${requiredAge} 才能完成建造`
        : '🔒 此建築尚未解鎖或不屬於目前文明';
      this.addFloatingText(this.cameraTarget.x, 2.5, this.cameraTarget.z, message, '#ef4444');
      sound.playInvalid();
      this.cancelPlacement();
      return false;
    }
    const humanRes = this.getResourcesForFaction(this.humanPlayerId);
    if (!canAfford(humanRes, bDef.cost)) {
      this.cancelPlacement();
      return false;
    }

    // Validate collision footprint against terrain obstacles, existing buildings & resource nodes
    const obs = this.getTerrainNavObstacles();
    const isValid = isPlacementLocationValid(
      x,
      z,
      bDef.size,
      this.buildings,
      this.resourceNodes,
      !!bDef.isWall,
      obs?.rects,
      obs?.discs,
      obs?.bridges,
      this.placementBuildingType
    );
    if (!isValid) {
      const msg =
        this.placementBuildingType === 'dock'
          ? '⚠️ 碼頭必須緊鄰河流或湖泊岸邊建造（且不可蓋在橋樑或礦點上）！'
          : '⚠️ 無法建造：不可建於水域、山崖或重疊建築！';
      this.addFloatingText(x, 2.5, z, msg, '#ef4444');
      sound.playInvalid();
      return false;
    }

    this.resourcesByFaction[this.humanPlayerId] = deductCost(humanRes, bDef.cost);
    this.syncHumanResourcesAlias();
    this.onResourcesChange?.(this.playerResources);

    const bldg = this.addBuilding(this.placementBuildingType, this.humanPlayerId, x, z, false);
    sound.playConstruct();
    this.spawnCommandIndicator(x, z, 'build');

    // Assign or Shift-queue the newly placed foundation for each selected worker.
    const workers = this.selectedUnitIds
      .map((id) => this.getUnitById(id))
      .filter((u): u is UnitEntity => !!u && u.hp > 0 && !u.garrisonedInBuildingId && u.unitDef.category === 'worker' && this.isHumanControlled(u.faction));

    if (queueWorkers) {
      enqueueCommandsForUnits(workers, () => ({ type: 'build', buildingId: bldg.id }));
      workers.forEach((worker) => {
        if (worker.commandQueue?.length) worker.currentActionText = (worker.currentActionText || '') + ' ⋯佇列';
      });
    } else {
      workers.forEach((w) => {
        w.commandQueue = undefined;
        w.queuedGatherStopAfterDeposit = false;
        w.targetBuildingId = bldg.id;
        w.targetResourceNodeId = undefined;
        w.targetEntityId = undefined;
        w.waypoints = undefined;
        w.pathGoal = undefined;
        w.pathCooldown = 0;
        w.state = 'building';
        w.currentActionText = `🔨 前往建造${bDef.name.split(' ')[0]}`;
      });
    }

    this.cancelPlacement();
    return true;
  }

  public cancelPlacement() {
    this.wallPlacementSessionToken += 1;
    this.placementBuildingType = null;
    this.wallPlacementPoints = [];
    this.wallPlacementCursor = null;
    this.wallPlacementSnapTargetId = null;
    this.wallPlacementPointSnaps = [];
    this.wallPlacementPreviewIsValid = false;
    this.wallPlacementPreviewBlocked = false;
    this.wallPlacementPreviewTint = 0x22c55e;
    this.wallPlacementPreviewAffordableSegmentCount = 0;
    this.wallPlacementPreviewPointsCache.length = 0;
    this.wallPlacementPreviewPlacementsCache.length = 0;
    this.wallPlacementPreviewActiveSectionCache.length = 0;
    this.wallPlacementPreviewInstancedFixedCount = 0;
    this.wallPlacementPreviewUsingInstancedGhost = false;
    this.wallPlacementPreviewFixedPlacementCount = 0;
    this.wallPlacementPreviewFixedDistance = 0;
    this.wallPlacementPreviewFixedGhostsPlaced = 0;
    this.wallPlacementPreviewDistanceCache = 0;
    this.wallPlacementPreviewTintSignature = '';
    if (this.wallPlacementPreviewGroup) {
      this.scene.remove(this.wallPlacementPreviewGroup);
      for (const child of [...this.wallPlacementPreviewGroup.children]) {
        if (child.userData.wallPreviewSharedAssets) {
          // Geometry and tint variants are shared by all pooled segment ghosts.
        } else {
          this.disposeWallPreviewObject(child);
        }
      }
      this.wallPlacementPreviewGroup = null;
    }
    for (const variants of this.wallPlacementPreviewMaterialVariants.values()) {
      for (const material of variants.values()) material.dispose();
    }
    this.wallPlacementPreviewMaterialVariants.clear();
    this.wallPlacementPreviewGhosts = [];
    this.wallPlacementPreviewMarkers = [];
    this.wallPlacementPreviewLine = null;
    this.wallPlacementPreviewInstancedGhost = null;
    if (this.wallPlacementGhostTemplate) {
      this.disposeWallPreviewObject(this.wallPlacementGhostTemplate);
      this.wallPlacementGhostTemplate = null;
    }
    this.clearWallRepairPreview();
    if (this.placementGhostMesh) {
      this.scene.remove(this.placementGhostMesh);
      this.placementGhostMesh = null;
    }
    if (!this.isDestroyed) this.onSelectionChange?.();
  }

  // ------------------ PERFORMANCE DIAGNOSTICS ------------------

  private updateAdaptiveQuality(now: number): void {
    if (this.isSoftwareGl) return;
    if (this.qualityWindowStart === 0) {
      this.qualityWindowStart = now;
      return;
    }
    this.qualityFrameCount += 1;
    const elapsed = now - this.qualityWindowStart;
    if (elapsed < 2200) return;

    const fps = (this.qualityFrameCount * 1000) / Math.max(1, elapsed);
    this.qualityFrameCount = 0;
    this.qualityWindowStart = now;
    if (now < this.qualityCooldownUntil) return;

    if (fps < 38) {
      this.lowFpsSamples += 1;
      this.highFpsSamples = 0;
    } else if (fps > 56) {
      this.highFpsSamples += 1;
      this.lowFpsSamples = 0;
    } else {
      this.lowFpsSamples = 0;
      this.highFpsSamples = 0;
    }

    let nextLevel = this.qualityLevel;
    if (this.lowFpsSamples >= 2 && this.qualityLevel > 0) {
      nextLevel = (this.qualityLevel - 1) as 0 | 1;
    } else if (this.highFpsSamples >= 4 && this.qualityLevel < 2) {
      nextLevel = (this.qualityLevel + 1) as 1 | 2;
    }
    if (nextLevel === this.qualityLevel) return;

    this.qualityLevel = nextLevel;
    this.lowFpsSamples = 0;
    this.highFpsSamples = 0;
    this.qualityCooldownUntil = now + 6000;
    this.applySceneDetailQuality(nextLevel);

    const pixelRatio = nextLevel === 0 ? 1 : nextLevel === 1 ? 1.35 : Math.min(window.devicePixelRatio || 1, 2);
    this.renderer.setPixelRatio(pixelRatio);
    this.renderer.shadowMap.enabled = nextLevel > 0;
    const shadowSize = nextLevel === 0 ? 512 : nextLevel === 1 ? 1024 : 2048;
    this.scene.traverse((object) => {
      if (!(object instanceof THREE.DirectionalLight)) return;
      object.castShadow = nextLevel > 0;
      if (object.shadow.mapSize.width !== shadowSize || object.shadow.mapSize.height !== shadowSize) {
        object.shadow.mapSize.set(shadowSize, shadowSize);
        object.shadow.map?.dispose();
        object.shadow.map = null;
        object.shadow.camera.updateProjectionMatrix();
      }
    });
  }

  private applySceneDetailQuality(level: 0 | 1 | 2): void {
    this.scene.traverse((object) => {
      const minimumLevel = object.userData?.qualityMinLevel;
      if (typeof minimumLevel !== 'number') return;
      const shouldShow = level >= minimumLevel;
      if (object.visible !== shouldShow) object.visible = shouldShow;
    });
  }

  private createPerformanceOverlay(): void {
    const panel = document.createElement('div');
    panel.setAttribute('role', 'status');
    panel.setAttribute('aria-live', 'off');
    panel.style.cssText = [
      'position:absolute',
      'top:12px',
      'left:12px',
      'z-index:40',
      'display:none',
      'pointer-events:none',
      'padding:10px 12px',
      'border:1px solid rgba(148,163,184,.28)',
      'border-radius:9px',
      'background:rgba(2,6,23,.86)',
      'color:#e2e8f0',
      'font:11px/1.55 ui-monospace,SFMono-Regular,Menlo,monospace',
      'white-space:pre',
      'box-shadow:0 8px 24px rgba(0,0,0,.24)'
    ].join(';');
    panel.textContent = '效能監視器\n按 F3 顯示或隱藏';
    this.container.appendChild(panel);
    this.performanceOverlay = panel;
  }

  private togglePerformanceOverlay(): void {
    if (!this.performanceOverlay) return;
    this.performanceOverlayVisible = !this.performanceOverlayVisible;
    this.performanceOverlay.style.display = this.performanceOverlayVisible ? 'block' : 'none';
    if (this.performanceOverlayVisible) {
      this.performanceFrameCount = 0;
      this.performanceWindowStart = performance.now();
      this.performanceLastFrameTime = this.performanceWindowStart;
      this.performanceFrameTimes = [];
      this.performanceSimulationTotalMs = 0;
      this.performanceSimulationMaxMs = 0;
      this.performanceCurrentSimulationPhases.unitUpdateMs = 0;
      this.performanceCurrentSimulationPhases.unitUpdatePreparationMs = 0;
      this.performanceCurrentSimulationPhases.unitUpdateLoopMs = 0;
      this.performanceCurrentSimulationPhases.unitUpdateCleanupMs = 0;
      this.performanceCurrentSimulationPhases.unitUpdateMaintenanceMs = 0;
      this.performanceCurrentSimulationPhases.unitUpdateBehaviorMs = 0;
      this.performanceCurrentSimulationPhases.unitUpdateBadgeMs = 0;
      this.performanceCurrentSimulationPhases.fieldSiegeMs = 0;
      this.performanceCurrentSimulationPhases.unitCollisionMs = 0;
      this.performanceCurrentSimulationPhases.buildingCollisionMs = 0;
      this.performanceCurrentSimulationPhases.resourceCollisionMs = 0;
      this.performanceCurrentSimulationPhases.combatSpatialIndexMs = 0;
      this.performanceCurrentSimulationPhases.wildlifeUpdateMs = 0;
      this.performanceCurrentSimulationPhases.contestedUpdateMs = 0;
      this.performanceCurrentSimulationPhases.unitVisualSyncMs = 0;
      this.performanceWindowSimulationPhases.unitUpdateMs = 0;
      this.performanceWindowSimulationPhases.unitUpdatePreparationMs = 0;
      this.performanceWindowSimulationPhases.unitUpdateLoopMs = 0;
      this.performanceWindowSimulationPhases.unitUpdateCleanupMs = 0;
      this.performanceWindowSimulationPhases.unitUpdateMaintenanceMs = 0;
      this.performanceWindowSimulationPhases.unitUpdateBehaviorMs = 0;
      this.performanceWindowSimulationPhases.unitUpdateBadgeMs = 0;
      this.performanceWindowSimulationPhases.fieldSiegeMs = 0;
      this.performanceWindowSimulationPhases.unitCollisionMs = 0;
      this.performanceWindowSimulationPhases.buildingCollisionMs = 0;
      this.performanceWindowSimulationPhases.resourceCollisionMs = 0;
      this.performanceWindowSimulationPhases.combatSpatialIndexMs = 0;
      this.performanceWindowSimulationPhases.wildlifeUpdateMs = 0;
      this.performanceWindowSimulationPhases.contestedUpdateMs = 0;
      this.performanceWindowSimulationPhases.unitVisualSyncMs = 0;
      this.performanceRenderCallTotalMs = 0;
      this.performanceRenderCallMaxMs = 0;
      this.pathSearchTiming = { ...EMPTY_PATH_SEARCH_TIMING };
      this.performanceCaptureStartedAt = this.performanceWindowStart;
      this.performanceSamples = [];
      this.performanceOverlay.textContent = '效能監視器\n正在收集影格資料…';
    }
  }

  private updatePerformanceOverlay(now: number, simulationUpdateMs: number, renderCallMs: number): void {
    if (!this.performanceOverlayVisible || !this.performanceOverlay) return;

    if (this.performanceLastFrameTime > 0) {
      const frameTime = now - this.performanceLastFrameTime;
      if (Number.isFinite(frameTime) && frameTime > 0) this.performanceFrameTimes.push(frameTime);
    }
    this.performanceLastFrameTime = now;
    this.performanceFrameCount += 1;
    if (Number.isFinite(simulationUpdateMs) && simulationUpdateMs > 0) {
      this.performanceSimulationTotalMs += simulationUpdateMs;
      this.performanceSimulationMaxMs = Math.max(this.performanceSimulationMaxMs, simulationUpdateMs);
    }
    if (Number.isFinite(renderCallMs) && renderCallMs > 0) {
      this.performanceRenderCallTotalMs += renderCallMs;
      this.performanceRenderCallMaxMs = Math.max(this.performanceRenderCallMaxMs, renderCallMs);
    }
    const currentPhases = this.performanceCurrentSimulationPhases;
    const windowPhases = this.performanceWindowSimulationPhases;
    windowPhases.unitUpdateMs += currentPhases.unitUpdateMs;
    windowPhases.unitUpdatePreparationMs += currentPhases.unitUpdatePreparationMs;
    windowPhases.unitUpdateLoopMs += currentPhases.unitUpdateLoopMs;
    windowPhases.unitUpdateCleanupMs += currentPhases.unitUpdateCleanupMs;
    windowPhases.unitUpdateMaintenanceMs += currentPhases.unitUpdateMaintenanceMs;
    windowPhases.unitUpdateBehaviorMs += currentPhases.unitUpdateBehaviorMs;
    windowPhases.unitUpdateBadgeMs += currentPhases.unitUpdateBadgeMs;
    windowPhases.fieldSiegeMs += currentPhases.fieldSiegeMs;
    windowPhases.unitCollisionMs += currentPhases.unitCollisionMs;
    windowPhases.buildingCollisionMs += currentPhases.buildingCollisionMs;
    windowPhases.resourceCollisionMs += currentPhases.resourceCollisionMs;
    windowPhases.combatSpatialIndexMs += currentPhases.combatSpatialIndexMs;
    windowPhases.wildlifeUpdateMs += currentPhases.wildlifeUpdateMs;
    windowPhases.contestedUpdateMs += currentPhases.contestedUpdateMs;
    windowPhases.unitVisualSyncMs += currentPhases.unitVisualSyncMs;
    const elapsedMs = now - this.performanceWindowStart;
    if (elapsedMs < 500) return;

    const fps = (this.performanceFrameCount * 1000) / Math.max(1, elapsedMs);
    const frameTimes = summarizeFrameTimes(this.performanceFrameTimes);
    const sampleFrameCount = Math.max(1, this.performanceFrameCount);
    const simulationUpdateAverageMs = this.performanceSimulationTotalMs / sampleFrameCount;
    const renderCallAverageMs = this.performanceRenderCallTotalMs / sampleFrameCount;
    const unitUpdateAverageMs = windowPhases.unitUpdateMs / sampleFrameCount;
    const unitUpdatePreparationAverageMs = windowPhases.unitUpdatePreparationMs / sampleFrameCount;
    const unitUpdateLoopAverageMs = windowPhases.unitUpdateLoopMs / sampleFrameCount;
    const unitUpdateCleanupAverageMs = windowPhases.unitUpdateCleanupMs / sampleFrameCount;
    const unitUpdateMaintenanceAverageMs = windowPhases.unitUpdateMaintenanceMs / sampleFrameCount;
    const unitUpdateBehaviorAverageMs = windowPhases.unitUpdateBehaviorMs / sampleFrameCount;
    const unitUpdateBadgeAverageMs = windowPhases.unitUpdateBadgeMs / sampleFrameCount;
    const unitUpdateOtherAverageMs = Math.max(
      0,
      unitUpdateLoopAverageMs - unitUpdateMaintenanceAverageMs - unitUpdateBehaviorAverageMs - unitUpdateBadgeAverageMs,
    );
    const fieldSiegeAverageMs = windowPhases.fieldSiegeMs / sampleFrameCount;
    const unitCollisionAverageMs = windowPhases.unitCollisionMs / sampleFrameCount;
    const buildingCollisionAverageMs = windowPhases.buildingCollisionMs / sampleFrameCount;
    const resourceCollisionAverageMs = windowPhases.resourceCollisionMs / sampleFrameCount;
    const combatSpatialIndexAverageMs = windowPhases.combatSpatialIndexMs / sampleFrameCount;
    const wildlifeUpdateAverageMs = windowPhases.wildlifeUpdateMs / sampleFrameCount;
    const contestedUpdateAverageMs = windowPhases.contestedUpdateMs / sampleFrameCount;
    const unitVisualSyncAverageMs = windowPhases.unitVisualSyncMs / sampleFrameCount;
    const measuredPhaseAverageMs =
      unitUpdateAverageMs +
      fieldSiegeAverageMs +
      unitCollisionAverageMs +
      buildingCollisionAverageMs +
      resourceCollisionAverageMs +
      combatSpatialIndexAverageMs +
      wildlifeUpdateAverageMs +
      contestedUpdateAverageMs +
      unitVisualSyncAverageMs;
    const simulationOtherAverageMs = Math.max(0, simulationUpdateAverageMs - measuredPhaseAverageMs);
    const activeParticles = this.activeParticlePoolIndices.length;
    const renderInfo = this.renderer.info;
    const render = renderInfo.render;
    const memory = renderInfo.memory;
    const rendererMode = this.isSoftwareGl ? 'Software GL' : 'Hardware GL';
    const runtimeEntityTelemetry = summarizeRuntimeEntityTelemetry(
      this.units,
      this.buildings,
      this.aiFactionIds,
      MOVEMENT_STALL_RECOVERY_SECONDS,
    );
    const {
      aliveUnits,
      aiAliveUnits,
      aiStalledUnits,
      aiMaxStuckSeconds,
      aiStateCounts,
      aiQueuedUnits,
      aiResearchingBuildings,
    } = runtimeEntityTelemetry;
    // Lifetime AI recovery count survives unit state changes and unit deaths until the next match.
    const aiPathRecoveryCount = this.aiPathRecoveryTotal;
    const aiDecisionAverageMs = getAverageAiDecisionMs(this.aiDecisionTiming);
    const pathSearchAverageMs = getAveragePathSearchMs(this.pathSearchTiming);
    const qualityLabel = this.qualityLevel === 0 ? '低' : this.qualityLevel === 1 ? '中' : '高';
    const sample: PerformanceSample = {
      elapsedSeconds: Math.max(0, (now - this.performanceCaptureStartedAt) / 1000),
      wallTime: new Date().toISOString(),
      fps,
      frameAverageMs: frameTimes.averageMs,
      frameP95Ms: frameTimes.p95Ms,
      maxHitchMs: frameTimes.maxMs,
      simulationUpdateAverageMs,
      simulationUpdateMaxMs: this.performanceSimulationMaxMs,
      unitUpdateAverageMs,
      unitUpdatePreparationAverageMs,
      unitUpdateLoopAverageMs,
      unitUpdateCleanupAverageMs,
      unitUpdateMaintenanceAverageMs,
      unitUpdateBehaviorAverageMs,
      unitUpdateBadgeAverageMs,
      unitUpdateOtherAverageMs,
      fieldSiegeAverageMs,
      unitCollisionAverageMs,
      buildingCollisionAverageMs,
      resourceCollisionAverageMs,
      combatSpatialIndexAverageMs,
      wildlifeUpdateAverageMs,
      contestedUpdateAverageMs,
      unitVisualSyncAverageMs,
      simulationOtherAverageMs,
      renderCallAverageMs,
      renderCallMaxMs: this.performanceRenderCallMaxMs,
      pathSearchSamples: this.pathSearchTiming.sampleCount,
      aiPathSearchSamples: this.pathSearchTiming.aiSampleCount,
      emptyPathSearches: this.pathSearchTiming.emptyPathCount,
      aiEmptyPathSearches: this.pathSearchTiming.aiEmptyPathCount,
      pathSearchAverageMs,
      pathSearchMaxMs: this.pathSearchTiming.maxMs,
      drawCalls: render.calls,
      triangles: render.triangles,
      geometries: memory.geometries,
      textures: memory.textures,
      aliveUnits,
      aiAliveUnits,
      aiStalledUnits,
      aiPathRecoveryCount,
      aiMaxStuckSeconds,
      aiIdleUnits: aiStateCounts.idle,
      aiMovingUnits: aiStateCounts.moving,
      aiAttackingUnits: aiStateCounts.attacking,
      aiGatheringUnits: aiStateCounts.gathering,
      aiReturningUnits: aiStateCounts.returning_resource,
      aiBuildingUnits: aiStateCounts.building,
      aiAssemblingUnits: aiStateCounts.assembling,
      aiGarrisoningUnits: aiStateCounts.garrisoning,
      aiQueuedUnits,
      aiResearchingBuildings,
      aiDecisionCount: this.aiDecisionCount,
      aiDecisionAccumulatorSeconds: this.aiDecisionSchedulerState.accumulatorSeconds,
      aiDecisionTimingSamples: this.aiDecisionTiming.sampleCount,
      aiDecisionLastMs: this.aiDecisionTiming.lastMs,
      aiDecisionAverageMs,
      aiDecisionMaxMs: this.aiDecisionTiming.maxMs,
      projectileCount: this.projectiles.length,
      activeParticles,
      particleCapacity: this.particlePool.length,
      pixelRatio: this.renderer.getPixelRatio(),
      rendererMode,
      qualityLevel: this.qualityLevel,
      stressUnitCount: this.battleStressInfo?.unitCount ?? null,
      stressSeed: this.battleStressInfo?.seed ?? null,
      mapPreset: this.battleStressInfo?.mapPreset ?? 'none',
      gameDurationSeconds: this.stats.gameDuration,
      gameSpeed: this.gameSpeed,
      gameState: this.gameState,
      participantCount: this.participants.length,
      aiParticipantCount: this.aiFactionIds.size,
      viewportWidth: this.container.clientWidth,
      viewportHeight: this.container.clientHeight,
    };
    if (this.performanceSamples.length >= MAX_PERFORMANCE_SAMPLES) this.performanceSamples.shift();
    this.performanceSamples.push(sample);

    this.performanceOverlay.textContent = [
      'PERFORMANCE MONITOR  ·  F3 隱藏 · F4 匯出 CSV',
      `Capture Samples  ${this.performanceSamples.length} / ${MAX_PERFORMANCE_SAMPLES}`,
      `Stress Scenario ${this.battleStressInfo ? `${this.battleStressInfo.unitCount} units · ${this.battleStressInfo.mapPreset} · seed ${this.battleStressInfo.seed}` : 'OFF'}`,
      `Frame FPS        ${fps.toFixed(1)}`,
      `Frame ms avg     ${frameTimes.averageMs.toFixed(2)}`,
      `Frame ms p95     ${frameTimes.p95Ms.toFixed(2)}`,
      `Max hitch ms     ${frameTimes.maxMs.toFixed(2)}`,
      `Simulation ms    ${simulationUpdateAverageMs.toFixed(2)} avg / ${this.performanceSimulationMaxMs.toFixed(2)} max`,
      `Unit update ms   ${unitUpdateAverageMs.toFixed(2)} · Field siege ${fieldSiegeAverageMs.toFixed(2)}`,
      `Unit split ms    Prep ${unitUpdatePreparationAverageMs.toFixed(2)} · Loop ${unitUpdateLoopAverageMs.toFixed(2)} · Clean ${unitUpdateCleanupAverageMs.toFixed(2)}`,
      `Loop detail ms   Maint ${unitUpdateMaintenanceAverageMs.toFixed(2)} · AI/Move ${unitUpdateBehaviorAverageMs.toFixed(2)} · Badge ${unitUpdateBadgeAverageMs.toFixed(2)} · Other ${unitUpdateOtherAverageMs.toFixed(2)}`,
      `Collision ms     U ${unitCollisionAverageMs.toFixed(2)} · B ${buildingCollisionAverageMs.toFixed(2)} · R ${resourceCollisionAverageMs.toFixed(2)}`,
      `Combat index ms  ${combatSpatialIndexAverageMs.toFixed(3)}`,
      `Wildlife ms      ${wildlifeUpdateAverageMs.toFixed(3)}`,
      `Contested ms    ${contestedUpdateAverageMs.toFixed(3)}`,
      `Visual/Other ms  ${unitVisualSyncAverageMs.toFixed(2)} / ${simulationOtherAverageMs.toFixed(2)}`,
      `Render call ms   ${renderCallAverageMs.toFixed(2)} avg / ${this.performanceRenderCallMaxMs.toFixed(2)} max`,
      `A* Searches      ${this.pathSearchTiming.sampleCount} total / ${this.pathSearchTiming.aiSampleCount} AI / ${this.pathSearchTiming.emptyPathCount} empty`,
      `A* Search ms     ${pathSearchAverageMs.toFixed(3)} avg / ${this.pathSearchTiming.maxMs.toFixed(3)} max`,
      `Draw Calls       ${render.calls.toLocaleString()}`,
      `Triangles        ${render.triangles.toLocaleString()}`,
      `Geometries       ${memory.geometries.toLocaleString()}`,
      `Textures         ${memory.textures.toLocaleString()}`,
      `Units / Shots    ${aliveUnits} / ${this.projectiles.length}`,
      `AI Idle/Move/Atk  ${aiStateCounts.idle}/${aiStateCounts.moving}/${aiStateCounts.attacking}`,
      `AI Stalled/Recover ${aiStalledUnits}/${aiPathRecoveryCount}`,
      `AI Max Stuck      ${aiMaxStuckSeconds.toFixed(1)}s`,
      `AI Gather/Return  ${aiStateCounts.gathering}/${aiStateCounts.returning_resource}`,
      `AI Build/Asm/Gar  ${aiStateCounts.building}/${aiStateCounts.assembling}/${aiStateCounts.garrisoning}`,
      `AI Queue/Research ${aiQueuedUnits}/${aiResearchingBuildings}`,
      `AI Heartbeat      ${this.aiDecisionCount} · ${this.aiDecisionSchedulerState.accumulatorSeconds.toFixed(2)} / ${(1.2 / Math.max(1, this.aiDecisionFactionIds.length)).toFixed(2)}s`,
      `AI Think ms       ${this.aiDecisionTiming.lastMs.toFixed(2)} last / ${aiDecisionAverageMs.toFixed(2)} avg / ${this.aiDecisionTiming.maxMs.toFixed(2)} max`,
      `Particles        ${activeParticles} / ${this.particlePool.length}`,
      `Pixel Ratio      ${this.renderer.getPixelRatio().toFixed(2)}`,
      `Renderer         ${rendererMode}`,
      `Quality          ${qualityLabel} (自動)`
    ].join('\n');

    this.performanceFrameCount = 0;
    this.performanceWindowStart = now;
    this.performanceFrameTimes = [];
    this.performanceSimulationTotalMs = 0;
    this.performanceSimulationMaxMs = 0;
    this.performanceWindowSimulationPhases.unitUpdateMs = 0;
    this.performanceWindowSimulationPhases.unitUpdatePreparationMs = 0;
    this.performanceWindowSimulationPhases.unitUpdateLoopMs = 0;
    this.performanceWindowSimulationPhases.unitUpdateCleanupMs = 0;
    this.performanceWindowSimulationPhases.unitUpdateMaintenanceMs = 0;
    this.performanceWindowSimulationPhases.unitUpdateBehaviorMs = 0;
    this.performanceWindowSimulationPhases.unitUpdateBadgeMs = 0;
    this.performanceWindowSimulationPhases.fieldSiegeMs = 0;
    this.performanceWindowSimulationPhases.unitCollisionMs = 0;
    this.performanceWindowSimulationPhases.buildingCollisionMs = 0;
    this.performanceWindowSimulationPhases.resourceCollisionMs = 0;
    this.performanceWindowSimulationPhases.combatSpatialIndexMs = 0;
    this.performanceWindowSimulationPhases.wildlifeUpdateMs = 0;
    this.performanceWindowSimulationPhases.contestedUpdateMs = 0;
    this.performanceWindowSimulationPhases.unitVisualSyncMs = 0;
    this.performanceRenderCallTotalMs = 0;
    this.performanceRenderCallMaxMs = 0;
  }

  private exportPerformanceTelemetry(): void {
    if (this.performanceSamples.length === 0) {
      if (this.performanceOverlay) {
        this.performanceOverlay.textContent = '尚無效能樣本；先按 F3 開始收集，再按 F4 匯出。';
      }
      return;
    }

    const csv = formatPerformanceTelemetryCsv(this.performanceSamples);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const firstSample = this.performanceSamples[0];
    const scenario = firstSample.stressUnitCount
      ? `stress-${firstSample.stressUnitCount}-seed-${firstSample.stressSeed ?? 'unknown'}`
      : 'match';
    const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = `age-of-clash-${scenario}-performance-${timestamp}.csv`;
    anchor.style.display = 'none';
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  // ------------------ MAIN SIMULATION LOOP ------------------

  private startLoop() {
    let lastTime = performance.now();

    const tick = () => {
      if (this.isDestroyed) return;

      const now = performance.now();
      const rawDt = Math.max(0.001, (now - lastTime) / 1000);
      lastTime = now;
      // Selection and inspection remain stable during this synchronous frame.
      // Rebuild once here so high-speed multi-substep simulation and visual LOD share it.
      updateUnitLodHighDetailSet(
        this.unitAnimationHighDetailIds,
        this.selectedUnitIds,
        this.inspectedEntity?.type === 'unit' ? this.inspectedEntity.id : null,
      );
      let simulationUpdateMs = 0;
      const measureSimulation = this.performanceOverlayVisible;
      if (measureSimulation) {
        this.performanceCurrentSimulationPhases.unitUpdateMs = 0;
        this.performanceCurrentSimulationPhases.unitUpdatePreparationMs = 0;
        this.performanceCurrentSimulationPhases.unitUpdateLoopMs = 0;
        this.performanceCurrentSimulationPhases.unitUpdateCleanupMs = 0;
        this.performanceCurrentSimulationPhases.unitUpdateMaintenanceMs = 0;
        this.performanceCurrentSimulationPhases.unitUpdateBehaviorMs = 0;
        this.performanceCurrentSimulationPhases.unitUpdateBadgeMs = 0;
        this.performanceCurrentSimulationPhases.fieldSiegeMs = 0;
        this.performanceCurrentSimulationPhases.unitCollisionMs = 0;
        this.performanceCurrentSimulationPhases.buildingCollisionMs = 0;
        this.performanceCurrentSimulationPhases.resourceCollisionMs = 0;
        this.performanceCurrentSimulationPhases.combatSpatialIndexMs = 0;
        this.performanceCurrentSimulationPhases.wildlifeUpdateMs = 0;
        this.performanceCurrentSimulationPhases.contestedUpdateMs = 0;
        this.performanceCurrentSimulationPhases.unitVisualSyncMs = 0;
      }
      if (this.gameState === 'playing') {
        const { stepDt, steps } = computeSimulationSubsteps(rawDt, this.gameSpeed, this.isSoftwareGl);
        const simulationStartedAt = measureSimulation ? performance.now() : 0;
        for (let s = 0; s < steps; s++) {
          this.updateSimulation(stepDt, isFinalSimulationSubstep(s, steps));
          this.stats.gameDuration += stepDt;
        }
        if (measureSimulation) simulationUpdateMs = performance.now() - simulationStartedAt;
      } else if (this.gameState === 'title') {
        // Atmospheric live camera pan over the battlefield
        const t = now * 0.0003;
        this.cameraTarget.x = Math.sin(t) * 15;
        this.cameraTarget.z = Math.cos(t) * 15;
        this.updateCameraPosition();
      }

      this.updateUnitVisualLods(rawDt);
      // Fish swim cycles remain animated while paused, but mixers need only a 30 Hz visual step.
      const fishAnimationElapsed = advanceVisualUpdateCadence(this.fishAnimationCadence, rawDt, 1 / 30);
      if (fishAnimationElapsed > 0 && this.fishAnimatedNodeMeshes.size > 0) {
        const fishAnimationDt = Math.min(fishAnimationElapsed, 0.1);
        for (const mesh of this.fishAnimatedNodeMeshes) {
          if (mesh.parent && mesh.userData.fishAssetLod) {
            updateFishAssetAnimations(mesh, fishAnimationDt);
          }
        }
      }
      let renderCallMs = 0;
      if (this.performanceOverlayVisible) {
        const renderStartedAt = performance.now();
        this.renderer.render(this.scene, this.camera);
        renderCallMs = performance.now() - renderStartedAt;
      } else {
        this.renderer.render(this.scene, this.camera);
      }
      this.updateAdaptiveQuality(now);
      this.updatePerformanceOverlay(now, simulationUpdateMs, renderCallMs);

      if (this.isSoftwareGl) {
        this.afterDraw(tick);
      } else {
        this.frameId = requestAnimationFrame(tick);
      }
    };

    this.renderer.render(this.scene, this.camera);
    if (this.isSoftwareGl) {
      this.afterDraw(tick);
    } else {
      this.frameId = requestAnimationFrame(tick);
    }
  }

  private afterDraw(cb: () => void) {
    if (this.isDestroyed) return;
    const gl = this.renderer.getContext() as WebGL2RenderingContext;
    const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    this.pendingFrameSync = sync;
    gl.flush();
    const poll = () => {
      if (this.isDestroyed) return;
      const state = sync ? gl.getSyncParameter(sync, gl.SYNC_STATUS) : gl.SIGNALED;
      if (state === gl.UNSIGNALED) {
        this.frameTimeoutController.schedule(poll, 5);
      } else {
        if (sync) gl.deleteSync(sync);
        if (this.pendingFrameSync === sync) this.pendingFrameSync = null;
        this.frameTimeoutController.schedule(cb, 60);
      }
    };
    this.frameTimeoutController.schedule(poll, 5);
  }

  private updateSimulation(dt: number, updateFramePresentation = true) {
    this.simTime += dt;

    // Purely ambient scene details do not need a full simulation-step refresh.
    // A 20 Hz visual cadence keeps cloth, crystals, water and tree sway lively
    // while avoiding repeated trigonometry and scene-node writes at every substep.
    const ambientVisualElapsed = advanceVisualUpdateCadence(this.ambientVisualCadence, dt, 0.05);
    if (ambientVisualElapsed > 0) {
      const waterNorm = getWaterRippleNormalMap();
      waterNorm.offset.x = (this.simTime * 0.074) % 1;
      waterNorm.offset.y = (this.simTime * 0.044) % 1;

      let flagIdx = 0;
      this.animatedBuildingMeshes.forEach((bMesh) => {
        const animFlags = bMesh.userData.animFlags as THREE.Object3D[] | undefined;
        if (animFlags) {
          for (let i = 0; i < animFlags.length; i++) {
            animFlags[i].rotation.y = Math.sin(this.simTime * 5.0 + flagIdx * 1.1) * 0.3;
            flagIdx++;
          }
        }
        const animCrystals = bMesh.userData.animCrystals as Array<{ obj: THREE.Object3D; baseY: number }> | undefined;
        if (animCrystals) {
          for (let i = 0; i < animCrystals.length; i++) {
            const entry = animCrystals[i];
            if (!entry || !entry.obj) continue;
            entry.obj.rotation.y = this.simTime * 1.8 + flagIdx * 0.7;
            entry.obj.position.y = entry.baseY + Math.sin(this.simTime * 2.8 + flagIdx) * 0.14;
            flagIdx++;
          }
        }
      });

      if (this.rallyFlagMesh) {
        const rFlag = this.rallyFlagMesh.getObjectByName('animatedFlag');
        if (rFlag) rFlag.rotation.y = Math.sin(this.simTime * 5.8) * 0.35;
      }
      updateAmbientTreeWind(this.windAnimatedNodeMeshes, this.simTime);
    }

    // Short construction-age transitions stay on the simulation clock for smooth easing.
    this.ageEvolutionTransitionMeshes.forEach((bMesh) => {
      if (!bMesh.parent || !updateBuildingAgeEvolutionTransition(bMesh, dt)) {
        this.ageEvolutionTransitionMeshes.delete(bMesh);
      }
    });

    // 1. Camera Input pan & smooth camera focus damping
    this.handleCameraMovement(dt);
    if (this.cameraDesiredTarget) {
      this.cameraTarget.x = dampScalar(this.cameraTarget.x, this.cameraDesiredTarget.x, 12, dt);
      this.cameraTarget.z = dampScalar(this.cameraTarget.z, this.cameraDesiredTarget.z, 12, dt);
      this.updateCameraPosition();
      if (
        isInsideRadius2D(
          this.cameraTarget.x,
          this.cameraTarget.z,
          this.cameraDesiredTarget.x,
          this.cameraDesiredTarget.z,
          0.15,
        )
      ) {
        this.cameraDesiredTarget = null;
      }
    }

    // 1.5 Scout / Enemy Sight Detection Alert
    this.evaluateEnemySpottedAlert(dt);

    // 2. Units simulation
    const measurePhases = this.performanceOverlayVisible;
    let phaseStartedAt = measurePhases ? performance.now() : 0;
    this.updateUnits(dt, updateFramePresentation);
    if (measurePhases) this.performanceCurrentSimulationPhases.unitUpdateMs += performance.now() - phaseStartedAt;

    phaseStartedAt = measurePhases ? performance.now() : 0;
    this.updateFieldSiegeProjects(dt);
    if (measurePhases) this.performanceCurrentSimulationPhases.fieldSiegeMs += performance.now() - phaseStartedAt;

    // 2.5 Layer-based Collision Resolution (Prevents clipping & overlapping)
    phaseStartedAt = measurePhases ? performance.now() : 0;
    resolveUnitUnitCollisions(this.units, 0.52, this.collisionResolutionScratch);
    if (measurePhases) this.performanceCurrentSimulationPhases.unitCollisionMs += performance.now() - phaseStartedAt;

    phaseStartedAt = measurePhases ? performance.now() : 0;
    resolveUnitBuildingCollisions(this.units, this.buildings, this.collisionResolutionScratch);
    if (measurePhases) this.performanceCurrentSimulationPhases.buildingCollisionMs += performance.now() - phaseStartedAt;

    phaseStartedAt = measurePhases ? performance.now() : 0;
    resolveUnitResourceCollisions(this.units, this.resourceNodes, this.collisionResolutionScratch);
    if (measurePhases) this.performanceCurrentSimulationPhases.resourceCollisionMs += performance.now() - phaseStartedAt;

    // Instanced decoration buffers are consumed only by the renderer after all
    // simulation substeps. Reset their cursors once, immediately before the final
    // substep writes the latest post-collision transforms.
    if (updateFramePresentation) {
      this.unitDecorationInstanceCursor = 0;
      this.unitRoleCrestInstanceCursor = 0;
      this.unitRoleSiegeInstanceCursor = 0;
      this.unitBuffRingInstanceCursor = 0;
    }
    // Keep simulation and procedural animation live on every substep, but
    // synchronize root transforms only once before the frame is rendered.
    // Instanced decorations below share the same final-substep boundary.
    phaseStartedAt = measurePhases ? performance.now() : 0;
    for (const unit of this.units) {
      if (unit.hp <= 0) continue;
      const mesh = this.unitMeshes.get(unit.id);
      if (mesh) {
        if (unit.garrisonedInBuildingId) {
          syncUnitMeshRootTransform(mesh, unit, updateFramePresentation);
          continue;
        }
        syncUnitMeshRootTransform(mesh, unit, updateFramePresentation);

        // Every unit mesh initializes this numeric accumulator at creation/replacement.
        const accumulated = mesh.userData.unitAnimationAccumulator + dt;
        // Hit/recoil/swing poses are urgent and bypass distance LOD. Resolve them
        // before camera distance, selected-unit membership and cadence work.
        // This avoids computing a camera interval for the many units already due
        // for an immediate combat pose in dense battles.
        const hasImmediateVisualEvent =
          (unit.hitFlashTimer ?? 0) > 0 ||
          (unit.recoilTimer ?? 0) > 0 ||
          ((unit as any)._attackSwing ?? 0) > 0 ||
          ((unit as any)._huntAttackSwing ?? 0) > 0;

        if (hasImmediateVisualEvent) {
          // A newly applied hit/swing must be shown immediately, not consumed by
          // the time accumulated while this distant unit was on a lower cadence.
          this.animateUnitMesh(unit, mesh, dt);
          mesh.userData.unitAnimationAccumulator = 0;
        } else {
          const forceHighDetail =
            this.unitAnimationHighDetailIds.has(unit.id) ||
            unit.state === 'building' ||
            unit.state === 'assembling';
          // Selected/building units have a fixed high-detail interval and do not
          // need camera-relative distance math.
          let interval = 0.05;
          if (!forceHighDetail) {
            const dx = unit.x - this.cameraTarget.x;
            const dz = unit.z - this.cameraTarget.z;
            interval = getUnitAnimationUpdateIntervalSeconds(dx * dx + dz * dz);
          }
          if (accumulated >= interval) {
            this.animateUnitMesh(unit, mesh, accumulated);
            mesh.userData.unitAnimationAccumulator = accumulated % interval;
          } else {
            mesh.userData.unitAnimationAccumulator = accumulated;
          }
        }

        if (updateFramePresentation) {
          this.writeUnitDecorationInstances(mesh);
          this.writeUnitRoleAndBuffInstances(mesh);
        }
      }
    }
    if (measurePhases) this.performanceCurrentSimulationPhases.unitVisualSyncMs += performance.now() - phaseStartedAt;

    // 3. Buildings simulation & Civ Building Auras
    this.updateBuildings(dt);
    // Training/completion can change entity membership after updateUnits' initial
    // lookup refresh. Publish the new roster order and ID maps before the
    // post-movement spatial snapshot so same-step shrine and aura queries see it.
    this.rebuildCombatEntityLookups();
    // Publish one post-movement, post-collision spatial snapshot for wildlife and AI.
    // The next frame's unit targeting reuses this same end-of-frame snapshot.
    phaseStartedAt = measurePhases ? performance.now() : 0;
    this.rebuildCombatSpatialIndex();
    if (measurePhases) {
      this.performanceCurrentSimulationPhases.combatSpatialIndexMs += performance.now() - phaseStartedAt;
    }
    phaseStartedAt = measurePhases ? performance.now() : 0;
    this.updateWildAnimals(dt);
    if (measurePhases) {
      this.performanceCurrentSimulationPhases.wildlifeUpdateMs += performance.now() - phaseStartedAt;
    }
    phaseStartedAt = measurePhases ? performance.now() : 0;
    this.updateContestedPoints(dt);
    if (measurePhases) {
      this.performanceCurrentSimulationPhases.contestedUpdateMs += performance.now() - phaseStartedAt;
    }
    this.updateStarRelic(dt);

    // 4. Projectiles and Mongol Shaman ground zones
    this.updateProjectiles(dt);
    this.updateGroundZones(dt);

    // 5. Floating texts, particle bursts, KO topples, Collapsing Buildings, Rubble decals, Shockwaves & Command rings
    this.updateFloatingTexts(dt);
    this.updateParticles(dt);

    for (let i = this.dyingEffects.length - 1; i >= 0; i--) {
      const de = this.dyingEffects[i];
      de.age += dt;
      const p = Math.min(1, de.age / de.duration);
      // Smooth backward KO fall + sink fade
      de.mesh.rotation.x = -p * (Math.PI / 2);
      de.mesh.position.y = de.startY - p * 0.18;
      const fadeScale = Math.max(0.05, 1 - Math.max(0, (p - 0.55) / 0.45) * 0.9);
      const baseScale = de.mesh.userData.baseScale || 1;
      de.mesh.scale.setScalar(baseScale * fadeScale);
      if (p >= 1) {
        this.scene.remove(de.mesh);
        disposeUnitVisualResources(de.mesh);
        this.dyingEffects.splice(i, 1);
      } else if (updateFramePresentation) {
        // Dying pose transforms advance every substep, but their instanced
        // decoration buffers are consumed only once before the frame renders.
        this.writeUnitDecorationInstances(de.mesh);
        this.writeUnitRoleAndBuffInstances(de.mesh);
      }
    }
    if (updateFramePresentation) {
      this.finalizeUnitDecorationInstances();
    }

    for (let i = this.collapsingBuildings.length - 1; i >= 0; i--) {
      const cb = this.collapsingBuildings[i];
      cb.age += dt;
      cb.dustTimer += dt;
      const p = Math.min(1, cb.age / cb.duration);
      // Horizontal quake tremor + progressive structural pancaking into earth
      const shakeAmp = (1 - p) * 0.18;
      cb.mesh.position.x = cb.startX + Math.sin(cb.age * 46) * shakeAmp;
      cb.mesh.position.z = cb.startZ + Math.cos(cb.age * 38) * shakeAmp * 0.8;
      cb.mesh.position.y = -(p * p) * Math.max(4.5, cb.footprint * 1.45);
      cb.mesh.scale.y = Math.max(0.18, 1 - p * 0.72);
      cb.mesh.rotation.z = Math.sin(p * Math.PI * 0.65) * 0.24;
      cb.mesh.rotation.x = p * 0.16;

      if (cb.dustTimer >= 0.22 && p < 0.88) {
        cb.dustTimer = 0;
        this.spawnParticleBurst(cb.startX, 0.8, cb.startZ, 'smoke', 4);
        this.spawnParticleBurst(cb.startX, 0.5, cb.startZ, 'dust', 4);
      }

      if (p >= 1) {
        disposeBuildingVisualResources(cb.mesh);
        this.scene.remove(cb.mesh);
        this.collapsingBuildings.splice(i, 1);
      }
    }

    for (let i = this.rubbleDecals.length - 1; i >= 0; i--) {
      const rd = this.rubbleDecals[i];
      rd.age += dt;
      const remain = 1 - rd.age / rd.maxAge;
      if (remain <= 0) {
        if (this.rubbleDecalBatch) setBuildingRubbleDecalScale(this.rubbleDecalBatch, rd.slot, 0);
        this.rubbleDecals.splice(i, 1);
      } else if (remain < 0.35 && this.rubbleDecalBatch) {
        const scale = Math.max(0.05, remain / 0.35);
        setBuildingRubbleDecalScale(this.rubbleDecalBatch, rd.slot, scale);
      }
    }

    for (let i = this.shockwaveRings.length - 1; i >= 0; i--) {
      const sr = this.shockwaveRings[i];
      sr.age += dt;
      const p = sr.age / sr.maxAge;
      if (p >= 1) {
        this.scene.remove(sr.mesh);
        // Each shockwave owns its RingGeometry and cloned material; release both after the effect.
        sr.mesh.geometry.dispose();
        (sr.mesh.material as THREE.Material).dispose();
        this.shockwaveRings.splice(i, 1);
      } else {
        const sc = 0.5 + p * sr.maxScale;
        sr.mesh.scale.set(sc, sc, sc);
        (sr.mesh.material as THREE.MeshBasicMaterial).opacity = 0.9 * (1 - p);
      }
    }

    for (let i = this.commandIndicators.length - 1; i >= 0; i--) {
      const ci = this.commandIndicators[i];
      ci.age += dt;
      const p = ci.age / ci.maxAge;
      if (p >= 1) {
        this.scene.remove(ci.mesh);
        (ci.mesh.material as THREE.Material).dispose();
        this.commandIndicators.splice(i, 1);
      } else {
        const scale = 0.8 + p * 1.1;
        ci.mesh.scale.set(scale, scale, scale);
        (ci.mesh.material as THREE.MeshBasicMaterial).opacity = 0.9 * (1 - p);
      }
    }

    // 6. AI Logic Evaluator
    // Spread faction planning across the interval: each AI still receives one
    // strategic decision every ~1.2s, but several factions no longer spike the
    // same simulation frame with their full planning passes.
    const aiFactionId = advanceAiDecisionScheduler(
      this.aiDecisionSchedulerState,
      this.aiDecisionFactionIds,
      dt,
    );
    if (aiFactionId) {
      this.aiDecisionCount += 1;
      const aiDecisionStartedAt = performance.now();
      try {
        this.evaluateAiLogic(aiFactionId);
      } finally {
        this.aiDecisionTiming = recordAiDecisionTiming(
          this.aiDecisionTiming,
          Math.max(0, performance.now() - aiDecisionStartedAt),
        );
      }
    }

    // 7. Check Victory / Defeat
    this.checkWinLossConditions();

    // 8. Frame-bound selection/HUD presentation runs once after the final simulation substep.
    // Victory checks and all gameplay state updates above still run on every substep.
    if (updateFramePresentation) {
      this.updateSelectionVisuals();
      const curSec = Math.floor(this.stats.gameDuration);
      if (curSec !== this.lastTimerSec) {
        this.lastTimerSec = curSec;
        this.onResourcesChange?.(this.playerResources);
      }
      const nowMs = performance.now();
      if (nowMs - this.lastHudSelectionSyncTime >= 200) {
        const selBldg = this.selectedBuildingId ? this.getBuildingById(this.selectedBuildingId) : null;
        const bldgBusy = !!(selBldg && (selBldg.queue.length > 0 || selBldg.activeTechId));
        const unitBusy = this.selectedUnitIds.some((uid) => {
          const u = this.getUnitById(uid);
          return !!u && (u.abilityCooldown > 0 || (u.buffSpeedUntil && u.buffSpeedUntil > this.simTime));
        });
        if (bldgBusy || unitBusy) {
          this.lastHudSelectionSyncTime = nowMs;
          this.onSelectionChange?.();
        }
      }
    }
  }

  public adjustCameraZoom(deltaY: number) {
    if (Math.abs(deltaY) < 0.01) return;
    const mag = Math.min(0.22, Math.max(0.08, (Math.abs(deltaY) / 100) * 0.09));
    const step = deltaY > 0 ? mag : -mag;
    this.cameraTargetZoom = Math.max(0.55, Math.min(1.75, +(this.cameraTargetZoom + step).toFixed(3)));
  }

  public setEdgeScrollFromClient(clientX: number, clientY: number) {
    const edgeMargin = 26;
    const w = window.innerWidth;
    const h = window.innerHeight;
    let sx = 0;
    let sy = 0;
    if (clientX <= edgeMargin) sx = -1;
    else if (clientX >= w - edgeMargin) sx = 1;
    if (clientY <= edgeMargin) sy = -1;
    else if (clientY >= h - edgeMargin) sy = 1;

    if (sx === 0 && sy === 0) {
      this.edgeScrollDirX = 0;
      this.edgeScrollDirZ = 0;
      return;
    }

    // Map screen X/Y edge direction onto isometric world X/Z axes
    const wx = sx + sy;
    const wz = sy - sx;
    const len = Math.hypot(wx, wz) || 1;
    this.edgeScrollDirX = wx / len;
    this.edgeScrollDirZ = wz / len;
  }

  public clearEdgeScroll() {
    this.edgeScrollDirX = 0;
    this.edgeScrollDirZ = 0;
  }

  private handleCameraMovement(dt: number) {
    const panSpeed = 32;
    let kx = 0;
    let kz = 0;

    if (this.keysHeld.has('KeyW') || this.keysHeld.has('ArrowUp')) {
      kx -= 1;
      kz -= 1;
    }
    if (this.keysHeld.has('KeyS') || this.keysHeld.has('ArrowDown')) {
      kx += 1;
      kz += 1;
    }
    if (this.keysHeld.has('KeyA') || this.keysHeld.has('ArrowLeft')) {
      kx -= 1;
      kz += 1;
    }
    if (this.keysHeld.has('KeyD') || this.keysHeld.has('ArrowRight')) {
      kx += 1;
      kz -= 1;
    }

    const kLen = Math.hypot(kx, kz);
    if (kLen > 0) {
      kx /= kLen;
      kz /= kLen;
    }

    let rawX = kx + this.edgeScrollDirX;
    let rawZ = kz + this.edgeScrollDirZ;
    const rawLen = Math.hypot(rawX, rawZ);
    if (rawLen > 1) {
      rawX /= rawLen;
      rawZ /= rawLen;
    }
    const inputX = rawX * panSpeed;
    const inputZ = rawZ * panSpeed;

    if (inputX !== 0 || inputZ !== 0) {
      this.cameraDesiredTarget = null;
    }

    const prevZoom = this.cameraZoom;
    this.cameraZoom = dampScalar(this.cameraZoom, this.cameraTargetZoom, 12, dt);
    const zoomMoved = Math.abs(this.cameraZoom - prevZoom) > 0.0002;

    this.cameraPanVelX = dampScalar(this.cameraPanVelX, inputX, 14, dt);
    this.cameraPanVelZ = dampScalar(this.cameraPanVelZ, inputZ, 14, dt);

    const isPanning = Math.abs(this.cameraPanVelX) > 0.05 || Math.abs(this.cameraPanVelZ) > 0.05;
    if (isPanning) {
      this.cameraTarget.x = Math.max(-92, Math.min(92, this.cameraTarget.x + this.cameraPanVelX * dt));
      this.cameraTarget.z = Math.max(-92, Math.min(92, this.cameraTarget.z + this.cameraPanVelZ * dt));
    } else {
      this.cameraPanVelX = 0;
      this.cameraPanVelZ = 0;
    }

    if (isPanning || zoomMoved) {
      this.updateCameraPosition();
    }
  }

  private updateCameraPosition() {
    const z = this.cameraZoom;
    this.camera.position.set(
      this.cameraTarget.x + 22 * z,
      this.cameraTarget.y + 30 * z,
      this.cameraTarget.z + 26 * z
    );
    this.camera.lookAt(this.cameraTarget.x, 0, this.cameraTarget.z);
  }

  /** Mark building LOD/shadow state dirty after camera, selection, or lifecycle changes. */
  private markBuildingVisualLodsDirty(): void {
    this.buildingVisualLodPendingCount = this.buildingVisualLodQueue.size;
  }

  /** Mark static resource-node LOD/shadow state dirty after membership or model changes. */
  private markResourceVisualLodsDirty(): void {
    this.resourceVisualLodPendingCount = this.resourceVisualLodQueue.size;
  }

  /**
   * Refresh unit and static-world visual LODs on independent, bounded cadences.
   * Resource LOD is camera-dependent: once a stable camera has been processed,
   * static nodes are not revisited until the camera, viewport, or roster changes.
   */
  private updateUnitVisualLods(dt: number): void {
    const elapsed = Math.min(dt, 0.25);
    this.unitLodAccumulator += elapsed;
    this.buildingLodAccumulator = Math.min(0.1, this.buildingLodAccumulator + elapsed);
    this.resourceLodAccumulator = Math.min(0.1, this.resourceLodAccumulator + elapsed);

    const updateUnits = this.unitLodAccumulator >= 0.22;
    const viewportHeight = Math.max(
      1,
      this.renderer.domElement.height || this.renderer.domElement.clientHeight || 720
    );
    const cameraChanged = updateResourceVisualLodCameraSnapshot(
      this.resourceVisualLodCameraSnapshot,
      this.camera.position.x,
      this.camera.position.y,
      this.camera.position.z,
      this.camera.getEffectiveFOV(),
      viewportHeight,
    );
    if (cameraChanged) {
      this.markResourceVisualLodsDirty();
      this.markBuildingVisualLodsDirty();
    }

    const inspectedBuildingId =
      this.inspectedEntity?.type === 'building' ? this.inspectedEntity.id : null;
    const buildingSelectionChanged =
      this.buildingVisualLodSelectedBuildingId !== this.selectedBuildingId ||
      this.buildingVisualLodInspectedBuildingId !== inspectedBuildingId;
    if (buildingSelectionChanged) {
      this.buildingVisualLodSelectedBuildingId = this.selectedBuildingId;
      this.buildingVisualLodInspectedBuildingId = inspectedBuildingId;
      this.markBuildingVisualLodsDirty();
      // A newly selected building gets its high-detail representation immediately.
      const selectedMesh = this.selectedBuildingId
        ? this.buildingMeshes.get(this.selectedBuildingId)
        : undefined;
      if (selectedMesh?.visible) {
        updateBuildingVisualLod(selectedMesh, this.camera, viewportHeight, true);
        updateDistanceShadowLod(selectedMesh, this.camera, viewportHeight, true);
      }
    }

    const updateBuildings =
      this.buildingVisualLodPendingCount > 0 &&
      this.buildingLodAccumulator >= 0.1;
    const updateResources =
      this.resourceVisualLodPendingCount > 0 &&
      this.resourceLodAccumulator >= 0.1;
    if (!updateUnits && !updateBuildings && !updateResources) return;

    if (updateUnits) this.unitLodAccumulator = 0;
    if (updateBuildings) this.buildingLodAccumulator = 0;
    if (updateResources) this.resourceLodAccumulator = 0;

    this.camera.updateMatrixWorld(true);
    // Camera FOV and viewport are shared by every object in this LOD pass.
    const lodFocalPixels = getLodFocalPixels(viewportHeight, this.camera.getEffectiveFOV());

    if (updateUnits) {
      const highDetailUnitIds = this.unitAnimationHighDetailIds;
      const unitCameraChanged = updateResourceVisualLodCameraSnapshot(
        this.unitVisualLodCameraSnapshot,
        this.camera.position.x,
        this.camera.position.y,
        this.camera.position.z,
        this.camera.getEffectiveFOV(),
        viewportHeight,
      );
      const dyingEffectCount = this.dyingEffects.length;
      let roleMarkersDirty =
        unitCameraChanged ||
        dyingEffectCount !== this.unitRoleMarkerDyingEffectCount ||
        dyingEffectCount > 0;
      this.unitRoleMarkerDyingEffectCount = dyingEffectCount;

      for (const unit of this.units) {
        const mesh = this.unitMeshes.get(unit.id);
        if (!mesh) continue;

        let snapshot = mesh.userData.unitVisualLodSnapshot as
          | ReturnType<typeof createUnitVisualLodSnapshot>
          | undefined;
        if (unit.hp <= 0 || !mesh.visible) {
          if (snapshot) {
            roleMarkersDirty = updateUnitVisualLodSnapshot(
              snapshot,
              unit.x,
              unit.z,
              unit.level || 1,
              unit.unitDef.visual.scale || 1,
              false,
              this.showOverheadBadges,
              false,
            ) || roleMarkersDirty;
          }
          continue;
        }

        const forceHighDetail = highDetailUnitIds.has(unit.id);
        if (!snapshot) {
          snapshot = createUnitVisualLodSnapshot();
          mesh.userData.unitVisualLodSnapshot = snapshot;
        }
        const stateChanged = updateUnitVisualLodSnapshot(
          snapshot,
          unit.x,
          unit.z,
          unit.level || 1,
          unit.unitDef.visual.scale || 1,
          forceHighDetail,
          this.showOverheadBadges,
          true,
        );

        if (!unitCameraChanged && !stateChanged) continue;
        updateUnitVisualLod(mesh, this.camera, viewportHeight, forceHighDetail, unit.level || 1, lodFocalPixels);
        updateDistanceShadowLod(mesh, this.camera, viewportHeight, forceHighDetail, lodFocalPixels);
        roleMarkersDirty = true;
      }

      // Static units no longer force a marker rebuild. Camera, position, level,
      // selection, badge, garrison, and death-effect changes still do.
      if (roleMarkersDirty) this.rebuildUnitRoleMarkerInstances();
    }

    // Buildings are static between camera/selection/lifecycle changes; process a small budget only while dirty.
    if (updateBuildings) {
      const processed = this.buildingVisualLodQueue.process(32, (building) => {
        if (!building.isConstructed || building.hp <= 0) return;
        const mesh = this.buildingMeshes.get(building.id);
        if (!mesh || !mesh.visible || !mesh.parent) return;
        const forceHighDetail =
          this.selectedBuildingId === building.id ||
          this.inspectedEntity?.type === 'building' && this.inspectedEntity.id === building.id;
        updateBuildingVisualLod(mesh, this.camera, viewportHeight, forceHighDetail, lodFocalPixels);
        updateDistanceShadowLod(mesh, this.camera, viewportHeight, forceHighDetail, lodFocalPixels);
      });
      this.buildingVisualLodPendingCount = Math.max(
        0,
        this.buildingVisualLodPendingCount - processed,
      );
    }

    // Process a bounded slice only while a camera/roster/model change is pending.
    if (updateResources) {
      const processed = this.resourceVisualLodQueue.process(64, (mesh) => {
        if (!mesh.visible || !mesh.parent) return;
        const isSelected = this.selectedNodeId === mesh.userData.id;
        updateDistanceShadowLod(mesh, this.camera, viewportHeight, isSelected, lodFocalPixels);
        if (mesh.userData.treeAssetLod) updateTreeVisualLod(mesh, this.camera, viewportHeight, lodFocalPixels);
        if (mesh.userData.deerAssetLod) {
          updateDeerVisualLod(mesh, this.camera, viewportHeight, isSelected, lodFocalPixels);
        }
        if (mesh.userData.fishAssetLod) {
          updateFishVisualLod(mesh, this.camera, viewportHeight, isSelected, lodFocalPixels);
        }
      });
      this.resourceVisualLodPendingCount = Math.max(
        0,
        this.resourceVisualLodPendingCount - processed,
      );
    }

    // Selected resource nodes bypass the normal cadence/batch wait for immediate detail.
    if (updateUnits && this.selectedNodeId) {
      const mesh = this.nodeMeshes.get(this.selectedNodeId);
      if (mesh) {
        updateDistanceShadowLod(mesh, this.camera, viewportHeight, true, lodFocalPixels);
        if (mesh.userData.deerAssetLod) updateDeerVisualLod(mesh, this.camera, viewportHeight, true, lodFocalPixels);
        if (mesh.userData.fishAssetLod) updateFishVisualLod(mesh, this.camera, viewportHeight, true, lodFocalPixels);
      }
    }
  }

  private measureNavCorridorWidth(
    navGrid: NavGrid,
    x: number,
    z: number,
    directionX: number,
    directionZ: number,
  ): number {
    if (
      !Number.isFinite(x) ||
      !Number.isFinite(z) ||
      !Number.isFinite(directionX) ||
      !Number.isFinite(directionZ)
    ) return 0;

    const sideX = -directionZ;
    const sideZ = directionX;
    if (!isNavGridPointWalkable(navGrid, x, z)) return 0;

    let leftWidth = 0;
    let rightWidth = 0;
    for (let offset = navGrid.cellSize; offset <= 4.5; offset += navGrid.cellSize) {
      if (isNavGridPointWalkable(navGrid, x + sideX * offset, z + sideZ * offset)) {
        leftWidth = offset;
      } else {
        break;
      }
    }
    for (let offset = navGrid.cellSize; offset <= 4.5; offset += navGrid.cellSize) {
      if (isNavGridPointWalkable(navGrid, x - sideX * offset, z - sideZ * offset)) {
        rightWidth = offset;
      } else {
        break;
      }
    }
    return leftWidth + rightWidth + navGrid.cellSize;
  }

  private refreshFormationRegroupState(): void {
    this.formationRegroupByGroup.clear();

    // Recycle last refresh's group arrays and member records before rebuilding.
    // Tactical/traffic consumers have finished with this snapshot before the
    // next 150ms refresh, so caller-owned buffers can be safely reused.
    for (const members of this.formationMovementMembersByGroup.values()) {
      for (const member of members) this.formationMovementMemberPool.push(member);
      members.length = 0;
      this.formationMovementMemberArrayPool.push(members);
    }
    this.formationMovementMembersByGroup.clear();

    for (const members of this.formationTacticalMembersByGroup.values()) {
      for (const member of members) this.formationTacticalMemberPool.push(member);
      members.length = 0;
      this.formationTacticalMemberArrayPool.push(members);
    }
    this.formationTacticalMembersByGroup.clear();

    for (const members of this.formationStalledUnitsByGroup.values()) {
      members.length = 0;
      this.formationStalledUnitArrayPool.push(members);
    }
    this.formationStalledUnitsByGroup.clear();
    this.formationTacticalShieldWallByGroup.clear();

    // Build movement, tactical and stalled rosters in one battlefield pass.
    // Reuse group arrays and records; no per-unit wrapper objects are created
    // once the pools have warmed to the largest observed formation.
    for (const unit of this.units) {
      const groupId = unit.formationGroupId;
      if (!groupId || unit.hp <= 0) continue;

      const stuckDuration = unit.stuckDuration || 0;
      if (
        stuckDuration >= FORMATION_REGROUP_STALL_SECONDS &&
        stuckDuration < FORMATION_REGROUP_ABANDON_STALL_SECONDS
      ) {
        let stalledMembers = this.formationStalledUnitsByGroup.get(groupId);
        if (!stalledMembers) {
          stalledMembers = this.formationStalledUnitArrayPool.pop() || [];
          this.formationStalledUnitsByGroup.set(groupId, stalledMembers);
        }
        stalledMembers.push(unit);
      }

      const origin = unit.formationOrderOrigin;
      const goal = unit.formationOrderGoal;
      if (
        unit.garrisonedInBuildingId ||
        !origin ||
        !goal ||
        (unit.state !== 'moving' && unit.state !== 'attacking')
      ) continue;

      let members = this.formationMovementMembersByGroup.get(groupId);
      if (!members) {
        members = this.formationMovementMemberArrayPool.pop() || [];
        this.formationMovementMembersByGroup.set(groupId, members);
      }
      let member = this.formationMovementMemberPool.pop();
      if (!member) {
        member = {
          id: unit.id,
          x: unit.x,
          z: unit.z,
          stuckDuration: unit.stuckDuration,
          formationOrderOrigin: origin,
          formationOrderGoal: goal,
        };
      } else {
        member.id = unit.id;
        member.x = unit.x;
        member.z = unit.z;
        member.stuckDuration = unit.stuckDuration;
        member.formationOrderOrigin = origin;
        member.formationOrderGoal = goal;
      }
      members.push(member);

      let tacticalMembers = this.formationTacticalMembersByGroup.get(groupId);
      if (!tacticalMembers) {
        tacticalMembers = this.formationTacticalMemberArrayPool.pop() || [];
        this.formationTacticalMembersByGroup.set(groupId, tacticalMembers);
      }
      let tacticalMember = this.formationTacticalMemberPool.pop();
      if (!tacticalMember) {
        tacticalMember = { id: unit.id, category: unit.unitDef.category };
      } else {
        tacticalMember.id = unit.id;
        tacticalMember.category = unit.unitDef.category;
      }
      tacticalMembers.push(tacticalMember);
    }

    for (const stalledMembers of this.formationStalledUnitsByGroup.values()) {
      stalledMembers.sort((a, b) =>
        (b.stuckDuration || 0) - (a.stuckDuration || 0) ||
        a.id.localeCompare(b.id),
      );
    }

    for (const [groupId, tacticalMembers] of this.formationTacticalMembersByGroup) {
      // Shield-wall composition is order independent. Tactical slot rank is
      // computed by ID in one pass when requested, so sorting here was unused work.
      this.formationTacticalShieldWallByGroup.set(
        groupId,
        hasFormationShieldWallComposition(tacticalMembers),
      );
    }

    for (const [groupId, members] of this.formationMovementMembersByGroup) {
      const measuredState = measureFormationRegroup(members);
      const stalledUnits = this.formationStalledUnitsByGroup.get(groupId) || [];
      let cached = this.formationPassageCacheByGroup.get(groupId);

      if (stalledUnits.length > 0 || cached) {
        const navGrid = this.getNavGrid();
        const shouldScan =
          !cached ||
          cached.grid !== navGrid ||
          (!cached.passage && this.simTime - cached.scannedAt >= 1.2);
        if (shouldScan && stalledUnits.length > 0) {
          const stalledUnit = stalledUnits[0];
          const goalX =
            stalledUnit.targetX ??
            (stalledUnit.formationOrderGoal && stalledUnit.formationOrderGoal.x);
          const goalZ =
            stalledUnit.targetZ ??
            (stalledUnit.formationOrderGoal && stalledUnit.formationOrderGoal.z);
          if (goalX !== undefined && goalZ !== undefined) {
            const pathIsCurrent =
              !!stalledUnit.waypoints?.length &&
              !!stalledUnit.pathGoal &&
              isWithinRadius2D(stalledUnit.pathGoal.x, stalledUnit.pathGoal.z, goalX, goalZ, 1.8);
            const route = pathIsCurrent
              ? stalledUnit.waypoints!
              : findPath(stalledUnit.x, stalledUnit.z, goalX, goalZ, navGrid, this.pathfindingScratch);
            const passage = findNarrowPassageOnRoute(
              route,
              (x, z, directionX, directionZ) =>
                this.measureNavCorridorWidth(navGrid, x, z, directionX, directionZ),
              3.25,
              stalledUnit,
            );
            cached = { grid: navGrid, scannedAt: this.simTime, passage };
            this.formationPassageCacheByGroup.set(groupId, cached);
          } else {
            cached = { grid: navGrid, scannedAt: this.simTime, passage: null };
            this.formationPassageCacheByGroup.set(groupId, cached);
          }
        } else if (cached && cached.grid !== navGrid) {
          cached = { grid: navGrid, scannedAt: this.simTime, passage: null };
          this.formationPassageCacheByGroup.set(groupId, cached);
        }
      }

      const passage = cached?.passage || undefined;
      let trafficScaleByMemberId = this.formationTrafficScaleByGroup.get(groupId);
      if (passage) {
        if (!trafficScaleByMemberId) {
          trafficScaleByMemberId = new Map<string, number>();
          this.formationTrafficScaleByGroup.set(groupId, trafficScaleByMemberId);
        } else {
          trafficScaleByMemberId.clear();
        }
        buildFormationNarrowPassageTrafficScales(
          members,
          passage,
          trafficScaleByMemberId,
          this.formationTrafficBatchScratch,
        );
      } else {
        trafficScaleByMemberId?.clear();
      }
      let activeMemberCount = 0;
      let slowestProgress = Number.POSITIVE_INFINITY;
      let hasMembersNearPassage = false;
      // One pass replaces filter + some + map + Math.min spread allocations.
      for (const member of members) {
        if (
          Number.isFinite(member.stuckDuration) &&
          (member.stuckDuration as number) >= FORMATION_REGROUP_ABANDON_STALL_SECONDS
        ) continue;

        activeMemberCount++;
        if (passage && !hasMembersNearPassage) {
          const dx = member.x - passage.x;
          const dz = member.z - passage.z;
          const along = dx * passage.directionX + dz * passage.directionZ;
          const lateral = dx * -passage.directionZ + dz * passage.directionX;
          hasMembersNearPassage =
            Math.abs(along) <= passage.halfLength + 8.5 &&
            Math.abs(lateral) <= passage.width * 0.5 + 8.5;
        }
        if (!measuredState) {
          const progress = getFormationMoveProgress(
            member.x,
            member.z,
            member.formationOrderOrigin,
            member.formationOrderGoal,
          );
          if (progress < slowestProgress) slowestProgress = progress;
        }
      }

      if (measuredState || hasMembersNearPassage) {
        this.formationRegroupByGroup.set(groupId, {
          slowestProgress:
            measuredState?.slowestProgress ??
            (activeMemberCount > 0 && Number.isFinite(slowestProgress) ? slowestProgress : 0),
          activeMemberCount: measuredState?.activeMemberCount ?? activeMemberCount,
          stalledMemberCount: measuredState?.stalledMemberCount ?? 0,
          members,
          narrowPassage: passage,
          trafficScaleByMemberId: trafficScaleByMemberId || EMPTY_FORMATION_TRAFFIC_SCALES,
        });
      } else {
        this.formationPassageCacheByGroup.delete(groupId);
      }
    }

    for (const groupId of this.formationPassageCacheByGroup.keys()) {
      if (!this.formationMovementMembersByGroup.has(groupId)) {
        this.formationPassageCacheByGroup.delete(groupId);
      }
    }
    for (const groupId of this.formationTrafficScaleByGroup.keys()) {
      if (!this.formationMovementMembersByGroup.has(groupId)) {
        this.formationTrafficScaleByGroup.delete(groupId);
      }
    }
  }

  private assignFormationMovement(
    unit: UnitEntity,
    groupId: string,
    origin: { x: number; z: number },
    goal: { x: number; z: number },
  ): void {
    unit.formationGroupId = groupId;
    unit.formationOrderOrigin = { ...origin };
    unit.formationOrderGoal = { ...goal };
    unit.stuckDuration = 0;
    unit.stuckAccumulator = 0;
    unit.pathRecoveryCooldown = 0;
  }

  private clearFormationMovement(unit: UnitEntity): void {
    unit.kitingRetreatGoal = undefined;
    unit.formationGroupId = undefined;
    unit.formationOrderOrigin = undefined;
    unit.formationOrderGoal = undefined;
    this.clearFormationTacticalState(unit);
  }

  /** Enter a clean wildlife disengagement state with a fresh, ungrouped retreat route. */
  private beginWildlifeHuntRetreat(
    unit: UnitEntity,
    destination: { x: number; z: number },
    actionText: string,
    shelterBuildingId?: string,
  ): void {
    this.clearFormationMovement(unit);
    this.cancelUnitAttackWindup(unit);
    unit.targetEntityId = undefined;
    unit.targetResourceNodeId = undefined;
    unit.targetBuildingId = undefined;
    unit.targetGarrisonBuildingId = shelterBuildingId;
    unit.attackMoveGoal = null;
    unit.wallPatrolRoute = undefined;
    unit.wallPatrolIndex = undefined;
    unit.moraleRoutGoal = undefined;
    unit.commandQueue = undefined;
    unit.queuedGatherStopAfterDeposit = false;
    unit.wildlifeHuntApproachAngle = undefined;
    unit.wildlifeHuntApproachTargetNodeId = undefined;
    unit.wildlifeHuntApproachGoal = undefined;
    unit.wildlifeCarcassHarvestNodeId = undefined;
    unit.wildlifeCarcassHarvestActive = undefined;
    unit.wildlifeCarcassHarvestSlotIndex = undefined;
    unit.wildlifeCarcassWaitNodeId = undefined;
    unit.wildlifeCarcassWaitSlotIndex = undefined;
    unit.waypoints = undefined;
    unit.pathGoal = undefined;
    unit.pathCooldown = 0;
    unit.pathRecoveryCooldown = 0;
    unit.stuckDuration = 0;
    unit.stuckAccumulator = 0;
    if (unit.lastProgressCheckPos) {
      unit.lastProgressCheckPos.x = unit.x;
      unit.lastProgressCheckPos.z = unit.z;
    } else {
      unit.lastProgressCheckPos = { x: unit.x, z: unit.z };
    }
    setUnitVelocity(unit, 0, 0);
    unit.attackWindupRemaining = undefined;
    unit.attackWindupTargetId = undefined;
    unit.attackRecoveryRemaining = undefined;
    unit.wildlifeHuntRetreating = !shelterBuildingId;
    unit.targetX = shelterBuildingId ? undefined : destination.x;
    unit.targetZ = shelterBuildingId ? undefined : destination.z;
    (unit as any)._attackSwing = 0;
    (unit as any)._attackSwingDuration = undefined;
    (unit as any)._retargetTimer = 0;
    (unit as any)._huntHitCd = undefined;
    (unit as any)._huntAttackSwing = 0;
    unit.state = shelterBuildingId ? 'garrisoning' : 'moving';
    unit.currentActionText = actionText;
  }

  private clearFormationTacticalState(unit: UnitEntity): void {
    // Most individual combat units never own tactical formation state. Avoid
    // rewriting five already-empty fields on every attack simulation step.
    if (
      unit.formationTacticalTargetId === undefined &&
      unit.formationTacticalAnchor === undefined &&
      unit.formationTacticalGoal === undefined &&
      unit.formationTacticalRole === undefined &&
      unit.formationTacticalShieldWall === undefined
    ) return;

    unit.formationTacticalTargetId = undefined;
    unit.formationTacticalAnchor = undefined;
    unit.formationTacticalGoal = undefined;
    unit.formationTacticalRole = undefined;
    unit.formationTacticalShieldWall = undefined;
  }

  private rebuildCombatSpatialIndex(): void {
    if (this.combatSpatialIndex) {
      rebuildCombatSpatialIndexInPlace(this.combatSpatialIndex, this.units, this.buildings);
      return;
    }
    this.combatSpatialIndex = createCombatSpatialIndex(this.units, this.buildings);
  }

  /** Returns every living unit inside an aura, including sheltered cargo/garrisons. */
  private queryNearbyBuildingAuraUnits(
    x: number,
    z: number,
    radius: number,
  ): UnitEntity[] {
    if (!this.combatSpatialIndex) this.rebuildCombatSpatialIndex();
    return queryCombatAuraUnits(
      this.combatSpatialIndex!,
      this.combatUnitLookupById,
      x,
      z,
      radius,
      this.buildingAuraUnitsScratch,
      this.buildingAuraUnitCandidatesScratch,
      this.buildingAuraBuildingCandidatesScratch,
      this.buildingAuraIncludedUnitIdsScratch,
    );
  }

  /**
   * Build construction reservations and the active commander roster in one
   * battlefield pass before individual units are updated. Both snapshots use
   * the same current unit roster, so a second leader-only traversal is redundant.
   */
  private rebuildActiveConstructionWorkerCounts(): void {
    const counts = this.activeConstructionWorkerCountByBuilding;
    counts.clear();
    const approachIndex = this.constructionApproachSpatialIndex;
    approachIndex.beginRebuild();
    const leadershipUnitsByFaction = this.battlefieldLeadershipUnitByFaction;
    const leadershipScoresByFaction = this.battlefieldLeadershipScoreByFaction;
    leadershipUnitsByFaction.clear();
    leadershipScoresByFaction.clear();

    for (const worker of this.units) {
      const aura = worker.unitDef.leadershipAura;
      if (aura && worker.hp > 0 && !worker.garrisonedInBuildingId) {
        const score =
          aura.moraleRecoveryPerSecond +
          aura.moraleShockResistance * 4 +
          aura.suppressionResistance * 3;
        const current = leadershipUnitsByFaction.get(worker.faction);
        const currentScore = leadershipScoresByFaction.get(worker.faction) ?? -Infinity;
        if (
          !current ||
          score > currentScore ||
          (score === currentScore && worker.id.localeCompare(current.id) < 0)
        ) {
          leadershipUnitsByFaction.set(worker.faction, worker);
          leadershipScoresByFaction.set(worker.faction, score);
        }
      }

      // Most units are not active builders. Test the inexpensive state/target
      // gates first, before finite-coordinate checks and the building-ID lookup.
      // Keep the later HP/position validation for every unit type that can build.
      if (
        worker.state !== 'building' ||
        !worker.targetBuildingId ||
        worker.garrisonedInBuildingId
      ) continue;
      if (
        !Number.isFinite(worker.hp) ||
        worker.hp <= 0 ||
        !Number.isFinite(worker.x) ||
        !Number.isFinite(worker.z)
      ) continue;

      const building = this.combatBuildingLookupById.get(worker.targetBuildingId);
      if (
        !building ||
        !Number.isFinite(building.hp) ||
        building.hp <= 0 ||
        !Number.isFinite(building.x) ||
        !Number.isFinite(building.z) ||
        building.faction !== worker.faction ||
        this.isConstructionCancellationPending(building.id)
      ) continue;

      if (worker.unitDef.category === 'worker') {
        const approachPoint = this.writeConstructionApproachReservationPoint(
          worker,
          building,
          this.constructionApproachIndexPointScratch,
        );
        approachIndex.insert(worker, approachPoint.x, approachPoint.z);
      }

      const repairingWall =
        !!building.wallBreached &&
        !!building.buildingDef.isWall &&
        building.isConstructed;
      const buildingRadius = Math.max(
        getBuildingCollisionRadius(building),
        repairingWall ? building.buildingDef.size : 0,
      );
      const buildReach = Math.max(2.2, buildingRadius + 1.55);
      accumulateActiveConstructionWorkerCount(counts, worker, building, buildReach);
    }
  }

  private rebuildCombatEntityLookups(): void {
    // Entity IDs are stable while an entity is alive. Rebuild only when roster
    // membership changes; unit/building position updates do not invalidate maps.
    if (
      this.combatUnitLookupSource !== this.units ||
      this.combatUnitLookupLength !== this.units.length
    ) {
      rebuildEntityIdIndex(this.combatUnitLookupById, this.units);
      this.combatUnitOrderById.clear();
      for (let index = 0; index < this.units.length; index++) {
        const unitId = this.units[index].id;
        if (!this.combatUnitOrderById.has(unitId)) {
          this.combatUnitOrderById.set(unitId, index);
        }
      }
      this.combatUnitLookupSource = this.units;
      this.combatUnitLookupLength = this.units.length;
    }
    if (
      this.combatBuildingLookupSource !== this.buildings ||
      this.combatBuildingLookupLength !== this.buildings.length
    ) {
      rebuildEntityIdIndex(this.combatBuildingLookupById, this.buildings);
      this.combatBuildingLookupSource = this.buildings;
      this.combatBuildingLookupLength = this.buildings.length;
    }
  }

  private rebuildResourceNodeLookup(): void {
    if (
      this.resourceNodeLookupSource !== this.resourceNodes ||
      this.resourceNodeLookupLength !== this.resourceNodes.length
    ) {
      rebuildEntityIdIndex(this.resourceNodeLookupById, this.resourceNodes);
      this.resourceNodeLookupSource = this.resourceNodes;
      this.resourceNodeLookupLength = this.resourceNodes.length;
    }
  }

  /**
   * Resolve stable entity IDs through match-scoped maps. The maps rebuild only
   * when a roster array or its membership changes, not when entities move or
   * take damage. This keeps selection, commands and raycast hit resolution O(1).
   */
  public getUnitById(unitId: string): UnitEntity | undefined {
    this.rebuildCombatEntityLookups();
    return this.combatUnitLookupById.get(unitId);
  }

  public getBuildingById(buildingId: string): BuildingEntity | undefined {
    this.rebuildCombatEntityLookups();
    return this.combatBuildingLookupById.get(buildingId);
  }

  public getResourceNodeById(nodeId: string): ResourceNode | undefined {
    this.rebuildResourceNodeLookup();
    return this.resourceNodeLookupById.get(nodeId);
  }

  /**
   * Uses one nearby-candidate query for both hostile target scoring and local ally
   * focus bonuses. The existing scoring function still applies exact range,
   * hostility, counter-unit and target-priority checks.
   */
  private selectNearbyCombatTarget(
    attacker: UnitEntity,
    maxSearchRange: number,
    includeBuildings = true,
    context?: CombatTargetContext,
  ): UnitEntity | BuildingEntity | null {
    if (!this.combatSpatialIndex) this.rebuildCombatSpatialIndex();
    const safeRange = Number.isFinite(maxSearchRange)
      ? Math.max(0, maxSearchRange)
      : Infinity;
    const queryRadius = Math.max(16, safeRange);
    const candidates = queryCombatSpatialTargetCandidates(
      this.combatSpatialIndex!,
      attacker.x,
      attacker.z,
      queryRadius,
      includeBuildings,
      this.combatTargetQueryScratch,
    );
    const scoreContext = this.combatTargetContextScratch;
    scoreContext.defendAnchor = context?.defendAnchor;
    scoreContext.clusterFocusTargetId = context?.clusterFocusTargetId;
    scoreContext.maxSearchRange = safeRange;
    return selectOptimalCombatTarget(
      attacker,
      candidates.units,
      includeBuildings ? candidates.buildings : this.emptyCombatBuildingCandidates,
      candidates.units,
      scoreContext,
      this.combatTargetSelectionScratch,
    );
  }

  /**
   * Selects an AI squad's local focus target from the post-collision spatial snapshot.
   * The selector still performs its own exact range/hostility/score checks; this only
   * limits the candidate roster to the same centroid radius it already evaluates.
   */
  private selectNearbyClusterFocusTarget(
    squadUnits: UnitEntity[],
    maxSearchRange: number,
  ): UnitEntity | BuildingEntity | null {
    if (squadUnits.length === 0) return null;
    if (!this.combatSpatialIndex) this.rebuildCombatSpatialIndex();

    // Match selectClusterFocusTarget's centroid exactly, including dead squad
    // entries: they remain part of the formation center but not the target roster.
    let sumX = 0;
    let sumZ = 0;
    for (const unit of squadUnits) {
      sumX += unit.x;
      sumZ += unit.z;
    }
    const centerX = sumX / squadUnits.length;
    const centerZ = sumZ / squadUnits.length;

    // Mirror the target selector's squared-distance epsilon slack so candidates
    // accepted exactly at the range boundary are never dropped by the broad phase.
    const safeRange =
      maxSearchRange === Infinity
        ? Infinity
        : Number.isFinite(maxSearchRange)
          ? Math.max(0, maxSearchRange)
          : 26;
    const rangeSquared = safeRange * safeRange;
    const rangeSlack = Number.isFinite(rangeSquared)
      ? Math.max(1, rangeSquared) * Number.EPSILON * 4
      : 0;
    const queryRadius = safeRange === Infinity
      ? Infinity
      : Math.sqrt(rangeSquared + rangeSlack);

    const candidates = queryCombatSpatialIndex(
      this.combatSpatialIndex!,
      centerX,
      centerZ,
      queryRadius,
      this.combatTargetQueryScratch,
    );
    return selectClusterFocusTarget(
      squadUnits,
      candidates.units,
      candidates.buildings,
      { maxEnemyRangeFromCentroid: maxSearchRange },
    );
  }

  private resolveFormationTacticalSlot(
    unit: UnitEntity,
    target: UnitEntity | BuildingEntity,
    targetRadius: number,
  ): {
    x: number;
    z: number;
    role: FormationTacticalRole;
    shieldWall: boolean;
  } | null {
    const groupId = unit.formationGroupId;
    const groupOrigin = unit.formationOrderOrigin;
    const members = groupId ? this.formationTacticalMembersByGroup.get(groupId) : undefined;
    if (!groupId || !groupOrigin || !members || members.length < 2) {
      this.clearFormationTacticalState(unit);
      return null;
    }

    const shieldWallComposition = this.formationTacticalShieldWallByGroup.get(groupId) ?? false;
    if (
      shieldWallComposition !== !!unit.formationTacticalShieldWall ||
      shouldRefreshFormationTacticalSlot(
        unit.formationTacticalTargetId,
        unit.formationTacticalAnchor,
        target.id,
        target.x,
        target.z,
      )
    ) {
      // Tactical-slot refreshes are synchronous. Reuse one input graph and
      // output record rather than allocating nested coordinates and a result
      // object for every moving formation member.
      const slotInput = this.formationTacticalSlotInputScratch;
      slotInput.unitId = unit.id;
      slotInput.members = members;
      slotInput.category = unit.unitDef.category;
      slotInput.groupOrigin = groupOrigin;
      slotInput.memberPosition.x = unit.x;
      slotInput.memberPosition.z = unit.z;
      slotInput.target.x = target.x;
      slotInput.target.z = target.z;
      slotInput.target.radius = targetRadius;
      slotInput.attackRange = unit.unitDef.stats.range;
      slotInput.unitRadius = getUnitColliderRadius(unit.unitDef.category, unit.unitDef.visual.scale);
      const tacticalSlot = getFormationTacticalSlot(
        slotInput,
        this.formationTacticalSlotCalculationScratch,
      );
      if (!tacticalSlot) {
        this.clearFormationTacticalState(unit);
        return null;
      }

      unit.formationTacticalTargetId = target.id;
      const anchor = unit.formationTacticalAnchor;
      if (anchor) {
        anchor.x = target.x;
        anchor.z = target.z;
      } else {
        unit.formationTacticalAnchor = { x: target.x, z: target.z };
      }
      const goal = unit.formationTacticalGoal;
      if (goal) {
        goal.x = tacticalSlot.x;
        goal.z = tacticalSlot.z;
      } else {
        unit.formationTacticalGoal = { x: tacticalSlot.x, z: tacticalSlot.z };
      }
      unit.formationTacticalRole = tacticalSlot.role;
      unit.formationTacticalShieldWall = tacticalSlot.shieldWall;
      unit.waypoints = undefined;
      unit.pathGoal = undefined;
      unit.pathCooldown = 0;
    }

    const goal = unit.formationTacticalGoal;
    const role = unit.formationTacticalRole;
    if (!goal || !role) return null;

    const result = this.formationTacticalSlotResultScratch;
    result.x = goal.x;
    result.z = goal.z;
    result.role = role;
    result.shieldWall = !!unit.formationTacticalShieldWall;
    return result;
  }
  /**
   * Rebuild deterministic carcass work slots at a bounded simulation cadence.
   * Current workers keep their slots unless a newcomer is meaningfully closer;
   * overflow villagers wait outside the work ring and are promoted on refresh.
   */
  private rebuildWildlifeCarcassHarvestAssignments(): void {
    const hasHarvestableCarcassNodes = this.resourceNodes.some(
      (node) => node.amount > 0 && isWildlifeCarcassNode(node),
    );
    if (!shouldRebuildWildlifeCarcassAssignments(
      hasHarvestableCarcassNodes,
      this.wildlifeCarcassAssignmentsActive,
    )) return;

    for (const candidates of this.wildlifeCarcassCandidatesByNode.values()) candidates.length = 0;
    this.wildlifeCarcassCandidatesByNode.clear();
    this.wildlifeCarcassCandidateArrayPoolCursor = 0;

    for (const unit of this.units) {
      if (
        !Number.isFinite(unit.hp) ||
        unit.hp <= 0 ||
        unit.unitDef.category !== 'worker' ||
        unit.unitDef.isNaval ||
        unit.state !== 'gathering' ||
        !unit.targetResourceNodeId ||
        unit.garrisonedInBuildingId
      ) {
        unit.wildlifeCarcassHarvestNodeId = undefined;
        unit.wildlifeCarcassHarvestActive = undefined;
        unit.wildlifeCarcassHarvestSlotIndex = undefined;
        unit.wildlifeCarcassWaitNodeId = undefined;
        unit.wildlifeCarcassWaitSlotIndex = undefined;
        continue;
      }

      const node = this.resourceNodeLookupById.get(unit.targetResourceNodeId);
      if (!node || !isHuntableWildlifeSubtype(node.subtype)) {
        unit.wildlifeCarcassHarvestNodeId = undefined;
        unit.wildlifeCarcassHarvestActive = undefined;
        unit.wildlifeCarcassHarvestSlotIndex = undefined;
        unit.wildlifeCarcassWaitNodeId = undefined;
        unit.wildlifeCarcassWaitSlotIndex = undefined;
        continue;
      }
      // Living animals use the hunting-party ring, not the carcass harvesting cap.
      // Only a confirmed corpse can receive the limited villager work slots.
      if (!isWildlifeCarcassNode(node)) {
        unit.wildlifeCarcassHarvestNodeId = undefined;
        unit.wildlifeCarcassHarvestActive = undefined;
        unit.wildlifeCarcassHarvestSlotIndex = undefined;
        unit.wildlifeCarcassWaitNodeId = undefined;
        unit.wildlifeCarcassWaitSlotIndex = undefined;
        continue;
      }

      let candidates = this.wildlifeCarcassCandidatesByNode.get(node.id);
      if (!candidates) {
        const poolIndex = this.wildlifeCarcassCandidateArrayPoolCursor++;
        candidates = this.wildlifeCarcassCandidateArrayPool[poolIndex];
        if (!candidates) {
          candidates = [];
          this.wildlifeCarcassCandidateArrayPool[poolIndex] = candidates;
        }
        candidates.length = 0;
        this.wildlifeCarcassCandidatesByNode.set(node.id, candidates);
      }
      // Keep the previous slot marker until selection so incumbents can receive
      // the small hysteresis bonus that prevents movement-induced role oscillation.
      candidates.push(unit);
    }

    const scratch = this.wildlifeCarcassHarvestSelectionScratch;
    for (const [nodeId, candidates] of this.wildlifeCarcassCandidatesByNode) {
      const node = this.resourceNodeLookupById.get(nodeId);
      const capacity = getWildlifeCarcassHarvestCapacity(node?.subtype);
      if (!node || node.amount <= 0 || capacity <= 0) {
        for (const candidate of candidates) {
          candidate.wildlifeCarcassHarvestNodeId = undefined;
          candidate.wildlifeCarcassHarvestActive = undefined;
          candidate.wildlifeCarcassHarvestSlotIndex = undefined;
          candidate.wildlifeCarcassWaitNodeId = undefined;
          candidate.wildlifeCarcassWaitSlotIndex = undefined;
        }
        continue;
      }

      const selected = selectNearestWildlifeCarcassHarvesters(
        candidates,
        nodeId,
        node.x,
        node.z,
        capacity,
        scratch,
      );
      // Preserve each incumbent's exact approach sector before releasing the
      // old roster. Newcomers fill only genuinely unused sectors, so periodic
      // distance refreshes do not make the same villagers cross around the carcass.
      assignWildlifeCarcassHarvestSlotIndices(
        selected,
        nodeId,
        capacity,
        this.wildlifeCarcassSlotUsedScratch,
      );
      for (const candidate of candidates) {
        candidate.wildlifeCarcassHarvestNodeId = nodeId;
        candidate.wildlifeCarcassHarvestActive = false;
        if (!selected.includes(candidate)) candidate.wildlifeCarcassHarvestSlotIndex = undefined;
      }

      const phase = getWildlifeHuntFallbackAngle(nodeId);
      for (const worker of selected) {
        const slotIndex = worker.wildlifeCarcassHarvestSlotIndex;
        if (!Number.isInteger(slotIndex)) continue;
        worker.wildlifeCarcassHarvestActive = true;
        worker.wildlifeCarcassWaitNodeId = undefined;
        worker.wildlifeCarcassWaitSlotIndex = undefined;
        worker.wildlifeHuntApproachAngle = getWildlifeHuntPartySlotAngle(
          slotIndex as number,
          capacity,
          phase,
        );
        worker.wildlifeHuntApproachTargetNodeId = nodeId;
      }

      // Preserve incumbent queue positions; only new/invalid waiters receive a
      // vacant staging slot. This avoids path-goal churn on every roster refresh.
      assignWildlifeCarcassWaitingSlotIndices(
        candidates,
        nodeId,
        this.wildlifeCarcassWaitingSlotUsedScratch,
      );
    }
    this.wildlifeCarcassAssignmentsActive = hasHarvestableCarcassNodes;
  }

  private updateUnits(dt: number, updateBadgePresentation = true) {
    const measureUnitPhases = this.performanceOverlayVisible;
    let unitPhaseStartedAt = measureUnitPhases ? performance.now() : 0;
    this.rebuildCombatEntityLookups();
    this.rebuildResourceNodeLookup();
    this.combatActionLabelObserverFactionId = this.getObservedFactionId();
    this.combatActionLabelObserverTeam =
      this.getParticipant(this.combatActionLabelObserverFactionId)?.team ?? this.humanTeam;
    this.wildlifeCarcassAssignmentRefreshAccumulator += Number.isFinite(dt) ? Math.max(0, dt) : 0;
    if (this.wildlifeCarcassAssignmentRefreshAccumulator >= WILDLIFE_CARCASS_ASSIGNMENT_REFRESH_SECONDS) {
      this.wildlifeCarcassAssignmentRefreshAccumulator %= WILDLIFE_CARCASS_ASSIGNMENT_REFRESH_SECONDS;
      this.rebuildWildlifeCarcassHarvestAssignments();
    }
    this.rebuildActiveConstructionWorkerCounts();
    this.battlefieldLeadershipUnits.length = 0;
    for (const leader of this.battlefieldLeadershipUnitByFaction.values()) {
      this.battlefieldLeadershipUnits.push(leader);
    }

    // Cohesion and narrow-passage recovery do not need a full-entity scan every
    // simulation substep. Refresh at ~6.7 Hz while tactical slots reuse the last
    // coherent group snapshot between refreshes.
    this.formationRegroupRefreshAccumulator += dt;
    if (this.formationRegroupRefreshAccumulator >= 0.15) {
      this.formationRegroupRefreshAccumulator = Math.min(
        Math.max(0, this.formationRegroupRefreshAccumulator - 0.15),
        0.075,
      );
      this.refreshFormationRegroupState();
    }
    // Preserve the roster array and compact survivors in place only when casualties occur.
    // A reusable dead-ID set avoids copying the entire living roster just to prune references.
    const currentUnits = this.units;
    const badgeRefreshUnitCount = updateBadgePresentation ? currentUnits.length : 0;
    const unitBadgeWallClockNow = updateBadgePresentation ? performance.now() : 0;
    const previousBadgeBudgetAtMs = this.unitBadgeRefreshLastBudgetAtMs;
    const badgeRefreshElapsedWallMs = Number.isFinite(previousBadgeBudgetAtMs)
      ? Math.max(0, unitBadgeWallClockNow - previousBadgeBudgetAtMs)
      : UNIT_BADGE_REFRESH_INTERVAL_MS;
    const badgeRefreshBudget = getUnitBadgeRefreshBudget(
      badgeRefreshUnitCount,
      badgeRefreshElapsedWallMs,
    );
    if (updateBadgePresentation) this.unitBadgeRefreshLastBudgetAtMs = unitBadgeWallClockNow;
    const badgeRefreshStartIndex = badgeRefreshUnitCount > 0
      ? ((this.unitBadgeRefreshCursor % badgeRefreshUnitCount) + badgeRefreshUnitCount) % badgeRefreshUnitCount
      : 0;
    const badgeRefreshWindowEnd = badgeRefreshStartIndex + badgeRefreshBudget;
    const badgeRefreshWindowWraps = badgeRefreshWindowEnd > badgeRefreshUnitCount;
    const badgeRefreshWindowWrappedEnd = badgeRefreshWindowWraps
      ? badgeRefreshWindowEnd - badgeRefreshUnitCount
      : badgeRefreshWindowEnd;
    const deadUnitIds = this.deadUnitIdsScratch;
    deadUnitIds.clear();
    let survivingUnitWriteIndex = 0;
    let removedUnitCount = 0;

    if (measureUnitPhases) {
      this.performanceCurrentSimulationPhases.unitUpdatePreparationMs += performance.now() - unitPhaseStartedAt;
      unitPhaseStartedAt = performance.now();
    }

    for (let unitIndex = 0; unitIndex < currentUnits.length; unitIndex++) {
      const unit = currentUnits[unitIndex];
      // Unit meshes remain keyed by stable unit ID for the unit's full lifetime.
      // Resolve once and reuse through death, garrison and badge handling.
      const unitMesh = this.unitMeshes.get(unit.id);
      if (unit.hp <= 0) {
        unit.wildlifeCarcassHarvestNodeId = undefined;
        unit.wildlifeCarcassHarvestActive = undefined;
        unit.wildlifeCarcassHarvestSlotIndex = undefined;
        unit.wildlifeCarcassWaitNodeId = undefined;
        unit.wildlifeCarcassWaitSlotIndex = undefined;
        deadUnitIds.add(unit.id);
        removedUnitCount++;
        if (unit.unitDefId === 'transport_boat' && unit.transportCargoIds?.length) {
          this.unloadTransport(unit);
        }
        // Unit died -> move mesh to smooth KO topple transition instead of sudden vanish!
        const mesh = unitMesh;
        if (mesh) {
          // A unit can die before the final visual substep; place its topple
          // effect at the actual death coordinates rather than the prior frame.
          syncDyingUnitMeshRootTransform(mesh, unit.x, unit.z);
          this.unitMeshes.delete(unit.id);
          const badge = getCachedUnitBadgeByName(
            mesh.userData as UnitBadgeLookupCache<THREE.Sprite>,
            mesh,
          );
          if (badge) badge.visible = false;
          mesh.userData.baseScale = unit.unitDef.visual.scale || 1;
          this.dyingEffects.push({ mesh, age: 0, duration: 0.38, startY: mesh.position.y });
          this.spawnParticleBurst(unit.x, 0.8, unit.z, 'dust', 5);
          sound.playUnitKo(this.getSpatialAudioScale(unit.x, unit.z));
        }
        if (this.isHumanControlled(unit.faction)) {
          this.stats.unitsLost++;
        } else if (this.isSpectatorMode) {
          this.stats.enemiesKilled++;
        } else if (this.isHostileToPlayer(unit)) {
          this.stats.enemiesKilled++;
        }
        continue;
      }

      if (survivingUnitWriteIndex !== unitIndex) {
        currentUnits[survivingUnitWriteIndex] = unit;
      }
      survivingUnitWriteIndex++;

      if (!unit.garrisonedInBuildingId && unit.state === 'idle' && unit.commandQueue && unit.commandQueue.length > 0) {
        this.tryDequeueCommand(unit);
      }

      if (unit.unitDefId === 'transport_boat' && unit.transportCargoIds?.length) {
        const cap = unit.unitDef.stats.carryCapacity || 5;
        if (!unit.currentActionText?.includes('航向') && !unit.currentActionText?.includes('卸載')) {
          unit.currentActionText = `載員 ${unit.transportCargoIds.length}/${cap}`;
        }
      }

      // Cooldowns, timers & passive regeneration
      let unitSubphaseStartedAt = measureUnitPhases ? performance.now() : 0;
      this.refreshUnitMorale(unit, dt);
      this.refreshUnitSuppression(unit, dt);
      const modifierRuntime = unit as UnitEntity & { _combatModifierCache?: UnitCombatModifierCache };
      const moraleScore = unit.morale ?? 100;
      const suppressionScore = unit.suppression ?? 0;
      let combatModifierCache = modifierRuntime._combatModifierCache;
      if (combatModifierCache) {
        updateUnitCombatModifierCache(combatModifierCache, moraleScore, suppressionScore);
      } else if (requiresUnitCombatModifierCache(moraleScore, suppressionScore)) {
        // Healthy/unsuppressed units use one shared immutable neutral cache.
        // Allocate a mutable per-unit cache only after crossing a combat threshold.
        combatModifierCache = createUnitCombatModifierCache();
        modifierRuntime._combatModifierCache = combatModifierCache;
        updateUnitCombatModifierCache(combatModifierCache, moraleScore, suppressionScore);
      }
      const combatModifiers = combatModifierCache ?? NEUTRAL_UNIT_COMBAT_MODIFIER_CACHE;
      const attackRateBuff = unit.buffAttackRateUntil && unit.buffAttackRateUntil > this.simTime ? 1.3 : 1;
      const attackRateSlow = unit.slowUntil && unit.slowUntil > this.simTime
        ? Math.max(0.35, Math.min(1, unit.slowFactor ?? 0.65))
        : 1;
      if (unit.attackCooldown > 0) {
        unit.attackCooldown -= dt * attackRateBuff * attackRateSlow *
          combatModifiers.moraleAttackRateMultiplier * combatModifiers.suppressionAttackRateMultiplier;
      }
      if (unit.attackRecoveryRemaining !== undefined) {
        const recoveryRemaining = advanceUnitAttackRecovery(unit.attackRecoveryRemaining, dt);
        unit.attackRecoveryRemaining = recoveryRemaining > 0 ? recoveryRemaining : undefined;
      }
      if (unit.state !== 'attacking' && unit.unitDefId !== 'mongol_mangudai' && unit.attackWindupTargetId) {
        this.cancelUnitAttackWindup(unit);
      }
      if (unit.abilityCooldown > 0) unit.abilityCooldown -= dt;
      if (unit.pathCooldown && unit.pathCooldown > 0) unit.pathCooldown -= dt;
      if (unit.hitFlashTimer && unit.hitFlashTimer > 0) unit.hitFlashTimer = Math.max(0, unit.hitFlashTimer - dt);
      if (unit.recoilTimer && unit.recoilTimer > 0) unit.recoilTimer = Math.max(0, unit.recoilTimer - dt);
      if (unit.slowUntil && unit.slowUntil <= this.simTime) {
        unit.slowUntil = undefined;
        unit.slowFactor = undefined;
      }
      if (unit.armorShredUntil && unit.armorShredUntil <= this.simTime) {
        unit.armorShredUntil = undefined;
        unit.armorShredAmount = undefined;
      }
      if (unit.buffAttackRateUntil && unit.buffAttackRateUntil <= this.simTime) unit.buffAttackRateUntil = undefined;
      if (unit.unitDef.stats.hpRegenPerSec && unit.hp < unit.maxHp) {
        unit.hp = Math.min(unit.maxHp, unit.hp + unit.unitDef.stats.hpRegenPerSec * dt);
      }

      // Garrisoned units are sheltered from enemy melee/ranged fire & regenerate HP slowly
      if (unit.garrisonedInBuildingId) {
        if (unit.garrisonedInBuildingId.startsWith('transport:')) {
          const boatId = unit.garrisonedInBuildingId.slice('transport:'.length);
          const boatCandidate = this.combatUnitLookupById.get(boatId);
          const boat = boatCandidate && boatCandidate.hp > 0 ? boatCandidate : undefined;
          if (!boat) {
            unit.garrisonedInBuildingId = undefined;
            unit.state = 'idle';
            if (unitMesh) unitMesh.visible = true;
          } else {
            unit.x = boat.x;
            unit.z = boat.z;
            setUnitVelocity(unit, 0, 0);
            if (unitMesh) unitMesh.visible = false;
            if (measureUnitPhases) {
              this.performanceCurrentSimulationPhases.unitUpdateMaintenanceMs += performance.now() - unitSubphaseStartedAt;
            }
            continue;
          }
        }
        const hostId = unit.garrisonedInBuildingId;
        const hostCandidate = hostId ? this.combatBuildingLookupById.get(hostId) : undefined;
        const hostBldg = hostCandidate && hostCandidate.hp > 0 && hostCandidate.isConstructed
          ? hostCandidate
          : undefined;
        if (!hostBldg) {
          unit.garrisonedInBuildingId = undefined;
          unit.state = 'idle';
        } else {
          unit.x = hostBldg.x;
          unit.z = hostBldg.z;
          setUnitVelocity(unit, 0, 0);
          const healRate =
            hostBldg.buildingType === 'mana_well'
              ? 6.0
              : hostBldg.buildingType === 'town_center' || hostBldg.buildingType === 'castle'
              ? 3.0
              : 2.0;
          unit.hp = Math.min(unit.maxHp, unit.hp + healRate * dt);
          if (unitMesh) unitMesh.visible = false;
          if (measureUnitPhases) {
            this.performanceCurrentSimulationPhases.unitUpdateMaintenanceMs += performance.now() - unitSubphaseStartedAt;
          }
          continue;
        }
      }
      if (measureUnitPhases) {
        this.performanceCurrentSimulationPhases.unitUpdateMaintenanceMs += performance.now() - unitSubphaseStartedAt;
        unitSubphaseStartedAt = performance.now();
      }

      // A routed AI soldier runs to a nearby clear position, then rallies at shaken morale.
      if (measureUnitPhases) unitSubphaseStartedAt = performance.now();
      if (unit.moraleRoutGoal) {
        const goal = unit.moraleRoutGoal;
        const retreatDx = unit.x - goal.x;
        const retreatDz = unit.z - goal.z;
        const reached = retreatDx * retreatDx + retreatDz * retreatDz <= 1.3225;
        if (reached || this.simTime >= goal.until) {
          unit.moraleRoutGoal = undefined;
          unit.morale = Math.max(unit.morale ?? 0, 38);
          unit.moraleLastHitAt = this.simTime;
          unit.targetX = undefined;
          unit.targetZ = undefined;
          unit.targetEntityId = undefined;
          unit.waypoints = undefined;
          unit.pathGoal = undefined;
          unit.state = 'idle';
          unit.currentActionText = '🛡️ 潰兵重整 · 恢復陣線';
        } else {
          unit.targetEntityId = undefined;
          unit.attackMoveGoal = null;
          unit.targetX = goal.x;
          unit.targetZ = goal.z;
          unit.state = 'moving';
          unit.currentActionText = '🏃 士氣崩潰 · 潰退重整';
        }
      }

      // Spread nearby-enemy acquisition over a short deterministic cadence. Attack
      // execution and target-locked retargeting remain on their existing simulation clocks.
      const canAcquireNearbyTarget =
        !unit.wildlifeHuntRetreating &&
        unit.unitDef.category !== 'worker' &&
        (unit.state === 'idle' ||
          (unit.state === 'moving' && (!!unit.wallPatrolRoute || !!unit.attackMoveGoal)))
          ? consumeCombatTargetScanCooldown(unit, dt)
          : false;
      let canScanCombatTarget = canAcquireNearbyTarget;

      // Behavior by state
      switch (unit.state) {
        case 'moving':
          if (unit.wallPatrolRoute && unit.unitDef.category !== 'worker' && canScanCombatTarget) {
            canScanCombatTarget = false;
            const patrolThreat = this.selectNearbyCombatTarget(unit, 10);
            if (patrolThreat) {
              unit.targetEntityId = patrolThreat.id;
              unit.waypoints = undefined;
              unit.state = 'attacking';
              this.stepUnitAttacking(unit, dt);
              break;
            }
          }
          if (unit.attackMoveGoal && unit.unitDef.category !== 'worker' && canScanCombatTarget) {
            canScanCombatTarget = false;
            const enemy = this.selectNearbyCombatTarget(
              unit,
              Math.max(13, Math.min(24, unit.unitDef.stats.range + 2)),
            );
            if (enemy) {
              unit.targetEntityId = enemy.id;
              unit.waypoints = undefined;
              unit.state = 'attacking';
              this.stepUnitAttacking(unit, dt);
              break;
            }
          }
          this.stepUnitMoving(unit, dt);
          break;
        case 'attacking':
          this.stepUnitAttacking(unit, dt);
          break;
        case 'gathering':
          this.stepUnitGathering(unit, dt);
          break;
        case 'returning_resource':
          this.stepUnitReturning(unit, dt);
          break;
        case 'building':
          this.stepUnitBuilding(unit, dt);
          this.refreshConstructionApproachSpatialReservation(unit);
          break;
        case 'assembling':
          this.stepUnitFieldAssembly(unit, dt);
          break;
        case 'garrisoning':
          this.stepUnitGarrisoning(unit, dt);
          break;
        case 'idle':
          if (unit.wallPatrolRoute?.length && unit.unitDef.category !== 'worker') {
            const patrolIndex = Math.max(0, Math.min(unit.wallPatrolRoute.length - 1, unit.wallPatrolIndex || 0));
            unit.targetX = unit.wallPatrolRoute[patrolIndex].x;
            unit.targetZ = unit.wallPatrolRoute[patrolIndex].z;
            unit.state = 'moving';
            unit.currentActionText = '🛡️ 恢復城牆巡邏';
            break;
          }
          // Auto acquire nearby hostile enemies with 1v1 counter-matchup scoring (or resume attackMoveGoal if set!)
          if (unit.unitDef.category !== 'worker' && canScanCombatTarget) {
            canScanCombatTarget = false;
            const enemy = this.selectNearbyCombatTarget(
              unit,
              Math.max(14, Math.min(24, unit.unitDef.stats.range + 2)),
            );
            if (enemy) {
              unit.targetEntityId = enemy.id;
              unit.waypoints = undefined;
              unit.state = 'attacking';
            } else if (unit.attackMoveGoal) {
              const goalDx = unit.x - unit.attackMoveGoal.x;
              const goalDz = unit.z - unit.attackMoveGoal.z;
              if (goalDx * goalDx + goalDz * goalDz > 4) {
                unit.targetX = unit.attackMoveGoal.x;
                unit.targetZ = unit.attackMoveGoal.z;
                unit.state = 'moving';
              } else {
                unit.attackMoveGoal = null;
              }
            }
          }
          break;
      }
      if (measureUnitPhases) {
        this.performanceCurrentSimulationPhases.unitUpdateBehaviorMs += performance.now() - unitSubphaseStartedAt;
        unitSubphaseStartedAt = performance.now();
      }

      // Badge presentation is sampled at 5 Hz per unit, with stable phase offsets.
      // Damage/action/level events and the visibility toggle still force an immediate sync.
      const mesh = unitMesh;
      if (updateBadgePresentation && mesh) {
        const badgeCache = mesh.userData as UnitBadgeLookupCache<THREE.Sprite> & {
          overheadBadgesEnabled?: boolean;
          unitBadgePresentation?: UnitBadgePresentationCache;
        };
        const badgesEnabled = this.showOverheadBadges;
        const previousBadgeVisibility = badgeCache.overheadBadgesEnabled;
        const badgeWasEnabled = previousBadgeVisibility === true;
        const badgeVisibilityChanged =
          previousBadgeVisibility !== undefined &&
          previousBadgeVisibility !== badgesEnabled;

        if (!badgesEnabled) {
          if (badgeCache.overheadBadgesEnabled !== false || !badgeCache.unitBadge) {
            const badge = getCachedUnitBadgeByName(badgeCache, mesh);
            if (badge) badge.visible = false;
            badgeCache.overheadBadgesEnabled = false;
          }
        } else {
          const cachedBadge = badgeCache.unitBadge;
          if (!shouldSkipUnitBadgePresentationRefresh(
            !!cachedBadge,
            cachedBadge?.visible,
            badgeVisibilityChanged,
          )) {
          const currentLevel = unit.level || 1;
          const hasImmediateBadgeChange = hasUrgentUnitBadgeChange(
            badgeWasEnabled,
            (unit as any)._lastLvl !== undefined && (unit as any)._lastLvl !== currentLevel,
          );
          // Damage/health labels and ordinary action text share the 5 Hz cadence.
          // Level and visibility changes remain immediate; hit-flash stays frame-driven.
          // The circular window is precomputed once per presentation pass;
          // keep the per-unit hot path to two integer comparisons.
          const isWithinBadgeRefreshBudget = badgeRefreshWindowWraps
            ? unitIndex >= badgeRefreshStartIndex || unitIndex < badgeRefreshWindowWrappedEnd
            : unitIndex >= badgeRefreshStartIndex && unitIndex < badgeRefreshWindowEnd;
          const shouldSyncBadge =
            badgeVisibilityChanged ||
            hasImmediateBadgeChange ||
            (isWithinBadgeRefreshBudget &&
              consumeUnitBadgeRefreshCadence(unit as any, unitBadgeWallClockNow));

          // A new badge starts on its ID-derived phase instead of synchronizing
          // every unit in the same frame. Re-enabling an existing badge remains immediate.
          if (previousBadgeVisibility !== true) badgeCache.overheadBadgesEnabled = true;
          if (shouldSyncBadge) {
            (unit as any).badgeRefreshNextAtMs = unitBadgeWallClockNow + UNIT_BADGE_REFRESH_INTERVAL_MS;
            const badge = getCachedUnitBadgeByName(badgeCache, mesh);
            if (badge) {
              badge.visible = true;
              const isUnderAttack = !!(
                unit.lastDamagedTime &&
                unitBadgeWallClockNow - unit.lastDamagedTime < 2500
              );
              let xpEligible = (unit as any)._xpEligible;
              if (typeof xpEligible !== 'boolean') {
                xpEligible = canUnitGainXp(unit.unitDefId, this.getCivilizationForFaction(unit.faction));
                (unit as any)._xpEligible = xpEligible;
              }
              const lvl = xpEligible ? currentLevel : 1;
              const hpRatio = Math.max(0, Math.min(1, unit.hp / Math.max(1, unit.maxHp)));
              const hpBucket = getUnitBadgeHealthBucket(hpRatio);
              const isDamaged = shouldShowUnitHealthBar(unit.hp, unit.maxHp);
              const lastHpBucket = (unit as any)._lastHpBucket;
              const lastDamageState = (unit as any)._lastDamageState;
              const lastActionText = (unit as any)._lastAction;
              const lastAttack = (unit as any)._lastAttack;
              const lastLvl = (unit as any)._lastLvl;

              if (
                lastHpBucket !== hpBucket ||
                lastDamageState !== isDamaged ||
                lastActionText !== unit.currentActionText ||
                lastAttack !== isUnderAttack ||
                lastLvl !== lvl
              ) {
                (unit as any)._lastHpBucket = hpBucket;
                (unit as any)._lastDamageState = isDamaged;
                (unit as any)._lastAction = unit.currentActionText;
                (unit as any)._lastAttack = isUnderAttack;
                (unit as any)._lastLvl = lvl;

                const observerFactionId = this.combatActionLabelObserverFactionId;
                const observerTeam = this.combatActionLabelObserverTeam;
                let presentation = badgeCache.unitBadgePresentation;
                if (!isUnitBadgePresentationCacheCurrent(
                  presentation,
                  unit.unitDef,
                  unit.faction,
                  observerFactionId,
                  observerTeam,
                  this.humanPlayerId,
                  this.humanTeam,
                  this.isSpectatorMode,
                )) {
                  const hostile = this.isHostileToPlayer(unit);
                  const participantName = this.getParticipant(unit.faction)?.name || '';
                  const prefix = this.isHumanControlled(unit.faction)
                    ? ''
                    : this.isSpectatorMode || hostile
                    ? `${participantName}·`
                    : '友軍·';
                  const unitName = unit.unitDef.name;
                  const firstSpace = unitName.indexOf(' ');
                  const shortName = firstSpace < 0 ? unitName : unitName.slice(0, firstSpace);
                  const icon =
                    unit.unitDefId === 'transport_boat'
                      ? '🚢'
                      : unit.unitDefId === 'war_galley'
                      ? '⛵'
                      : unit.unitDefId === 'greek_fire_siphon'
                      ? '🔥'
                      : unit.unitDefId === 'scout_rider'
                      ? '🔭'
                      : unit.unitDefId === 'anime_katana_shinigami'
                      ? '🗡️'
                      : unit.unitDefId === 'fantasy_paladin'
                      ? '🛡️'
                      : getUnitRoleBadgeIcon(unit.unitDef.visual.modelType, unit.unitDef.category === 'siege');
                  presentation = {
                    unitDefinition: unit.unitDef,
                    factionId: unit.faction,
                    observerFactionId,
                    observerTeam,
                    humanPlayerId: this.humanPlayerId,
                    humanTeam: this.humanTeam,
                    spectatorMode: this.isSpectatorMode,
                    shortName,
                    icon,
                    prefix,
                    hostile,
                  };
                  badgeCache.unitBadgePresentation = presentation;
                }
                const lvlSuffix = xpEligible && lvl >= 2 ? ` ★Lv.${lvl}` : '';
                const displayName = `${presentation.prefix}${presentation.shortName}${lvlSuffix}`;
                const actionText = isUnderAttack
                  ? '⚠️ 遭受攻擊!'
                  : unit.currentActionText || (unit.state === 'idle' ? '💤 待命中' : '');
                updateBadgeSprite(
                  badge,
                  displayName,
                  presentation.icon,
                  isDamaged ? `${Math.ceil(Math.max(0, unit.hp))}/${unit.maxHp}` : '',
                  hpRatio,
                  presentation.hostile,
                  false,
                  actionText,
                  isUnderAttack,
                  isDamaged
                );
              }
            }
          }
          }
        }
      }
      if (measureUnitPhases) {
        this.performanceCurrentSimulationPhases.unitUpdateBadgeMs += performance.now() - unitSubphaseStartedAt;
      }
    }

    if (badgeRefreshUnitCount > 0) {
      this.unitBadgeRefreshCursor = advanceUnitBadgeRefreshCursor(
        badgeRefreshStartIndex,
        badgeRefreshBudget,
        badgeRefreshUnitCount,
      );
    }

    if (measureUnitPhases) {
      this.performanceCurrentSimulationPhases.unitUpdateLoopMs += performance.now() - unitPhaseStartedAt;
      unitPhaseStartedAt = performance.now();
    }

    if (removedUnitCount > 0) {
      currentUnits.length = survivingUnitWriteIndex;
      this.selectedUnitIds = this.selectedUnitIds.filter((id) => !deadUnitIds.has(id));
      this.controlGroups = pruneControlGroupsByDeadUnitIds(this.controlGroups, deadUnitIds);
    }
    deadUnitIds.clear();
    if (measureUnitPhases) {
      this.performanceCurrentSimulationPhases.unitUpdateCleanupMs += performance.now() - unitPhaseStartedAt;
    }
  }

  /**
   * Moves a unit toward (goalX, goalZ) along obstacle-free A* waypoints with automatic re-routing if blocked.
   */
  private moveUnitAlongPath(unit: UnitEntity, goalX: number, goalZ: number, dt: number) {
    const goalShifted = !unit.pathGoal || hasMovementGoalShifted(
      unit.pathGoal.x,
      unit.pathGoal.z,
      goalX,
      goalZ,
    );

    // A materially new destination starts a fresh progress window; do not carry a stall
    // timer from an abandoned order into the next movement command.
    if (goalShifted) {
      unit.stuckDuration = 0;
      unit.stuckAccumulator = 0;
      if (unit.lastProgressCheckPos) {
        unit.lastProgressCheckPos.x = unit.x;
        unit.lastProgressCheckPos.z = unit.z;
      } else {
        unit.lastProgressCheckPos = { x: unit.x, z: unit.z };
      }
    }

    // Most moving units have no active recovery cooldown. Preserve the old
    // Math.max(0, cooldown - dt) edge semantics (including invalid/negative dt)
    // without paying for Math.max on the common zero-cooldown path.
    const remainingRecoveryCooldown = (unit.pathRecoveryCooldown || 0) - dt;
    unit.pathRecoveryCooldown =
      remainingRecoveryCooldown > 0 || remainingRecoveryCooldown !== remainingRecoveryCooldown
        ? remainingRecoveryCooldown
        : 0;
    unit.stuckAccumulator = (unit.stuckAccumulator || 0) + dt;
    if (unit.stuckAccumulator >= MOVEMENT_STALL_SAMPLE_INTERVAL_SECONDS) {
      const elapsed = unit.stuckAccumulator;
      if (unit.lastProgressCheckPos) {
        const movedX = unit.x - unit.lastProgressCheckPos.x;
        const movedZ = unit.z - unit.lastProgressCheckPos.z;
        const movedForStallSample = getMovementStallSampleDistance(movedX, movedZ);
        unit.stuckDuration = advanceMovementStallDuration(
          unit.stuckDuration,
          movedForStallSample,
          elapsed,
        );
      } else {
        unit.stuckDuration = 0;
      }
      if (unit.lastProgressCheckPos) {
        unit.lastProgressCheckPos.x = unit.x;
        unit.lastProgressCheckPos.z = unit.z;
      } else {
        unit.lastProgressCheckPos = { x: unit.x, z: unit.z };
      }
      unit.stuckAccumulator = 0;
    }

    if (shouldRecoverStalledPath(unit.stuckDuration, unit.pathCooldown, unit.pathRecoveryCooldown)) {
      // Force one fresh A* route after prolonged lack of displacement. A cooldown
      // prevents repeated path searches when a physical crowd remains impassable.
      unit.waypoints = undefined;
      unit.pathGoal = undefined;
      unit.pathCooldown = 0;
      unit.pathRecoveryCooldown = MOVEMENT_STALL_RECOVERY_COOLDOWN_SECONDS;
      unit.pathRecoveryCount = (unit.pathRecoveryCount || 0) + 1;
      if (this.aiFactionIds.has(unit.faction)) {
        this.aiPathRecoveryTotal += 1;
      }
    }

    const pathSearchReady = !unit.pathCooldown || unit.pathCooldown <= 0;
    const needsPathSearch =
      !unit.waypoints ||
      (unit.waypoints.length === 0 && pathSearchReady) ||
      (goalShifted && pathSearchReady);
    if (needsPathSearch && pathSearchReady) {
      const measurePathSearch = this.performanceOverlayVisible;
      const isAiPathSearch = measurePathSearch && this.aiFactionIds.has(unit.faction);
      const pathSearchStartedAt = measurePathSearch ? performance.now() : 0;
      // Existing waypoint movement does not consume a nav grid. Resolve (and
      // lazily rebuild) the matching land/water grid only when A* is requested.
      const navGrid = unit.unitDef.isNaval || unit.unitDefId === 'fishing_boat'
        ? this.getWaterNavGrid()
        : this.getNavGrid();
      const nextWaypoints = findPath(unit.x, unit.z, goalX, goalZ, navGrid, this.pathfindingScratch);
      if (measurePathSearch) {
        this.pathSearchTiming = recordPathSearchTiming(
          this.pathSearchTiming,
          Math.max(0, performance.now() - pathSearchStartedAt),
          isAiPathSearch,
          nextWaypoints.length > 0,
        );
      }
      unit.waypoints = nextWaypoints;
      if (unit.pathGoal) {
        unit.pathGoal.x = goalX;
        unit.pathGoal.z = goalZ;
      } else {
        unit.pathGoal = { x: goalX, z: goalZ };
      }
      // Failed routes wait longer before being retried; this avoids an A* loop
      // when terrain fully separates a unit from its destination.
      unit.pathCooldown = nextWaypoints.length > 0 ? 0.4 : 0.85;
    }

    if (!unit.waypoints || unit.waypoints.length === 0) {
      setUnitVelocity(unit, 0, 0);
      return;
    }

    // Advance through waypoints cleanly
    while (unit.waypoints.length > 1) {
      const wp = unit.waypoints[0];
      const waypointDx = unit.x - wp.x;
      const waypointDz = unit.z - wp.z;
      if (waypointDx * waypointDx + waypointDz * waypointDz < 0.5625) {
        unit.waypoints.shift();
      } else {
        break;
      }
    }

    const activeTarget = unit.waypoints[0];
    // Reuse the waypoint vector for both distance and normalized direction.
    // This avoids a helper call and a second pair of coordinate subtractions.
    const waypointDx = activeTarget.x - unit.x;
    const waypointDz = activeTarget.z - unit.z;
    const distToWp = Math.sqrt(waypointDx * waypointDx + waypointDz * waypointDz);
    if (distToWp <= 0.001) return;

    const hasteMult = unit.buffSpeedUntil && unit.buffSpeedUntil > this.simTime ? 1.35 : 1;
    const rootSlow = (unit as any)._rootSlowUntil && (unit as any)._rootSlowUntil > this.simTime ? 0.55 : 1;
    const relicSlow = this.starRelicCarrierId === unit.id ? STAR_RELIC_CARRY_SPEED : 1;
    const mongolSlow = unit.slowUntil && unit.slowUntil > this.simTime
      ? Math.max(0.35, Math.min(1, unit.slowFactor ?? 0.65))
      : 1;
    // updateUnits refreshes this cache once before dispatching each unit's state
    // handler. Movement can be requested more than once by a tactical sub-path,
    // so only initialize here as a defensive fallback; never re-evaluate the same
    // morale/suppression bands again during the same simulation step.
    const modifierRuntime = unit as UnitEntity & { _combatModifierCache?: UnitCombatModifierCache };
    const combatModifierCache = modifierRuntime._combatModifierCache ?? NEUTRAL_UNIT_COMBAT_MODIFIER_CACHE;
    const moraleSpeed = unit.moraleRoutGoal ? 1 : combatModifierCache.moraleMovementSpeedMultiplier;
    const suppressionSpeed = unit.moraleRoutGoal ? 1 : combatModifierCache.suppressionMovementSpeedMultiplier;
    const routSpeed = unit.moraleRoutGoal ? 1.12 : 1;
    let speed = unit.unitDef.stats.speed * hasteMult * rootSlow * relicSlow * mongolSlow * moraleSpeed * suppressionSpeed * routSpeed;
    const regroupState = unit.formationGroupId
      ? this.formationRegroupByGroup.get(unit.formationGroupId)
      : undefined;
    if (
      regroupState &&
      regroupState.stalledMemberCount > 0 &&
      unit.formationOrderOrigin &&
      unit.formationOrderGoal
    ) {
      const progress = getFormationMoveProgress(
        unit.x,
        unit.z,
        unit.formationOrderOrigin,
        unit.formationOrderGoal,
      );
      speed *= getFormationCohesionSpeedScale(progress, regroupState.slowestProgress, true);
    }
    const trafficScale =
      regroupState?.narrowPassage
        ? regroupState.trafficScaleByMemberId.get(unit.id) ?? 1
        : 1;
    if (trafficScale < 0.999) {
      // Waiting for a squadmate is deliberate traffic control, not a pathfinding stall.
      unit.stuckDuration = 0;
      unit.stuckAccumulator = 0;
      if (unit.lastProgressCheckPos) {
        unit.lastProgressCheckPos.x = unit.x;
        unit.lastProgressCheckPos.z = unit.z;
      } else {
        unit.lastProgressCheckPos = { x: unit.x, z: unit.z };
      }
    }
    speed *= trafficScale;
    const dx = waypointDx / distToWp;
    const dz = waypointDz / distToWp;
    const stepLen = Math.min(distToWp, speed * dt);

    setUnitVelocity(unit, dx, dz);
    unit.x += dx * stepLen;
    unit.z += dz * stepLen;
  }

  private stepUnitMoving(unit: UnitEntity, dt: number) {
    // Finish boarding if we were ordered onto a friendly transport
    if (unit.targetEntityId && !unit.unitDef.isNaval) {
      const boatCandidate = this.combatUnitLookupById.get(unit.targetEntityId);
      const boat =
        boatCandidate &&
        boatCandidate.unitDefId === 'transport_boat' &&
        boatCandidate.faction === unit.faction &&
        boatCandidate.hp > 0
          ? boatCandidate
          : undefined;
      if (boat) {
        if (isWithinRadius2D(unit.x, unit.z, boat.x, boat.z, 7.5)) {
          this.boardTransport(boat, [unit]);
          return;
        }
        this.moveUnitAlongPath(unit, boat.x, boat.z, dt);
        unit.currentActionText = '登船中';
        return;
      }
    }

    if (unit.wallPatrolRoute?.length && (unit.targetX === undefined || unit.targetZ === undefined)) {
      const index = Math.max(0, Math.min(unit.wallPatrolRoute.length - 1, unit.wallPatrolIndex || 0));
      unit.targetX = unit.wallPatrolRoute[index].x;
      unit.targetZ = unit.wallPatrolRoute[index].z;
    }
    if (unit.targetX === undefined || unit.targetZ === undefined) {
      unit.wildlifeHuntRetreating = undefined;
      this.clearFormationMovement(unit);
      unit.state = 'idle';
      unit.attackMoveGoal = null;
      unit.currentActionText = '💤 待命中 (閒置)';
      return;
    }

    const targetDx = unit.x - unit.targetX;
    const targetDz = unit.z - unit.targetZ;
    const targetDistanceSquared = targetDx * targetDx + targetDz * targetDz;
    if (targetDistanceSquared < 0.2025 && unit.wallPatrolRoute && unit.wallPatrolRoute.length >= 2) {
      unit.wallPatrolIndex = ((unit.wallPatrolIndex || 0) + 1) % unit.wallPatrolRoute.length;
      const next = unit.wallPatrolRoute[unit.wallPatrolIndex];
      unit.targetX = next.x;
      unit.targetZ = next.z;
      unit.state = 'moving';
      setUnitVelocity(unit, 0, 0);
      unit.waypoints = undefined;
      unit.pathGoal = undefined;
      unit.pathCooldown = 0;
      unit.currentActionText = '🛡️ 沿城牆巡邏';
      return;
    }
    if (targetDistanceSquared < 0.2025) {
      unit.wildlifeHuntRetreating = undefined;
      unit.stuckDuration = 0;
      unit.stuckAccumulator = 0;
      unit.pathRecoveryCooldown = 0;
      this.clearFormationMovement(unit);
      unit.state = 'idle';
      unit.attackMoveGoal = null;
      setUnitVelocity(unit, 0, 0);
      unit.waypoints = undefined;
      if ((unit as any)._unloadOnArrive && unit.unitDefId === 'transport_boat') {
        this.unloadTransport(unit);
      } else if (this.tryDequeueCommand(unit)) {
        return;
      } else {
        unit.currentActionText = '💤 待命中 (閒置)';
      }
      return;
    }

    this.moveUnitAlongPath(unit, unit.targetX, unit.targetZ, dt);
    // Mangudai can fire while galloping, including while disengaging from a hunt.
    // This target scan never replaces targetX/targetZ, so their escape route stays intact;
    // target-locked windup is still interrupted if the enemy leaves the firing envelope.
    if (
      shouldMangudaiAutoFireWhileMoving(unit.unitDefId) &&
      (unit.attackCooldown <= 0 || unit.attackWindupTargetId)
    ) {
      let nearestTarget: UnitEntity | null = null;
      const firingRange = unit.unitDef.stats.range + 1.1;
      const firingRangeSquared = firingRange * firingRange;
      if (!this.combatSpatialIndex) this.rebuildCombatSpatialIndex();
      const nearbyEnemies = queryCombatSpatialUnits(
        this.combatSpatialIndex!,
        unit.x,
        unit.z,
        firingRange + this.combatSpatialIndex!.cellSize,
        this.mangudaiTargetQueryScratch,
      );
      let bestDistanceSquared = firingRangeSquared;
      for (const enemy of nearbyEnemies) {
        if (enemy.hp <= 0 || enemy.garrisonedInBuildingId || !this.isHostile(unit, enemy)) continue;
        const dx = unit.x - enemy.x;
        const dz = unit.z - enemy.z;
        const distanceSquared = dx * dx + dz * dz;
        if (distanceSquared <= bestDistanceSquared) {
          nearestTarget = enemy;
          bestDistanceSquared = distanceSquared;
        }
      }

      if (!nearestTarget) {
        this.cancelUnitAttackWindup(unit);
      } else if (
        unit.attackCooldown <= 0 &&
        (unit.attackRecoveryRemaining ?? 0) <= 0
      ) {
        const timing = getUnitAttackTiming('ranged');
        if (
          unit.attackWindupTargetId !== nearestTarget.id ||
          !Number.isFinite(unit.attackWindupRemaining)
        ) {
          this.cancelUnitAttackWindup(unit);
          unit.attackWindupTargetId = nearestTarget.id;
          unit.attackWindupRemaining = timing.windupSeconds;
          (unit as any)._attackSwingDuration = timing.windupSeconds + 0.14;
          (unit as any)._attackSwing = timing.windupSeconds + 0.14;
        }

        const windup = advanceUnitAttackWindup(
          unit.attackWindupRemaining ?? timing.windupSeconds,
          dt,
          nearestTarget.hp > 0 &&
            !nearestTarget.garrisonedInBuildingId &&
            isWithinRadius2D(unit.x, unit.z, nearestTarget.x, nearestTarget.z, firingRange),
          this.attackWindupProgressScratch,
        );
        if (windup.cancelled) {
          this.cancelUnitAttackWindup(unit);
        } else {
          unit.attackWindupRemaining = windup.remainingSeconds;
          if (windup.ready) {
            unit.attackWindupTargetId = undefined;
            unit.attackWindupRemaining = undefined;
            unit.attackCooldown = Math.max(
              0,
              1 / Math.max(0.35, unit.unitDef.stats.attackRate) - timing.windupSeconds,
            );
            unit.attackRecoveryRemaining = timing.recoverySeconds;
            this.spawnProjectile(
              unit.x, 1.45, unit.z, nearestTarget.id, 'arrow',
              unit.unitDef.stats.attack, unit.unitDef.visual.color, unit.id
            );
          }
        }
      }
    }
    if (!unit.currentActionText || unit.currentActionText.includes('待命')) {
      unit.currentActionText = unit.attackMoveGoal ? '⚔️ 警戒推進中' : '👣 行軍移動中';
    }
  }

  /** Calculates whether a unit is striking an enemy's exposed side or rear. */
  private getUnitDirectionalAttack(
    attacker: UnitEntity,
    defender: UnitEntity,
    attackerX = attacker.x,
    attackerZ = attacker.z,
  ): DirectionalAttackResult {
    const velocityX = defender.velocity.x;
    const velocityZ = defender.velocity.z;
    let facingX = 0;
    let facingZ = 0;

    // Most hit targets are stationary. Use an exact squared-radius fast path so
    // only moving defenders pay for vector normalization and its square root.
    if (isBeyondRadius2D(velocityX, velocityZ, 0, 0, 0.18)) {
      const velocityLength = Math.sqrt(velocityX * velocityX + velocityZ * velocityZ);
      facingX = velocityX / velocityLength;
      facingZ = velocityZ / velocityLength;
    } else {
      const yaw = (defender as any)._desiredYaw;
      if (Number.isFinite(yaw)) {
        facingX = Math.sin(yaw);
        facingZ = Math.cos(yaw);
      }
    }

    return getDirectionalAttackModifierValues(
      attackerX,
      attackerZ,
      defender.x,
      defender.z,
      facingX,
      facingZ,
      attacker.unitDef.category,
      defender.unitDef.category,
      this.directionalAttackResultScratch,
    );
  }

  /**
   * The combat index is rebuilt after movement/collision each simulation step.
   * Expand the broad phase by one cell for that snapshot drift, then let callers
   * apply their exact live range. Separate outputs protect nested morale queries.
   */
  private queryNearbyMoraleUnits(
    x: number,
    z: number,
    exactRadius: number,
    output: UnitEntity[],
  ): UnitEntity[] {
    if (!this.combatSpatialIndex) this.rebuildCombatSpatialIndex();
    const index = this.combatSpatialIndex;
    if (!index) {
      output.length = 0;
      return output;
    }
    return queryCombatSpatialUnits(
      index,
      x,
      z,
      exactRadius + index.cellSize,
      output,
    );
  }

  private startUnitMoraleRout(unit: UnitEntity, attacker?: UnitEntity): void {
    if (unit.moraleRoutGoal || unit.unitDef.category === 'worker' || unit.unitDef.isNaval || this.isHumanControlled(unit.faction)) return;

    let threat = attacker && attacker.hp > 0 && this.isHostile(unit, attacker) ? attacker : undefined;
    if (!threat) {
      const nearbyUnits = this.queryNearbyMoraleUnits(
        unit.x,
        unit.z,
        24,
        this.moraleRoutQueryScratch,
      );
      threat = selectNearestMoraleRoutThreat(
        nearbyUnits,
        unit.id,
        unit.x,
        unit.z,
        24,
        (candidate) => this.isHostile(unit, candidate),
      ) ?? undefined;
    }
    if (!threat) return;

    const goal = getMoraleRoutGoal({
      x: unit.x,
      z: unit.z,
      threatX: threat.x,
      threatZ: threat.z,
      worldLimit: 84,
      retreatDistance: 10.5,
      isPositionClear: (x, z) => this.isLandPointClear(x, z, 0.72),
    });
    if (!goal) return;

    unit.moraleRoutGoal = { ...goal, until: this.simTime + 5.5 };
    unit.moraleRoutCooldownUntil = this.simTime + 22;
    unit.targetEntityId = undefined;
    unit.targetResourceNodeId = undefined;
    unit.targetBuildingId = undefined;
    unit.targetGarrisonBuildingId = undefined;
    unit.attackMoveGoal = null;
    unit.commandQueue = undefined;
    unit.wallPatrolRoute = undefined;
    unit.wallPatrolIndex = undefined;
    unit.kitingRetreatGoal = undefined;
    unit.waypoints = undefined;
    unit.pathGoal = undefined;
    unit.pathCooldown = 0;
    setUnitVelocity(unit, 0, 0);
    this.clearFormationMovement(unit);
    unit.targetX = goal.x;
    unit.targetZ = goal.z;
    unit.state = 'moving';
    unit.currentActionText = '🏃 士氣崩潰 · 潰退重整';
  }

  /**
   * Return the strongest nearby allied commander directly. Keeping this as a
   * unit reference avoids allocating a wrapper object for every unit on every
   * simulation step.
   */
  private getNearbyLeadershipAura(unit: UnitEntity): UnitEntity | null {
    let best: UnitEntity | null = null;
    let bestScore = -Infinity;
    const unitHasTeam = unit.team !== undefined;
    for (const leader of this.battlefieldLeadershipUnits) {
      const aura = leader.unitDef.leadershipAura;
      if (!aura || leader.hp <= 0 || leader.garrisonedInBuildingId) continue;

      // Most units already carry their match team. Use the primitive fast path
      // instead of resolving participant objects on every aura query; retain the
      // participant fallback for old/imported entities that omit team metadata.
      const hostile = unitHasTeam && leader.team !== undefined
        ? areFactionTeamsHostile(unit.faction, unit.team, leader.faction, leader.team)
        : this.isHostile(unit, leader);
      if (hostile) continue;

      const dx = unit.x - leader.x;
      const dz = unit.z - leader.z;
      if (dx * dx + dz * dz > aura.radius * aura.radius) continue;

      // updateUnits rebuilds this score once per simulation step when it picks
      // each faction's best leader. Reuse it instead of recalculating three
      // weighted aura values for every nearby unit; keep a defensive fallback.
      const score = this.battlefieldLeadershipScoreByFaction.get(leader.faction) ??
        (
          aura.moraleRecoveryPerSecond +
          aura.moraleShockResistance * 4 +
          aura.suppressionResistance * 3
        );
      if (!best || score > bestScore) {
        best = leader;
        bestScore = score;
      }
    }
    return best;
  }

  private applyUnitSuppression(
    target: UnitEntity,
    projectileType: Projectile['type'],
    attacker?: UnitEntity,
  ): void {
    if (target.hp <= 0 || target.unitDef.category === 'worker') return;
    const impact = getSuppressionImpact(projectileType, attacker?.unitDef.category);
    if (impact <= 0) return;

    const previousState = getSuppressionCombatModifiers(target.suppression ?? 0).state;
    const leadership = this.getNearbyLeadershipAura(target);
    target.suppression = applySuppressionImpact(
      target.suppression ?? 0,
      impact,
      leadership?.unitDef.leadershipAura?.suppressionResistance ?? 0,
    );
    target.suppressionLastHitAt = this.simTime;
    const nextState = getSuppressionCombatModifiers(target.suppression).state;
    if (nextState !== previousState && nextState !== 'clear') {
      const label = nextState === 'pinned' ? '⛨ 被火力釘制' : '⚑ 遭受壓制';
      const color = nextState === 'pinned' ? '#fb7185' : '#fbbf24';
      this.addFloatingText(target.x, 2.7, target.z, label, color);
    }
  }

  private refreshUnitSuppression(unit: UnitEntity, dt: number): void {
    const suppression = unit.suppression;
    if (!Number.isFinite(suppression)) {
      unit.suppression = 0;
      return;
    }
    const currentSuppression = suppression as number;
    if (currentSuppression <= 0) {
      // Neutral units spend most simulation steps at exactly zero pressure.
      // Avoid rewriting the same value for every unit on every substep.
      if (currentSuppression !== 0) unit.suppression = 0;
      return;
    }
    if (this.simTime - (unit.suppressionLastHitAt ?? -Infinity) <= 1.2) return;
    unit.suppression = decaySuppression(currentSuppression, dt);
    if ((unit.suppression ?? 0) < 0.5) unit.suppression = 0;
  }

  private applyNearbyCasualtyMoraleShock(casualty: UnitEntity): void {
    if (casualty.unitDef.category === 'worker') return;
    const isCommanderCasualty = !!casualty.unitDef.leadershipAura;
    const shockRadius = isCommanderCasualty
      ? Math.max(13, casualty.unitDef.leadershipAura?.radius ?? 0)
      : 9;
    const shockRadiusSquared = shockRadius * shockRadius;
    const nearbyUnits = this.queryNearbyMoraleUnits(
      casualty.x,
      casualty.z,
      shockRadius,
      this.moraleShockQueryScratch,
    );
    for (const ally of nearbyUnits) {
      if (
        ally.id === casualty.id ||
        ally.hp <= 0 ||
        this.isHostile(casualty, ally) ||
        ally.garrisonedInBuildingId ||
        ally.unitDef.category === 'worker'
      ) continue;
      const dx = casualty.x - ally.x;
      const dz = casualty.z - ally.z;
      if (dx * dx + dz * dz > shockRadiusSquared) continue;

      const leadership = this.getNearbyLeadershipAura(ally);
      ally.morale = applyMoraleImpactValues(
        ally.morale ?? 100,
        0,
        ally.maxHp,
        undefined,
        null,
        true,
        false,
        leadership?.unitDef.leadershipAura?.moraleShockResistance ?? 0,
        isCommanderCasualty,
      );
      ally.moraleLastHitAt = this.simTime;
      if (shouldUnitRoutValues(
        ally.morale,
        this.isHumanControlled(ally.faction),
        false,
        !!ally.moraleRoutGoal,
        (ally.moraleRoutCooldownUntil ?? 0) <= this.simTime,
      )) {
        this.startUnitMoraleRout(ally);
      }
    }
  }

  private applyUnitMoraleImpact(
    target: UnitEntity,
    damage: number,
    attacker?: UnitEntity,
    direction: 'flank' | 'rear' | null = null,
  ): void {
    if (target.unitDef.category === 'worker') return;
    const leadership = this.getNearbyLeadershipAura(target);
    target.morale = applyMoraleImpactValues(
      target.morale ?? 100,
      damage,
      target.maxHp,
      attacker?.unitDef.category,
      direction,
      false,
      target.hp <= 0,
      leadership?.unitDef.leadershipAura?.moraleShockResistance ?? 0,
    );
    target.moraleLastHitAt = this.simTime;

    if (target.hp <= 0) {
      this.applyNearbyCasualtyMoraleShock(target);
      return;
    }

    if (shouldUnitRoutValues(
      target.morale,
      this.isHumanControlled(target.faction),
      false,
      !!target.moraleRoutGoal,
      (target.moraleRoutCooldownUntil ?? 0) <= this.simTime,
    )) {
      this.startUnitMoraleRout(target, attacker);
    }
  }

  private refreshUnitMorale(unit: UnitEntity, dt: number): void {
    const morale = unit.morale;
    if (!Number.isFinite(morale)) {
      unit.morale = 100;
      if (unit.leadershipAuraSourceId !== undefined) unit.leadershipAuraSourceId = undefined;
      return;
    }

    // Full-morale and already-routed units cannot recover. Most living units
    // remain at 100 morale, so skip the recovery helper and avoid a redundant
    // source-field write on every simulation substep.
    const currentMorale = morale as number;
    if (currentMorale === 100 || unit.moraleRoutGoal) {
      if (unit.leadershipAuraSourceId !== undefined) unit.leadershipAuraSourceId = undefined;
      return;
    }
    if (
      !shouldRecoverUnitMorale(
        currentMorale,
        unit.moraleLastHitAt,
        this.simTime,
        false,
      )
    ) {
      if (unit.leadershipAuraSourceId !== undefined) unit.leadershipAuraSourceId = undefined;
      return;
    }

    const leadership = this.getNearbyLeadershipAura(unit);
    unit.leadershipAuraSourceId = leadership?.id;
    const isEngaged = unit.state === 'attacking' && !!unit.targetEntityId;
    const baseRecoveryRate = isEngaged ? 0.7 : unit.state === 'idle' ? 4.2 : 2.8;
    const recoveryRate = baseRecoveryRate + (leadership?.unitDef.leadershipAura?.moraleRecoveryPerSecond ?? 0);
    unit.morale = Math.min(100, currentMorale + recoveryRate * dt);
  }

  private cancelUnitAttackWindup(unit: UnitEntity): void {
    if (!unit.attackWindupTargetId && unit.attackWindupRemaining === undefined) return;
    unit.attackWindupTargetId = undefined;
    unit.attackWindupRemaining = undefined;
    (unit as any)._attackSwing = 0;
    (unit as any)._attackSwingDuration = undefined;
  }

  /**
   * Writes a non-melee attack destination into the shared movement scratch.
   * moveUnitAlongPath consumes numeric coordinates synchronously and never
   * retains this point object, so ranged/siege pursuit needs no per-step object.
   */
  private writeCombatTargetPositionScratch(
    target: Pick<UnitEntity | BuildingEntity, 'x' | 'z'>,
  ): { x: number; z: number } {
    const point = this.meleeCombatApproachPointScratch;
    point.x = target.x;
    point.z = target.z;
    return point;
  }

  private stepUnitAttacking(unit: UnitEntity, dt: number) {
    if (!unit.targetEntityId) {
      this.cancelUnitAttackWindup(unit);
      this.clearFormationTacticalState(unit);
      if (!this.tryDequeueCommand(unit)) {
        unit.state = 'idle';
        unit.currentActionText = '💤 待命中 (閒置)';
      }
      return;
    }

    // Unit targets are much more common in live battles. Preserve unit-first
    // resolution semantics while avoiding a second Map lookup for those attacks.
    const targetUnit = this.combatUnitLookupById.get(unit.targetEntityId);
    const targetBuilding = targetUnit
      ? undefined
      : this.combatBuildingLookupById.get(unit.targetEntityId);
    if (
      targetUnit &&
      targetUnit.unitDefId === 'transport_boat' &&
      targetUnit.faction === unit.faction &&
      !unit.unitDef.isNaval
    ) {
      if (isWithinRadius2D(unit.x, unit.z, targetUnit.x, targetUnit.z, 7.0)) {
        this.cancelUnitAttackWindup(unit);
        this.boardTransport(targetUnit, [unit]);
        unit.targetEntityId = undefined;
        return;
      }
      this.cancelUnitAttackWindup(unit);
      this.moveUnitAlongPath(unit, targetUnit.x, targetUnit.z, dt);
      unit.currentActionText = '登船中';
      return;
    }
    let target: UnitEntity | BuildingEntity | undefined = targetUnit || targetBuilding;

    // Smart dynamic re-targeting for AI or attack-moving units (switches off buildings onto approaching soldiers or better 1v1 counters)
    if (
      target &&
      target.hp > 0 &&
      unit.unitDef.category !== 'worker' &&
      !(
        unit.attackWindupTargetId === unit.targetEntityId &&
        Number.isFinite(unit.attackWindupRemaining)
      ) &&
      (!this.isHumanControlled(unit.faction) || !!unit.attackMoveGoal)
    ) {
      const storedRetargetTimer = (unit as any)._retargetTimer;
      const retargetTimer = Number.isFinite(storedRetargetTimer)
        ? storedRetargetTimer as number
        : getInitialCombatRetargetPhaseSeconds(unit.id);
      const rt = retargetTimer + dt;
      if (rt >= COMBAT_RETARGET_SCAN_INTERVAL_SECONDS) {
        (unit as any)._retargetTimer = 0;
        const shouldSwitchOffBuilding =
          target.type === 'building' &&
          unit.unitDef.category !== 'siege' &&
          unit.unitDefId !== 'fantasy_treant';
        const nearbyThreat = this.selectNearbyCombatTarget(
          unit,
          Math.max(11, unit.unitDef.stats.range + 6),
          !shouldSwitchOffBuilding,
        );
        if (nearbyThreat && nearbyThreat.id !== target.id && (shouldSwitchOffBuilding || nearbyThreat.hp < nearbyThreat.maxHp * 0.45)) {
          unit.targetEntityId = nearbyThreat.id;
          unit.kitingRetreatGoal = undefined;
          unit.waypoints = undefined;
          target = nearbyThreat;
        }
      } else {
        (unit as any)._retargetTimer = rt;
      }
    }

    if (!target || target.hp <= 0 || (target.type === 'unit' && (target as UnitEntity).garrisonedInBuildingId)) {
      this.cancelUnitAttackWindup(unit);
      unit.kitingRetreatGoal = undefined;
      this.clearFormationTacticalState(unit);
      unit.targetEntityId = undefined;
      unit.waypoints = undefined;
      if (this.tryDequeueCommand(unit)) return;
      const followUp = this.selectNearbyCombatTarget(
        unit,
        Math.max(unit.attackMoveGoal ? 15 : 12, Math.min(24, unit.unitDef.stats.range + 2)),
      );
      if (followUp && (!this.isHumanControlled(unit.faction) || !!unit.attackMoveGoal)) {
        unit.targetEntityId = followUp.id;
        unit.state = 'attacking';
      } else if (unit.wallPatrolRoute?.length) {
        const patrolIndex = Math.max(0, Math.min(unit.wallPatrolRoute.length - 1, unit.wallPatrolIndex || 0));
        unit.targetX = unit.wallPatrolRoute[patrolIndex].x;
        unit.targetZ = unit.wallPatrolRoute[patrolIndex].z;
        unit.state = 'moving';
        unit.currentActionText = '🛡️ 恢復城牆巡邏';
      } else if (unit.attackMoveGoal) {
        unit.targetX = unit.attackMoveGoal.x;
        unit.targetZ = unit.attackMoveGoal.z;
        unit.state = 'moving';
        unit.currentActionText = '⚔️ 警戒推進中';
      } else {
        unit.state = 'idle';
        unit.currentActionText = '💤 待命中 (閒置)';
      }
      return;
    }

    if (unit.attackWindupTargetId && unit.attackWindupTargetId !== target.id) {
      this.cancelUnitAttackWindup(unit);
    }
    const hasCommittedAttackWindup = isUnitAttackCommitmentValid(
      unit.state === 'attacking',
      unit.attackWindupTargetId === target.id &&
        Number.isFinite(unit.attackWindupRemaining),
      target.hp > 0,
    );

    const targetNameSource = target.type === 'unit'
      ? (target as UnitEntity).unitDef.name
      : (target as BuildingEntity).buildingDef.name;
    const observedFactionId = this.combatActionLabelObserverFactionId;
    const observedTeam = this.combatActionLabelObserverTeam;
    const targetTeam = target.team ?? this.getParticipant(target.faction)?.team;
    const actionLabelCache = ((unit as any)._combatActionLabelCache ??= {}) as CombatActionLabelCache<UnitEntity | BuildingEntity>;
    if (!isCombatActionLabelCacheCurrent(
      actionLabelCache,
      target,
      target.faction,
      targetTeam,
      observedFactionId,
      observedTeam,
      targetNameSource,
    )) {
      updateCombatActionLabelCache(
        actionLabelCache,
        target,
        target.faction,
        targetTeam,
        observedFactionId,
        observedTeam,
        targetNameSource,
        getDisplayFirstWord(targetNameSource),
        this.isHostileToPlayer(target),
      );
    }
    const targetName = actionLabelCache.targetName!;
    if (unit.currentActionText !== actionLabelCache.actionText) {
      unit.currentActionText = actionLabelCache.actionText!;
    }

    const deltaXToTarget = target.x - unit.x;
    const deltaZToTarget = target.z - unit.z;
    const distanceSquaredToTarget =
      deltaXToTarget * deltaXToTarget + deltaZToTarget * deltaZToTarget;
    const range = unit.unitDef.stats.range;

    const targetRadius =
      target.type === 'unit'
        ? getUnitColliderRadius(
            (target as UnitEntity).unitDef.category,
            (target as UnitEntity).unitDef.visual.scale
          )
        : getBuildingCollisionRadius(target as BuildingEntity);
    // Most attack ticks only need an in/out-of-range decision. Avoid a square
    // root for every attacker; keep exact distance for the brief recovery window.
    const beyondAttackRange = isBeyondUnitAttackRangeSquared(
      distanceSquaredToTarget,
      targetRadius,
      range,
    );
    const tacticalSlot = this.resolveFormationTacticalSlot(unit, target, targetRadius);
    const tacticalSlotNeedsReposition = !!tacticalSlot &&
      isBeyondRadius2D(unit.x, unit.z, tacticalSlot.x, tacticalSlot.z, 0.9);

    if (unit.unitDefId !== 'mongol_mangudai') {
      const recoveryRemaining = unit.attackRecoveryRemaining ?? 0;
      const recoveryMode = Number.isFinite(recoveryRemaining) && recoveryRemaining > 0
        ? getUnitAttackRecoveryMovementModeFromSquared(
            recoveryRemaining,
            distanceSquaredToTarget,
            targetRadius,
            range,
            tacticalSlotNeedsReposition,
          )
        : 'ready';
      if (recoveryMode !== 'ready') {
        this.cancelUnitAttackWindup(unit);
        unit.stuckDuration = 0;
        unit.stuckAccumulator = 0;
        if (recoveryMode === 'pursue' || recoveryMode === 'reposition') {
          // The recovery clock keeps ticking globally while the unit advances;
          // it may pursue or restore its formation slot but cannot begin another strike.
          const recoveryGoal = tacticalSlot
            ? tacticalSlot
            : unit.unitDef.category === 'melee'
              ? writeMeleeCombatApproachPoint(this.meleeCombatApproachPointScratch, {
                  attackerX: unit.x,
                  attackerZ: unit.z,
                  targetX: target.x,
                  targetZ: target.z,
                  targetRadius,
                  attackRange: range,
                })
              : this.writeCombatTargetPositionScratch(target);
          this.moveUnitAlongPath(unit, recoveryGoal.x, recoveryGoal.z, dt);
          unit.currentActionText = recoveryMode === 'pursue'
            ? '⚔️ 攻擊後搖 · 移動追擊'
            : '⚔️ 攻擊後搖 · 編隊重新站位';
        } else {
          setUnitVelocity(unit, 0, 0);
          (unit as any)._desiredYaw = Math.atan2(target.x - unit.x, target.z - unit.z);
          unit.currentActionText = '⚔️ 攻擊後搖 · 可移動重新部署';
        }
        return;
      }
    }

    // Mangudai use short, target-locked retreat paths against melee/cavalry threats.
    // Coordinated formations retain their assigned tactical slots instead of kiting independently.
    let kitingRetreating = false;
    const kitingThreat =
      unit.unitDefId === 'mongol_mangudai' &&
      !unit.formationGroupId &&
      target.type === 'unit' &&
      ((target as UnitEntity).unitDef.category === 'melee' ||
        (target as UnitEntity).unitDef.category === 'cavalry');
    if (kitingThreat) {
      const activeGoal = unit.kitingRetreatGoal;
      if (activeGoal && activeGoal.targetId === target.id) {
        if (isBeyondRadius2D(unit.x, unit.z, activeGoal.x, activeGoal.z, 0.75)) {
          this.moveUnitAlongPath(unit, activeGoal.x, activeGoal.z, dt);
          kitingRetreating = true;
        } else {
          unit.kitingRetreatGoal = undefined;
        }
      } else {
        unit.kitingRetreatGoal = undefined;
      }

      if (!kitingRetreating && distanceSquaredToTarget < 4.7 * 4.7) {
        const retreatGoal = getMongolKitingRetreatGoal({
          x: unit.x,
          z: unit.z,
          threatX: target.x,
          threatZ: target.z,
          triggerDistance: 4.7,
          desiredDistance: Math.min(range - 0.35, 5.9),
          worldLimit: 84,
          isPositionClear: (x, z) => this.isLandPointClear(x, z, 0.65),
        });
        if (retreatGoal) {
          unit.kitingRetreatGoal = { ...retreatGoal, targetId: target.id };
          this.moveUnitAlongPath(unit, retreatGoal.x, retreatGoal.z, dt);
          kitingRetreating = true;
        }
      }
    } else {
      unit.kitingRetreatGoal = undefined;
    }
    if (kitingRetreating) {
      this.cancelUnitAttackWindup(unit);
      unit.currentActionText = '🏹 游擊後撤 · 保持射程';
    }

    if (
      !hasCommittedAttackWindup &&
      tacticalSlot &&
      !kitingRetreating &&
      tacticalSlotNeedsReposition
    ) {
      this.cancelUnitAttackWindup(unit);
      this.moveUnitAlongPath(unit, tacticalSlot.x, tacticalSlot.z, dt);
      const roleLabel =
        tacticalSlot.role === 'frontline'
          ? tacticalSlot.shieldWall ? '步兵盾牆' : '步兵防線'
          : tacticalSlot.role === 'backline'
            ? '遠程射位'
            : tacticalSlot.role === 'flank'
              ? '騎兵側翼'
              : '攻城後列';
      unit.currentActionText = `⚔️ 戰術部署 · ${roleLabel}`;
      return;
    }

    if (beyondAttackRange && !hasCommittedAttackWindup) {
      this.cancelUnitAttackWindup(unit);
      if (!kitingRetreating) {
        const pursuitGoal = tacticalSlot
          ? tacticalSlot
          : unit.unitDef.category === 'melee'
            ? writeMeleeCombatApproachPoint(this.meleeCombatApproachPointScratch, {
                attackerX: unit.x,
                attackerZ: unit.z,
                targetX: target.x,
                targetZ: target.z,
                targetRadius,
                attackRange: range,
              })
            : this.writeCombatTargetPositionScratch(target);
        this.moveUnitAlongPath(unit, pursuitGoal.x, pursuitGoal.z, dt);
      }
    } else {
      // In-range units and already-committed swings are engaging, not movement-stalled.
      unit.stuckDuration = 0;
      unit.stuckAccumulator = 0;
      unit.pathRecoveryCooldown = 0;
      // Smoothly face target while fighting
      setUnitVelocity(unit, 0, 0);
      (unit as any)._desiredYaw = Math.atan2(target.x - unit.x, target.z - unit.z);

      if (unit.attackCooldown <= 0) {
        const timing = getUnitAttackTiming(unit.unitDef.category);
        if (
          unit.attackWindupTargetId !== target.id ||
          !Number.isFinite(unit.attackWindupRemaining)
        ) {
          unit.attackWindupTargetId = target.id;
          unit.attackWindupRemaining = timing.windupSeconds;
          (unit as any)._attackSwingDuration = timing.windupSeconds + 0.14;
          (unit as any)._attackSwing = timing.windupSeconds + 0.14;
        }

        const windup = advanceUnitAttackWindup(
          unit.attackWindupRemaining ?? timing.windupSeconds,
          dt,
          isUnitAttackCommitmentValid(
            unit.state === 'attacking',
            unit.targetEntityId === target.id &&
              unit.attackWindupTargetId === target.id,
            target.hp > 0,
          ),
          this.attackWindupProgressScratch,
        );
        if (windup.cancelled) {
          this.cancelUnitAttackWindup(unit);
        } else {
          unit.attackWindupRemaining = windup.remainingSeconds;
          if (!windup.ready) {
            unit.currentActionText = `⚔️ 攻擊前搖 · ${targetName}`;
            return;
          }

          unit.attackWindupTargetId = undefined;
          unit.attackWindupRemaining = undefined;
          // Include the windup in the nominal attack cycle, then apply the
          // short recovery lock after the release.
          const targetAttackRate = target.type === 'building'
            ? unit.unitDef.stats.buildingAttackRate ?? unit.unitDef.stats.attackRate
            : unit.unitDef.stats.attackRate;
          const minimumAttackRate = unit.unitDef.category === 'siege' ? 0.05 : 0.35;
          unit.attackCooldown = Math.max(
            0,
            1 / Math.max(minimumAttackRate, targetAttackRate) - timing.windupSeconds,
          );
          unit.attackRecoveryRemaining = timing.recoverySeconds;

          if (unit.unitDef.stats.range > 2.5) {
          const pType = unit.unitDef.visual.projectileType || 'arrow';
          this.spawnProjectile(
            unit.x,
            1.2,
            unit.z,
            target.id,
            pType,
            unit.unitDef.stats.attack,
            unit.unitDef.visual.color,
            unit.id,
            unit.unitDef.stats.projectileArcHeight,
          );
          if (this.isHumanControlled(unit.faction)) {
            const spatialGain = this.getSpatialAudioScale(unit.x, unit.z);
            if (unit.unitDef.category === 'special') sound.playMagicShot(spatialGain);
            else if (unit.unitDef.category === 'ranged') sound.playArrowShot(spatialGain);
          }
        } else {
          let dmg: number;
          let directionalZone: 'flank' | 'rear' | null = null;
          if (target.type === 'building') {
            const targetBldg = target as BuildingEntity;
            // Sustained sapping / torching on the same structure
            if (unit.siegeTargetId === targetBldg.id) {
              unit.siegeChannelTime = (unit.siegeChannelTime || 0) + 1 / Math.max(0.35, unit.unitDef.stats.attackRate);
            } else {
              unit.siegeTargetId = targetBldg.id;
              unit.siegeChannelTime = 0;
            }
            const supply = this.factionHasSiegeSupply(unit.faction);
            dmg = calculateBuildingDamage(
              unit,
              targetBldg,
              this.ageByFaction[targetBldg.faction] || 1,
              this.getResearchedTechs(targetBldg.faction),
              this.getResearchedTechs(unit.faction),
              this.landmarksByFaction[unit.faction] || [],
              supply
            );
            const assault = getBuildingAssaultProfile(unit);
            targetBldg.lastAttackerFaction = unit.faction;
            if (assault.method === 'greek_fire') {
              dmg += this.applyGreekFireCone(unit, targetBldg);
            }
            const heavy =
              assault.method === 'ram' ||
              assault.method === 'blast' ||
              assault.method === 'greek_fire' ||
              unit.unitDef.category === 'siege';
            this.spawnParticleBurst(
              target.x,
              heavy ? 1.25 : 1.0,
              target.z,
              assault.method === 'greek_fire' || assault.method === 'torch' || assault.method === 'blast'
                ? 'ember'
                : heavy
                ? 'stone'
                : 'ember',
              heavy ? 7 : 4
            );
            this.spawnParticleBurst(target.x, 1.1, target.z, heavy ? 'dust' : 'smoke', 3);
            if (assault.method === 'greek_fire') {
              this.spawnParticleBurst(target.x, 1.6, target.z, 'spark', 8);
            }
            if ((assault.method === 'torch' || assault.method === 'sap') && (unit.siegeChannelTime || 0) >= 3) {
              const pct = Math.min(100, Math.round(((unit.siegeChannelTime || 0) / 12) * 100));
              unit.currentActionText = `掘進 ${pct}%`;
            }
          } else {
            dmg = getUnitVsUnitDamage(
              unit.unitDef.stats.attack,
              target as UnitEntity,
              false,
              this.simTime,
              unit.unitDef.stats.bonusVsCategory
            );
            const directional = this.getUnitDirectionalAttack(unit, target as UnitEntity);
            dmg = Math.max(1, Math.round(dmg * directional.multiplier));
            directionalZone = directional.zone === 'front' ? null : directional.zone;
            this.spawnParticleBurst(target.x, 0.9, target.z, 'hit', 5);
            this.spawnParticleBurst(target.x, 1.0, target.z, 'spark', 3);
          }

          if (target.type === 'building') applyBuildingDamage(target as BuildingEntity, dmg);
          else target.hp -= dmg;
          if (target.type === 'building' && target.hp <= 0 && (target as BuildingEntity).buildingDef.isWall) {
            this.wallEndpointIndexDirty = true;
          }
          if (target.type === 'unit') {
            this.applyUnitMoraleImpact(target as UnitEntity, dmg, unit, directionalZone);
          }
          this.creditMongolRaidTribute(unit, target.type === 'building' ? 'building' : 'unit', target.hp <= 0);
          if (
            target.type === 'unit' &&
            (this.isHumanControlled(unit.faction) || this.isHumanControlled(target.faction))
          ) {
            sound.playSwordHit(this.getSpatialAudioScale(target.x, target.z));
          }
          if (target.type === 'building') this.applyWallBreachIfNeeded(target as BuildingEntity, unit.unitDef.category === 'siege');
          (target as any).lastDamagedTime = performance.now();
          (target as any).hitFlashTimer = 0.085;
          if (target.type === 'unit') {
            (target as UnitEntity).recoilTimer = 0.14;
          }
          if (this.isHumanControlled(target.faction)) {
            this.triggerUnderAttackAlert(target.x, target.z);
          }
          const directionalLabel = directionalZone === 'rear' ? '背襲 ' : directionalZone === 'flank' ? '側襲 ' : '';
          const damageColor = directionalZone === 'rear'
            ? '#fbbf24'
            : directionalZone === 'flank'
              ? '#c084fc'
              : target.type === 'building' && unit.unitDef.category === 'siege'
                ? '#fb923c'
                : '#ef4444';
          this.addFloatingText(target.x, 2.2, target.z, `${directionalLabel}-${dmg}`, damageColor);
          this.awardUnitXp(unit, 8);

          if (target.hp <= 0) {
            unit.kills++;
            this.awardUnitXp(unit, 35);
          }
        }
        }
      }
    }
  }

  private applyWallBreachIfNeeded(building: BuildingEntity, siegeHit: boolean): void {
    if (!siegeHit || !shouldBreachWallAfterSiegeHit(building)) return;
    building.wallBreached = true;
    if (building.buildingType === 'gate') building.gateOpen = true;
    this.navGridDirty = true;
    this.waterNavGridDirty = true;
    const mesh = this.buildingMeshes.get(building.id);
    if (mesh) {
      if (building.buildingType === 'gate') updateGateDoorAnimation(mesh, true, 1.0);
      else applyWallBreachVisuals(mesh, true);
    }
    this.refreshWallTowerConnections();
    this.addFloatingText(building.x, 3.1, building.z, '💥 城牆遭攻城器擊破 · 防線出現缺口！', '#fb923c');
    if (this.selectedBuildingId === building.id) this.onSelectionChange?.();
  }

  /**
   * Selects a resource node by estimated deposited resources per minute.
   * The scoring uses the same A* delivery-route estimate as the economy HUD,
   * plus gather rate, carry capacity, node stock and current node congestion.
   */
  private findBestDeliveredResourceNode(
    worker: UnitEntity,
    resourceType?: ResourceType,
    maxDistance = Infinity,
    options: {
      allowDeepFish?: boolean;
      fishOnly?: boolean;
      allowDangerousHunt?: boolean;
      assignedCounts?: ReadonlyMap<string, number>;
      excludedNodeIds?: ReadonlySet<string>;
    } = {}
  ): ResourceNode | null {
    // Preselect only the best 12 candidates in-place. The old filter -> map ->
    // sort -> slice chain allocated four collections on every worker retarget.
    const candidates = this.resourceNodeCandidateScratch;
    let candidateCount = 0;
    for (const node of this.resourceNodes) {
      if (node.amount <= 0 || (resourceType && node.resourceType !== resourceType)) continue;
      if (!canUnitGatherNode(worker.unitDef, node)) continue;
      if (isLiveDangerousWildlife(node) && !options.allowDangerousHunt) continue;
      if (!options.allowDeepFish && node.subtype === 'deep_fish') continue;
      if (options.fishOnly && node.subtype !== 'deep_fish' && node.subtype !== 'shore_fish') continue;
      if (options.excludedNodeIds?.has(node.id)) continue;

      const approachDistance = getDistance(worker.x, worker.z, node.x, node.z);
      if (!(approachDistance <= maxDistance)) continue;
      const assigned = Math.max(0, options.assignedCounts?.get(node.id) || 0);
      const carcassCapacity = getWildlifeCarcassHarvestCapacity(node.subtype);
      if (
        options.assignedCounts &&
        isWildlifeCarcassNode(node) &&
        carcassCapacity > 0 &&
        assigned >= carcassCapacity
      ) continue;
      const sourceBonus = node.resourceType === 'food' ? getFoodSourcePriority(node.subtype) * 4.5 : 0;
      const richBonus = node.nodeTier === 'rich' ? 4 : 0;
      const preScore = approachDistance + assigned * 5.5 - sourceBonus - richBonus;
      candidateCount = insertResourceNodeCandidate(
        candidates,
        candidateCount,
        node,
        approachDistance,
        assigned,
        preScore,
      );
    }

    if (candidateCount === 0) return null;

    const researchedTechs = this.getResearchedTechs(worker.faction);
    const hasStarOath = (this.starOathUntil[worker.faction] || 0) > this.simTime;
    const gatherSpeed = Math.max(0.01, worker.unitDef.stats.gatherSpeed || 0.5833);
    const carryCapacity = Math.max(1, worker.unitDef.stats.carryCapacity || 1);
    const moveSpeed = Math.max(0.1, worker.unitDef.stats.speed || 1);
    let best: ResourceNode | null = null;
    let bestScore = -Infinity;

    for (let index = 0; index < candidateCount; index++) {
      const candidate = candidates[index];
      const node = candidate.node;
      if (!node) continue;
      const routeDistance = this.estimateResourceDeliveryTravelDistance(worker.faction, worker, node);
      const oneWayDistance = routeDistance !== null && Number.isFinite(routeDistance)
        ? routeDistance
        : candidate.approachDistance;
      const resourceTechMultiplier = getCachedResourceGatherTechMultiplier(
        this.resourceGatherTechMultiplierCache,
        worker.faction,
        researchedTechs,
        node.resourceType,
      );
      const effectiveGatherRate = gatherSpeed * getEffectiveGatherMultiplier(
        node,
        researchedTechs,
        hasStarOath,
        resourceTechMultiplier,
      );
      const deliveredPerMinute = estimateDeliveredResourcePerMinute(
        effectiveGatherRate,
        carryCapacity,
        moveSpeed,
        oneWayDistance
      );
      const stockFactor = 0.55 + 0.45 * Math.min(1, node.amount / (carryCapacity * 2));
      const congestionFactor = 1 + candidate.assigned * 0.18;
      const approachFactor = 1 + candidate.approachDistance / moveSpeed / 45;
      const score = deliveredPerMinute * stockFactor / (congestionFactor * approachFactor);

      if (
        score > bestScore ||
        (Math.abs(score - bestScore) < 1e-9 && (!best || node.id.localeCompare(best.id) < 0))
      ) {
        best = node;
        bestScore = score;
      }
    }

    return best;
  }

  private stepUnitGathering(unit: UnitEntity, dt: number) {
    if (!unit.targetResourceNodeId) {
      if (!this.tryDequeueCommand(unit)) {
        unit.state = 'idle';
        unit.currentActionText = '💤 待命中 (閒置)';
      }
      return;
    }

    const isBoat = !!unit.unitDef.isNaval || unit.unitDefId === 'fishing_boat';
    const node = this.resourceNodeLookupById.get(unit.targetResourceNodeId);
    const assignedWildlife = !!node && isHuntableWildlifeSubtype(node.subtype);
    const militaryHunter = unit.unitDef.category !== 'worker' && assignedWildlife;

    // Finish a military hunt before the generic empty-resource fallback. Otherwise,
    // an exhausted carcass could briefly send a combat unit toward an unrelated food node.
    if (
      node &&
      militaryHunter &&
      (node.amount <= 0 || node.animalAlive === false || (node.animalHp !== undefined && node.animalHp <= 0))
    ) {
      unit.targetResourceNodeId = undefined;
      unit.targetEntityId = undefined;
      unit.targetBuildingId = undefined;
      unit.targetX = undefined;
      unit.targetZ = undefined;
      unit.attackMoveGoal = null;
      unit.wildlifeHuntApproachAngle = undefined;
      unit.wildlifeHuntApproachTargetNodeId = undefined;
      unit.wildlifeHuntApproachGoal = undefined;
      unit.waypoints = undefined;
      unit.pathGoal = undefined;
      unit.pathCooldown = 0;
      setUnitVelocity(unit, 0, 0);
      if (unit.carryingResource && unit.carryingResource.amount <= 0) unit.carryingResource = undefined;
      (unit as any)._gatherNodeType = undefined;
      (unit as any)._huntHitCd = undefined;
      (unit as any)._huntAttackSwing = 0;
      (unit as any)._gatherFxTimer = 0;
      if (!this.tryDequeueCommand(unit)) {
        unit.state = 'idle';
        unit.currentActionText = '🏹 狩獵完成';
      }
      return;
    }

    if (!node || node.amount <= 0 || !canUnitGatherNode(unit.unitDef, node)) {
      unit.wildlifeCarcassHarvestNodeId = undefined;
      unit.wildlifeCarcassHarvestActive = undefined;
      unit.wildlifeCarcassHarvestSlotIndex = undefined;
      unit.wildlifeCarcassWaitNodeId = undefined;
      unit.wildlifeCarcassWaitSlotIndex = undefined;
      const hasQueuedFollowUp = !!unit.commandQueue?.length || !!unit.queuedGatherStopAfterDeposit;
      if (hasQueuedFollowUp) {
        unit.targetResourceNodeId = undefined;
        unit.waypoints = undefined;
        if (unit.carryingResource && unit.carryingResource.amount >= 1) {
          unit.state = 'returning_resource';
          unit.currentActionText = '🏃 送回剩餘資源後執行佇列';
        } else {
          unit.queuedGatherStopAfterDeposit = false;
          if (!this.tryDequeueCommand(unit)) {
            unit.state = 'idle';
            unit.currentActionText = '💤 附近資源已採盡';
          }
        }
        return;
      }

      const carriedType = unit.carryingResource?.type;
      const fallbackType = node?.resourceType ?? carriedType;
      const nextNode = isBoat
        ? this.findBestDeliveredResourceNode(unit, 'food', 95, { allowDeepFish: true, fishOnly: true })
        : this.findBestDeliveredResourceNode(unit, fallbackType, 36);
      if (nextNode) {
        unit.targetResourceNodeId = nextNode.id;
        unit.waypoints = undefined;
        const nextMeta = this.getResourceDisplayMeta(nextNode);
        unit.currentActionText = `${nextMeta.icon} 轉往${nextMeta.action}`;
      } else if (unit.carryingResource && unit.carryingResource.amount >= 1) {
        unit.targetResourceNodeId = undefined;
        unit.waypoints = undefined;
        unit.state = 'returning_resource';
        unit.currentActionText = '🏃 送回剩餘資源';
      } else {
        unit.targetResourceNodeId = undefined;
        if (!this.tryDequeueCommand(unit)) {
          unit.state = 'idle';
          unit.currentActionText = '💤 附近資源已採盡';
        }
      }
      return;
    }

    if (!canUnitReceiveGatherOrder(unit.unitDef, node)) {
      unit.targetResourceNodeId = undefined;
      unit.waypoints = undefined;
      unit.pathGoal = undefined;
      unit.pathCooldown = 0;
      if (!this.tryDequeueCommand(unit)) {
        unit.state = 'idle';
        unit.currentActionText = '⚠️ 無法執行採集命令';
      }
      return;
    }

    const curAmt = Math.round(unit.carryingResource?.amount || 0);
    const cap = unit.unitDef.stats.carryCapacity;
    const rLabel = RESOURCE_SUBTYPE_LABELS[node.subtype || node.resourceType] || '資源';
    const huntingLive = isHuntableWildlifeSubtype(node.subtype) && node.animalAlive !== false && (node.animalHp === undefined || node.animalHp > 0);
    const isWildlifeCarcass = assignedWildlife &&
      (node.animalAlive === false || (node.animalHp !== undefined && node.animalHp <= 0));
    const isCarcassWorker = isWildlifeCarcass && unit.unitDef.category === 'worker';

    if (isCarcassWorker) {
      // A full villager leaves the work roster immediately so another worker can take its slot.
      if (
        unit.carryingResource &&
        Number.isFinite(cap) &&
        cap > 0 &&
        unit.carryingResource.amount >= cap
      ) {
        unit.waypoints = undefined;
        unit.wildlifeCarcassHarvestNodeId = undefined;
        unit.wildlifeCarcassHarvestActive = undefined;
        unit.wildlifeCarcassHarvestSlotIndex = undefined;
        unit.wildlifeCarcassWaitNodeId = undefined;
        unit.wildlifeCarcassWaitSlotIndex = undefined;
        if (unit.commandQueue?.length || unit.queuedGatherStopAfterDeposit) {
          unit.targetResourceNodeId = undefined;
          unit.queuedGatherStopAfterDeposit = true;
        }
        unit.state = 'returning_resource';
        unit.currentActionText = '🏃 運送肉類回基地';
        return;
      }

      const hasHarvestSlot =
        unit.wildlifeCarcassHarvestNodeId === node.id &&
        unit.wildlifeCarcassHarvestActive === true;
      if (!hasHarvestSlot) {
        const waitSlotIndex = unit.wildlifeCarcassWaitNodeId === node.id &&
          Number.isSafeInteger(unit.wildlifeCarcassWaitSlotIndex)
          ? unit.wildlifeCarcassWaitSlotIndex as number
          : -1;
        const waitAngle = getWildlifeHuntFallbackAngle(node.id);
        writeWildlifeCarcassWaitingPoint(
          this.wildlifeCarcassWaitingPointScratch,
          node.x,
          node.z,
          getResourceColliderRadius(node.resourceType, node.subtype),
          waitAngle,
          waitSlotIndex,
        );
        const waitGoal = this.wildlifeCarcassWaitingPointScratch;
        if (isBeyondRadius2D(unit.x, unit.z, waitGoal.x, waitGoal.z, 0.9)) {
          this.moveUnitAlongPath(unit, waitGoal.x, waitGoal.z, dt);
        } else {
          unit.velocity.x = 0;
          unit.velocity.z = 0;
          unit.waypoints = undefined;
          unit.pathGoal = undefined;
          unit.pathCooldown = 0;
        }
        unit.wildlifeHuntApproachGoal = undefined;
        const gatherLabelRuntime = unit as UnitEntity & {
          _gatherActionLabelCache?: ReturnType<typeof createGatherActionLabelCache>;
        };
        const gatherLabelCache =
          gatherLabelRuntime._gatherActionLabelCache ??
          (gatherLabelRuntime._gatherActionLabelCache = createGatherActionLabelCache());
        unit.currentActionText = updateGatherActionLabel(
          gatherLabelCache,
          node.id,
          'carcass-wait',
          rLabel,
          0,
          getWildlifeCarcassHarvestCapacity(node.subtype),
        );
        return;
      }
    }

    const deltaToNodeX = unit.x - node.x;
    const deltaToNodeZ = unit.z - node.z;
    const distanceSquaredToNode =
      deltaToNodeX * deltaToNodeX + deltaToNodeZ * deltaToNodeZ;
    const nodeRadius = getResourceColliderRadius(node.resourceType, node.subtype);
    const isLiveHuntableWildlife =
      assignedWildlife &&
      node.animalAlive !== false &&
      (node.animalHp === undefined || node.animalHp > 0);
    if (isLiveHuntableWildlife) (unit as any)._gatherNodeType = node.subtype;
    // Ordinary resource gatherers do not need the deterministic wildlife
    // approach angle; avoid hashing their unit ID on every simulation substep.
    const fallbackAngle = isLiveHuntableWildlife || isCarcassWorker
      ? getWildlifeHuntFallbackAngle(unit.id)
      : 0;
    const rangedWildlifePlan = isLiveHuntableWildlife && unit.unitDef.category === 'ranged'
      ? getWildlifeRangedHuntPlan(
          unit.x,
          unit.z,
          node.x,
          node.z,
          unit.unitDef.stats.range,
          fallbackAngle,
        )
      : null;

    if (rangedWildlifePlan && rangedWildlifePlan.mode !== 'hold') {
      this.moveUnitAlongPath(unit, rangedWildlifePlan.goalX, rangedWildlifePlan.goalZ, dt);
      unit.currentActionText = rangedWildlifePlan.mode === 'retreat'
        ? '🏹 拉開距離 · 遠程掩護'
        : '🏹 接近射擊位置';
      return;
    }

    if (rangedWildlifePlan) {
      const targetName = node.subtype === 'aurochs' ? '原牛' : node.subtype === 'boar' ? '野豬' : '山羌';
      const gatherLabelRuntime = unit as UnitEntity & {
        _gatherActionLabelCache?: ReturnType<typeof createGatherActionLabelCache>;
      };
      const gatherLabelCache =
        gatherLabelRuntime._gatherActionLabelCache ??
        (gatherLabelRuntime._gatherActionLabelCache = createGatherActionLabelCache());
      unit.currentActionText = updateGatherActionLabel(
        gatherLabelCache,
        node.id,
        'ranged-hunt',
        targetName,
        Math.ceil(node.animalHp ?? getWildlifeMaxHealth(node.subtype)),
      );
    } else {
      const gatherLabelRuntime = unit as UnitEntity & {
        _gatherActionLabelCache?: ReturnType<typeof createGatherActionLabelCache>;
      };
      const gatherLabelCache =
        gatherLabelRuntime._gatherActionLabelCache ??
        (gatherLabelRuntime._gatherActionLabelCache = createGatherActionLabelCache());
      const gatherMode = huntingLive ? 'hunt' : 'gather';
      const gatherSubject = huntingLive
        ? node.subtype === 'aurochs'
          ? '🦬 多人圍獵原牛'
          : node.subtype === 'boar'
            ? '🐗 圍獵野豬'
            : '🦌 狩獵山羌'
        : rLabel;
      const gatherAmount = huntingLive
        ? node.subtype === 'aurochs'
          ? Math.ceil(node.animalHp ?? 360)
          : node.subtype === 'boar'
            ? Math.ceil(node.animalHp ?? 200)
            : Math.ceil(node.animalHp ?? 32)
        : curAmt;
      unit.currentActionText = updateGatherActionLabel(
        gatherLabelCache,
        node.id,
        gatherMode,
        gatherSubject,
        gatherAmount,
        huntingLive ? undefined : cap,
      );
    }

    const usesMeleeHuntSlots =
      (isLiveHuntableWildlife && canUnitUseWildlifeMeleeHuntSlot(unit.unitDef.category)) ||
      (isCarcassWorker &&
        unit.wildlifeCarcassHarvestNodeId === node.id &&
        unit.wildlifeCarcassHarvestActive === true);
    const gatherRange = rangedWildlifePlan?.maxRange ?? (
      usesMeleeHuntSlots
        ? getWildlifeMeleeHuntApproachRange(nodeRadius, unit.unitDef.stats.range)
        : node.subtype === 'deep_fish'
          ? Math.max(5.5, nodeRadius + 4.4)
          : node.subtype === 'shore_fish'
            ? Math.max(3.6, nodeRadius + 2.65)
            : nodeRadius + 1.35
    );
    const isBeyondGatherRange = isBeyondRadius2D(
      unit.x,
      unit.z,
      node.x,
      node.z,
      gatherRange,
    );
    // Ordinary gatherers only need a range threshold. Compute the exact
    // distance for the melee-hunt reposition scorer, which needs its magnitude.
    const dist = usesMeleeHuntSlots ? Math.sqrt(distanceSquaredToNode) : 0;
    let meleeApproachGoal: { x: number; z: number } | undefined;
    let meleeApproachDistance = Number.POSITIVE_INFINITY;
    if (usesMeleeHuntSlots) {
      const assignedAngle = unit.wildlifeHuntApproachTargetNodeId === node.id
        ? unit.wildlifeHuntApproachAngle
        : undefined;
      const approachAngle = typeof assignedAngle === 'number' && Number.isFinite(assignedAngle)
        ? assignedAngle
        : fallbackAngle;
      meleeApproachGoal = unit.wildlifeHuntApproachGoal;
      if (!meleeApproachGoal) {
        meleeApproachGoal = { x: node.x, z: node.z };
        unit.wildlifeHuntApproachGoal = meleeApproachGoal;
      }
      writeWildlifeMeleeHuntApproachPoint(
        meleeApproachGoal,
        node.x,
        node.z,
        nodeRadius,
        unit.unitDef.stats.range,
        approachAngle,
      );
      meleeApproachDistance = getDistance(unit.x, unit.z, meleeApproachGoal.x, meleeApproachGoal.z);
    }

    const slotFallbackBlocked =
      !!usesMeleeHuntSlots &&
      !isBeyondGatherRange &&
      meleeApproachDistance > WILDLIFE_HUNT_SLOT_TOLERANCE &&
      (
        (Number.isFinite(unit.stuckDuration) && (unit.stuckDuration || 0) >= MOVEMENT_STALL_RECOVERY_SECONDS) ||
        (Number.isFinite(unit.pathRecoveryCooldown) && (unit.pathRecoveryCooldown || 0) > 0)
      );
    const shouldRepositionMeleeHunter = !!usesMeleeHuntSlots && shouldRepositionWildlifeMeleeHunter(
      dist,
      gatherRange,
      meleeApproachDistance,
      unit.stuckDuration,
      unit.pathRecoveryCooldown,
      MOVEMENT_STALL_RECOVERY_SECONDS,
      WILDLIFE_HUNT_SLOT_TOLERANCE,
    );

    if (isBeyondGatherRange || shouldRepositionMeleeHunter) {
      if (meleeApproachGoal) {
        this.moveUnitAlongPath(unit, meleeApproachGoal.x, meleeApproachGoal.z, dt);
        if (dist <= gatherRange) unit.currentActionText = '⚔️ 調整包圍位置';
      } else {
        this.moveUnitAlongPath(unit, node.x, node.z, dt);
      }
    } else {
      if (usesMeleeHuntSlots && slotFallbackBlocked) {
        // Keep attacking when terrain/crowding prevents the ideal ring slot.
        // The cooldown creates a pause before another reposition attempt, avoiding
        // a one-frame attack / repeated path-search loop.
        unit.waypoints = undefined;
        unit.pathGoal = undefined;
        unit.pathCooldown = 0;
        const recoveryCooldown = Number.isFinite(unit.pathRecoveryCooldown)
          ? Math.max(0, unit.pathRecoveryCooldown || 0)
          : 0;
        if (recoveryCooldown > 0) {
          unit.pathRecoveryCooldown = Math.max(0, recoveryCooldown - dt);
          if (unit.pathRecoveryCooldown <= 0) {
            unit.stuckDuration = 0;
            unit.stuckAccumulator = 0;
          }
        } else {
          unit.pathRecoveryCooldown = MOVEMENT_STALL_RECOVERY_COOLDOWN_SECONDS;
        }
      } else if (usesMeleeHuntSlots) {
        // Reaching the assigned sector clears obsolete path state before combat.
        unit.stuckDuration = 0;
        unit.stuckAccumulator = 0;
        unit.pathRecoveryCooldown = 0;
        unit.waypoints = undefined;
        unit.pathGoal = undefined;
        unit.pathCooldown = 0;
      }

      setUnitVelocity(unit, 0, 0);
      (unit as any)._desiredYaw = Math.atan2(node.x - unit.x, node.z - unit.z);
      if (!militaryHunter && !unit.carryingResource) {
        unit.carryingResource = { type: node.resourceType, amount: 0 };
      }

      const baseGatherRate = unit.unitDef.stats.gatherSpeed || 2;
      const subtypeMult = node.resourceType === 'food' ? getFoodGatherMultiplier(node.subtype) : 1;
      const tierMult = getNodeTierGatherMultiplier(node.nodeTier);
      const oathGather =
        (this.starOathUntil[unit.faction] || 0) > this.simTime ? STAR_RELIC_OATH_GATHER : 1;
      const resTechMult = getCachedResourceGatherTechMultiplier(
        this.resourceGatherTechMultiplierCache,
        unit.faction,
        this.getResearchedTechs(unit.faction),
        node.resourceType,
      );
      const gatherRate = baseGatherRate * subtypeMult * tierMult * oathGather * resTechMult;
      const prevAmount = node.amount;

      // Living wildlife must be killed before its meat reserve can be gathered.
      if (
        isHuntableWildlifeSubtype(node.subtype) &&
        node.animalAlive !== false &&
        (node.animalHp === undefined || node.animalHp > 0)
      ) {
        const isBoar = node.subtype === 'boar';
        const isAurochs = node.subtype === 'aurochs';
        const isDangerousWildlife = isDangerousWildlifeSubtype(node.subtype);
        const maxHp = getWildlifeMaxHealth(node.subtype);
        if (node.animalHp === undefined) {
          node.animalMaxHp = maxHp;
          node.animalHp = maxHp;
          node.animalAlive = true;
        }
        const isVillager = unit.unitDef.category === 'worker';
        let hitCd = (unit as any)._huntHitCd || 0;
        hitCd -= dt;
        if (hitCd <= 0) {
          const dmg = isVillager
            ? isAurochs ? 14 : isBoar ? 18 : 16
            : Math.max(1, unit.unitDef.stats.attack);
          node.animalHp = Math.max(0, (node.animalHp || 0) - dmg);
          hitCd = isVillager ? 0.9 : Math.max(0.55, 1 / Math.max(0.4, unit.unitDef.stats.attackRate || 1));
          if (!isVillager) (unit as any)._huntAttackSwing = 0.28;
          this.addFloatingText(node.x, 1.6, node.z, `-${dmg}`, '#fca5a5');
          if (isDangerousWildlife) triggerWildBoarAggression(node, unit.id, this.simTime);
          else triggerWildAnimalPanic(node, unit.x, unit.z, this.simTime, 2.6);
        }
        (unit as any)._huntHitCd = hitCd;
        if (node.animalHp <= 0) {
          node.animalAlive = false;
          node.animalVx = 0;
          node.animalVz = 0;
          node.animalFleeUntil = 0;
          node.animalFleeDistanceRemaining = 0;
          node.animalMoveBlend = 0;
          node.animalAggroTargetId = undefined;
          node.animalAggroUntil = 0;
          node.animalAttackCooldown = 0;
          this.addFloatingText(node.x, 1.8, node.z, isAurochs ? '原牛倒地' : isBoar ? '野豬倒地' : '山羌倒地', '#fca5a5');
          const nm = this.nodeMeshes.get(node.id);
          if (nm) {
            nm.position.y = 0;
            nm.rotation.x = 0.55;
          }
        }
      } else if (!militaryHunter && unit.carryingResource) {
        const deltaGather = getSafeResourceHarvestDelta(
          node.amount,
          unit.carryingResource.amount,
          gatherRate,
          dt,
          cap,
        );
        unit.carryingResource.amount += deltaGather;
        node.amount = Math.max(0, node.amount - deltaGather);
      }

      const fxTimer = ((unit as any)._gatherFxTimer || 0) + dt;
      if (fxTimer >= 0.52) {
        (unit as any)._gatherFxTimer = 0;
        (unit as any)._gatherNodeType = node.subtype || node.resourceType;
        const pKind: ParticleKind =
          isHuntableWildlifeSubtype(node.subtype)
            ? node.animalAlive === false
              ? 'meat'
              : 'hit'
            : node.resourceType === 'wood'
              ? 'wood'
              : node.resourceType === 'gold'
                ? 'gold'
                : node.resourceType === 'stone'
                  ? 'stone'
                  : node.subtype === 'shore_fish' || node.subtype === 'deep_fish'
                    ? 'spark'
                    : 'leaf';
        if (!militaryHunter || node.animalAlive !== false) {
          this.spawnParticleBurst(node.x, node.subtype === 'shore_fish' || node.subtype === 'deep_fish' ? 0.35 : 0.85, node.z, pKind, 4);
        }
      } else {
        (unit as any)._gatherFxTimer = fxTimer;
        (unit as any)._gatherNodeType = node.subtype || node.resourceType;
      }

      // Throttled remaining resource badge + progressive mesh depletion visual update (every ~5%)
      if (node.amount > 0) {
        const nodeMesh = this.nodeMeshes.get(node.id);
        if (nodeMesh) {
          const bucket = Math.ceil((node.amount / Math.max(1, node.maxAmount)) * 20);
          if ((node as any)._lastBucket !== bucket) {
            (node as any)._lastBucket = bucket;
            updateResourceNodeDepletionVisual(nodeMesh, node.amount, node.maxAmount, node.subtype);
            const badge = nodeMesh.getObjectByName('badgeSprite') as THREE.Sprite;
            if (badge) {
              badge.visible = this.showOverheadBadges;
              const curNodeAmt = Math.round(node.amount);
              const isRich = node.nodeTier === 'rich';
              const icon =
                node.subtype === 'deep_fish'
                  ? '🐠'
                  : node.subtype === 'shore_fish'
                  ? '🐟'
                  : node.subtype === 'berry'
                  ? '🫐'
                  : node.subtype === 'hunt'
                  ? '🦌'
                  : node.subtype === 'boar'
                  ? '🐗'
                  : node.subtype === 'aurochs'
                  ? '🦬'
                  : node.resourceType === 'wood'
                  ? isRich
                    ? '🌲'
                    : '🪵'
                  : node.resourceType === 'gold'
                  ? '🪙'
                  : node.resourceType === 'stone'
                  ? '🪨'
                  : '🌾';
              const title =
                node.subtype === 'deep_fish'
                  ? '深海魚群'
                  : node.subtype === 'shore_fish'
                  ? '沿岸魚群'
                  : node.subtype === 'berry'
                  ? '野生漿果'
                  : node.subtype === 'hunt'
                  ? node.animalAlive === false
                    ? '山羌屍體'
                    : '野生山羌'
                  : node.subtype === 'boar'
                  ? node.animalAlive === false
                    ? '野豬屍體'
                    : '野生野豬'
                  : node.subtype === 'aurochs'
                  ? node.animalAlive === false
                    ? '原牛屍體'
                    : '野生原牛'
                  : node.resourceType === 'wood'
                  ? isRich
                    ? '遠古神木'
                    : '木材'
                  : node.resourceType === 'gold'
                  ? isRich
                    ? '富金礦脈'
                    : '金礦'
                  : node.resourceType === 'stone'
                  ? isRich
                    ? '精良石脈'
                    : '石礦'
                  : '農田';
              const isLiveHunt = isHuntableWildlifeSubtype(node.subtype) && node.animalAlive !== false && (node.animalHp ?? 1) > 0;
              const animalMaxHp = node.animalMaxHp || getWildlifeMaxHealth(node.subtype);
              const badgeAmt = isLiveHunt
                ? `${Math.ceil(node.animalHp || 0)}/${animalMaxHp} HP`
                : `${curNodeAmt}/${node.maxAmount}`;
              const badgeRatio = isLiveHunt
                ? (node.animalHp || 0) / animalMaxHp
                : node.amount / node.maxAmount;
              updateBadgeSprite(
                badge,
                title,
                icon,
                badgeAmt,
                badgeRatio,
                false,
                true,
                isLiveHunt
                  ? '受驚會逃 · 先獵殺再採肉'
                  : isRich
                  ? `✨富脈×1.35 · 剩 ${Math.round((node.amount / node.maxAmount) * 100)}%`
                  : `剩餘 ${Math.round((node.amount / node.maxAmount) * 100)}%`
              );
            }
          }
        }
      }

      if (prevAmount > 0 && node.amount <= 0) {
        // Auto-reseed farm seamlessly if enabled and faction has enough wood
        let reseeded = false;
        if (node.subtype === 'farm' && this.isAutoReseedFarmsEnabled(unit.faction)) {
          const owningFarm = this.buildings.find(
            (b) =>
              b.buildingType === 'farm' &&
              b.hp > 0 &&
              b.isConstructed &&
              b.faction === unit.faction &&
              isInsideRadius2D(b.x, b.z, node.x, node.z, 2.5)
          );
          const resBag = this.getResourcesForFaction(unit.faction);
          if (owningFarm && resBag.wood >= FARM_RESEED_WOOD_COST) {
            resBag.wood -= FARM_RESEED_WOOD_COST;
            this.syncHumanResourcesAlias();
            node.maxAmount = 2500;
            node.amount = 2500;
            (node as any)._lastBucket = -1;
            reseeded = true;
            this.spawnParticleBurst(node.x, 0.8, node.z, 'leaf', 6);
            if (this.isHumanControlled(unit.faction)) {
              this.onResourcesChange?.(this.playerResources);
              this.addFloatingText(node.x, 2.2, node.z, `🌾 自動補種農田 (-${FARM_RESEED_WOOD_COST} 木)`, '#4ade80');
            }
          }
        }

        if (!reseeded) {
          this.navGridDirty = true;
          const mesh = this.nodeMeshes.get(node.id);
          if (mesh) {
            this.scene.remove(mesh);
            this.nodeMeshes.delete(node.id);
            this.windAnimatedNodeMeshes.delete(mesh);
            this.fishAnimatedNodeMeshes.delete(mesh);
            this.resourceVisualLodQueue.remove(node.id);
            this.markResourceVisualLodsDirty();
          }
          if (
            this.depletedResourceBatch &&
            (node.subtype === 'wood' || node.subtype === 'gold' || node.subtype === 'stone')
          ) {
            addResourceDepletionRemnant(
              this.depletedResourceBatch,
              node.x,
              node.z,
              node.subtype,
              node.nodeTier
            );
          }
          if (this.isHumanControlled(unit.faction) && !this.isSpectatorMode) {
            const meta = this.getResourceDisplayMeta(node);
            sound.playResourceDepleted(node.resourceType);
            this.lastTacticalBroadcast = {
              kind: 'resource_depleted',
              message: `${meta.icon} 播報：${meta.name}資源已採盡，村民將自動轉往附近礦點！`,
              x: node.x,
              z: node.z,
              time: performance.now(),
            };
            this.addFloatingText(node.x, 2.4, node.z, `${meta.icon} 資源已採盡！`, '#f59e0b');
            this.onStateChange?.();
          }
        }
      }

      // Refresh the linked farm only when its resource reserve crosses a 5% bucket.
      // This runs after auto-reseed logic so a paid reseed restores the crop in the same tick.
      this.refreshFarmCropDepletionVisual(node);

      if (!militaryHunter && unit.carryingResource && unit.carryingResource.amount >= unit.unitDef.stats.carryCapacity) {
        unit.waypoints = undefined;
        if (unit.commandQueue?.length || unit.queuedGatherStopAfterDeposit) {
          unit.targetResourceNodeId = undefined;
          unit.queuedGatherStopAfterDeposit = true;
        }
        unit.state = 'returning_resource';
        unit.currentActionText = unit.queuedGatherStopAfterDeposit
          ? '🏃 運送物資後執行佇列'
          : '🏃 運送物資回基地';
      }
    }
  }

  private stepUnitReturning(unit: UnitEntity, dt: number) {
    if (!unit.carryingResource || unit.carryingResource.amount <= 0) {
      const existingReturnCache = (unit as UnitEntity & {
        _returnDropOffTargetCache?: ReturnType<typeof createResourceDeliveryTargetCache>;
      })._returnDropOffTargetCache;
      if (existingReturnCache) resetResourceDeliveryTargetCache(existingReturnCache);
      if (!this.tryDequeueCommand(unit)) {
        unit.state = 'idle';
        unit.currentActionText = '💤 待命中 (閒置)';
      }
      return;
    }

    unit.currentActionText = RETURN_RESOURCE_ACTION_LABELS[unit.carryingResource.type] || '🏃 運送物資回基地';

    const isNaval = !!unit.unitDef.isNaval || unit.unitDefId === 'fishing_boat';
    const resourceType = unit.carryingResource.type;
    const returnRuntime = unit as UnitEntity & {
      _returnDropOffTargetCache?: ReturnType<typeof createResourceDeliveryTargetCache>;
    };
    const returnTargetCache =
      returnRuntime._returnDropOffTargetCache ??
      (returnRuntime._returnDropOffTargetCache = createResourceDeliveryTargetCache());
    const cachedDropOff = returnTargetCache.buildingId
      ? this.combatBuildingLookupById.get(returnTargetCache.buildingId) ?? null
      : null;
    const cachedDropOffValid = !!(
      cachedDropOff &&
      cachedDropOff.hp > 0 &&
      cachedDropOff.isConstructed &&
      cachedDropOff.faction === unit.faction
    );
    const refreshDropOffTarget = shouldRefreshResourceDeliveryTarget(
      returnTargetCache,
      dt,
      resourceType,
      isNaval,
      cachedDropOffValid,
    );

    let nearest: BuildingEntity | null = null;
    if (refreshDropOffTarget) {
      const dropOffs = this.getResourceDropOffCandidates(unit.faction, resourceType, isNaval);
      let minDistanceSquared = Infinity;
      for (const building of dropOffs) {
        // Cached candidate arrays hold live references. Check the current state
        // before selecting so destruction/capture in this same step is respected.
        if (building.hp <= 0 || !building.isConstructed || building.faction !== unit.faction) continue;
        const dx = unit.x - building.x;
        const dz = unit.z - building.z;
        const distanceSquared = dx * dx + dz * dz;
        if (distanceSquared < minDistanceSquared) {
          minDistanceSquared = distanceSquared;
          nearest = building;
        }
      }
      rememberResourceDeliveryTarget(
        returnTargetCache,
        nearest?.id ?? null,
        resourceType,
        isNaval,
      );
    } else {
      nearest = cachedDropOff;
    }

    if (!nearest) {
      resetResourceDeliveryTargetCache(returnTargetCache);
      unit.state = 'idle';
      unit.currentActionText = isNaval ? '⚓ 需碼頭卸魚' : '💤 無存放建築待命';
      return;
    }
    const deliveryDx = unit.x - nearest.x;
    const deliveryDz = unit.z - nearest.z;
    const minDistanceSquared = deliveryDx * deliveryDx + deliveryDz * deliveryDz;
    const depositRange = Math.max(
      2.6,
      getBuildingCollisionRadius(nearest) + (nearest.buildingType === 'dock' ? 3.6 : 1.85)
    );
    if (minDistanceSquared > depositRange * depositRange) {
      this.moveUnitAlongPath(unit, nearest.x, nearest.z, dt);
    } else {
      const resType = unit.carryingResource.type;
      const amount = Math.round(unit.carryingResource.amount);
      unit.carryingResource = undefined;
      resetResourceDeliveryTargetCache(returnTargetCache);
      unit.waypoints = undefined;

      const resBag = this.getResourcesForFaction(unit.faction);
      resBag[resType] += amount;
      this.syncHumanResourcesAlias();

      if (this.isHumanControlled(unit.faction)) {
        this.stats.resourcesGathered[resType] += amount;
        this.onResourcesChange?.(this.playerResources);
        this.addFloatingText(unit.x, 2.0, unit.z, `+${amount} ${resType.toUpperCase()}`, '#4ade80');
      }

      const hasQueuedFollowUp = !!unit.commandQueue?.length || !!unit.queuedGatherStopAfterDeposit;
      if (hasQueuedFollowUp) {
        unit.targetResourceNodeId = undefined;
        unit.queuedGatherStopAfterDeposit = false;
        if (!this.tryDequeueCommand(unit)) {
          unit.state = 'idle';
          unit.currentActionText = '💤 待命中 (閒置)';
        }
      } else if (unit.targetResourceNodeId) {
        unit.state = 'gathering';
      } else {
        unit.state = 'idle';
        unit.currentActionText = '💤 待命中 (閒置)';
      }
    }
  }


  private stepUnitFieldAssembly(unit: UnitEntity, dt: number) {
    const project = this.fieldSiegeProjects.find(
      (entry) => entry.id === unit.fieldAssemblyProjectId && entry.faction === unit.faction
    );
    if (!project) {
      unit.fieldAssemblyProjectId = undefined;
      unit.state = 'idle';
      unit.currentActionText = '💤 待命中 (組裝中止)';
      return;
    }

    const builderIndex = project.builderUnitIds.indexOf(unit.id);
    const angle = (Math.max(0, builderIndex) / Math.max(1, project.builderUnitIds.length)) * Math.PI * 2;
    const slotX = project.x + Math.cos(angle) * 2.65;
    const slotZ = project.z + Math.sin(angle) * 2.65;
    if (isBeyondRadius2D(unit.x, unit.z, slotX, slotZ, 0.72)) {
      this.moveUnitAlongPath(unit, slotX, slotZ, dt);
      unit.currentActionText = '🪵 集結組裝位置 (' + Math.round(project.progress * 100) + '%)';
    } else {
      setUnitVelocity(unit, 0, 0);
      (unit as any)._desiredYaw = Math.atan2(project.x - unit.x, project.z - unit.z);
      unit.currentActionText = '🪵 組裝野戰衝車 (' + Math.round(project.progress * 100) + '%)';
    }
  }

  private createFieldRamAssemblyVisual(x: number, z: number): { mesh: THREE.Group; progressRing: THREE.Mesh } {
    const group = new THREE.Group();
    group.position.set(x, 0, z);
    const timber = new THREE.MeshStandardMaterial({ color: 0x8b5a2b, roughness: 0.9 });
    const darkTimber = new THREE.MeshStandardMaterial({ color: 0x422006, roughness: 0.94 });
    const iron = new THREE.MeshStandardMaterial({ color: 0x475569, roughness: 0.38, metalness: 0.78 });

    const chassis = new THREE.Mesh(new THREE.BoxGeometry(4.2, 0.28, 1.75), darkTimber);
    chassis.position.y = 0.68;
    chassis.castShadow = true;
    group.add(chassis);
    [-0.72, 0.72].forEach((zOffset) => {
      const sideBeam = new THREE.Mesh(new THREE.BoxGeometry(4.55, 0.24, 0.24), timber);
      sideBeam.position.set(0, 0.86, zOffset);
      sideBeam.castShadow = true;
      group.add(sideBeam);
    });
    const canopy = new THREE.Mesh(new THREE.BoxGeometry(2.85, 0.18, 1.8), timber);
    canopy.position.set(-0.25, 1.72, 0);
    canopy.castShadow = true;
    group.add(canopy);
    [-1.45, 1.2].forEach((xOffset) => {
      const cross = new THREE.Mesh(new THREE.BoxGeometry(0.22, 1.0, 1.78), darkTimber);
      cross.position.set(xOffset, 1.22, 0);
      group.add(cross);
    });
    const ram = new THREE.Mesh(new THREE.CylinderGeometry(0.23, 0.23, 3.65, 10), timber);
    ram.rotation.z = Math.PI / 2;
    ram.position.set(0.35, 1.17, 0);
    ram.castShadow = true;
    group.add(ram);
    const ramHead = new THREE.Mesh(new THREE.ConeGeometry(0.4, 0.78, 8), iron);
    ramHead.rotation.z = -Math.PI / 2;
    ramHead.position.set(2.3, 1.17, 0);
    group.add(ramHead);
    [-1.55, 1.55].forEach((xOffset) => {
      [-0.9, 0.9].forEach((zOffset) => {
        const wheel = new THREE.Mesh(new THREE.TorusGeometry(0.42, 0.09, 7, 14), darkTimber);
        wheel.rotation.y = Math.PI / 2;
        wheel.position.set(xOffset, 0.42, zOffset);
        group.add(wheel);
        const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.12, 0.25, 8), iron);
        hub.rotation.z = Math.PI / 2;
        hub.position.copy(wheel.position);
        group.add(hub);
      });
    });

    const ring = new THREE.Mesh(
      new THREE.RingGeometry(2.45, 2.7, 40),
      new THREE.MeshBasicMaterial({
        color: 0xfbbf24,
        transparent: true,
        opacity: 0.38,
        depthWrite: false,
        side: THREE.DoubleSide,
      })
    );
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.09;
    group.add(ring);
    this.scene.add(group);
    return { mesh: group, progressRing: ring };
  }

  private disposeFieldSiegeProject(project: FieldSiegeProject) {
    this.scene.remove(project.mesh);
    project.mesh.traverse((object) => {
      const mesh = object as THREE.Mesh;
      if (!mesh.isMesh) return;
      mesh.geometry?.dispose();
      const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      materials.forEach((material) => material?.dispose());
    });
  }

  private cancelFieldSiegeProject(project: FieldSiegeProject, refundRatio = 0.5) {
    const projectBuilders = project.builderUnitIds
      .map((id) => this.getUnitById(id))
      .filter((unit): unit is UnitEntity => !!unit && unit.hp > 0);
    const activeBuilders = projectBuilders.filter(
      (unit) => unit.state === 'assembling' && unit.fieldAssemblyProjectId === project.id
    );
    projectBuilders.forEach((unit) => {
      if (unit.fieldAssemblyProjectId === project.id) unit.fieldAssemblyProjectId = undefined;
    });
    activeBuilders.forEach((unit) => {
      unit.state = 'idle';
      unit.waypoints = undefined;
      unit.pathGoal = undefined;
      setUnitVelocity(unit, 0, 0);
      unit.currentActionText = '💤 野戰組裝中止';
    });
    if (projectBuilders.length > 0 && refundRatio > 0) {
      const resources = this.getResourcesForFaction(project.faction);
      this.resourcesByFaction[project.faction] = addResources(resources, {
        wood: Math.floor(FIELD_RAM_COST.wood * refundRatio),
        gold: Math.floor(FIELD_RAM_COST.gold * refundRatio),
      });
      this.syncHumanResourcesAlias();
      if (this.isHumanControlled(project.faction)) this.onResourcesChange?.(this.playerResources);
    }
    this.disposeFieldSiegeProject(project);
    this.fieldSiegeProjects = this.fieldSiegeProjects.filter((entry) => entry.id !== project.id);
    if (this.isHumanControlled(project.faction)) {
      this.addFloatingText(project.x, 2.4, project.z, '⚠️ 步兵不足，野戰衝車組裝中止', '#f59e0b');
      this.onSelectionChange?.();
    }
  }

  private updateFieldSiegeProjects(dt: number) {
    for (let i = this.fieldSiegeProjects.length - 1; i >= 0; i--) {
      const project = this.fieldSiegeProjects[i];
      const builders = project.builderUnitIds
        .map((id) => this.getUnitById(id))
        .filter(
          (unit): unit is UnitEntity =>
            !!unit &&
            unit.hp > 0 &&
            unit.state === 'assembling' &&
            unit.fieldAssemblyProjectId === project.id
        );
      if (builders.length < 3) {
        this.cancelFieldSiegeProject(project, builders.length > 0 ? 0.5 : 0);
        continue;
      }

      const readyBuilders = builders.filter((unit) => isWithinRadius2D(unit.x, unit.z, project.x, project.z, 4.1));
      if (readyBuilders.length >= 3) {
        project.progress = Math.min(1, project.progress + (dt * readyBuilders.length) / (4 * project.duration));
      }
      const pct = Math.round(project.progress * 100);
      project.progressRing.scale.setScalar(0.9 + project.progress * 0.3);
      (project.progressRing.material as THREE.MeshBasicMaterial).opacity = 0.28 + project.progress * 0.58;
      builders.forEach((unit) => {
        unit.currentActionText = readyBuilders.includes(unit)
          ? '🪵 組裝野戰衝車 (' + pct + '%)'
          : '🪵 集結組裝位置 (' + pct + '%)';
      });

      if (project.progress < 1) continue;
      const ramDef = this.findUnitDef('battering_ram', project.faction);
      if (!ramDef) {
        this.cancelFieldSiegeProject(project, 1);
        continue;
      }

      const completedBuilders = builders.slice();
      project.builderUnitIds.forEach((id) => {
        const unit = this.getUnitById(id);
        if (unit && unit.fieldAssemblyProjectId === project.id) unit.fieldAssemblyProjectId = undefined;
      });
      completedBuilders.forEach((unit) => {
        unit.fieldAssemblyProjectId = undefined;
        unit.state = 'idle';
        unit.waypoints = undefined;
        unit.pathGoal = undefined;
        setUnitVelocity(unit, 0, 0);
        unit.currentActionText = '🛡️ 衝車護衛';
      });
      this.disposeFieldSiegeProject(project);
      this.fieldSiegeProjects.splice(i, 1);
      const ram = this.addUnit(ramDef, project.faction, project.x, project.z);
      if (this.isHumanControlled(project.faction)) {
        this.selectedUnitIds = Array.from(new Set([...this.selectedUnitIds, ...completedBuilders.map((unit) => unit.id), ram.id]));
        sound.playConstruct(this.getSpatialAudioScale(project.x, project.z));
        this.addFloatingText(project.x, 3.0, project.z, '🛡️ 野戰衝車組裝完成！', '#fbbf24');
        this.onResourcesChange?.(this.playerResources);
        this.onSelectionChange?.();
      }
      const aliveIds = new Set(this.units.filter((unit) => unit.hp > 0).map((unit) => unit.id));
      this.controlGroups = pruneControlGroups(this.controlGroups, aliveIds);
    }
  }

  private beginFieldRamAssembly(faction: FactionId, selected: UnitEntity[], showFeedback: boolean): boolean {
    const fail = (message: string) => {
      if (showFeedback) {
        sound.playInvalid();
        this.addFloatingText(this.cameraTarget.x, 2.5, this.cameraTarget.z, message, '#f59e0b');
      }
      return false;
    };
    const age = this.ageByFaction[faction] || 1;
    const builders = selected
      .filter(
        (unit) =>
          unit.hp > 0 &&
          unit.faction === faction &&
          unit.unitDef.category === 'melee' &&
          !unit.garrisonedInBuildingId &&
          (unit.state === 'idle' || unit.state === 'moving')
      )
      .slice(0, 4);
    const resources = this.getResourcesForFaction(faction);
    const assemblyCheck = canAssembleFieldRam(age, this.getResearchedTechs(faction), builders.length, resources);
    if (!assemblyCheck.ok) return fail(assemblyCheck.reason || '⚠️ 目前無法組裝野戰衝車');
    if (this.fieldSiegeProjects.some((project) => project.faction === faction)) {
      return fail('🪵 這支軍團已有一輛衝車正在組裝');
    }
    if (!this.findUnitDef('battering_ram', faction)) return fail('⚠️ 此文明目前沒有可用的基礎衝車設計');
    const x = Math.max(-78, Math.min(78, builders.reduce((sum, unit) => sum + unit.x, 0) / builders.length));
    const z = Math.max(-78, Math.min(78, builders.reduce((sum, unit) => sum + unit.z, 0) / builders.length));
    const visual = this.createFieldRamAssemblyVisual(x, z);
    const project: FieldSiegeProject = {
      id: 'field_ram_' + Date.now() + '_' + Math.random().toString(36).slice(2, 7),
      faction,
      x,
      z,
      progress: 0,
      duration: FIELD_RAM_ASSEMBLY_DURATION,
      builderUnitIds: builders.map((unit) => unit.id),
      mesh: visual.mesh,
      progressRing: visual.progressRing,
    };
    this.resourcesByFaction[faction] = deductCost(resources, FIELD_RAM_COST);
    this.syncHumanResourcesAlias();
    this.fieldSiegeProjects.push(project);
    builders.forEach((unit) => {
      unit.commandQueue = undefined;
      unit.queuedGatherStopAfterDeposit = false;
      unit.state = 'assembling';
      unit.fieldAssemblyProjectId = project.id;
      unit.targetBuildingId = undefined;
      unit.targetResourceNodeId = undefined;
      unit.targetEntityId = undefined;
      unit.attackMoveGoal = null;
      unit.waypoints = undefined;
      unit.pathGoal = undefined;
      unit.currentActionText = '🪵 前往組裝野戰衝車';
    });
    if (showFeedback) {
      sound.playConstruct();
      this.spawnCommandIndicator(x, z, 'build');
      this.addFloatingText(x, 2.6, z, '🪵 步兵開始組裝野戰衝車', '#fbbf24');
      this.onResourcesChange?.(this.playerResources);
      this.onSelectionChange?.();
    }
    return true;
  }

  public hasActiveFieldRamAssembly(faction: FactionId = this.humanPlayerId): boolean {
    return this.fieldSiegeProjects.some((project) => project.faction === faction);
  }

  public startFieldRamAssembly(): boolean {
    const selected = this.selectedUnitIds
      .map((id) => this.getUnitById(id))
      .filter((unit): unit is UnitEntity => !!unit && this.isHumanControlled(unit.faction));
    return this.beginFieldRamAssembly(this.humanPlayerId, selected, true);
  }

  /** Keep same-frame worker updates visible to builders processed later this step. */
  private refreshConstructionApproachSpatialReservation(worker: UnitEntity): void {
    const index = this.constructionApproachSpatialIndex;
    if (
      worker.hp <= 0 ||
      worker.unitDef.category !== 'worker' ||
      worker.state !== 'building' ||
      !worker.targetBuildingId ||
      worker.garrisonedInBuildingId
    ) {
      index.remove(worker);
      return;
    }

    const building = this.combatBuildingLookupById.get(worker.targetBuildingId);
    if (
      !building ||
      building.hp <= 0 ||
      building.faction !== worker.faction ||
      this.isConstructionCancellationPending(building.id)
    ) {
      index.remove(worker);
      return;
    }

    const point = this.writeConstructionApproachReservationPoint(
      worker,
      building,
      this.constructionApproachIndexPointScratch,
    );
    index.upsert(worker, point.x, point.z);
  }

  private writeConstructionApproachReservationPoint(
    worker: UnitEntity,
    building: BuildingEntity,
    output: { x: number; z: number },
  ): { x: number; z: number } {
    if (
      worker.buildApproachBuildingId === building.id &&
      Number.isFinite(worker.buildApproachAngle) &&
      Number.isFinite(worker.buildApproachIndex)
    ) {
      const buildingRadius = Math.max(
        getBuildingCollisionRadius(building),
        building.wallBreached && building.buildingDef.isWall ? building.buildingDef.size : 0,
      );
      const reach = Math.max(2.2, buildingRadius + 1.55);
      const center = this.constructionApproachIndexCenterScratch;
      center.x = building.x;
      center.z = building.z;
      return writeConstructionApproachPoint(
        center,
        Math.min(buildingRadius + 0.95, reach - 0.25),
        worker.buildApproachAngle!,
        worker.buildApproachIndex!,
        BUILD_APPROACH_CANDIDATE_COUNT,
        output,
      );
    }
    output.x = worker.x;
    output.z = worker.z;
    return output;
  }

  /**
   * Work positions for other builders on this structure or adjacent pieces of
   * the same wall chain. Their reserved approach slots act as soft occupancy,
   * preventing workers from converging on one corner of a long wall.
   */
  private getOccupiedConstructionApproachPoints(
    unit: UnitEntity,
    building: BuildingEntity,
    candidateRadius: number,
  ): Array<{ x: number; z: number }> {
    const occupied = this.constructionApproachOccupiedPointsScratch;
    const pointPool = this.constructionApproachOccupiedPointPool;
    occupied.length = 0;
    let pointIndex = 0;

    const nextPoint = (): { x: number; z: number } => {
      let point = pointPool[pointIndex];
      if (!point) {
        point = { x: 0, z: 0 };
        pointPool[pointIndex] = point;
      }
      pointIndex++;
      return point;
    };

    // Any reserved point close enough to affect a candidate is at most
    // candidateRadius + preferredSpacing from this building centre. The
    // index stores the planned point itself, so no worker path-length margin
    // is needed here.
    const queryRadius = candidateRadius + CONSTRUCTION_APPROACH_PREFERRED_SPACING;
    const candidates = this.constructionApproachSpatialIndex.collect(
      building.x,
      building.z,
      queryRadius,
      this.constructionApproachSpatialCandidatesScratch,
    );

    for (const other of candidates) {
      if (
        other.id === unit.id ||
        !Number.isFinite(other.hp) ||
        other.hp <= 0 ||
        !Number.isFinite(other.x) ||
        !Number.isFinite(other.z) ||
        other.unitDef.category !== 'worker' ||
        other.state !== 'building' ||
        other.faction !== building.faction ||
        !other.targetBuildingId ||
        other.garrisonedInBuildingId
      ) {
        continue;
      }

      // The lookup is rebuilt at the start of updateUnits, immediately before
      // construction orders are advanced. Avoid a nested buildings.find scan
      // for every worker on long wall chains.
      const otherBuilding = this.combatBuildingLookupById.get(other.targetBuildingId);
      if (
        !otherBuilding ||
        !Number.isFinite(otherBuilding.hp) ||
        otherBuilding.hp <= 0 ||
        !Number.isFinite(otherBuilding.x) ||
        !Number.isFinite(otherBuilding.z)
      ) continue;
      const sameStructure = otherBuilding.id === building.id;
      const sameWallChain = !!building.wallChainId &&
        otherBuilding.wallChainId === building.wallChainId &&
        !!otherBuilding.buildingDef.isWall;
      if (!sameStructure && !sameWallChain) continue;

      const point = nextPoint();
      if (
        other.buildApproachBuildingId === otherBuilding.id &&
        Number.isFinite(other.buildApproachAngle) &&
        Number.isFinite(other.buildApproachIndex)
      ) {
        const otherBuildingRadius = Math.max(
          getBuildingCollisionRadius(otherBuilding),
          otherBuilding.wallBreached && otherBuilding.buildingDef.isWall ? otherBuilding.buildingDef.size : 0,
        );
        const otherReach = Math.max(2.2, otherBuildingRadius + 1.55);
        const otherWorkRadius = Math.min(otherBuildingRadius + 0.95, otherReach - 0.25);
        const center = this.constructionApproachIndexCenterScratch;
        center.x = otherBuilding.x;
        center.z = otherBuilding.z;
        writeConstructionApproachPoint(
          center,
          otherWorkRadius,
          other.buildApproachAngle!,
          other.buildApproachIndex!,
          BUILD_APPROACH_CANDIDATE_COUNT,
          point,
        );
      } else {
        // A builder already inside its work ring has no reservation fields;
        // its live position is the most accurate occupancy hint.
        point.x = other.x;
        point.z = other.z;
      }
      occupied.push(point);
    }
    return occupied;
  }

  /**
   * If the active wall segment has exhausted every approach direction, rotate
   * it behind the remaining segments of the same chain. The worker can keep
   * building reachable sections and will revisit this segment later.
   */
  private deferBlockedWallChainSegment(unit: UnitEntity, building: BuildingEntity): boolean {
    const queue = unit.commandQueue;
    const nextCommand = queue?.[0];
    if (!queue?.length || nextCommand?.type !== 'build') return false;

    const nextBuilding = this.getBuildingById(nextCommand.buildingId);
    if (!shouldDeferBlockedWallConstructionTarget(
      {
        id: building.id,
        wallChainId: building.wallChainId,
        faction: building.faction,
        hp: building.hp,
        isWall: !!building.buildingDef.isWall,
        isConstructed: building.isConstructed,
      },
      nextCommand,
      nextBuilding
        ? {
            id: nextBuilding.id,
            wallChainId: nextBuilding.wallChainId,
            faction: nextBuilding.faction,
            hp: nextBuilding.hp,
            isWall: !!nextBuilding.buildingDef.isWall,
            isConstructed: nextBuilding.isConstructed,
          }
        : undefined,
    )) {
      return false;
    }

    const deferred = deferBlockedWallConstructionCommand(
      queue,
      building.id,
      building.wallChainId,
      (buildingId) => this.getBuildingById(buildingId)?.wallChainId,
    );
    if (!deferred) return false;

    unit.targetBuildingId = undefined;
    unit.buildApproachBuildingId = undefined;
    unit.buildApproachIndex = undefined;
    unit.buildApproachRetryAt = undefined;
    unit.buildApproachRecoveryCount = undefined;
    unit.buildApproachAngle = undefined;
    unit.waypoints = undefined;
    unit.pathGoal = undefined;
    unit.pathCooldown = 0;

    if (!this.tryDequeueCommand(unit)) return false;
    unit.currentActionText = '🧱 此段受阻，先施工下一段';
    return true;
  }

  /**
   * After all stable approach slots fail, hand the construction target to a
   * different idle worker. Never steal a worker with queued orders, cargo,
   * garrison reservations, or another active target.
   */
  private handoffBlockedConstructionTarget(unit: UnitEntity, building: BuildingEntity): boolean {
    let failedWorkerRetryAtById = this.constructionApproachFailedWorkersByBuilding.get(building.id);
    if (!failedWorkerRetryAtById) {
      failedWorkerRetryAtById = new Map<string, number>();
      this.constructionApproachFailedWorkersByBuilding.set(building.id, failedWorkerRetryAtById);
    }
    recordConstructionHandoffFailure(failedWorkerRetryAtById, unit.id, this.simTime);
    const failedWorkerIds = getActiveConstructionHandoffFailureIds(
      failedWorkerRetryAtById,
      this.simTime,
      this.constructionHandoffExcludedWorkerIds,
    );
    // A selected worker is under direct player attention; do not silently
    // redirect it to a different construction site while the player is issuing orders.
    for (const selectedId of this.selectedUnitIds) failedWorkerIds.add(selectedId);

    // The combat index is published after movement/collision each frame. Query
    // nearby workers first, expanding only when no eligible worker is found.
    // A small snapshot margin covers movement between the index build and this
    // construction recovery step; the selector applies the live exact radius.
    if (!this.combatSpatialIndex) this.rebuildCombatSpatialIndex();
    const target = this.constructionHandoffTargetScratch;
    target.x = building.x;
    target.z = building.z;
    target.faction = building.faction;

    const candidates = this.constructionHandoffQueryScratch.units;
    let replacementIndex = -1;
    let searchRadius = 16;
    const maxSearchRadius = 256;
    const snapshotMovementMargin = 2;
    while (true) {
      queryCombatSpatialIndex(
        this.combatSpatialIndex!,
        building.x,
        building.z,
        searchRadius + snapshotMovementMargin,
        this.constructionHandoffQueryScratch,
      );
      replacementIndex = selectConstructionHandoffWorker(
        candidates,
        target,
        failedWorkerIds,
        searchRadius,
      );
      if (replacementIndex >= 0 || searchRadius >= maxSearchRadius) break;
      searchRadius = Math.min(maxSearchRadius, searchRadius * 2);
    }

    if (replacementIndex < 0) {
      // Keep the current assignment and the per-worker failure cooldowns. Clearing
      // them here would immediately select a previously blocked villager again.
      // A newly idle worker can still be selected, and expired failures are retried.
      unit.buildApproachRetryAt = this.simTime + BUILD_APPROACH_BLOCKED_RETRY_SECONDS;
      setUnitVelocity(unit, 0, 0);
      unit.currentActionText = '🧭 工地暫時無法抵達，稍後重新嘗試';
      return false;
    }

    const replacement = candidates[replacementIndex];
    replacement.targetBuildingId = building.id;
    replacement.targetResourceNodeId = undefined;
    replacement.targetEntityId = undefined;
    replacement.targetGarrisonBuildingId = undefined;
    replacement.targetX = undefined;
    replacement.targetZ = undefined;
    replacement.attackMoveGoal = null;
    replacement.commandQueue = undefined;
    replacement.queuedGatherStopAfterDeposit = false;
    replacement.buildApproachBuildingId = undefined;
    replacement.buildApproachIndex = undefined;
    replacement.buildApproachAngle = undefined;
    replacement.buildApproachRetryAt = undefined;
    replacement.buildApproachRecoveryCount = undefined;
    replacement.waypoints = undefined;
    replacement.pathGoal = undefined;
    replacement.pathCooldown = 0;
    setUnitVelocity(replacement, 0, 0);
    replacement.state = 'building';
    replacement.currentActionText = '🧭 接手受阻工地，尋找施工路線';

    unit.targetBuildingId = undefined;
    unit.targetResourceNodeId = undefined;
    unit.targetEntityId = undefined;
    unit.targetGarrisonBuildingId = undefined;
    unit.targetX = undefined;
    unit.targetZ = undefined;
    unit.attackMoveGoal = null;
    unit.queuedGatherStopAfterDeposit = false;
    unit.buildApproachBuildingId = undefined;
    unit.buildApproachIndex = undefined;
    unit.buildApproachAngle = undefined;
    unit.buildApproachRetryAt = undefined;
    unit.buildApproachRecoveryCount = undefined;
    unit.waypoints = undefined;
    unit.pathGoal = undefined;
    unit.pathCooldown = 0;
    setUnitVelocity(unit, 0, 0);
    if (!this.tryDequeueCommand(unit)) {
      unit.state = 'idle';
      unit.currentActionText = '💤 施工目標已交接';
    }

    if (this.isHumanControlled(building.faction)) {
      this.addFloatingText(building.x, 2.7, building.z, '🧭 原施工路線受阻，已改派空閒村民', '#67e8f9');
    }
    return true;
  }

  private stepUnitBuilding(unit: UnitEntity, dt: number) {
    if (!unit.targetBuildingId) {
      if (!this.tryDequeueCommand(unit)) {
        unit.state = 'idle';
        unit.currentActionText = '💤 待命中 (閒置)';
      }
      return;
    }

    const bldg = this.combatBuildingLookupById.get(unit.targetBuildingId);
    if (bldg && this.isConstructionCancellationPending(bldg.id)) {
      setUnitVelocity(unit, 0, 0);
      unit.currentActionText = '⏸ 工地取消倒數中';
      return;
    }
    const repairingWall = !!bldg?.wallBreached && !!bldg.buildingDef.isWall && bldg.isConstructed;
    const repairingStructure = !!bldg && bldg.isConstructed && !repairingWall && bldg.hp < bldg.maxHp;
    if (!bldg || bldg.hp <= 0 || (bldg.isConstructed && !repairingWall && !repairingStructure)) {
      this.constructionApproachFailedWorkersByBuilding.delete(unit.targetBuildingId);
      unit.buildApproachBuildingId = undefined;
      unit.buildApproachIndex = undefined;
      unit.buildApproachRetryAt = undefined;
      unit.buildApproachRecoveryCount = undefined;
      unit.buildApproachAngle = undefined;
      unit.targetBuildingId = undefined;
      unit.waypoints = undefined;
      if (!this.tryDequeueCommand(unit)) { unit.state = 'idle'; unit.currentActionText = '💤 待命中 (閒置)'; }
      return;
    }

    const constructionActionMode = repairingWall
      ? 'wall-repair'
      : repairingStructure
        ? 'repair'
        : 'build';
    const constructionActionPercent = constructionActionMode === 'build'
      ? Math.round(bldg.buildProgress * 100)
      : Math.round((bldg.hp / Math.max(1, bldg.maxHp)) * 100);
    const constructionActionRuntime = unit as UnitEntity & {
      _constructionActionLabelCache?: ReturnType<typeof createConstructionActionLabelCache>;
    };
    const constructionActionLabelCache =
      constructionActionRuntime._constructionActionLabelCache ??
      (constructionActionRuntime._constructionActionLabelCache = createConstructionActionLabelCache());
    unit.currentActionText = updateConstructionActionLabel(
      constructionActionLabelCache,
      bldg.id,
      bldg.buildingDef.name,
      constructionActionMode,
      constructionActionPercent,
    );

    // Keep a stable approach slot for the active foundation. Recomputing the angle
    // from the worker's moving position every tick caused the destination to orbit
    // around the wall and made blocked multi-segment routes look like idle villagers.
    const bldgRad = Math.max(getBuildingCollisionRadius(bldg), repairingWall ? bldg.buildingDef.size : 0);
    const workRingRad = bldgRad + 0.95;
    const deltaXToBuilding = unit.x - bldg.x;
    const deltaZToBuilding = unit.z - bldg.z;
    const distanceToBuildingSquared =
      deltaXToBuilding * deltaXToBuilding + deltaZToBuilding * deltaZToBuilding;
    const buildReach = Math.max(2.2, bldgRad + 1.55);

    if (distanceToBuildingSquared > buildReach * buildReach) {
      if (unit.buildApproachBuildingId !== bldg.id) {
        const failedWorkers = this.constructionApproachFailedWorkersByBuilding.get(bldg.id);
        failedWorkers?.delete(unit.id);
        if (failedWorkers?.size === 0) this.constructionApproachFailedWorkersByBuilding.delete(bldg.id);
        unit.buildApproachBuildingId = bldg.id;
        unit.buildApproachAngle = Math.atan2(unit.z - bldg.z, unit.x - bldg.x);
        const initialApproachRadius = Math.min(workRingRad, buildReach - 0.25);
        unit.buildApproachIndex = selectConstructionApproachCandidateIndex(
          { x: unit.x, z: unit.z },
          { x: bldg.x, z: bldg.z },
          initialApproachRadius,
          unit.buildApproachAngle,
          this.getOccupiedConstructionApproachPoints(unit, bldg, initialApproachRadius),
          BUILD_APPROACH_CANDIDATE_COUNT,
        );
        unit.buildApproachRetryAt = undefined;
        unit.buildApproachRecoveryCount = unit.pathRecoveryCount || 0;
        unit.waypoints = undefined;
        unit.pathGoal = undefined;
        unit.pathCooldown = 0;
      }

      const advanceApproach = () => {
        const nextIndex = ((unit.buildApproachIndex || 0) + 1) % BUILD_APPROACH_CANDIDATE_COUNT;
        unit.buildApproachIndex = nextIndex;
        unit.waypoints = undefined;
        unit.pathGoal = undefined;
        unit.pathCooldown = 0;
        if (nextIndex === 0) {
          unit.buildApproachRetryAt = this.simTime + BUILD_APPROACH_RETRY_DELAY_SECONDS;
          if (this.deferBlockedWallChainSegment(unit, bldg)) return true;
          if (this.handoffBlockedConstructionTarget(unit, bldg)) return true;
        }
        return false;
      };

      // A route that stayed empty through its retry cooldown was unreachable.
      // Move to another side rather than retrying the same blocked point forever.
      const pathFailed =
        !!unit.pathGoal &&
        !!unit.waypoints &&
        unit.waypoints.length === 0 &&
        (!unit.pathCooldown || unit.pathCooldown <= 0);
      const recoveryCount = unit.pathRecoveryCount || 0;
      let deferredToNextWallSegment = false;
      if (recoveryCount > (unit.buildApproachRecoveryCount || 0)) {
        unit.buildApproachRecoveryCount = recoveryCount;
        deferredToNextWallSegment = advanceApproach();
      } else if (pathFailed) {
        deferredToNextWallSegment = advanceApproach();
      }
      if (deferredToNextWallSegment) return;

      if (unit.buildApproachRetryAt && this.simTime < unit.buildApproachRetryAt) {
        setUnitVelocity(unit, 0, 0);
        unit.currentActionText = '🧭 尋找可施工位置';
        return;
      }
      unit.buildApproachRetryAt = undefined;

      const approachCenter = this.constructionApproachIndexCenterScratch;
      approachCenter.x = bldg.x;
      approachCenter.z = bldg.z;
      const approach = writeConstructionApproachPoint(
        approachCenter,
        Math.min(workRingRad, buildReach - 0.25),
        unit.buildApproachAngle ?? 0,
        unit.buildApproachIndex ?? 0,
        BUILD_APPROACH_CANDIDATE_COUNT,
        this.constructionApproachDestinationScratch,
      );
      this.moveUnitAlongPath(unit, approach.x, approach.z, dt);
      if (!unit.waypoints?.length) {
        unit.currentActionText = '🧭 尋找可施工位置';
      } else {
        unit.currentActionText = '🔨 前往施工位置';
      }
      return;
    }

    // A square-distance check handles the common approach case above. Compute
    // an exact distance only once a builder enters working range, where the
    // hammer contact point uses it for consistent visual placement.
    const distToCenter = Math.sqrt(distanceToBuildingSquared);

    // Reached a valid construction ring; do not carry a stale candidate into
    // the next wall segment or repair target.
    this.constructionApproachFailedWorkersByBuilding.delete(bldg.id);
    unit.buildApproachBuildingId = undefined;
    unit.buildApproachIndex = undefined;
    unit.buildApproachRetryAt = undefined;
    unit.buildApproachRecoveryCount = undefined;
    unit.buildApproachAngle = undefined;
    {
      setUnitVelocity(unit, 0, 0);
      (unit as any)._desiredYaw = Math.atan2(bldg.x - unit.x, bldg.z - unit.z);
      const constructionSpeedMultiplier = getCappedProductionSpeedMultiplier(
        getCivilizationBuildSpeedMultiplier(this.getCivilizationForFaction(bldg.faction), this.activeMods)
      );
      const activeBuilderCount = this.activeConstructionWorkerCountByBuilding.get(bldg.id) ?? 0;
      const builderCount = Math.max(1, activeBuilderCount);
      const perBuilderWorkShare =
        getConstructionWorkerMultiplier(builderCount) / builderCount;
      if (repairingWall || repairingStructure) {
        const repairSpeed =
          (bldg.maxHp / (bldg.buildingDef.buildTime * 0.65)) *
          (constructionSpeedMultiplier / PRODUCTION_TIME_SCALE) *
          perBuilderWorkShare;
        applyBuildingRepair(bldg, repairSpeed * dt);
      } else {
        const buildSpeed =
          (constructionSpeedMultiplier * perBuilderWorkShare) /
          (bldg.buildingDef.buildTime * PRODUCTION_TIME_SCALE);
        const previousProgress = bldg.buildProgress;
        bldg.buildProgress = Math.min(1, bldg.buildProgress + buildSpeed * dt);
        bldg.hp = applyConstructionWorkToHealth(
          bldg.hp,
          bldg.maxHp,
          bldg.buildProgress - previousProgress,
        );
      }

      // Advance unified carpenter hammer cycle and trigger impact FX cleanly at downstroke contact
      const prevPhase = (unit as any)._hammerPhase || 0;
      const nextPhase = prevPhase + dt * 9.8;
      (unit as any)._hammerPhase = nextPhase;
      const prevCycle = Math.floor((prevPhase + Math.PI * 0.95) / (Math.PI * 2));
      const nextCycle = Math.floor((nextPhase + Math.PI * 0.95) / (Math.PI * 2));
      if (nextCycle > prevCycle) {
        const wallContactX = bldg.x + (unit.x - bldg.x) * Math.min(0.85, bldgRad / Math.max(0.5, distToCenter));
        const wallContactZ = bldg.z + (unit.z - bldg.z) * Math.min(0.85, bldgRad / Math.max(0.5, distToCenter));
        const workHeight = 0.55 + bldg.buildProgress * 1.45;
        this.spawnParticleBurst(wallContactX, workHeight, wallContactZ, 'dust', 3);
        this.spawnParticleBurst(wallContactX, workHeight + 0.12, wallContactZ, 'gold', 1);
        (bldg as any)._constructImpulse = 1.0;
        sound.playHammerBuild(this.getSpatialAudioScale(bldg.x, bldg.z));
      }

      if (repairingWall && bldg.hp >= bldg.maxHp) {
        bldg.hp = bldg.maxHp;
        bldg.wallBreached = false;
        bldg.wallRepairPaid = false;
        bldg.gateOpen = false;
        bldg.buildProgress = 1;
        this.navGridDirty = true;
        this.waterNavGridDirty = true;
        const repairMesh = this.buildingMeshes.get(bldg.id);
        if (repairMesh) {
          if (bldg.buildingType === 'gate') updateGateDoorAnimation(repairMesh, false, 1.0);
          else applyWallBreachVisuals(repairMesh, false);
        }
        this.refreshWallTowerConnections();
        this.spawnParticleBurst(bldg.x, 1.2, bldg.z, 'stone', 8);
        this.spawnParticleBurst(bldg.x, 1.4, bldg.z, 'gold', 6);
        this.addFloatingText(bldg.x, 2.7, bldg.z, '🧱 城牆缺口已修復 · 防線恢復', '#86efac');
        unit.targetBuildingId = undefined;
        unit.buildApproachBuildingId = undefined;
        unit.buildApproachIndex = undefined;
        unit.buildApproachRetryAt = undefined;
        unit.buildApproachRecoveryCount = undefined;
        unit.buildApproachAngle = undefined;
        if (!this.tryDequeueCommand(unit)) { unit.state = 'idle'; unit.currentActionText = '💤 修復完成'; }
        return;
      }

      if (repairingStructure && bldg.hp >= bldg.maxHp) {
        bldg.hp = bldg.maxHp;
        bldg.hitFlashTimer = 0;
        unit.targetBuildingId = undefined;
        unit.buildApproachBuildingId = undefined;
        unit.buildApproachIndex = undefined;
        unit.buildApproachRetryAt = undefined;
        unit.buildApproachRecoveryCount = undefined;
        unit.buildApproachAngle = undefined;
        this.addFloatingText(bldg.x, 2.6, bldg.z, `🔧 ${bldg.buildingDef.name.split(' ')[0]}修復完成`, '#86efac');
        if (!this.tryDequeueCommand(unit)) {
          unit.state = 'idle';
          unit.currentActionText = '💤 修復完成';
        }
        return;
      }

      if (!repairingWall && !repairingStructure && bldg.buildProgress >= 1) {
        bldg.isConstructed = true;
        this.markBuildingVisualLodsDirty();
        this.returnDropOffReadyKeys.clear();
    this.economyDeliveryNearestDropOffByKey.clear();
        this.constructionApproachFailedWorkersByBuilding.delete(bldg.id);
        if (bldg.buildingDef.isWall) this.wallEndpointIndexDirty = true;
        bldg.buildProgress = 1;
        // Do not heal away damage sustained during construction.
        bldg.hp = Math.min(bldg.hp, bldg.maxHp);
        (bldg as any)._constructImpulse = 1.35;
        const mesh = this.buildingMeshes.get(bldg.id);
        if (mesh) {
          removeBuildingScaffoldFromRoot(mesh);
          applyBuildingConstructionVisuals(
            mesh,
            computeBuildingVisualState(true, 1, bldg.hp, bldg.maxHp),
            this.simTime,
            1.35
          );
        }
        sound.playConstruct(this.getSpatialAudioScale(bldg.x, bldg.z));
        this.spawnParticleBurst(bldg.x, 1.4, bldg.z, 'gold', 10);
        this.spawnParticleBurst(bldg.x, 1.1, bldg.z, 'dust', 10);
        this.spawnShockwaveRing(bldg.x, bldg.z, 0xfbbf24, bldg.buildingDef.size + 1.4);
        this.navGridDirty = true;
        this.waterNavGridDirty = true;
        this.refreshWallTowerConnections();
        if (this.isHumanControlled(bldg.faction)) this.stats.buildingsConstructed++;
        if (this.selectedBuildingId === bldg.id) this.onSelectionChange?.();
        unit.targetBuildingId = undefined;
        unit.buildApproachBuildingId = undefined;
        unit.buildApproachIndex = undefined;
        unit.buildApproachRetryAt = undefined;
        unit.buildApproachRecoveryCount = undefined;
        unit.buildApproachAngle = undefined;

        const factionCiv = getCivilizationConfig(this.getCivilizationForFaction(bldg.faction));
        if (bldg.buildingType === factionCiv.uniqueBuildingType) {
          this.refreshFactionUnitStats(bldg.faction);
        }

        if (bldg.buildingDef.landmarkAgeAdvance) {
          this.advanceAge(bldg.faction, bldg.buildingType as LandmarkType);
        }

        // Finish the next queued construction before returning to automatic gathering.
        if (this.tryDequeueCommand(unit)) return;

        if (bldg.buildingType === 'farm') {
          const farmNode = this.getOrCreateFarmFoodNode(bldg)!;
          unit.targetResourceNodeId = farmNode.id;
          unit.state = 'gathering';
          unit.currentActionText = '🌾 採集農田作物';
          this.addFloatingText(unit.x, 2.2, unit.z, '🌾 開始耕作採集', '#facc15');
        } else if (bldg.buildingType === 'lumber_camp') {
          const woodNode = findClosestResourceNode(bldg.x, bldg.z, this.resourceNodes, 'wood');
          if (woodNode) {
            unit.targetResourceNodeId = woodNode.id;
            unit.state = 'gathering';
            unit.currentActionText = '🪵 前往採集木材';
            this.addFloatingText(unit.x, 2.2, unit.z, '🪵 自動前往伐木', '#4ade80');
          } else {
            unit.state = 'idle';
            unit.currentActionText = '💤 待命中 (閒置)';
          }
        } else if (bldg.buildingType === 'mining_camp') {
          const mineNode =
            findClosestResourceNode(bldg.x, bldg.z, this.resourceNodes, 'gold') ||
            findClosestResourceNode(bldg.x, bldg.z, this.resourceNodes, 'stone');
          if (mineNode) {
            unit.targetResourceNodeId = mineNode.id;
            unit.state = 'gathering';
            const mName = mineNode.resourceType === 'gold' ? '黃金' : '石料';
            unit.currentActionText = `⛏️ 前往開採${mName}`;
            this.addFloatingText(unit.x, 2.2, unit.z, `⛏️ 自動前往採礦`, '#fbbf24');
          } else {
            unit.state = 'idle';
            unit.currentActionText = '💤 待命中 (閒置)';
          }
        } else if (bldg.buildingType === 'dock') {
          const landNodes = this.resourceNodes.filter((n) => n.subtype !== 'deep_fish');
          const nearbyLand = findClosestResourceNode(bldg.x, bldg.z, landNodes);
          if (nearbyLand && isInsideRadius2D(bldg.x, bldg.z, nearbyLand.x, nearbyLand.z, 22)) {
            unit.targetResourceNodeId = nearbyLand.id;
            unit.state = 'gathering';
            unit.currentActionText = '⛏️ 自動採集資源';
          } else {
            unit.state = 'idle';
            unit.currentActionText = '⚓ 碼頭竣工待命';
          }
        } else {
          const landNodes = this.resourceNodes.filter((n) => n.subtype !== 'deep_fish');
          const nearbyRes = findClosestResourceNode(bldg.x, bldg.z, landNodes);
          if (nearbyRes && isInsideRadius2D(bldg.x, bldg.z, nearbyRes.x, nearbyRes.z, 18)) {
            unit.targetResourceNodeId = nearbyRes.id;
            unit.state = 'gathering';
            unit.currentActionText = '⛏️ 自動採集資源';
          } else {
            unit.state = 'idle';
            unit.currentActionText = '💤 待命中 (閒置)';
          }
        }
      }
    }
  }

  private stepUnitGarrisoning(unit: UnitEntity, dt: number) {
    if (!unit.targetGarrisonBuildingId) {
      if (!this.tryDequeueCommand(unit)) {
        unit.state = 'idle';
        unit.currentActionText = '💤 待命中 (閒置)';
      }
      return;
    }

    const bldg = this.combatBuildingLookupById.get(unit.targetGarrisonBuildingId);
    if (!bldg || bldg.hp <= 0 || !bldg.isConstructed || bldg.faction !== unit.faction) {
      unit.targetGarrisonBuildingId = undefined;
      unit.waypoints = undefined;
      unit.pathGoal = undefined;
      unit.pathCooldown = 0;
      if (!this.tryDequeueCommand(unit)) {
        unit.state = 'idle';
        unit.currentActionText = '💤 待命中 (閒置)';
      }
      return;
    }

    const maxCap = getBuildingMaxGarrison(bldg);
    const curCount = bldg.garrisonedUnitIds?.length || 0;
    const availableSlots = getAvailableGarrisonSlots(maxCap, curCount, 0);
    if (!hasPendingGarrisonReservationCapacity(
      bldg.id,
      bldg.faction,
      this.units,
      availableSlots,
      undefined,
      unit.id,
    )) {
      unit.targetGarrisonBuildingId = undefined;
      unit.waypoints = undefined;
      unit.pathGoal = undefined;
      unit.pathCooldown = 0;
      if (!this.tryDequeueCommand(unit)) {
        unit.state = 'idle';
        unit.currentActionText = '🛡️ 駐防已滿待命';
      }
      return;
    }

    const bName = getDisplayFirstWord(bldg.buildingDef.name);
    unit.currentActionText = `🛡️ 前往進駐${bName}`;

    const uRadius = getUnitColliderRadius(unit.unitDef.category, unit.unitDef.visual.scale);
    const enterDist = Math.max(2.6, getBuildingCollisionRadius(bldg) + uRadius + 1.35);

    if (isBeyondRadius2D(unit.x, unit.z, bldg.x, bldg.z, enterDist)) {
      this.moveUnitAlongPath(unit, bldg.x, bldg.z, dt);
      return;
    }

    // Complete Garrison entry!
    if (!bldg.garrisonedUnitIds) bldg.garrisonedUnitIds = [];
    if (!bldg.garrisonedUnitIds.includes(unit.id)) {
      bldg.garrisonedUnitIds.push(unit.id);
    }
    unit.garrisonedInBuildingId = bldg.id;
    unit.targetGarrisonBuildingId = undefined;
    unit.waypoints = undefined;
    unit.pathGoal = undefined;
    setUnitVelocity(unit, 0, 0);
    unit.x = bldg.x;
    unit.z = bldg.z;
    unit.state = 'idle';
    unit.currentActionText = `🛡️ 駐守於${bName}`;

    const mesh = this.unitMeshes.get(unit.id);
    if (mesh) mesh.visible = false;

    if (this.selectedUnitIds.includes(unit.id)) {
      this.selectedUnitIds = this.selectedUnitIds.filter((id) => id !== unit.id);
      if (this.selectedUnitIds.length === 0 && !this.selectedBuildingId && this.isHumanControlled(bldg.faction)) {
        this.selectedBuildingId = bldg.id;
      }
    }

    if (this.isHumanControlled(unit.faction)) {
      sound.playGarrison();
      this.addFloatingText(bldg.x, 3.1, bldg.z, `🛡️ 進駐成功 (${bldg.garrisonedUnitIds.length}/${maxCap})`, '#38bdf8');
    }
    this.onSelectionChange?.();
  }



  private factionHasSiegeSupply(faction: FactionId): boolean {
    return this.contestedPoints.some(
      (p) => p.ownerFaction === faction && p.siegeSupplyActive
    );
  }

  /**
   * Greek-fire siphon: cone splash in front of the attacker toward the primary building.
   * Instant burst only — no residual burn DoT on structures or units.
   */
  private applyGreekFireCone(attacker: UnitEntity, primary: BuildingEntity): number {
    const dx = primary.x - attacker.x;
    const dz = primary.z - attacker.z;
    const len = Math.hypot(dx, dz) || 1;
    const fx = dx / len;
    const fz = dz / len;
    const range = 6.5;
    const cosHalf = Math.cos((42 * Math.PI) / 180); // ~84° cone
    let bonus = 0;

    for (const b of this.buildings) {
      if (b.hp <= 0 || b.id === primary.id) continue;
      if (!this.isHostile(attacker, b)) continue;
      const bx = b.x - attacker.x;
      const bz = b.z - attacker.z;
      if (
        isBeyondRadius2D(attacker.x, attacker.z, b.x, b.z, range) ||
        isInsideRadius2D(attacker.x, attacker.z, b.x, b.z, 0.2)
      ) continue;
      const bd = Math.hypot(bx, bz);
      if (!Number.isFinite(bd)) continue;
      const dot = (bx / bd) * fx + (bz / bd) * fz;
      if (dot < cosHalf) continue;
      const splash = Math.max(3, Math.round(12 * dot * (1 - bd / range)));
      applyBuildingDamage(b, splash);
      if (b.hp <= 0 && b.buildingDef.isWall) this.wallEndpointIndexDirty = true;
      b.hitFlashTimer = 0.1;
      b.lastAttackerFaction = attacker.faction;
      bonus += Math.round(splash * 0.15);
      this.spawnParticleBurst(b.x, 1.4, b.z, 'ember', 5);
    }

    for (const u of this.units) {
      if (u.hp <= 0 || u.garrisonedInBuildingId) continue;
      if (!this.isHostile(attacker, u)) continue;
      const ux = u.x - attacker.x;
      const uz = u.z - attacker.z;
      const unitRange = range * 0.9;
      if (
        isBeyondRadius2D(attacker.x, attacker.z, u.x, u.z, unitRange) ||
        isInsideRadius2D(attacker.x, attacker.z, u.x, u.z, 0.2)
      ) continue;
      const ud = Math.hypot(ux, uz);
      if (!Number.isFinite(ud)) continue;
      const dot = (ux / ud) * fx + (uz / ud) * fz;
      if (dot < cosHalf) continue;
      const splash = Math.max(2, Math.round(9 * dot * (1 - ud / range)));
      u.hp -= splash;
      u.hitFlashTimer = 0.1;
      u.recoilTimer = 0.12;
      this.spawnParticleBurst(u.x, 1.1, u.z, 'ember', 4);
      this.addFloatingText(u.x, 2.1, u.z, `-${splash}`, '#fb923c');
    }

    // Dramatic forward spray VFX
    for (let i = 1; i <= 4; i++) {
      const px = attacker.x + fx * (i * 1.3);
      const pz = attacker.z + fz * (i * 1.3);
      this.spawnParticleBurst(px, 1.0 + i * 0.15, pz, 'ember', 3);
      this.spawnParticleBurst(px, 1.2 + i * 0.1, pz, 'spark', 2);
    }
    return bonus;
  }


  /**
   * Living 山羌: obstacle-aware panic flee + calm graze cooldown + articulated quadrupedal gait.
   * Locomotion bounce & limb swing are driven strictly by post-clamp horizontal displacement so
   * blocked or cooling-down deer never hop in place.
   */
  /**
   * Wildlife state machines:
   * - 山羌 flee once per encounter and re-arm only after the threat disengages.
   * - 野豬 remain calm until hit, then charge and retaliate against their attacker.
   */
  private getCachedWildlifeIdleMotion(
    mesh: THREE.Group,
    nodeIndex: number,
    dt: number,
  ): WildlifeIdleMotion {
    let cached = mesh.userData.wildlifeIdleMotion as WildlifeIdleMotion | undefined;
    let cadence = mesh.userData.wildlifeIdleMotionCadence as { accumulatedSeconds: number } | undefined;
    if (!cadence) {
      cadence = { accumulatedSeconds: 0 };
      mesh.userData.wildlifeIdleMotionCadence = cadence;
    }

    if (!cached) {
      cached = {
        breathing: 0,
        weightShift: 0,
        headNod: 0,
        headLook: 0,
        tailSway: 0,
        grazing: false,
        grazingAmount: 0,
      };
      mesh.userData.wildlifeIdleMotion = cached;
      writeWildlifeIdleMotion(
        this.wildlifeIdleMotionScratch,
        this.simTime,
        nodeIndex * 2.399963229728653,
      );
      Object.assign(cached, this.wildlifeIdleMotionScratch);
    } else if (advanceVisualUpdateCadence(cadence, dt, 0.05) > 0) {
      writeWildlifeIdleMotion(
        this.wildlifeIdleMotionScratch,
        this.simTime,
        nodeIndex * 2.399963229728653,
      );
      Object.assign(cached, this.wildlifeIdleMotionScratch);
    }

    return cached;
  }

  private updateWildlifeOverheadBadge(node: ResourceNode, mesh: THREE.Group): void {
    const isSelected = this.selectedNodeId === node.id;
    const badge = (mesh.userData.badgeSprite as THREE.Sprite | undefined) ||
      (mesh.getObjectByName('badgeSprite') as THREE.Sprite | undefined);
    if (badge && badge.visible !== this.showOverheadBadges) {
      badge.visible = this.showOverheadBadges;
    }
    if (!shouldComputeWildlifeBadgePresentation(this.showOverheadBadges, isSelected)) return;

    const presentation = getWildlifeBadgePresentation(node);
    if (!presentation || (node as any)._wildlifeBadgeSignature === presentation.signature) return;

    (node as any)._wildlifeBadgeSignature = presentation.signature;
    if (badge && this.showOverheadBadges) {
      updateBadgeSprite(
        badge,
        presentation.title,
        presentation.icon,
        presentation.valueText,
        presentation.ratio,
        false,
        false,
        presentation.actionText,
      );
    }

    // Keep the selected wildlife inspector's HP bar in sync without forcing a React update every frame.
    if (isSelected) this.onSelectionChange?.();
  }

  private updateWildAnimals(dt: number) {
    const DETECT = 18;
    const aggroCandidatesByNode = this.wildlifeAggroHunterCandidatesByNode;
    const aggroCandidateArrayPool = this.wildlifeAggroHunterCandidateArrayPool;
    for (const candidates of aggroCandidatesByNode.values()) {
      candidates.length = 0;
      aggroCandidateArrayPool.push(candidates);
    }
    aggroCandidatesByNode.clear();

    const isDangerousHuntNode = (nodeId: string): boolean => {
      const targetNode = this.resourceNodeLookupById.get(nodeId);
      return !!targetNode && isDangerousWildlifeSubtype(targetNode.subtype);
    };
    const collectWildlifeAggroCandidate = (unit: UnitEntity): void => {
      appendWildlifeAggroHunterCandidate(
        unit,
        isDangerousHuntNode,
        aggroCandidatesByNode,
        aggroCandidateArrayPool,
      );
    };
    const wildlifeInteractionQueryRadius = getWildlifeInteractionQueryRadius(
      this.units,
      DETECT,
      collectWildlifeAggroCandidate,
    );
    const wildlifeTerrainLayout = this.mapLayout;
    if (wildlifeTerrainLayout) {
      if (
        this.wildlifeTerrainObstacleIndexLayout !== wildlifeTerrainLayout ||
        !this.wildlifeTerrainObstacleIndex
      ) {
        this.wildlifeTerrainObstacleIndexLayout = wildlifeTerrainLayout;
        this.wildlifeTerrainObstacleIndex = createTerrainObstaclePointSpatialIndex(
          wildlifeTerrainLayout.waterRects,
          wildlifeTerrainLayout.waterDiscs,
          wildlifeTerrainLayout.cliffDiscs,
          wildlifeTerrainLayout.bridges,
        );
      }
    } else {
      this.wildlifeTerrainObstacleIndexLayout = null;
      this.wildlifeTerrainObstacleIndex = null;
    }
    const wildlifeTerrainObstacleIndex = this.wildlifeTerrainObstacleIndex;
    // Updated only when buildings are added, instead of rescanning every
    // building on every wildlife simulation slice.
    const maxBuildingCollisionRadius = this.maxBuildingCollisionRadius;

    const isAnimalBlocked = (cx: number, cz: number): boolean => {
      if (Math.abs(cx) > 91 || Math.abs(cz) > 91) return true;
      if (wildlifeTerrainLayout) {
        const terrainCandidates = wildlifeTerrainObstacleIndex
          ? getTerrainObstaclePointQueryCandidates(wildlifeTerrainObstacleIndex, cx, cz)
          : null;
        if (isPointInTerrainObstacle(
          cx,
          cz,
          terrainCandidates?.rects ?? wildlifeTerrainLayout.waterRects,
          terrainCandidates?.discs ?? wildlifeTerrainLayout.waterDiscs,
          terrainCandidates?.bridges ?? wildlifeTerrainLayout.bridges,
        )) return true;
        const cliffCandidates = terrainCandidates?.cliffDiscs ?? wildlifeTerrainLayout.cliffDiscs;
        for (const c of cliffCandidates) {
          const dx = cx - c.x;
          const dz = cz - c.z;
          const reach = c.radius + 0.75;
          if (dx * dx + dz * dz <= reach * reach) return true;
        }
      }
      const nearbyBuildings = this.combatSpatialIndex
        ? queryCombatSpatialBuildings(
            this.combatSpatialIndex,
            cx,
            cz,
            maxBuildingCollisionRadius + 0.7,
            this.wildlifeBuildingQueryScratch,
          )
        : this.buildings;
      for (const building of nearbyBuildings) {
        if (building.hp <= 0) continue;
        const radius = getBuildingCollisionRadius(building);
        if (radius <= 0) continue;
        const dx = cx - building.x;
        const dz = cz - building.z;
        const reach = radius + 0.7;
        if (dx * dx + dz * dz <= reach * reach) return true;
      }
      return false;
    };

    const killAnimal = (node: ResourceNode, mesh: THREE.Group | undefined, label: string) => {
      node.animalAlive = false;
      node.animalHp = 0;
      node.animalVx = 0;
      node.animalVz = 0;
      node.animalFleeUntil = 0;
          node.animalFleeDistanceRemaining = 0;
      node.animalMoveBlend = 0;
      node.animalAggroTargetId = undefined;
      node.animalAggroUntil = 0;
      node.animalAttackCooldown = 0;
      if (mesh) {
        mesh.position.y = 0;
        mesh.rotation.x = 0.55;
      }
      this.addFloatingText(node.x, 1.8, node.z, label, '#fca5a5');
    };

    if (
      this.wildlifeResourceRosterSource !== this.resourceNodes ||
      this.wildlifeResourceRosterLength !== this.resourceNodes.length
    ) {
      rebuildWildlifeResourceNodeIndices(this.resourceNodes, this.wildlifeResourceNodeIndices);
      this.wildlifeResourceRosterSource = this.resourceNodes;
      this.wildlifeResourceRosterLength = this.resourceNodes.length;
    }

    // Walk only animal nodes. Keep each original resource-roster index so existing
    // deterministic wildlife initialization and facing remain unchanged.
    for (let wildlifeIndex = 0; wildlifeIndex < this.wildlifeResourceNodeIndices.length; wildlifeIndex++) {
      const nodeIndex = this.wildlifeResourceNodeIndices[wildlifeIndex];
      const node = this.resourceNodes[nodeIndex];
      const isBoar = node.subtype === 'boar';
      const isAurochs = node.subtype === 'aurochs';
      const isDangerousWildlife = isDangerousWildlifeSubtype(node.subtype);
      if ((!isDangerousWildlife && node.subtype !== 'hunt') || node.amount <= 0) continue;
      const mesh = this.nodeMeshes.get(node.id);
      const maxHp = getWildlifeMaxHealth(node.subtype);
      if (isDangerousWildlife) {
        // Preserve the initial map position as the habitat anchor even after the boar moves.
        node.animalHomeX ??= node.x;
        node.animalHomeZ ??= node.z;
      }
      // The indexed loop already provides a deterministic seed index. Avoid
      // indexOf(node), which would rescan the entire resource roster for every
      // newly initialized animal on the first wildlife update.
      initializeWildlifeSimulationStateOnce(
        node,
        nodeIndex,
        maxHp,
        this.initializedWildlifeNodes,
      );
      if (mesh) this.updateWildlifeOverheadBadge(node, mesh);
      if (!node.animalAlive) {
        if (mesh) {
          if (!isDangerousWildlife) {
            // The visible deer asset continues its one-shot death animation; its
            // procedural corpse pose below is written only once per mesh.
            updateDeerAssetAnimation(mesh, 'death', dt);
          }
          if (mesh.userData.wildlifeDeathVisualInitialized !== true) {
            mesh.position.set(node.x, 0, node.z);
            mesh.rotation.x = 0.55;
            if (isDangerousWildlife) {
              const parts = mesh.userData.wildBoarAnimParts as WildBoarAnimParts | undefined;
              if (parts) {
                parts.bodyPivot.position.y = isAurochs ? 0.68 : 0.58;
                parts.headPivot.rotation.z = -0.32;
              }
            } else {
              const parts = mesh.userData.deerAnimParts as DeerAnimParts | undefined;
              if (parts) {
                parts.bodyPivot.position.y = 0.7;
                parts.bodyPivot.rotation.z = 0;
                parts.flLeg.rotation.z = -0.3;
                parts.frLeg.rotation.z = -0.15;
                parts.blLeg.rotation.z = 0.25;
                parts.brLeg.rotation.z = 0.15;
              }
            }
            mesh.userData.wildlifeDeathVisualInitialized = true;
          }
        }
        continue;
      }

      // Idle breathing/grazing/secondary head motion is purely cosmetic. Cache it
      // per visible animal and refresh at 20 Hz instead of recomputing trigonometry
      // every simulation substep; dead wildlife never enters this path.
      const idleMotion = mesh
        ? this.getCachedWildlifeIdleMotion(mesh, nodeIndex, dt)
        : this.wildlifeIdleMotionScratch;

      if (isDangerousWildlife) {
        // All deliberate hunters (workers and military) deal damage through
        // stepUnitGathering after receiving this node's explicit gather order.
        // Do not let unrelated attack-move units wound wildlife just by passing nearby.

        const huntCandidates = aggroCandidatesByNode.get(node.id) ??
          this.emptyWildlifeAggroHunterCandidates;
        const target = (node.animalAggroUntil || 0) > this.simTime
          ? selectWildBoarAggroTarget(node.animalAggroTargetId, node.x, node.z, huntCandidates, node.id)
          : null;
        if (!target) {
          node.animalAggroTargetId = undefined;
          node.animalAggroUntil = 0;
        } else {
          node.animalAggroTargetId = target.id;
        }
        const step = stepWildBoarState(
          node,
          target ? { x: target.x, z: target.z } : null,
          dt,
          isAnimalBlocked,
          { x: node.animalHomeX ?? node.x, z: node.animalHomeZ ?? node.z },
        );

        if (mesh) {
          mesh.position.set(node.x, 0, node.z);
          mesh.rotation.y = step.yaw;
          mesh.rotation.x = 0;
          const parts = mesh.userData.wildBoarAnimParts as WildBoarAnimParts | undefined;
          if (parts) {
            // Footfalls advance with collision-resolved ground distance, not wall-clock
            // time, so blocked animals do not run in place or skate across the terrain.
            const moving = step.moveBlend > 0.02;
            const idleBlend = 1 - Math.max(0, Math.min(1, step.moveBlend));
            const strideAmplitude = isAurochs ? 0.46 : 0.58;
            const phase = step.gaitPhase;
            const stride = Math.sin(phase) * strideAmplitude * step.moveBlend;
            const weightShift = idleMotion.weightShift * idleBlend;
            parts.flLeg.rotation.z = stride + weightShift * 0.014;
            parts.brLeg.rotation.z = stride * 0.92 + weightShift * 0.011;
            parts.frLeg.rotation.z = -stride - weightShift * 0.014;
            parts.blLeg.rotation.z = -stride * 0.92 - weightShift * 0.011;
            const bob = moving
              ? Math.abs(Math.sin(phase * 2)) * (isAurochs ? 0.016 : 0.025) * step.moveBlend
              : 0;
            const idleBodyHeight = isAurochs ? 0.82 : 0.72;
            const breathing = idleMotion.breathing * (isAurochs ? 0.017 : 0.012) * idleBlend;
            parts.bodyPivot.position.y += (idleBodyHeight + bob + breathing - parts.bodyPivot.position.y) * Math.min(1, dt * 9);
            const headTilt = step.isCharging
              ? isAurochs ? -0.25 : -0.13
              : step.isReturning
                ? 0.075
                : idleMotion.grazing
                  ? -0.12 - idleMotion.grazingAmount * 0.1 + idleMotion.headNod * 0.02
                  : idleMotion.headNod * (isAurochs ? 0.035 : 0.045) * idleBlend;
            parts.headPivot.rotation.z += (headTilt - parts.headPivot.rotation.z) * Math.min(1, dt * 7);
            const headLook = idleMotion.headLook * (isAurochs ? 0.075 : 0.11) * idleBlend;
            parts.headPivot.rotation.y += (headLook - parts.headPivot.rotation.y) * Math.min(1, dt * 3.8);
            const bodyLean = moving
              ? Math.cos(phase) * 0.025 * step.moveBlend
              : idleMotion.weightShift * (isAurochs ? 0.012 : 0.018);
            parts.bodyPivot.rotation.z += (bodyLean - parts.bodyPivot.rotation.z) * Math.min(1, dt * 4.5);
            parts.tailPivot.rotation.y =
              Math.sin(this.simTime * (isAurochs ? 2.8 : 4.4)) * (isAurochs ? 0.16 : 0.26) +
              idleMotion.tailSway * (isAurochs ? 0.045 : 0.065) * idleBlend;
          }
        }

        if (target && isWithinRadius2D(node.x, node.z, target.x, target.z, 2.4) &&
          (node.animalAttackCooldown || 0) <= this.simTime) {
          const rawDamage = isAurochs
            ? target.unitDef.category === 'worker' ? 30 : 21
            : target.unitDef.category === 'worker' ? 22 : 15;
          const damage = calculateDamage(rawDamage, target.unitDef.stats.defense);
          target.hp = Math.max(0, target.hp - damage);
          target.lastDamagedTime = performance.now();
          target.hitFlashTimer = 0.13;
          target.recoilTimer = 0.2;
          node.animalAttackCooldown = this.simTime + (isAurochs ? 1.55 : 1.25);
          this.spawnParticleBurst(target.x, 1.05, target.z, 'hit', isAurochs ? 7 : 5);
          this.addFloatingText(
            target.x,
            2.0,
            target.z,
            `-${damage} ${isAurochs ? '原牛衝鋒' : '野豬衝撞'}`,
            '#fb923c',
          );
        }
        continue;
      }

      const nearbyUnits = this.combatSpatialIndex
        ? queryCombatSpatialIndex(
            this.combatSpatialIndex,
            node.x,
            node.z,
            wildlifeInteractionQueryRadius,
            this.wildlifeUnitQueryScratch,
          ).units
        : this.units;
      const interactions = collectWildlifeUnitInteractions(
        nearbyUnits,
        node.x,
        node.z,
        DETECT,
        this.wildlifeUnitInteractionScratch,
      );
      const step = stepWildAnimalState(node, interactions.nearestThreat, this.simTime, dt, isAnimalBlocked);

      if (mesh) {
        const animationState = step.moveBlend > 0.02
          ? (step.actualSpeed >= 2.2 ? 'gallop' : 'walk')
          : ((step.isGrazing || idleMotion.grazing) ? 'graze' : 'idle');
        updateDeerAssetAnimation(mesh, animationState, dt);
        mesh.position.set(node.x, step.hopY, node.z);
        mesh.rotation.y = step.yaw;
        mesh.rotation.x = 0;
        const parts = mesh.userData.deerAnimParts as DeerAnimParts | undefined;
        if (parts) {
          const blend = step.moveBlend;
          const isFast = step.actualSpeed >= 2.2;
          const phase = step.gaitPhase;
          if (blend > 0.02) {
            if (isFast) {
              const frontSwing = Math.sin(phase) * 0.78 * blend;
              const rearSwing = Math.sin(phase + 0.85) * 0.74 * blend;
              parts.flLeg.rotation.z = frontSwing;
              parts.frLeg.rotation.z = frontSwing * 0.88 + 0.08 * blend;
              parts.blLeg.rotation.z = rearSwing;
              parts.brLeg.rotation.z = rearSwing * 0.88 - 0.08 * blend;
              parts.bodyPivot.rotation.z = Math.cos(phase) * 0.11 * blend;
              parts.tailPivot.rotation.z = (0.48 + Math.sin(phase * 2) * 0.14) * blend;
              parts.headPivot.rotation.z = 0.08 + Math.sin(phase) * 0.08 * blend;
            } else {
              const swing = Math.sin(phase) * 0.45 * blend;
              parts.flLeg.rotation.z = swing;
              parts.brLeg.rotation.z = swing;
              parts.frLeg.rotation.z = -swing;
              parts.blLeg.rotation.z = -swing;
              parts.bodyPivot.rotation.z = Math.sin(phase * 2) * 0.025 * blend;
              parts.tailPivot.rotation.z = 0.1 * blend;
              parts.headPivot.rotation.z = 0.02;
            }
          } else {
            const settle = 1 - Math.exp(-10 * dt);
            const idleBlend = 1 - blend;
            const legShift = idleMotion.weightShift * 0.018 * idleBlend;
            const rearLegShift = legShift * 0.72;
            // Keep this per-animal idle hot path allocation-free: the prior
            // temporary target array and forEach callback were recreated every step.
            parts.flLeg.rotation.z += (legShift - parts.flLeg.rotation.z) * settle;
            parts.frLeg.rotation.z += (-legShift - parts.frLeg.rotation.z) * settle;
            parts.blLeg.rotation.z += (-rearLegShift - parts.blLeg.rotation.z) * settle;
            parts.brLeg.rotation.z += (rearLegShift - parts.brLeg.rotation.z) * settle;
            const bodySway = idleMotion.weightShift * 0.012 * idleBlend;
            parts.bodyPivot.rotation.z += (bodySway - parts.bodyPivot.rotation.z) * settle;
            const bodyHeight = 0.7 + idleMotion.breathing * 0.012 * idleBlend;
            parts.bodyPivot.position.y += (bodyHeight - parts.bodyPivot.position.y) * settle;
            const targetTail = idleMotion.tailSway * 0.075 * idleBlend;
            parts.tailPivot.rotation.z += (targetTail - parts.tailPivot.rotation.z) * settle;
            const targetHead = (step.isGrazing || idleMotion.grazing)
              ? -0.18 - idleMotion.grazingAmount * 0.2 + idleMotion.headNod * 0.035
              : 0.06 + idleMotion.headNod * 0.025;
            parts.headPivot.rotation.z += (targetHead - parts.headPivot.rotation.z) * Math.min(1, dt * 4.5);
            const targetHeadLook = idleMotion.headLook * 0.14 * idleBlend;
            parts.headPivot.rotation.y += (targetHeadLook - parts.headPivot.rotation.y) * Math.min(1, dt * 3.8);
          }
        }
      }

      applyWildlifeHunterAttacks(
        node,
        interactions.attackers,
        this.simTime,
        (attacker) => {
          (attacker as any)._huntAttackSwing = 0.28;
          triggerWildAnimalPanic(node, attacker.x, attacker.z, this.simTime, 2.5);
        },
        () => killAnimal(node, mesh, '山羌倒地'),
      );
    }
  }


  /**
   * One comet per match. A worker channels it, then chooses:
   * home town center = timed oath (faster gather + army haste),
   * or an unowned shrine = instant capture and blessing.
   */
  private updateStarRelic(dt: number) {
    if (this.starRelicPhase === 'spent' || this.gameState !== 'playing') return;

    if (starRelicShouldFall(this.simTime, this.starRelicPhase)) {
      const avoid = this.buildings
        .filter((b) => b.buildingType === 'town_center')
        .map((b) => ({ x: b.x, z: b.z }));
      const site = pickStarRelicSite(Math.random, avoid);
      this.starRelicX = site.x;
      this.starRelicZ = site.z;
      this.starRelicPhase = 'ground';
      this.starRelicChannel = 0;
      this.ensureStarRelicMesh();
      this.addFloatingText(site.x, 3.4, site.z, '星誓彗星降臨', '#e0e7ff');
      this.lastTacticalBroadcast = {
        kind: 'relic',
        message: '星誓彗星墜落。村民引導後：送回主堡得星誓，或送入未佔領祭壇立刻奪下祝福。',
        x: site.x,
        z: site.z,
        time: performance.now(),
      };
    }

    if (this.starRelicPhase === 'ground') {
      const nearbyWorkers = this.combatSpatialIndex
        ? queryCombatSpatialUnits(
            this.combatSpatialIndex,
            this.starRelicX,
            this.starRelicZ,
            STAR_RELIC_PICKUP_RANGE,
            this.starRelicWorkerQueryScratch,
          )
        : this.units;
      const bestWorker = selectNearestStarRelicWorker(
        nearbyWorkers,
        this.units,
        this.starRelicX,
        this.starRelicZ,
        STAR_RELIC_PICKUP_RANGE,
      );

      this.starRelicChannel = advanceStarRelicChannel(this.starRelicChannel, !!bestWorker, dt);
      if (bestWorker && starRelicChannelComplete(this.starRelicChannel)) {
        this.starRelicPhase = 'carried';
        this.starRelicCarrierId = bestWorker.id;
        this.starRelicChannel = 0;
        const carrier = bestWorker;
        if (carrier) {
          carrier.currentActionText = '捧著星誓';
          this.addFloatingText(carrier.x, 2.2, carrier.z, '取得星誓', '#c4b5fd');
        }
      }

      // Send one available AI worker to investigate the relic.
      if (this.simTime % 4 < dt) {
        const workersByFaction = rebuildStarRelicAiWorkerRosterByFaction(
          this.units,
          this.starRelicAiWorkerByFactionScratch,
        );
        for (const p of this.participants) {
          if (p.controller !== 'ai' || p.aiPersonality === 'defensive') continue;
          const worker = workersByFaction.get(p.id);
          if (!worker) continue;
          if (isWithinRadius2D(worker.x, worker.z, this.starRelicX, this.starRelicZ, STAR_RELIC_PICKUP_RANGE)) {
            continue;
          }
          worker.targetX = this.starRelicX;
          worker.targetZ = this.starRelicZ;
          worker.state = 'moving';
          worker.waypoints = undefined;
          worker.currentActionText = '前往星誓';
          break;
        }
      }
    }

    if (this.starRelicPhase === 'carried' && this.starRelicCarrierId) {
      const carrier = this.getUnitById(this.starRelicCarrierId);
      if (!carrier || carrier.hp <= 0 || carrier.garrisonedInBuildingId) {
        if (carrier) {
          this.starRelicX = carrier.x;
          this.starRelicZ = carrier.z;
        }
        this.starRelicPhase = 'ground';
        this.starRelicCarrierId = null;
        this.starRelicChannel = 0;
        this.addFloatingText(this.starRelicX, 2.2, this.starRelicZ, '星誓墜落', '#a5b4fc');
      } else {
        this.starRelicX = carrier.x;
        this.starRelicZ = carrier.z;

        const tc = this.buildings.find(
          (b) => b.faction === carrier.faction && b.buildingType === 'town_center' && b.hp > 0
        );
        const shrine = selectNearestStarRelicDeliveryShrine(
          carrier.x,
          carrier.z,
          this.contestedPoints,
        );

        const delivery = resolveStarRelicDelivery({
          carrierX: carrier.x,
          carrierZ: carrier.z,
          townCenterX: tc?.x ?? 999,
          townCenterZ: tc?.z ?? 999,
          shrine: shrine
            ? {
                x: shrine.x,
                z: shrine.z,
                radius: shrine.radius,
                ownerFaction: shrine.ownerFaction,
                carrierFaction: carrier.faction,
              }
            : null,
        });

        if (delivery === 'shrine' && shrine) {
          shrine.ownerFaction = carrier.faction;
          shrine.capturingFaction = carrier.faction;
          shrine.captureProgress = 1;
          shrine.holdTime = 99;
          shrine.siegeSupplyActive = true;
          this.starRelicPhase = 'spent';
          this.starRelicCarrierId = null;
          carrier.currentActionText = '';
          this.addFloatingText(shrine.x, 3.2, shrine.z, '星誓獻祭 · 祭壇立刻祝福', '#fbbf24');
          this.spawnShockwaveRing(shrine.x, shrine.z, 0xfbbf24, shrine.radius);
        } else if (delivery === 'oath') {
          this.starOathUntil[carrier.faction] = this.simTime + STAR_RELIC_OATH_SEC;
          for (const u of this.units) {
            if (u.faction === carrier.faction && u.hp > 0 && u.unitDef.category !== 'worker') {
              u.buffSpeedUntil = Math.max(u.buffSpeedUntil || 0, this.simTime + STAR_RELIC_OATH_SEC);
            }
          }
          this.starRelicPhase = 'spent';
          this.starRelicCarrierId = null;
          carrier.currentActionText = '';
          this.addFloatingText(carrier.x, 2.6, carrier.z, '星誓成立 · 採集與行軍加速', '#c4b5fd');
          this.spawnShockwaveRing(carrier.x, carrier.z, 0xc4b5fd, 6);
        } else {
          // AI carriers must receive a destination while the relic is still carried.
          const participant = this.getParticipant(carrier.faction);
          if (
            participant?.controller === 'ai' &&
            tc &&
            (carrier.state === 'idle' ||
              carrier.currentActionText === '捧著星誓' ||
              carrier.currentActionText === '獻祭星誓')
          ) {
            const shrineGoal = selectNearestUnownedStarRelicShrine(
              carrier.x,
              carrier.z,
              carrier.faction,
              this.contestedPoints,
            );
            const shrineGoalDistance = shrineGoal
              ? getDistance(carrier.x, carrier.z, shrineGoal.x, shrineGoal.z)
              : Number.POSITIVE_INFINITY;
            const tcDist = getDistance(carrier.x, carrier.z, tc.x, tc.z);
            const goShrine =
              participant.aiPersonality === 'hard' &&
              !!shrineGoal &&
              shrineGoalDistance < tcDist * 0.85;
            const goal = goShrine && shrineGoal ? shrineGoal : tc;
            carrier.targetX = goal.x;
            carrier.targetZ = goal.z;
            carrier.state = 'moving';
            carrier.waypoints = undefined;
            carrier.currentActionText = goShrine ? '獻祭星誓' : '捧著星誓';
          }
        }
      }
    }

    if (this.starRelicMesh) {
      const visible = this.starRelicPhase === 'ground' || this.starRelicPhase === 'carried';
      this.starRelicMesh.visible = visible;
      if (visible) {
        const bob =
          this.starRelicPhase === 'carried'
            ? 2.1
            : 1.35 + Math.sin(this.simTime * 3) * 0.18;
        this.starRelicMesh.position.set(this.starRelicX, bob, this.starRelicZ);
        this.starRelicMesh.rotation.y = this.simTime * 1.4;
        const core = this.starRelicMesh.getObjectByName('relicCore') as THREE.Mesh | undefined;
        const mat = core?.material as THREE.MeshStandardMaterial | undefined;
        if (mat) {
          const ratio =
            this.starRelicPhase === 'ground'
              ? Math.min(1, this.starRelicChannel / STAR_RELIC_CHANNEL_SEC)
              : 1;
          mat.emissiveIntensity = 0.45 + ratio * 1.1;
        }
      }
    }
  }

  private ensureStarRelicMesh() {
    if (this.starRelicMesh) return;
    const group = new THREE.Group();
    const core = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.55, 0),
      new THREE.MeshStandardMaterial({
        color: 0xe0e7ff,
        emissive: 0x7c3aed,
        emissiveIntensity: 0.8,
        roughness: 0.25,
        metalness: 0.4,
      })
    );
    core.name = 'relicCore';
    const ring = new THREE.Mesh(
      new THREE.TorusGeometry(0.85, 0.05, 8, 20),
      new THREE.MeshBasicMaterial({ color: 0xc4b5fd, transparent: true, opacity: 0.85 })
    );
    ring.rotation.x = Math.PI / 2;
    group.add(core, ring);
    this.scene.add(group);
    this.starRelicMesh = group;
  }

  private updateContestedPoints(dt: number) {
    let shouldNotifySelection = false;
    this.contestedUiRefreshAcc += dt;

    for (const point of this.contestedPoints) {
      const nearbyUnits = this.combatSpatialIndex
        ? queryCombatSpatialUnits(
            this.combatSpatialIndex,
            point.x,
            point.z,
            point.radius,
            this.contestedUnitQueryScratch,
          )
        : this.units;
      const presenceEntries = this.contestedPresenceEntriesScratch;
      let presenceEntryCount = 0;
      let fallbackRosterIndex = 0;
      for (const u of nearbyUnits) {
        const rosterOrder = this.combatUnitOrderById.get(u.id) ?? fallbackRosterIndex;
        fallbackRosterIndex++;
        if (u.hp <= 0 || u.garrisonedInBuildingId) continue;
        // Only military presence captures — workers cannot claim shrines alone
        if (u.unitDef.category === 'worker') continue;
        if (u.unitDef.isNaval) continue;
        // The indexed query already applies this exact circular range check.
        // Keep the distance guard only for matches without a spatial snapshot.
        if (!this.combatSpatialIndex && isBeyondRadius2D(u.x, u.z, point.x, point.z, point.radius)) continue;
        // Siege engines count double (securing a shrine with artillery feels decisive)
        const weight = u.unitDef.category === 'siege' ? 2 : 1;
        const team = u.team ?? this.getParticipant(u.faction)?.team ?? 1;
        let entry = presenceEntries[presenceEntryCount];
        if (!entry) {
          entry = { faction: u.faction, team, weight, order: rosterOrder };
          presenceEntries[presenceEntryCount] = entry;
        } else {
          entry.faction = u.faction;
          entry.team = team;
          entry.weight = weight;
          entry.order = rosterOrder;
        }
        presenceEntryCount++;
      }
      presenceEntries.length = presenceEntryCount;

      const presence = evaluateContestedPresence(
        presenceEntries,
        this.contestedPresenceScratch,
        point.contestingFactions ?? (point.contestingFactions = []),
      );
      const prevOwner = point.ownerFaction;
      const prevContested = !!point.isContested;
      point.isContested = presence.isContested;
      point.contestingFactions = presence.activeFactions;

      const leader = presence.leader;
      const contestedTie = presence.isTie;

      if (!leader || contestedTie) {
        if (!leader && !contestedTie) {
          if (point.ownerFaction === 'neutral') {
            point.captureProgress = Math.max(0, point.captureProgress - dt * 0.1);
            if (point.captureProgress <= 0.02) point.capturingFaction = undefined;
          } else {
            point.capturingFaction = point.ownerFaction;
            point.captureProgress = Math.min(1, point.captureProgress + dt * 0.08);
            // Unattended owned points slowly decay holdTime (blessing charge can drop)
            point.holdTime = Math.max(0, point.holdTime - dt * 0.35);
          }
        }
      } else {
        const weight = presence.leaderWeight || 1;
        const rate = 0.24 + Math.min(0.32, (weight - 1) * 0.04);
        if (point.ownerFaction === leader) {
          point.captureProgress = 1;
          point.capturingFaction = leader;
          point.holdTime += dt;
        } else if (point.ownerFaction === 'neutral') {
          if (point.capturingFaction === leader || !point.capturingFaction) {
            point.capturingFaction = leader;
            point.captureProgress = Math.min(1, point.captureProgress + rate * dt);
          } else {
            point.captureProgress = Math.max(0, point.captureProgress - rate * 1.25 * dt);
            if (point.captureProgress <= 0.05) {
              point.capturingFaction = leader;
              point.captureProgress = 0;
            }
          }
        } else {
          // Enemy draining an owned shrine down to neutral before claiming it
          point.captureProgress = Math.max(0, point.captureProgress - rate * 1.25 * dt);
          if (point.captureProgress <= 0.05) {
            point.ownerFaction = 'neutral';
            point.capturingFaction = leader;
            point.captureProgress = 0;
            point.holdTime = 0;
            point.siegeSupplyActive = false;
            this.addFloatingText(point.x, 2.5, point.z, '據點已中立化', '#f87171');
          }
        }

        if (point.captureProgress >= 1 && point.ownerFaction !== leader) {
          const prev = point.ownerFaction;
          point.ownerFaction = leader;
          point.captureProgress = 1;
          point.holdTime = 0;
          point.siegeSupplyActive = false;
          this.addFloatingText(point.x, 3.2, point.z, `佔領 ${point.label}`, '#fbbf24');
          this.spawnShockwaveRing(point.x, point.z, 0xfbbf24, point.radius * 0.9);
          this.lastMinimapPing = {
            x: point.x,
            z: point.z,
            type: 'attack',
            time: performance.now(),
          };
          this.contestedIncomeAcc.set(point.id, 0);

          // First capture of this shrine this match: one-time supply cache (tempo spike)
          if (!this.contestedFirstLootClaimed.has(point.id)) {
            this.contestedFirstLootClaimed.add(point.id);
            const bag = this.resourcesByFaction[leader];
            if (bag) {
              const loot =
                point.shrineType === 'harvest'
                  ? { food: 60, wood: 35, gold: 0, stone: 0 }
                  : point.shrineType === 'forge'
                  ? { food: 0, wood: 0, gold: 35, stone: 30 }
                  : { food: 0, wood: 25, gold: 60, stone: 0 };
              bag.food += loot.food;
              bag.wood += loot.wood;
              bag.gold += loot.gold;
              bag.stone += loot.stone;
              if (leader === this.humanPlayerId) this.onResourcesChange?.(bag);
              const lootText = [
                loot.food ? `+${loot.food}糧` : '',
                loot.wood ? `+${loot.wood}木` : '',
                loot.gold ? `+${loot.gold}金` : '',
                loot.stone ? `+${loot.stone}石` : '',
              ].filter(Boolean).join(' ');
              this.addFloatingText(point.x, 2.7, point.z, lootText, '#e2e8f0');
            }
          }

          if (prev !== 'neutral' && prev !== leader) {
            this.addFloatingText(point.x, 2.5, point.z, '敵方失去據點', '#f87171');
          }
        }
      }

      // Long hold → Siege Supply (oil, ladders, mantlets): +18% non-siege building damage
      if (point.ownerFaction !== 'neutral' && point.ownerFaction === leader) {
        if (!point.siegeSupplyActive && point.holdTime >= getShrineBlessingHoldTime(point.shrineType)) {
          point.siegeSupplyActive = true;
          const blessingName = point.shrineType === 'war' ? '戰意祝福' : point.shrineType === 'harvest' ? '豐饒祝福' : '鍛造祝福';
          this.addFloatingText(point.x, 3.4, point.z, `${point.label} · ${blessingName}`, '#fdba74');
          this.spawnShockwaveRing(point.x, point.z, 0xfb923c, point.radius * 1.05);
        }
      } else if (point.holdTime < 12) {
        point.siegeSupplyActive = false;
      }

      // Sync persistent 3D shrine visuals (owner color + contested pulse + overhead badge)
      const summary = getContestedShrineSummary(point, this.participants);
      const mesh = this.contestedMeshes.get(point.id);
      if (mesh) {
        const visualParts = mesh.userData.contestedVisualParts as {
          banner?: THREE.Mesh;
          crystal?: THREE.Mesh;
          ownerRing?: THREE.Mesh;
          captureRing?: THREE.Mesh;
          contestedRing?: THREE.Mesh;
          badge?: THREE.Sprite;
        } | undefined;
        const banner = visualParts?.banner;
        if (banner?.material && (banner.material as THREE.MeshStandardMaterial).color) {
          (banner.material as THREE.MeshStandardMaterial).color.setHex(summary.ownerColorHex);
          banner.rotation.y = -0.35 + Math.sin(this.simTime * 4.2) * 0.16;
        }

        const crystal = visualParts?.crystal;
        if (crystal) {
          crystal.rotation.y = this.simTime * (point.isContested ? 2.8 : 1.1);
          crystal.position.y = 2.82 + Math.sin(this.simTime * 2.4) * 0.08;
          const cMat = crystal.material as THREE.MeshStandardMaterial | undefined;
          if (cMat) {
            cMat.color.setHex(summary.isNeutral ? 0xfbbf24 : summary.ownerColorHex);
            cMat.emissive.setHex(
              point.isContested ? 0xdc2626 : summary.isNeutral ? 0xb45309 : summary.ownerColorHex
            );
            cMat.emissiveIntensity = point.isContested
              ? 0.55 + Math.sin(this.simTime * 8) * 0.25
              : point.siegeSupplyActive
              ? 0.72
              : 0.38;
          }
        }

        const ownerRing = visualParts?.ownerRing;
        const ownerRingMat = ownerRing?.material as THREE.MeshBasicMaterial | undefined;
        if (ownerRingMat) {
          ownerRingMat.color.setHex(summary.ownerColorHex);
          ownerRingMat.opacity = summary.isNeutral ? 0.34 : point.siegeSupplyActive ? 0.85 : 0.68;
        }

        const ring = visualParts?.captureRing;
        const ringMat = ring?.material as THREE.MeshBasicMaterial | undefined;
        if (ringMat) {
          if (point.isContested) {
            const flash = 0.5 + 0.5 * Math.sin(this.simTime * 7.5);
            ringMat.color.setHex(flash > 0.5 ? 0xf59e0b : 0xef4444);
            ringMat.opacity = 0.5 + flash * 0.28;
          } else if (summary.statusKind === 'capturing' && summary.capturingColorHex !== null) {
            ringMat.color.setHex(summary.capturingColorHex);
            ringMat.opacity = 0.38 + point.captureProgress * 0.42;
          } else if (!summary.isNeutral) {
            // Persistent faction color stays visible even when 0 units are standing inside!
            ringMat.color.setHex(summary.ownerColorHex);
            ringMat.opacity = point.siegeSupplyActive ? 0.62 : 0.46;
          } else {
            ringMat.color.setHex(0xe2e8f0);
            ringMat.opacity = 0.28;
          }
        }

        const contestedRing = visualParts?.contestedRing;
        const contestedMat = contestedRing?.material as THREE.MeshBasicMaterial | undefined;
        if (contestedRing && contestedMat) {
          if (point.isContested || summary.statusKind === 'capturing') {
            contestedRing.visible = true;
            const pulse = 0.5 + 0.5 * Math.sin(this.simTime * (point.isContested ? 8.5 : 4.0));
            const s = point.isContested ? 0.98 + pulse * 0.05 : 0.88 + point.captureProgress * 0.14;
            contestedRing.scale.set(s, 1, s);
            contestedMat.color.setHex(
              point.isContested ? 0xfbbf24 : (summary.capturingColorHex ?? 0x38bdf8)
            );
            contestedMat.opacity = point.isContested ? 0.35 + pulse * 0.42 : 0.28 + point.captureProgress * 0.35;
          } else {
            contestedRing.visible = false;
          }
        }

        const badge = visualParts?.badge;
        if (badge) {
          badge.visible = this.showOverheadBadges;
          const badgeSig = `${summary.ownerName}|${summary.statusKind}|${summary.progressPct}|${summary.blessingPct}|${point.isContested ? 1 : 0}`;
          if (mesh.userData._lastBadgeSig !== badgeSig) {
            mesh.userData._lastBadgeSig = badgeSig;
            const isHostileOwner =
              point.ownerFaction !== 'neutral' &&
              this.isHostileToPlayer({ faction: point.ownerFaction });
            updateBadgeSprite(
              badge,
              point.label,
              summary.shrineIcon,
              summary.badgeValueText,
              summary.badgeRatio,
              isHostileOwner,
              summary.isNeutral && !point.isContested,
              summary.badgeActionText,
              !!point.isContested
            );
          }
        }
      }

      if (
        prevOwner !== point.ownerFaction ||
        prevContested !== !!point.isContested ||
        (point.id === this.selectedContestedPointId && this.contestedUiRefreshAcc >= 0.25)
      ) {
        shouldNotifySelection = true;
      }

      // Income + local aura
      if (point.ownerFaction !== 'neutral') {
        const acc = (this.contestedIncomeAcc.get(point.id) || 0) + dt;
        if (acc >= 1) {
          const ticks = Math.floor(acc);
          this.contestedIncomeAcc.set(point.id, acc - ticks);
          const bag = this.resourcesByFaction[point.ownerFaction];
          if (bag) {
            // Each shrine has a distinct economy role; holding it unlocks a stronger blessing.
            const income = getShrineIncome(point.shrineType, point.siegeSupplyActive);
            bag.food += income.food * ticks;
            bag.wood += income.wood * ticks;
            bag.gold += income.gold * ticks;
            bag.stone += income.stone * ticks;
            if (point.ownerFaction === this.humanPlayerId) this.onResourcesChange?.(bag);
          }
        }
        const auraUnits = this.combatSpatialIndex
          ? queryCombatAuraUnits(
              this.combatSpatialIndex,
              this.combatUnitLookupById,
              point.x,
              point.z,
              point.radius + 5,
              this.contestedAuraUnitsScratch,
              this.contestedAuraUnitCandidatesScratch,
              this.contestedAuraBuildingCandidatesScratch,
              this.contestedAuraIncludedIdsScratch,
            )
          : this.units;
        for (const u of auraUnits) {
          if (u.faction !== point.ownerFaction || u.hp <= 0) continue;
          // queryCombatAuraUnits already filters indexed results to this exact radius.
          if (!this.combatSpatialIndex && isBeyondRadius2D(u.x, u.z, point.x, point.z, point.radius + 5)) continue;
          if (point.shrineType === 'harvest') {
            // Harvest shrines accelerate nearby logistics crews as well as protecting the area.
            if (u.unitDef.category === 'worker') {
              u.buffSpeedUntil = Math.max(u.buffSpeedUntil || 0, this.simTime + 0.45);
              continue;
            }
          } else if (u.unitDef.category === 'worker') {
            continue;
          }
          u.buffSpeedUntil = Math.max(u.buffSpeedUntil || 0, this.simTime + 0.45);
          const defenseAura = point.shrineType === 'forge' ? 2 : point.siegeSupplyActive ? 2 : 1;
          u.buffDefenseBonus = Math.max(u.buffDefenseBonus || 0, defenseAura);
        }
      }
    }

    if (shouldNotifySelection) {
      this.contestedUiRefreshAcc = 0;
      this.onSelectionChange?.();
    } else if (this.contestedUiRefreshAcc >= 0.25) {
      this.contestedUiRefreshAcc = 0;
    }
  }

  private updateBuildings(dt: number) {
    // Garrison profiles use the roster ID map below; rebuild only if entities
    // were added/removed since the previous pass, not once per building.
    this.rebuildCombatEntityLookups();
    if (!this.combatSpatialIndex) this.rebuildCombatSpatialIndex();
    const currentBuildings = this.buildings;
    let remainingBuildings: BuildingEntity[] | null = null;
    let selectedDestroyed = false;
    let settlementEnvironmentDirty = false;

    for (let buildingIndex = 0; buildingIndex < currentBuildings.length; buildingIndex++) {
      const bldg = currentBuildings[buildingIndex];
      if (bldg.hp <= 0) {
        if (!remainingBuildings) remainingBuildings = currentBuildings.slice(0, buildingIndex);
        settlementEnvironmentDirty = true;
        this.navGridDirty = true;
        this.waterNavGridDirty = true;
        // Eject any surviving garrisoned units before removing collapsed structure
        if (bldg.garrisonedUnitIds && bldg.garrisonedUnitIds.length > 0) {
          bldg.garrisonedUnitIds.forEach((uid, idx) => {
            const gu = this.getUnitById(uid);
            if (!gu || gu.hp <= 0) return;
            gu.garrisonedInBuildingId = undefined;
            gu.targetGarrisonBuildingId = undefined;
            gu.hp = Math.max(1, Math.round(gu.hp * 0.6));
            const uRadius = getUnitColliderRadius(gu.unitDef.category, gu.unitDef.visual.scale);
            const spot = this.findSafeExteriorSpot(bldg.x, bldg.z, getBuildingCollisionRadius(bldg), uRadius, idx, bldg.id);
            gu.x = spot.x;
            gu.z = spot.z;
            gu.state = 'idle';
            gu.currentActionText = '💥 建築倒塌緊急脫出';
            const uMesh = this.unitMeshes.get(gu.id);
            if (uMesh) {
              uMesh.position.set(gu.x, 0, gu.z);
              uMesh.visible = true;
            }
          });
          bldg.garrisonedUnitIds = [];
        }

        if (this.selectedBuildingId === bldg.id) {
          this.selectedBuildingId = null;
          selectedDestroyed = true;
        }
        const mesh = this.buildingMeshes.get(bldg.id);
        if (mesh) {
          this.buildingMeshes.delete(bldg.id);
          this.buildingVisualLodQueue.remove(bldg.id);
          this.markBuildingVisualLodsDirty();
          this.animatedBuildingMeshes.delete(mesh);
          this.ageEvolutionTransitionMeshes.delete(mesh);
          const badge = mesh.userData.bldgBadge as THREE.Object3D | undefined;
          if (badge) badge.visible = false;
          const scaf = mesh.getObjectByName('scaffoldGroup');
          if (scaf) scaf.visible = false;

          this.collapsingBuildings.push({
            mesh,
            age: 0,
            duration: 1.15,
            footprint: bldg.buildingDef.size,
            startX: bldg.x,
            startZ: bldg.z,
            dustTimer: 0,
          });
          if (this.rubbleDecalBatch) {
            const slot = addBuildingRubbleDecal(
              this.rubbleDecalBatch,
              bldg.x,
              bldg.z,
              bldg.buildingDef.size
            );
            const recycled = this.rubbleDecals.findIndex((entry) => entry.slot === slot);
            if (recycled >= 0) this.rubbleDecals.splice(recycled, 1);
            this.rubbleDecals.push({ slot, age: 0, maxAge: 9.0 });
          }

          this.spawnShockwaveRing(bldg.x, bldg.z, 0xf97316, bldg.buildingDef.size + 2.2);
          this.spawnParticleBurst(bldg.x, 1.4, bldg.z, 'smoke', 9);
          this.spawnParticleBurst(bldg.x, 1.2, bldg.z, 'ember', 8);
          this.spawnParticleBurst(bldg.x, 0.9, bldg.z, 'stone', 7);
          sound.playBuildingCollapse(this.getSpatialAudioScale(bldg.x, bldg.z));
        }
        continue;
      }

      remainingBuildings?.push(bldg);


      if ((bldg as any).hitFlashTimer && (bldg as any).hitFlashTimer > 0) {
        (bldg as any).hitFlashTimer = Math.max(0, (bldg as any).hitFlashTimer - dt);
      }
      if ((bldg as any)._constructImpulse && (bldg as any)._constructImpulse > 0) {
        (bldg as any)._constructImpulse = Math.max(0, (bldg as any)._constructImpulse - dt * 4.5);
      }

      const bMesh = this.buildingMeshes.get(bldg.id);
      if (bMesh && bldg.isConstructed) removeBuildingScaffoldFromRoot(bMesh);
      if (bMesh) {
        let visualInputSnapshot = bMesh.userData.buildingVisualInputSnapshot as
          | ReturnType<typeof createBuildingVisualInputSnapshot>
          | undefined;
        if (!visualInputSnapshot) {
          visualInputSnapshot = createBuildingVisualInputSnapshot();
          bMesh.userData.buildingVisualInputSnapshot = visualInputSnapshot;
        }
        const visualStateDirty = updateBuildingVisualInputSnapshot(
          visualInputSnapshot,
          bldg.isConstructed,
          bldg.buildProgress,
          bldg.hp,
          bldg.maxHp,
        );
        let visState = bMesh.userData.buildingVisualState as
          | ReturnType<typeof computeBuildingVisualState>
          | undefined;
        if (!visState || visualStateDirty) {
          visState = computeBuildingVisualState(
            bldg.isConstructed,
            bldg.buildProgress,
            bldg.hp,
            bldg.maxHp,
          );
          bMesh.userData.buildingVisualState = visState;
        }
        if (bldg.buildingType === 'gate') updateGateDoorAnimation(bMesh, !!bldg.gateOpen || !!bldg.wallBreached, dt);
        const constructionImpulse = (bldg as any)._constructImpulse || 0;
        const constructionVisualStable = bMesh.userData.completedConstructionVisualStable === true;
        if (shouldUpdateCompletedBuildingConstructionVisual(
          bldg.isConstructed,
          constructionVisualStable,
          constructionImpulse,
        )) {
          applyBuildingConstructionVisuals(
            bMesh,
            visState,
            this.simTime,
            constructionImpulse,
          );
          bMesh.userData.completedConstructionVisualStable =
            isCompletedBuildingConstructionVisualStable(bldg.isConstructed, constructionImpulse);
        }
        const hitFlashActive = !!((bldg as any).hitFlashTimer && (bldg as any).hitFlashTimer > 0);
        let damageVisualSnapshot = bMesh.userData.buildingDamageVisualSnapshot as
          | ReturnType<typeof createBuildingDamageVisualSnapshot>
          | undefined;
        if (!damageVisualSnapshot) {
          damageVisualSnapshot = createBuildingDamageVisualSnapshot();
          bMesh.userData.buildingDamageVisualSnapshot = damageVisualSnapshot;
        }
        if (shouldUpdateBuildingDamageVisual(
          damageVisualSnapshot,
          visState.damageSeverity,
          hitFlashActive,
          visState.sagTiltRad,
          this.simTime,
        )) {
          applyBuildingDamageVisuals(
            bMesh,
            visState.damageSeverity,
            hitFlashActive,
            visState.sagTiltRad,
            this.simTime,
          );
        }

        // Emit periodic rising smoke & glowing embers from damaged buildings
        if (visState.isSmoking || visState.isBurning) {
          const sTimer = ((bldg as any)._smokeTimer || 0) + dt;
          const interval = visState.isBurning ? 0.36 : 0.82;
          if (sTimer >= interval) {
            (bldg as any)._smokeTimer = 0;
            this.spawnParticleBurst(bldg.x, 1.75, bldg.z, 'smoke', visState.isBurning ? 3 : 2);
            if (visState.isBurning) {
              this.spawnParticleBurst(bldg.x, 1.45, bldg.z, 'ember', 2);
            }
          } else {
            (bldg as any)._smokeTimer = sTimer;
          }
        }

        // Keep building overhead badge synced with HP%, garrison count, build progress%, and under-attack alert
        const badge = bMesh.userData.bldgBadge as THREE.Sprite | undefined;
        if (badge) {
          if ((bldg as any).underAttackTimer && (bldg as any).underAttackTimer > 0) {
            (bldg as any).underAttackTimer = Math.max(0, (bldg as any).underAttackTimer - dt);
          }
          const badgesEnabled = this.showOverheadBadges;
          if (badge.visible !== badgesEnabled) badge.visible = badgesEnabled;
          if (badgesEnabled) {
  
            const isUnderAttack =
              !!((bldg as any).underAttackTimer && (bldg as any).underAttackTimer > 0) ||
              !!((bldg as any).lastDamagedTime && performance.now() - (bldg as any).lastDamagedTime < 2600);
            const progPct = bldg.isConstructed ? 100 : Math.floor((bldg.buildProgress * 100) / 5) * 5;
            const hpBucket = Math.ceil((Math.max(0, bldg.hp) / Math.max(1, bldg.maxHp)) * 25);
            const gCount = bldg.garrisonedUnitIds?.length || 0;
            const gMax = getBuildingMaxGarrison(bldg);
            const queueTag = bldg.activeTechId
              ? `tech:${Math.floor((bldg.researchProgress || 0) * 10)}`
              : bldg.queue.length > 0
              ? `q:${bldg.queue.length}:${Math.floor(bldg.queueProgress * 10)}`
              : gCount > 0
              ? `g:${gCount}`
              : 'idle';
            const badgeSig = `${hpBucket}_${progPct}_${isUnderAttack ? 1 : 0}_${queueTag}`;
            if ((bldg as any)._badgeSig !== badgeSig) {
              (bldg as any)._badgeSig = badgeSig;
              const hostile = this.isHostileToPlayer(bldg);
              const pName = this.getParticipant(bldg.faction)?.name || '';
              const prefix = this.isHumanControlled(bldg.faction)
                ? ''
                : this.isSpectatorMode || hostile
                ? `${pName}·`
                : '友軍·';
              const shortName = `${prefix}${bldg.buildingDef.name.split(' ')[0]}`;
              const bIcons: Record<string, string> = {
                town_center: '🏛️',
                house: '🏠',
                barracks: '⚔️',
                archery_range: '🏹',
                farm: '🌾',
                granary: '🌾',
                lumber_camp: '🪵',
                mining_camp: '⛏️',
                dock: '⚓',
                tower: '🗼',
                castle: '🏰',
                armory_forge: '⚒️',
                spirit_shrine: '⛩️',
                mana_well: '🔮',
                ovoo_relay: '🗿',
              };
              const icon = bIcons[bldg.buildingType] || '🏛️';
              const statusText = isUnderAttack
                ? gCount > 0
                  ? `⚠️ 交戰反擊 (駐防 ${gCount}/${gMax})`
                  : '⚠️ 遭受攻擊!'
                : !bldg.isConstructed
                ? `🔨 建造中 (${Math.round(bldg.buildProgress * 100)}%)`
                : bldg.activeTechId
                ? '🔬 研發科技中'
                : bldg.queue.length > 0
                ? `🛡️ 訓練佇列 (${bldg.queue.length})`
                : gCount > 0
                ? `🛡️ 駐防庇護 (${gCount}/${gMax})`
                : undefined;
              updateBadgeSprite(
                badge,
                shortName,
                icon,
                `${Math.max(0, Math.round(bldg.hp))}/${bldg.maxHp}`,
                Math.max(0, bldg.hp / Math.max(1, bldg.maxHp)),
                hostile,
                false,
                statusText,
                isUnderAttack
              );
            }
          }
        }
      }

      if (!bldg.isConstructed) continue;

      // Unarmed structures skip tech lookup and garrison-profile work entirely.
      if (hasBuildingDefenseCapability(bldg.buildingDef)) {
        // Garrisoned Building & Fortification Defensive Volleys (Towers, Castles, manned TCs & Special Buildings)
        const defenderTechs = this.getResearchedTechs(bldg.faction);
        const defProfile = computeGarrisonDefenseProfile(
          bldg,
          this.units,
          defenderTechs,
          this.combatUnitLookupById,
        );
        if (defProfile.volleyCount > 0 && defProfile.range > 0) {
        if (bldg.attackCooldown > 0) bldg.attackCooldown -= dt;
        if (bldg.attackCooldown <= 0) {
          const spatialIndex = this.combatSpatialIndex;
          const enemiesInRange = this.buildingDefenseTargetsScratch;
          if (spatialIndex) {
            // The index is the previous post-collision snapshot. Expanding by one
            // cell covers a unit crossing a bucket edge since then; exact live
            // distance and hostility checks below preserve the old firing radius.
            queryCombatSpatialUnits(
              spatialIndex,
              bldg.x,
              bldg.z,
              defProfile.range + spatialIndex.cellSize,
              enemiesInRange,
            );
            let writeIndex = 0;
            for (const candidate of enemiesInRange) {
              if (
                candidate.hp <= 0 ||
                candidate.garrisonedInBuildingId ||
                !this.isHostile(bldg, candidate) ||
                isBeyondRadius2D(bldg.x, bldg.z, candidate.x, candidate.z, defProfile.range)
              ) continue;
              enemiesInRange[writeIndex++] = candidate;
            }
            enemiesInRange.length = writeIndex;
          } else {
            enemiesInRange.length = 0;
            for (const candidate of this.units) {
              if (
                candidate.hp > 0 &&
                !candidate.garrisonedInBuildingId &&
                this.isHostile(bldg, candidate) &&
                isWithinRadius2D(bldg.x, bldg.z, candidate.x, candidate.z, defProfile.range)
              ) {
                enemiesInRange.push(candidate);
              }
            }
          }

          // Only the farthest volleyCount targets can be fired on this tick.
          // Preserve original roster order for exact-distance ties without
          // sorting every enemy in the building's full attack radius.
          const volleyTargets = selectFarthestCombatVolleyTargets(
            enemiesInRange,
            bldg.x,
            bldg.z,
            defProfile.volleyCount,
            this.combatUnitOrderById,
            this.buildingDefenseVolleyTargetsScratch,
            this.buildingDefenseVolleyDistancesScratch,
          );

          if (volleyTargets.length > 0) {
            bldg.attackCooldown = defProfile.cooldown;
            const startY =
              bldg.buildingType === 'castle' || bldg.buildingType === 'landmark_citadel'
                ? 7.8
                : bldg.buildingType === 'tower'
                ? 5.2
                : 3.8;
            const pType: Projectile['type'] =
              bldg.buildingType === 'mana_well' || bldg.buildingType === 'spirit_shrine'
                ? 'fireball'
                : 'arrow';
            for (let i = 0; i < defProfile.volleyCount; i++) {
              const targetEnemy = volleyTargets[i % volleyTargets.length];
              const spread = (i - (defProfile.volleyCount - 1) / 2) * 0.55;
              this.spawnProjectile(
                bldg.x + spread,
                startY,
                bldg.z + (i % 2 === 0 ? 0.35 : -0.35),
                targetEnemy.id,
                pType,
                defProfile.damagePerBolt,
                pType === 'fireball' ? '#38bdf8' : '#e2e8f0'
              );
            }
          }
        }
      }
      }

      // Passive Resource Generation & Civ Unique Building Effects
      if (bldg.buildingDef.producesResource) {
        const prod = bldg.buildingDef.producesResource;
        const delta = prod.amountPerSec * dt;
        const resBag = this.getResourcesForFaction(bldg.faction);
        resBag[prod.type] += delta;
        if (bldg.buildingType === 'landmark_guildhall') {
          resBag.stone += delta;
        } else if (bldg.buildingType === 'spirit_shrine') {
          resBag.wood += delta * 0.9;
        } else if (bldg.buildingType === 'mana_well') {
          resBag.gold += delta * 0.7;
        }
        this.syncHumanResourcesAlias();
        if (this.isHumanControlled(bldg.faction)) {
          const now = performance.now();
          if (now - this.lastHudResSyncTime >= 250) {
            this.lastHudResSyncTime = now;
            this.onResourcesChange?.(this.playerResources);
          }
        }
      }

      // Unique Civ Building Auras (triggered cleanly)
      if (bldg.buildingType === 'mana_well') {
        const auraUnits = this.queryNearbyBuildingAuraUnits(bldg.x, bldg.z, 9.0);
        for (const ally of auraUnits) {
          if (ally.hp < ally.maxHp && !this.isHostile(bldg, ally)) {
            ally.hp = Math.min(ally.maxHp, ally.hp + 3.5 * dt);
          }
        }
      } else if (bldg.buildingType === 'spirit_shrine') {
        const auraUnits = this.queryNearbyBuildingAuraUnits(bldg.x, bldg.z, 9.0);
        for (const ally of auraUnits) {
          if (!this.isHostile(bldg, ally)) {
            ally.buffSpeedUntil = Math.max(ally.buffSpeedUntil || 0, this.simTime + 0.8);
          }
        }
      } else if (bldg.buildingType === 'armory_forge') {
        const auraUnits = this.queryNearbyBuildingAuraUnits(bldg.x, bldg.z, 9.5);
        for (const ally of auraUnits) {
          if (!this.isHostile(bldg, ally)) {
            ally.buffDefenseBonus = Math.max(ally.buffDefenseBonus || 0, 2);
            ally.buffSpeedUntil = Math.max(ally.buffSpeedUntil || 0, this.simTime + 0.8);
          }
        }
      } else if (bldg.buildingType === 'ovoo_relay') {
        bldg.ovooHornCooldown = Math.max(0, (bldg.ovooHornCooldown || 0) - dt);
        const resources = this.getResourcesForFaction(bldg.faction);
        const nearbyMine = findNearbyMongolMine(this.resourceNodes, bldg, 14);
        if (bldg.ovooMode === 'sacred_extraction') {
          if (nearbyMine) {
            resources[nearbyMine.resourceType] += 0.75 * dt;
            resources.stone += 0.2 * dt;
          } else {
            resources.gold += 0.35 * dt;
            resources.stone += 0.25 * dt;
          }
          if (Math.floor(this.simTime * 2) !== Math.floor((this.simTime - dt) * 2)) {
            this.spawnParticleBurst(bldg.x, 3.4, bldg.z, nearbyMine ? 'gold' : 'spark', 2);
          }
          this.syncHumanResourcesAlias();
          if (this.isHumanControlled(bldg.faction)) {
            const now = performance.now();
            if (now - this.lastHudResSyncTime >= 250) {
              this.lastHudResSyncTime = now;
              this.onResourcesChange?.(this.playerResources);
            }
          }
        } else {
          if (nearbyMine) resources[nearbyMine.resourceType] += 0.25 * dt;
          const index = this.combatSpatialIndex!;
          const auraCandidates = queryCombatSpatialUnits(
            index,
            bldg.x,
            bldg.z,
            13.5 + index.cellSize,
            this.buildingAuraUnitCandidatesScratch,
          );
          for (const ally of auraCandidates) {
            if (
              ally.hp <= 0 ||
              ally.garrisonedInBuildingId ||
              this.isHostile(bldg, ally) ||
              isBeyondRadius2D(bldg.x, bldg.z, ally.x, ally.z, 13.5)
            ) continue;
            ally.buffSpeedUntil = Math.max(ally.buffSpeedUntil || 0, this.simTime + 0.8);
            if (ally.unitDef.category === 'cavalry' || this.getCivilizationForFaction(ally.faction) === 'mongol') {
              ally.hp = Math.min(ally.maxHp, ally.hp + 1.8 * dt);
            }
          }
          if (nearbyMine && dt > 0) {
            this.syncHumanResourcesAlias();
            if (this.isHumanControlled(bldg.faction)) {
              const now = performance.now();
              if (now - this.lastHudResSyncTime >= 250) {
                this.lastHudResSyncTime = now;
                this.onResourcesChange?.(this.playerResources);
              }
            }
          }
        }
      }

      let hasNearbyForge = false;
      let hasNearbyYamOvoo = false;
      const spatialBuildingIndex = this.combatSpatialIndex;
      if (spatialBuildingIndex) {
        // Production bonuses are local. Query nearby building cells once instead
        // of running two full building-roster .some() scans for every structure.
        const nearbyBuildings = queryCombatSpatialBuildings(
          spatialBuildingIndex,
          bldg.x,
          bldg.z,
          16 + spatialBuildingIndex.cellSize,
          this.buildingProximityCandidatesScratch,
        );
        for (const nearby of nearbyBuildings) {
          if (nearby.faction !== bldg.faction || !nearby.isConstructed) continue;
          if (isBeyondRadius2D(bldg.x, bldg.z, nearby.x, nearby.z, 16)) continue;
          if (bldg.buildingType !== 'armory_forge' && nearby.buildingType === 'armory_forge') {
            hasNearbyForge = true;
          }
          if (
            bldg.buildingType !== 'ovoo_relay' &&
            nearby.buildingType === 'ovoo_relay' &&
            nearby.ovooMode !== 'sacred_extraction'
          ) {
            hasNearbyYamOvoo = true;
          }
          if (hasNearbyForge && hasNearbyYamOvoo) break;
        }
      }
      const speedBonusMult = getCappedProductionSpeedMultiplier(hasNearbyForge || hasNearbyYamOvoo ? 1.25 : 1.0);

      // Active Civilization Tech Research Progress
      if (bldg.activeTechId) {
        const tech = findTechDef(bldg.activeTechId);
        if (tech) {
          bldg.researchProgress = (bldg.researchProgress || 0) + (speedBonusMult / tech.researchTime) * dt;
          if (bldg.researchProgress >= 1) {
            bldg.activeTechId = null;
            bldg.researchProgress = 0;
            this.applyCompletedTech(bldg.faction, tech);
            if (this.isHumanControlled(bldg.faction)) {
              this.onSelectionChange?.();
            }
          }
        } else {
          bldg.activeTechId = null;
          bldg.researchProgress = 0;
        }
      }

      // Unit Training Queue
      if (bldg.queue.length > 0) {
        const currentUnitId = bldg.queue[0];
        const uDef = this.findUnitDef(currentUnitId, bldg.faction);
        if (uDef) {
          const trainTimeMult = getTrainingTimeMultiplier(
            this.getResearchedTechs(bldg.faction),
            uDef.category
          );
          const landmarkTrainingSpeed = getLandmarkTrainingSpeedMultiplier(
            this.landmarksByFaction[bldg.faction] || [],
            uDef.category
          );
          const trainingDuration = getEffectiveUnitTrainingDuration(
            uDef.stats.trainTime,
            trainTimeMult,
            speedBonusMult,
            landmarkTrainingSpeed
          );
          bldg.queueProgress += dt / trainingDuration;

          const pop = this.getPopulationStats(bldg.faction);
          if (bldg.queueProgress >= 1 && pop.used < pop.max) {
            bldg.queue.shift();
            bldg.queueProgress = 0;
            // Spawn trained unit cleanly outside building collision perimeter (favoring rally point direction)
            const uRadius = getUnitColliderRadius(uDef.category, uDef.visual.scale);
            const isNaval = !!uDef.isNaval || uDef.id === 'fishing_boat';
            const rallyAngle = bldg.rallyPoint
              ? Math.atan2(bldg.rallyPoint.z - bldg.z, bldg.rallyPoint.x - bldg.x)
              : undefined;
            const spot = this.findSafeExteriorSpot(
              bldg.x,
              bldg.z,
              getBuildingCollisionRadius(bldg),
              uRadius,
              0,
              bldg.id,
              rallyAngle,
              isNaval
            );
            const newUnit = this.addUnit(uDef, bldg.faction, spot.x, spot.z);
            this.spawnParticleBurst(spot.x, 0.35, spot.z, 'dust', 3);
            if (this.isHumanControlled(bldg.faction)) sound.playUnitTrained();
            if (isNaval) {
              const rp = bldg.rallyPoint;
              let assignedFish: ResourceNode | null = null;
              if (rp?.targetResourceNodeId) {
                const candidate = this.resourceNodes.find(
                  (n) => n.id === rp.targetResourceNodeId && n.amount > 0 && canUnitGatherNode(newUnit.unitDef, n)
                );
                if (candidate) assignedFish = candidate;
              }
              if (!assignedFish) {
                assignedFish = findBestFoodResourceNode(
                  rp?.x ?? bldg.x,
                  rp?.z ?? bldg.z,
                  this.resourceNodes,
                  110,
                  true,
                  true
                );
              }
              if (assignedFish) {
                const meta = this.getResourceDisplayMeta(assignedFish);
                newUnit.targetResourceNodeId = assignedFish.id;
                newUnit.state = 'gathering';
                newUnit.currentActionText = `${meta.icon} 前往${meta.action}`;
              } else if (rp) {
                const obs = this.getTerrainNavObstacles();
                const waterRects = (obs?.rects || []).filter((r) => r.kind === 'water');
                const waterDiscs = (obs?.discs || []).filter((d) => d.kind === 'water');
                if (isPointInTerrainObstacle(rp.x, rp.z, waterRects, waterDiscs, [])) {
                  newUnit.targetX = rp.x;
                  newUnit.targetZ = rp.z;
                  newUnit.state = 'moving';
                  newUnit.currentActionText = '⛵ 前往水域集結點';
                }
              }
            } else if (bldg.rallyPoint) {
              const rp = bldg.rallyPoint;
              if (newUnit.unitDef.category === 'worker' && rp.targetResourceNodeId) {
                const exactNode = this.resourceNodes.find(
                  (n) => n.id === rp.targetResourceNodeId && n.amount > 0 && canUnitGatherNode(newUnit.unitDef, n)
                );
                const validNodes = this.resourceNodes.filter((n) => canUnitGatherNode(newUnit.unitDef, n));
                const gatherNode =
                  exactNode ||
                  findClosestResourceNode(rp.x, rp.z, validNodes, rp.resourceType, 14);
                if (gatherNode) {
                  const meta = this.getResourceDisplayMeta(gatherNode);
                  newUnit.targetResourceNodeId = gatherNode.id;
                  newUnit.state = 'gathering';
                  newUnit.currentActionText = `${meta.icon} 前往${meta.action}`;
                } else {
                  newUnit.targetX = rp.x;
                  newUnit.targetZ = rp.z;
                  newUnit.state = 'moving';
                  newUnit.currentActionText = '👣 前往集結點';
                }
              } else if (newUnit.unitDef.category === 'worker' && rp.targetBuildingId) {
                const targetBuild = this.buildings.find(
                  (b) => b.id === rp.targetBuildingId && !b.isConstructed && b.hp > 0
                );
                if (targetBuild) {
                  newUnit.targetBuildingId = targetBuild.id;
                  newUnit.state = 'building';
                  newUnit.currentActionText = `🔨 前往建造${targetBuild.buildingDef.name.split(' ')[0]}`;
                } else {
                  newUnit.targetX = rp.x;
                  newUnit.targetZ = rp.z;
                  newUnit.state = 'moving';
                  newUnit.currentActionText = '👣 前往集結點';
                }
              } else {
                newUnit.targetX = rp.x;
                newUnit.targetZ = rp.z;
                newUnit.state = 'moving';
                newUnit.currentActionText = '👣 前往集結點';
              }
            }
          }
        } else {
          // A removed/disabled mod can leave an orphaned unit ID at the queue head.
          // Drop it instead of letting this building remain permanently blocked.
          bldg.queue.shift();
          bldg.queueProgress = 0;
          if (this.isHumanControlled(bldg.faction)) {
            this.addFloatingText(bldg.x, 2.4, bldg.z, '⚠️ 訓練佇列含無效單位，已自動清除', '#f59e0b');
            this.onSelectionChange?.();
          }
        }
      }
    }

    if (remainingBuildings) this.buildings = remainingBuildings;
    if (settlementEnvironmentDirty) {
      this.refreshSettlementEnvironment();
      this.refreshWallTowerConnections();
    }
    if (selectedDestroyed) {
      this.onSelectionChange?.();
    }
  }

  private spawnProjectile(
    startX: number,
    startY: number,
    startZ: number,
    targetId: string,
    type: Projectile['type'],
    damage: number,
    color: string,
    attackerId?: string,
    arcHeight?: number,
  ) {
    const id = `proj_${Date.now()}_${Math.random()}`;
    const proj: Projectile = {
      id,
      type,
      startX,
      startY,
      startZ,
      currentX: startX,
      currentY: startY,
      currentZ: startZ,
      targetEntityId: targetId,
      damage,
      speed: 18,
      progress: 0,
      color,
      arcHeight: arcHeight && arcHeight > 0 ? arcHeight : undefined,
    };
    if (attackerId) (proj as any).attackerId = attackerId;
    this.projectiles.push(proj);

    const mesh = this.acquireProjectileMesh(type);
    mesh.position.set(startX, startY, startZ);
    mesh.rotation.set(0, 0, 0);
    this.projectileMeshes.set(id, { mesh, type });
  }

  private applyBombardCannonSplash(
    attacker: UnitEntity,
    impactX: number,
    impactZ: number,
    directTargetId?: string,
  ): void {
    if (!this.combatSpatialIndex) this.rebuildCombatSpatialIndex();
    const index = this.combatSpatialIndex;
    const candidates = this.artillerySplashQueryScratch;

    if (index) {
      // Expand the broad phase by one index cell; the exact blast radius is
      // applied below using live positions, so snapshot drift cannot add hits.
      queryCombatSpatialUnits(
        index,
        impactX,
        impactZ,
        BOMBARD_CANNON_SPLASH_RADIUS + index.cellSize,
        candidates,
      );
    } else {
      candidates.length = 0;
      for (const unit of this.units) {
        const dx = unit.x - impactX;
        const dz = unit.z - impactZ;
        if (dx * dx + dz * dz <= BOMBARD_CANNON_SPLASH_RADIUS * BOMBARD_CANNON_SPLASH_RADIUS) {
          candidates.push(unit);
        }
      }
    }

    const radiusSquared = BOMBARD_CANNON_SPLASH_RADIUS * BOMBARD_CANNON_SPLASH_RADIUS;
    for (const victim of candidates) {
      if (
        victim.id === directTargetId ||
        victim.hp <= 0 ||
        victim.garrisonedInBuildingId ||
        !this.isHostile(attacker, victim)
      ) continue;

      const dx = victim.x - impactX;
      const dz = victim.z - impactZ;
      const distanceSquared = dx * dx + dz * dz;
      if (distanceSquared > radiusSquared) continue;

      const baseDamage = getBombardCannonSplashDamage(Math.sqrt(distanceSquared));
      if (baseDamage <= 0) continue;
      const damage = Math.max(
        1,
        Math.round(getUnitVsUnitDamage(
          baseDamage,
          victim,
          false,
          this.simTime,
          attacker.unitDef.stats.bonusVsCategory,
        )),
      );
      victim.hp -= damage;
      this.applyUnitMoraleImpact(victim, damage, attacker, null);
      this.applyUnitSuppression(victim, 'fireball', attacker);
      victim.hitFlashTimer = 0.12;
      victim.recoilTimer = 0.12;
      (victim as any).lastDamagedTime = performance.now();

      if (victim.hp <= 0) {
        attacker.kills++;
        this.awardUnitXp(attacker, 8);
      }
      if (this.isHumanControlled(victim.faction)) {
        this.triggerUnderAttackAlert(victim.x, victim.z);
      }
      this.addFloatingText(victim.x, 2.1, victim.z, `-${damage}`, '#fb923c');
    }
  }

  private updateProjectiles(dt: number) {
    if (this.projectiles.length === 0) return;

    // Refresh the persistent O(1) lookup tables after unit/building simulation,
    // because production and destruction may have changed the entity arrays this frame.
    // The helper preserves Array.find's first-match behavior for duplicate IDs.
    this.rebuildCombatEntityLookups();
    const unitsById = this.combatUnitLookupById;
    const buildingsById = this.combatBuildingLookupById;
    // Stable in-place compaction avoids allocating a new projectile array on
    // every frame while shells/arrows are in flight.
    const activeProjectiles = this.projectiles;
    let retainedProjectileCount = 0;

    for (let projectileIndex = 0; projectileIndex < activeProjectiles.length; projectileIndex++) {
      const proj = activeProjectiles[projectileIndex];
      const targetUnit = unitsById.get(proj.targetEntityId);
      // Unit targets dominate live volleys; avoid a second Map lookup unless
      // the unit roster does not contain this target ID.
      const target = targetUnit || buildingsById.get(proj.targetEntityId);

      if (!target || target.hp <= 0 || (target.type === 'unit' && (target as UnitEntity).garrisonedInBuildingId)) {
        this.releaseProjectileMesh(proj.id);
        continue;
      }

      const totalDist = getDistance(proj.startX, proj.startZ, target.x, target.z);
      const step = (proj.speed * dt) / Math.max(1, totalDist);
      proj.progress += step;

      if (proj.progress >= 1) {
        // Hit target!
        const attackerId = (proj as any).attackerId as string | undefined;
        const attacker = attackerId ? unitsById.get(attackerId) : undefined;
        let dmg: number;
        let directionalZone: 'flank' | 'rear' | null = null;
        if (target.type === 'building') {
          const targetBldg = target as BuildingEntity;
          if (attacker) {
            if (attacker.siegeTargetId === targetBldg.id) {
              attacker.siegeChannelTime = (attacker.siegeChannelTime || 0) + 0.8;
            } else {
              attacker.siegeTargetId = targetBldg.id;
              attacker.siegeChannelTime = 0;
            }
            dmg = calculateBuildingDamage(
              attacker,
              targetBldg,
              this.ageByFaction[targetBldg.faction] || 1,
              this.getResearchedTechs(targetBldg.faction),
              this.getResearchedTechs(attacker.faction),
              this.landmarksByFaction[attacker.faction] || [],
              this.factionHasSiegeSupply(attacker.faction)
            );
            const assault = getBuildingAssaultProfile(attacker);
            targetBldg.lastAttackerFaction = attacker.faction;
            if (assault.method === 'greek_fire') {
              dmg += this.applyGreekFireCone(attacker, targetBldg);
            }
          } else {
            const armor = getEffectiveBuildingArmor(targetBldg, this.ageByFaction[targetBldg.faction] || 1, this.getResearchedTechs(targetBldg.faction));
            dmg = Math.max(1, Math.round(proj.damage - armor * 0.65));
          }
          const isSiegeShot = attacker?.unitDef.category === 'siege' || proj.damage >= 20;
          this.spawnParticleBurst(target.x, 1.3, target.z, isSiegeShot ? 'smoke' : 'ember', isSiegeShot ? 7 : 4);
          if (isSiegeShot) {
            this.spawnParticleBurst(target.x, 1.1, target.z, 'stone', 5);
          }
        } else {
          dmg = getUnitVsUnitDamage(
            proj.damage,
            target as UnitEntity,
            proj.type === 'arrow' || proj.type === 'slash',
            this.simTime,
            attacker?.unitDef.stats.bonusVsCategory
          );
          if (attacker) {
            const directional = this.getUnitDirectionalAttack(
              attacker,
              target as UnitEntity,
              proj.startX,
              proj.startZ,
            );
            dmg = Math.max(1, Math.round(dmg * directional.multiplier));
            directionalZone = directional.zone === 'front' ? null : directional.zone;
          }
          this.spawnParticleBurst(
            target.x,
            1.1,
            target.z,
            proj.type === 'fireball' ? 'spark' : 'hit',
            6
          );
        }

        if (target.type === 'building') applyBuildingDamage(target as BuildingEntity, dmg);
        else target.hp -= dmg;
        if (attacker?.unitDefId === 'bombard_cannon') {
          this.applyBombardCannonSplash(
            attacker,
            target.x,
            target.z,
            target.type === 'unit' ? target.id : undefined,
          );
        }
        if (target.type === 'building' && target.hp <= 0 && (target as BuildingEntity).buildingDef.isWall) {
          this.wallEndpointIndexDirty = true;
        }
        if (target.type === 'unit') {
          this.applyUnitMoraleImpact(target as UnitEntity, dmg, attacker, directionalZone);
          this.applyUnitSuppression(target as UnitEntity, proj.type, attacker);
        }
        this.creditMongolRaidTribute(attacker, target.type === 'building' ? 'building' : 'unit', target.hp <= 0);
        if (target.type === 'building') this.applyWallBreachIfNeeded(target as BuildingEntity, attacker?.unitDef.category === 'siege' || proj.damage >= 20);
        (target as any).lastDamagedTime = performance.now();
        (target as any).hitFlashTimer = 0.08;
        if (target.type === 'unit') {
          (target as UnitEntity).recoilTimer = 0.12;
        }
        if (this.isHumanControlled(target.faction)) {
          this.triggerUnderAttackAlert(target.x, target.z);
        }
        const directionalLabel = directionalZone === 'rear' ? '背襲 ' : directionalZone === 'flank' ? '側襲 ' : '';
        const damageColor = directionalZone === 'rear'
          ? '#fbbf24'
          : directionalZone === 'flank'
            ? '#c084fc'
            : target.type === 'building' && attacker?.unitDef.category === 'siege'
              ? '#fb923c'
              : '#f97316';
        this.addFloatingText(
          target.x,
          2.0,
          target.z,
          `${directionalLabel}-${dmg}`,
          damageColor
        );

        if (attacker) {
          this.awardUnitXp(attacker, 8);
          if (target.hp <= 0) {
            attacker.kills++;
            this.awardUnitXp(attacker, 35);
          }
        }

        this.releaseProjectileMesh(proj.id);
      } else {
        // Interpolate along arc
        proj.currentX = proj.startX + (target.x - proj.startX) * proj.progress;
        proj.currentZ = proj.startZ + (target.z - proj.startZ) * proj.progress;
        // Parabolic arc for arrows and fireballs
        const defaultArcHeight = proj.type === 'arrow' ? 3.5 : proj.type === 'slash' ? 0.6 : 1.2;
        const arc = Math.sin(proj.progress * Math.PI) * (proj.arcHeight ?? defaultArcHeight);
        proj.currentY = proj.startY + (1 - proj.startY) * proj.progress + arc;

        const entry = this.projectileMeshes.get(proj.id);
        if (entry) {
          entry.mesh.position.set(proj.currentX, proj.currentY, proj.currentZ);
          if (proj.type === 'slash') {
            entry.mesh.rotation.y += dt * 22;
          } else {
            entry.mesh.lookAt(target.x, 1, target.z);
          }
        }
        activeProjectiles[retainedProjectileCount++] = proj;
      }
    }

    activeProjectiles.length = retainedProjectileCount;
  }

  private addFloatingText(x: number, y: number, z: number, text: string, color: string) {
    this.floatingTexts.push({
      id: `txt_${Math.random()}`,
      x,
      y,
      z,
      text,
      color,
      opacity: 1,
      lifespan: 1.0,
    });
  }

  private updateFloatingTexts(dt: number) {
    const activeTexts = this.floatingTexts;
    let retainedTextCount = 0;
    for (let readIndex = 0; readIndex < activeTexts.length; readIndex++) {
      const txt = activeTexts[readIndex];
      txt.lifespan -= dt;
      txt.y += dt * 1.5;
      txt.opacity = Math.max(0, txt.lifespan / 1.0);
      if (txt.lifespan <= 0) continue;
      activeTexts[retainedTextCount++] = txt;
    }
    activeTexts.length = retainedTextCount;
  }

  private updateSelectionVisuals() {
    // The cache may contain many historically selected objects; hide only the previous active set.
    hideActiveSelectionRings(this.activeSelectionRings);

    // Show for currently selected units (skip sheltered units hidden inside buildings)
    this.selectedUnitIds.forEach((uid) => {
      const unit = this.getUnitById(uid);
      if (!unit || unit.garrisonedInBuildingId) return;

      let ring = this.selectionRings.get(uid);
      if (!ring) {
        ring = createSelectionRing(0.9 * (unit.unitDef.visual.scale || 1));
        this.scene.add(ring);
        this.selectionRings.set(uid, ring);
      }
      ring.position.set(unit.x, 0.03, unit.z);
      showAndTrackSelectionRing(this.activeSelectionRings, ring);
    });

    // Show for currently selected resource node
    if (this.selectedNodeId) {
      const node = this.getResourceNodeById(this.selectedNodeId);
      if (node && node.amount > 0) {
        let nodeRing = this.selectionRings.get('node_' + node.id);
        if (!nodeRing) {
          nodeRing = createSelectionRing(node.resourceType === 'gold' ? 2.2 : node.resourceType === 'stone' ? 2.0 : 1.5);
          this.scene.add(nodeRing);
          this.selectionRings.set('node_' + node.id, nodeRing);
        }
        nodeRing.position.set(node.x, 0.03, node.z);
        showAndTrackSelectionRing(this.activeSelectionRings, nodeRing);
      }
    }

    // Show for currently selected contested shrine
    if (this.selectedContestedPointId) {
      const point = this.contestedPoints.find((p) => p.id === this.selectedContestedPointId);
      if (point) {
        let shrineRing = this.selectionRings.get('shrine_' + point.id);
        if (!shrineRing) {
          shrineRing = createSelectionRing(2.9);
          this.scene.add(shrineRing);
          this.selectionRings.set('shrine_' + point.id, shrineRing);
        }
        shrineRing.position.set(point.x, 0.05, point.z);
        showAndTrackSelectionRing(this.activeSelectionRings, shrineRing);
      }
    }

    // Update 3D Rally flag & dashed connection line
    this.updateRallyVisuals();
  }

  private animateUnitMesh(unit: UnitEntity, mesh: THREE.Group, dt: number) {
    const parts = mesh.userData.animParts as UnitAnimParts | undefined;
    if (!parts) return;

    const mType = unit.unitDef.visual.modelType;
    const isSiegeUnit = unit.unitDef.id === 'catapult' || mType === 'ram' || mType === 'cannon' || unit.unitDef.category === 'siege';
    const unitScale = unit.unitDef.visual.scale || 1;
    const baseBodyY =
      mType === 'knight'
        ? 0
        : mType === 'mage' || mType === 'oracle'
          ? 0.24
          : isSiegeUnit
            ? 0
            : 0.36;
    const hasVelocityIntent = unit.velocity.x !== 0 || unit.velocity.z !== 0;

    // Persistent smoothed joint & kinematic state per mesh -> zero foot-skating and fluid pose blending
    let anim = mesh.userData.animState as {
      yaw: number;
      prevYaw: number;
      prevX: number;
      prevZ: number;
      moveBlend: number;
      turnLean: number;
      gaitPhase: number;
      wheelRoll: number;
      lLegX: number;
      rLegX: number;
      lKneeX: number;
      rKneeX: number;
      rArmX: number;
      lArmX: number;
      bodyX: number;
      bodyY: number;
      bodyYaw: number;
      bodyZ: number;
      scaleY: number;
      horseHeadX: number;
    } | undefined;
    if (!anim) {
      anim = {
        yaw: mesh.rotation.y,
        prevYaw: mesh.rotation.y,
        prevX: unit.x,
        prevZ: unit.z,
        moveBlend: 0,
        turnLean: 0,
        gaitPhase: 0,
        wheelRoll: 0,
        lLegX: 0,
        rLegX: 0,
        lKneeX: 0,
        rKneeX: 0,
        rArmX: 0,
        lArmX: 0,
        bodyX: 0,
        bodyY: baseBodyY,
        bodyYaw: 0,
        bodyZ: 0,
        scaleY: 1,
        horseHeadX: 0,
      };
      mesh.userData.animState = anim;
    }

    let phaseOffsetSeconds = mesh.userData.unitIdlePhaseOffsetSeconds as number | undefined;
    if (!Number.isFinite(phaseOffsetSeconds)) {
      phaseOffsetSeconds = getUnitAnimationPhaseOffsetSeconds(unit.id);
      mesh.userData.unitIdlePhaseOffsetSeconds = phaseOffsetSeconds;
    }
    const t = this.simTime + phaseOffsetSeconds!;

    // 0. Smooth shortest-arc yaw turning + subtle banking lean on tight corners
    let desiredYaw = anim.yaw;
    if (hasVelocityIntent) {
      desiredYaw = Math.atan2(unit.velocity.x, unit.velocity.z);
    } else if ((unit as any)._desiredYaw !== undefined) {
      desiredYaw = (unit as any)._desiredYaw;
    }
    anim.prevYaw = anim.yaw;
    anim.yaw = dampAngle(anim.yaw, desiredYaw, 14, dt);
    mesh.rotation.y = anim.yaw;

    let yawDelta = anim.yaw - anim.prevYaw;
    while (yawDelta > Math.PI) yawDelta -= Math.PI * 2;
    while (yawDelta < -Math.PI) yawDelta += Math.PI * 2;
    const rawTurnRate = dt > 0.0001 ? yawDelta / dt : 0;
    anim.turnLean = dampScalar(anim.turnLean, Math.max(-0.2, Math.min(0.2, -rawTurnRate * 0.024)), 12, dt);

    // Track exact post-collision displacement so stride cadence locks to ground velocity (zero ice-skating!).
    // Squared distance handles the strict speed threshold without a square root;
    // only an active gait needs the real traveled distance for stride/wheel phase.
    const displacementX = unit.x - anim.prevX;
    const displacementZ = unit.z - anim.prevZ;
    const movementThreshold = dt * 0.18;
    const activelyTranslating =
      hasVelocityIntent &&
      dt > 0.0001 &&
      isBeyondRadius2D(unit.x, unit.z, anim.prevX, anim.prevZ, movementThreshold);
    anim.prevX = unit.x;
    anim.prevZ = unit.z;
    anim.moveBlend = dampScalar(anim.moveBlend, activelyTranslating ? 1 : 0, activelyTranslating ? 15 : 12, dt);
    // Only an active gait needs exact traveled distance; settled/idle units avoid
    // Math.hypot while moving blends keep the original stride and wheel phase.
    const distMoved =
      anim.moveBlend > 0.04 && (displacementX !== 0 || displacementZ !== 0)
        ? Math.hypot(displacementX, displacementZ)
        : 0;

    // 0.5 Emissive Hit-Flash + Exclusive Saiyan Veteran Rank Halo + Buff Aura Ring
    const flashing = !!(unit.hitFlashTimer && unit.hitFlashTimer > 0);
    if (mesh.userData._wasFlashing !== flashing) {
      mesh.userData._wasFlashing = flashing;
      parts.hitMaterials.forEach((mat) => {
        mat.emissive.setHex(flashing ? 0xffffff : 0x000000);
        mat.emissiveIntensity = flashing ? 0.65 : 0;
      });
    }
    let xpEligible = (unit as any)._xpEligible;
    if (typeof xpEligible !== 'boolean') {
      xpEligible = canUnitGainXp(unit.unitDefId, this.getCivilizationForFaction(unit.faction));
      (unit as any)._xpEligible = xpEligible;
    }
    if (parts.veteranHalo) {
      const veteranLevel = unit.level || 1;
      const isVet = xpEligible && veteranLevel >= 2;
      parts.veteranHalo.visible = isVet;
      if (isVet) {
        parts.veteranHalo.rotation.z = t * 1.9;
        parts.veteranHalo.scale.setScalar(1 + Math.min(0.24, Math.max(0, veteranLevel - 2) * 0.08));
      }
    }
    if (parts.buffRing) {
      const hasBuff = !!(unit.buffSpeedUntil && unit.buffSpeedUntil > this.simTime);
      parts.buffRing.userData.batchVisible = hasBuff;
      parts.buffRing.visible = parts.buffRing.userData.instancedBatch === true ? false : hasBuff;
      if (hasBuff) {
        const baseScale = Number(parts.buffRing.userData.baseScale) || unitScale;
        parts.buffRing.scale.setScalar(baseScale * (1 + Math.sin(t * 7) * 0.08));
      }
    }

    // 1. Carried resource bundle visibility & tint
    const isCarrying = unit.state === 'returning_resource' && !!unit.carryingResource;
    if (parts.carryBundle) {
      if (isCarrying && unit.carryingResource) {
        parts.carryBundle.visible = true;
        const bMat = parts.carryBundle.material as THREE.MeshStandardMaterial;
        const rType = unit.carryingResource.type;
        bMat.color.setHex(
          rType === 'wood'
            ? 0x92400e
            : rType === 'gold'
            ? 0xfbbf24
            : rType === 'stone'
            ? 0x94a3b8
            : 0x4ade80
        );
      } else {
        parts.carryBundle.visible = false;
      }
    }

    // 2. Saiyan aura / Mage orb continuous shimmer (Saiyan aura scales with Awakening Level)
    if (parts.auraMesh) {
      const lvlBoost = xpEligible ? 1 + ((unit.level || 1) - 1) * 0.12 : 1;
      const pulse = lvlBoost * (1 + Math.sin(t * 6.5) * 0.14);
      parts.auraMesh.scale.setScalar(pulse);
      parts.auraMesh.rotation.z = t * 2.5;
    }

    // 3. Smooth Eased Multi-Phase Attack Swing + Torso Twist Follow-through
    let swingTargetArm = 0;
    let swingBodyLean = 0;
    let swingTorsoYaw = 0;
    const swingTimer = (unit as any)._attackSwing || 0;
    if (swingTimer > 0) {
      const next = Math.max(0, swingTimer - dt);
      (unit as any)._attackSwing = next;
      const swingDuration = Math.max(0.12, Number((unit as any)._attackSwingDuration) || 0.36);
      const p = Math.max(0, Math.min(1, 1 - next / swingDuration)); // 0 -> 1
      if (p < 0.28) {
        const w = 0.5 - 0.5 * Math.cos((p / 0.28) * Math.PI);
        swingTargetArm = 0.65 * w;
        swingBodyLean = -0.15 * w;
        swingTorsoYaw = -0.28 * w;
      } else if (p < 0.65) {
        const s = 0.5 - 0.5 * Math.cos(((p - 0.28) / 0.37) * Math.PI);
        swingTargetArm = 0.65 - 2.25 * s;
        swingBodyLean = -0.15 + 0.45 * s;
        swingTorsoYaw = -0.28 + 0.62 * s;
      } else {
        const r = 0.5 - 0.5 * Math.cos(((p - 0.65) / 0.35) * Math.PI);
        swingTargetArm = -1.6 * (1 - r);
        swingBodyLean = 0.3 * (1 - r);
        swingTorsoYaw = 0.34 * (1 - r);
      }
    }

    const recoilLean = unit.recoilTimer && unit.recoilTimer > 0 ? -Math.sin((unit.recoilTimer / 0.14) * Math.PI) * 0.24 : 0;

    // 4. Target Joint Angles by Action State (distance-locked stride + knee lift + rolling wheels)
    let tgtLLeg = 0;
    let tgtRLeg = 0;
    let tgtLKnee = 0;
    let tgtRKnee = 0;
    let tgtRArm = 0;
    let tgtLArm = 0;
    let tgtBodyX = 0;
    let tgtBodyYaw = 0;
    let tgtBodyZ = anim.turnLean;
    let tgtBodyY = baseBodyY;
    let tgtScaleY = 1;
    let tgtHorseHead = 0;

    if (anim.moveBlend > 0.04) {
      anim.gaitPhase += computeStridePhaseDelta(distMoved, unitScale, mType === 'knight');
      if (parts.wheels && distMoved > 0) {
        anim.wheelRoll += distMoved / (0.24 * unitScale);
      }

      if (mType === 'knight') {
        // 4-Beat Gallop/Canter: front pair & hind pair phase offset with knee tuck & horse barrel pitch
        const fSin = Math.sin(anim.gaitPhase) * anim.moveBlend;
        const hSin = Math.sin(anim.gaitPhase + 0.65) * anim.moveBlend;
        tgtLLeg = fSin * 0.78;
        tgtRLeg = -hSin * 0.72;
        tgtLKnee = Math.max(0, Math.cos(anim.gaitPhase)) * 0.68 * anim.moveBlend;
        tgtRKnee = Math.max(0, -Math.cos(anim.gaitPhase + 0.65)) * 0.62 * anim.moveBlend;
        tgtRArm = -0.22 + fSin * 0.16; // Lance held poised while bracing reins
        tgtLArm = -0.34 - hSin * 0.14;
        tgtBodyY = baseBodyY + Math.abs(Math.sin(anim.gaitPhase * 0.5)) * 0.08 * anim.moveBlend;
        tgtBodyX = (0.09 + Math.cos(anim.gaitPhase) * 0.075) * anim.moveBlend;
        tgtBodyYaw = -fSin * 0.05;
        tgtHorseHead = Math.sin(anim.gaitPhase - 0.5) * 0.2 * anim.moveBlend;
      } else if (isSiegeUnit) {
        // Wheeled Siege Roll: steady chassis timber vibration + arm ready
        tgtBodyY = baseBodyY + Math.abs(Math.sin(anim.gaitPhase * 2)) * 0.018 * anim.moveBlend;
        tgtBodyX = Math.sin(anim.gaitPhase * 2) * 0.02 * anim.moveBlend;
        tgtRArm = mType === 'ram' || mType === 'cannon' ? 0 : swingTimer > 0 ? swingTargetArm * 0.65 : 0;
        if (parts.rightArmPivot) parts.rightArmPivot.position.z = mType === 'cannon' ? 0.18 : 0;
      } else {
        // Biped Grounded Walk/Run with True Knee Lift, Pelvis Twist, & Arm Counter-Swing
        const strideL = Math.sin(anim.gaitPhase) * anim.moveBlend;
        const strideR = -strideL;
        tgtLLeg = strideL * 0.68;
        tgtRLeg = strideR * 0.68;
        // Knee bends positively (shin tucks back) during forward swing recovery so feet clear ground cleanly
        tgtLKnee = Math.max(0, Math.cos(anim.gaitPhase)) * 0.86 * anim.moveBlend;
        tgtRKnee = Math.max(0, -Math.cos(anim.gaitPhase)) * 0.86 * anim.moveBlend;

        const movingGatherSubtype = (unit as any)._gatherNodeType as string | undefined;
        const isMovingArmedHunter =
          unit.state === 'gathering' &&
          unit.unitDef.category !== 'worker' &&
          (movingGatherSubtype === 'hunt' || movingGatherSubtype === 'aurochs' || movingGatherSubtype === 'boar');

        if (isCarrying) {
          // Bracing backpack load with slight forward hunch
          tgtRArm = -0.35 - strideL * 0.18;
          tgtLArm = -0.35 - strideR * 0.18;
          tgtBodyX = 0.2 * anim.moveBlend;
        } else if (mType === 'ninja') {
          tgtRArm = 0.56 - strideL * 0.22;
          tgtLArm = 0.56 + strideL * 0.22;
          tgtBodyX = 0.3 * anim.moveBlend;
        } else if (isMovingArmedHunter) {
          // Keep weapons braced during the approach and let hit swings finish while chasing.
          const rawSwing = Number.isFinite((unit as any)._huntAttackSwing)
            ? Math.max(0, (unit as any)._huntAttackSwing as number)
            : 0;
          const swing = Math.min(1, rawSwing / 0.28);
          (unit as any)._huntAttackSwing = Math.max(0, rawSwing - dt);
          if (unit.unitDef.category === 'ranged') {
            tgtRArm = -0.22 - swing * 0.95 + strideL * 0.08;
            tgtLArm = -0.3 - swing * 0.62 - strideR * 0.06;
            tgtBodyX = -0.025 + swing * 0.12 + 0.13 * anim.moveBlend;
            tgtBodyYaw = (0.5 - swing) * 0.08 - strideL * 0.04;
          } else {
            tgtRArm = 0.16 - swing * 1.42 - strideL * 0.12;
            tgtLArm = -0.2 - swing * 0.34 + strideR * 0.08;
            tgtBodyX = 0.025 + swing * 0.2 + 0.13 * anim.moveBlend;
            tgtBodyYaw = (0.5 - swing) * 0.2 - strideL * 0.14;
          }
        } else {
          tgtRArm = -strideL * 0.58;
          tgtLArm = strideL * 0.58;
          tgtBodyX = (mType === 'saiyan' ? 0.18 : 0.13) * anim.moveBlend;
        }

        // Ground-contact vertical CoM bounce: dips gently on heel strike, rises smoothly at passing stance
        const doubleFreq = Math.abs(Math.cos(anim.gaitPhase));
        tgtBodyY = baseBodyY + (-0.028 + doubleFreq * 0.056) * anim.moveBlend;
        tgtBodyZ += Math.cos(anim.gaitPhase) * 0.052 * anim.moveBlend;
        tgtBodyYaw = -strideL * 0.14;
      }
    } else if (unit.state === 'gathering') {
      const gSub = (unit as any)._gatherNodeType as string | undefined;
      if (gSub === 'shore_fish' || gSub === 'deep_fish') {
        // Bank angling / net-casting pull rhythm
        const cast = 0.5 + 0.5 * Math.sin(t * 5.8);
        tgtRArm = 0.45 - cast * 1.15;
        tgtLArm = -0.3 - (1 - cast) * 0.4;
        tgtBodyX = 0.14 + cast * 0.12;
        tgtBodyYaw = (cast - 0.5) * 0.18;
        tgtLLeg = 0.18;
        tgtRLeg = -0.18;
        tgtLKnee = 0.22;
      } else if ((gSub === 'hunt' || gSub === 'aurochs' || gSub === 'boar') && unit.unitDef.category !== 'worker') {
        // Armed hunters hold a weapon-ready stance and animate only on real hit windows.
        const rawSwing = Number.isFinite((unit as any)._huntAttackSwing)
          ? Math.max(0, (unit as any)._huntAttackSwing as number)
          : 0;
        const swing = Math.min(1, rawSwing / 0.28);
        (unit as any)._huntAttackSwing = Math.max(0, rawSwing - dt);
        if (unit.unitDef.category === 'ranged') {
          tgtRArm = -0.22 - swing * 0.95;
          tgtLArm = -0.3 - swing * 0.62;
          tgtBodyX = -0.025 + swing * 0.12;
          tgtBodyYaw = (0.5 - swing) * 0.08;
          tgtLLeg = 0.06;
          tgtRLeg = -0.04;
          tgtLKnee = 0.07;
        } else {
          tgtRArm = 0.16 - swing * 1.42;
          tgtLArm = -0.2 - swing * 0.34;
          tgtBodyX = 0.025 + swing * 0.2;
          tgtBodyYaw = (0.5 - swing) * 0.2;
          tgtLLeg = 0.1;
          tgtRLeg = -0.1;
          tgtLKnee = 0.12;
          tgtRKnee = 0.1;
        }
      } else if (gSub === 'berry' || gSub === 'farm' || gSub === 'hunt' || gSub === 'aurochs' || gSub === 'boar') {
        // Workers use a low crouching forage / harvest rhythm.
        const harvest = 0.5 + 0.5 * Math.sin(t * 7.2);
        tgtRArm = -0.45 - harvest * 0.62;
        tgtLArm = -0.38 - (1 - harvest) * 0.45;
        tgtBodyX = 0.32 + harvest * 0.14;
        tgtBodyY = baseBodyY - 0.06;
        tgtLLeg = 0.28;
        tgtRLeg = -0.22;
        tgtLKnee = 0.45;
        tgtRKnee = 0.35;
      } else {
        // Crisp overhead wood-chop or pickaxe strike cadence
        const raw = 0.5 + 0.5 * Math.sin(t * 9.0);
        const strike = Math.pow(raw, 2.0);
        tgtRArm = 0.55 - strike * 1.65;
        tgtLArm = -0.26 - strike * 0.34;
        tgtBodyX = 0.1 + strike * 0.24;
        tgtBodyYaw = (0.5 - strike) * 0.26;
        tgtLLeg = 0.2;
        tgtRLeg = -0.2;
        tgtLKnee = 0.18;
      }
    } else if (unit.state === 'building' || unit.state === 'assembling') {
      // Carpenter hammer windup -> decisive nail-strike cadence synced to particle & sound bursts
      const hPhase = (unit as any)._hammerPhase !== undefined ? (unit as any)._hammerPhase : t * 9.8;
      const raw = 0.5 - 0.5 * Math.cos(hPhase);
      const hammer = Math.pow(raw, 1.65);
      tgtRArm = 0.62 - hammer * 1.82;
      tgtLArm = -0.44 - Math.sin(hPhase) * 0.08;
      tgtBodyX = 0.08 + hammer * 0.24;
      tgtBodyYaw = (0.45 - hammer) * 0.26;
      tgtBodyY = baseBodyY - hammer * 0.035;
      tgtLLeg = 0.2;
      tgtRLeg = -0.2;
      tgtLKnee = 0.22;
      tgtRKnee = 0.14;
    } else if (unit.state === 'attacking') {
      if (isSiegeUnit) {
        if (mType === 'ram') {
          const pulse = swingTimer > 0 ? Math.sin((1 - swingTimer / 0.36) * Math.PI) : 0;
          parts.rightArmPivot.position.z = pulse * 0.44;
          tgtRArm = 0;
          tgtBodyX = pulse * 0.04;
        } else if (mType === 'cannon') {
          const kick = swingTimer > 0 ? Math.sin((1 - swingTimer / 0.36) * Math.PI) : 0;
          parts.rightArmPivot.position.z = 0.18 - kick * 0.28;
          tgtRArm = -kick * 0.16;
          tgtBodyX = -kick * 0.08;
        } else {
          tgtRArm = swingTimer > 0 ? swingTargetArm * 0.85 : 0;
          tgtBodyX = swingTimer > 0 ? -swingBodyLean * 0.2 : 0;
        }
      } else if (mType === 'archer' || mType === 'mage') {
        tgtLArm = -1.12;
        tgtRArm = -0.68 + swingTargetArm * 0.45;
        tgtBodyX = -swingBodyLean * 0.35;
        tgtBodyYaw = swingTorsoYaw * 0.4;
      } else {
        const readyBreath = Math.sin(t * 4.2) * 0.05;
        tgtRArm = -0.45 + swingTargetArm + readyBreath;
        tgtLArm = -0.6 - swingTargetArm * 0.22;
        tgtBodyX = 0.08 + swingBodyLean;
        tgtBodyYaw = swingTorsoYaw;
      }
      tgtBodyY = baseBodyY + (isSiegeUnit ? 0 : Math.sin(t * 4.5) * 0.03);
      tgtLLeg = 0.26;
      tgtRLeg = -0.26;
      tgtLKnee = 0.16;
      tgtScaleY = swingTimer > 0 && !isSiegeUnit ? 0.95 : 1;
    } else {
      // Calm idle breathing plus a subtle alternating weight shift keeps a
      // stationary formation alive without looking like units are walking in place.
      const idleBreath = Math.sin(t * 2.1);
      const idleWeightShift = Math.sin(t * 1.35);
      const idleCounterShift = Math.sin(t * 1.35 + 0.9);
      tgtRArm = idleBreath * 0.06 + idleWeightShift * 0.018;
      tgtLArm = -idleBreath * 0.06 - idleWeightShift * 0.014;
      tgtBodyY = baseBodyY + (isSiegeUnit ? 0 : Math.sin(t * 2.4) * 0.022);
      tgtHorseHead = Math.sin(t * 1.8) * 0.055;

      if (!isSiegeUnit) {
        tgtLLeg = idleWeightShift * 0.022;
        tgtRLeg = -idleWeightShift * 0.022;
        tgtLKnee = Math.max(0, idleWeightShift) * 0.026;
        tgtRKnee = Math.max(0, -idleWeightShift) * 0.026;
        tgtBodyX = idleWeightShift * 0.014;
        tgtBodyZ += idleCounterShift * 0.011;
      } else {
        tgtBodyZ += idleCounterShift * 0.003;
      }

      if (mType === 'ram') parts.rightArmPivot.position.z = 0;
      else if (mType === 'cannon') parts.rightArmPivot.position.z = 0.18;
    }

    tgtBodyX += recoilLean;

    // 5. Exponentially damp all joints for silky action continuity
    const kLimb = activelyTranslating ? 22 : 14;
    anim.lLegX = dampScalar(anim.lLegX, tgtLLeg, kLimb, dt);
    anim.rLegX = dampScalar(anim.rLegX, tgtRLeg, kLimb, dt);
    anim.lKneeX = dampScalar(anim.lKneeX, tgtLKnee, kLimb, dt);
    anim.rKneeX = dampScalar(anim.rKneeX, tgtRKnee, kLimb, dt);
    anim.rArmX = dampScalar(anim.rArmX, tgtRArm, 22, dt);
    anim.lArmX = dampScalar(anim.lArmX, tgtLArm, 18, dt);
    anim.bodyX = dampScalar(anim.bodyX, tgtBodyX, 16, dt);
    anim.bodyYaw = dampScalar(anim.bodyYaw, tgtBodyYaw, 18, dt);
    anim.bodyZ = dampScalar(anim.bodyZ, tgtBodyZ, 14, dt);
    anim.bodyY = dampScalar(anim.bodyY, tgtBodyY, 16, dt);
    anim.scaleY = dampScalar(anim.scaleY, tgtScaleY, 18, dt);
    anim.horseHeadX = dampScalar(anim.horseHeadX, tgtHorseHead, 14, dt);

    if (parts.leftLeg) parts.leftLeg.rotation.x = anim.lLegX;
    if (parts.rightLeg) parts.rightLeg.rotation.x = anim.rLegX;
    if (parts.leftKnee) parts.leftKnee.rotation.x = anim.lKneeX;
    if (parts.rightKnee) parts.rightKnee.rotation.x = anim.rKneeX;
    if (parts.wheels) {
      for (let w = 0; w < parts.wheels.length; w++) {
        parts.wheels[w].rotation.x = anim.wheelRoll;
      }
    }
    if (parts.robeSkirt) {
      parts.robeSkirt.rotation.x = -anim.bodyX * 0.45 + Math.sin(anim.gaitPhase) * 0.06 * anim.moveBlend;
    }
    if (parts.horseTail) {
      parts.horseTail.rotation.x = 0.15 + anim.moveBlend * 0.42 + Math.sin(t * 4.5) * 0.08;
    }
    parts.rightArmPivot.rotation.x = anim.rArmX;
    if (parts.leftArmPivot) parts.leftArmPivot.rotation.x = anim.lArmX;
    parts.bodyPivot.rotation.x = anim.bodyX;
    parts.bodyPivot.rotation.y = anim.bodyYaw;
    parts.bodyPivot.rotation.z = anim.bodyZ;
    parts.bodyPivot.position.y = anim.bodyY;
    parts.bodyPivot.scale.y = anim.scaleY;
    if (parts.horseHead) parts.horseHead.rotation.x = anim.horseHeadX;

    // Secondary motion follows gait and wind-like idle drift without changing simulation state.
    const secondaryMotionParts = mesh.userData.secondaryMotionParts as Array<{
      object: THREE.Object3D;
      axis: 'x' | 'y' | 'z';
      amplitude: number;
      frequency: number;
      phase: number;
      baseRotation: THREE.Euler;
    }> | undefined;
    secondaryMotionParts?.forEach((part) => {
      const rhythm = t * part.frequency + part.phase + anim.gaitPhase * 0.22;
      const movementGain = 0.22 + anim.moveBlend * 0.95;
      const flutter = Math.sin(rhythm) * part.amplitude * movementGain;
      part.object.rotation[part.axis] = part.baseRotation[part.axis] + flutter;
    });
  }

  // ------------------ AI TACTICS EVALUATOR ------------------

  private findSafeAiBuildSpot(
    anchorX: number,
    anchorZ: number,
    bType: BuildingType,
    preferredAngle?: number,
    minDist = 7.5,
    maxDist = 17
  ): { x: number; z: number } | null {
    const bDef = DEFAULT_BUILDINGS[bType];
    if (!bDef) return null;
    const obs = this.getTerrainNavObstacles();
    const baseAngle = preferredAngle ?? Math.random() * Math.PI * 2;
    const radialStep = bType === 'dock' ? 3.2 : 2.6;
    const angSamples = bType === 'dock' ? 24 : 12;

    for (let r = minDist; r <= maxDist; r += radialStep) {
      for (let i = 0; i < angSamples; i++) {
        const sign = i % 2 === 0 ? 1 : -1;
        const offset = Math.ceil(i / 2) * ((Math.PI * 2) / angSamples) * sign;
        const ang = baseAngle + offset;
        const cx = Math.max(-86, Math.min(86, anchorX + Math.cos(ang) * r));
        const cz = Math.max(-86, Math.min(86, anchorZ + Math.sin(ang) * r));
        if (
          isPlacementLocationValid(
            cx,
            cz,
            bDef.size,
            this.buildings,
            this.resourceNodes,
            !!bDef.isWall,
            obs?.rects,
            obs?.discs,
            obs?.bridges,
            bType
          )
        ) {
          return { x: cx, z: cz };
        }
      }
    }
    return null;
  }

  private tryAiConstructBuilding(
    aiId: FactionId,
    bType: BuildingType,
    aiWorkers: UnitEntity[],
    anchorX: number,
    anchorZ: number,
    preferredAngle?: number,
    minDist = 7.5,
    maxDist = 17
  ): boolean {
    const bDef = DEFAULT_BUILDINGS[bType];
    const aiRes = this.getResourcesForFaction(aiId);
    const aiAge = this.ageByFaction[aiId] || 1;
    const aiCiv = getCivilizationConfig(this.getCivilizationForFaction(aiId));
    if (!bDef || !isBuildingBuildableForCiv(bType, aiCiv.id, aiAge) || !canAfford(aiRes, bDef.cost)) return false;

    const builder =
      aiWorkers.find((w) => w.hp > 0 && w.state === 'idle') ||
      aiWorkers.find(
        (w) =>
          w.hp > 0 &&
          w.state !== 'building' &&
          w.state !== 'returning_resource' &&
          w.state !== 'garrisoning'
      );
    if (!builder) return false;

    const spot = this.findSafeAiBuildSpot(anchorX, anchorZ, bType, preferredAngle, minDist, maxDist);
    if (!spot) return false;

    this.resourcesByFaction[aiId] = deductCost(aiRes, bDef.cost);
    this.syncHumanResourcesAlias();
    const nb = this.addBuilding(bType, aiId, spot.x, spot.z, false);
    builder.targetBuildingId = nb.id;
    builder.targetResourceNodeId = undefined;
    builder.waypoints = undefined;
    builder.state = 'building';
    builder.currentActionText = `🔨 AI建造${bDef.name.split(' ')[0]}`;
    return true;
  }

  private resolveAiTrainRequest(
    aiId: FactionId,
    aiCiv: ReturnType<typeof getCivilizationConfig>,
    rawTargetId: string,
    aiBuildings: BuildingEntity[],
    aiUnits: readonly UnitEntity[],
  ): boolean {
    let unitDefId = rawTargetId;
    if (rawTargetId === 'villager') {
      unitDefId = aiCiv.workerUnitId;
    } else if (rawTargetId === 'swordsman') {
      unitDefId = aiCiv.starterMeleeUnitId;
    } else if (rawTargetId === 'longbowman') {
      if (aiCiv.id === 'mongol') {
        let rangedCount = 0;
        let shamanCount = 0;
        // evaluateAiLogic already owns the live, faction-filtered roster. Reuse
        // it instead of scanning the entire battlefield twice for each request.
        for (const unit of aiUnits) {
          if (isMongolRangedSupportUnit(unit.unitDefId, unit.unitDef.category)) rangedCount++;
          if (unit.unitDefId === 'mongol_shaman') shamanCount++;
        }
        for (const building of aiBuildings) {
          for (const queuedUnitId of building.queue) {
            const queuedDef = this.findUnitDef(queuedUnitId, aiId);
            if (queuedDef && isMongolRangedSupportUnit(queuedUnitId, queuedDef.category)) rangedCount++;
            if (queuedUnitId === 'mongol_shaman') shamanCount++;
          }
        }
        unitDefId = shouldTrainMongolShaman(rangedCount, shamanCount)
          ? 'mongol_shaman'
          : aiCiv.starterRangedUnitId;
      } else {
        unitDefId = aiCiv.starterRangedUnitId;
      }
    } else if (rawTargetId === 'knight') {
      if (aiCiv.id === 'mongol') {
        let lancerCount = 0;
        let keshikCount = 0;
        // Count both cavalry roles in one pass over the same faction-local roster.
        for (const unit of aiUnits) {
          if (unit.unitDefId === 'mongol_lancer') lancerCount++;
          if (unit.unitDefId === 'mongol_keshik') keshikCount++;
        }
        for (const building of aiBuildings) {
          for (const queuedUnitId of building.queue) {
            if (queuedUnitId === 'mongol_lancer') lancerCount++;
            else if (queuedUnitId === 'mongol_keshik') keshikCount++;
          }
        }
        unitDefId = shouldTrainMongolLancer(lancerCount, keshikCount) ? 'mongol_lancer' : 'mongol_keshik';
      } else {
        unitDefId = resolveAiKnightUnitId(aiCiv.id);
      }
    } else if (rawTargetId === 'battering_ram') {
      unitDefId = 'battering_ram';
    } else if (rawTargetId === 'bombard_cannon') {
      unitDefId = 'bombard_cannon';
    } else if (rawTargetId === 'catapult') {
      unitDefId = aiCiv.id === 'fantasy' ? 'fantasy_treant' : 'catapult';
    }

    const aiAge = this.ageByFaction[aiId] || 1;
    const uDef = this.findUnitDef(unitDefId, aiId);
    if (!uDef || (uDef.requiredAge && aiAge < uDef.requiredAge)) return false;

    const candidate = selectAiTrainingBuilding(aiBuildings, unitDefId, 3);
    return candidate ? this.trainUnit(candidate.id, unitDefId) : false;
  }

  private getAiUnitGroupsByFaction(): Map<string, UnitEntity[]> {
    if (this.aiUnitGroupsSource !== this.units || this.aiUnitGroupsLength !== this.units.length) {
      this.aiUnitGroupsByFaction = groupEntitiesByFaction(this.units);
      this.aiUnitGroupsSource = this.units;
      this.aiUnitGroupsLength = this.units.length;
    }
    return this.aiUnitGroupsByFaction;
  }

  private getAiBuildingGroupsByFaction(): Map<string, BuildingEntity[]> {
    if (this.aiBuildingGroupsSource !== this.buildings || this.aiBuildingGroupsLength !== this.buildings.length) {
      this.aiBuildingGroupsByFaction = groupEntitiesByFaction(this.buildings);
      this.aiBuildingGroupsSource = this.buildings;
      this.aiBuildingGroupsLength = this.buildings.length;
    }
    return this.aiBuildingGroupsByFaction;
  }

  private evaluateAiLogic(onlyFactionId?: FactionId) {
    // Match-scoped ID maps rebuild only after roster changes; reuse them across AI decisions.
    this.rebuildCombatEntityLookups();
    const unitsByFaction = this.getAiUnitGroupsByFaction();
    const buildingsByFaction = this.getAiBuildingGroupsByFaction();
    this.rebuildResourceNodeLookup();
    rebuildWildlifeHuntReservationIndex(
      this.units,
      this.aiWildlifeHuntReservationFactionScratch,
      this.aiWildlifeHuntContestedNodeScratch,
    );
    // Merge enabled mod rules into persistent storage; flatMap previously
    // allocated a new array (and empty per-mod arrays) on every AI decision.
    const modRules = this.aiMergedRulesScratch;
    modRules.length = 0;
    for (const mod of this.activeMods) {
      if (!mod.enabled) continue;
      for (const rule of mod.aiRules) modRules.push(rule);
    }
    const standardRules = modRules.length > 0 ? modRules : DEFAULT_AI_RULES;
    const teamByFaction = this.aiFactionTeamByIdScratch;
    teamByFaction.clear();
    for (const participant of this.participants) {
      teamByFaction.set(participant.id, participant.team);
    }

    for (const participant of this.participants) {
      if (participant.controller !== 'ai' || (onlyFactionId && participant.id !== onlyFactionId)) continue;

      const personality = participant.aiPersonality || 'standard';
      const activeRules =
        personality === 'defensive'
          ? DEFENSIVE_AI_RULES
          : personality === 'easy'
          ? EASY_AI_RULES
          : personality === 'hard'
          ? HARD_AI_RULES
          : standardRules;

      const aiId = participant.id;
      const aiTeam = participant.team;
      const aiCiv = getCivilizationConfig(participant.civilization);
      const aiRes = this.getResourcesForFaction(aiId);

      const {
        units: aiUnits,
        navalBoats: aiNavalBoats,
        workers: aiWorkers,
        activeWorkers: aiActiveWorkers,
        army: aiArmy,
        nonSiegeArmy: aiNonSiegeArmy,
        siegeArmy: aiSiegeArmy,
        meleeArmyCount: aliveMeleeArmyCount,
        hasBatteringRam: hasAliveBatteringRam,
        meleeCount: aliveMeleeCount,
        rangedSupportCount: aliveRangedSupportCount,
        cavalryCount: aliveCavalryCount,
        siegeCount: aliveSiegeCount,
        specialCount: aliveSpecialCount,
        militaryCount: aliveMilitaryCount,
        mongolMountedArcherCount: aliveMongolMountedArcherCount,
      } = classifyAiFactionUnits(
        unitsByFaction.get(aiId) || [],
        isAiMilitaryArmyUnit,
        (unit) => isMongolRangedSupportUnit(unit.unitDefId, unit.unitDef.category),
        this.aiFactionUnitRosterScratch,
      );
      const {
        buildings: aiBuildings,
        farmCount: aiFarmCount,
        towerCount: aiTowerCount,
        castleCount: aiCastleCount,
        lumberCampCount: aiLumberCampCount,
        miningCampCount: aiMiningCampCount,
        townCenter: aiTC,
        barracks: aiBarracksList,
        archeryRanges: aiArcheryList,
        stables: aiStableList,
        siegeWorkshops: aiSiegeWorkshopList,
        docks: aiDocks,
        ovooBuildings: aiOvooBuildings,
        uniqueBuilding: aiUniqueBldg,
      } = classifyAiFactionBuildings(
        buildingsByFaction.get(aiId) || [],
        aiCiv.uniqueBuildingType,
        this.aiFactionBuildingRosterScratch,
      );

      if (!aiTC && aiWorkers.length === 0 && aiArmy.length === 0) continue;

      // Lazily build one shared shelter-capacity pool for every retreat policy
      // in this AI decision. Pending garrison reservations are counted once
      // across the faction roster, then each assignment decrements freeSlots.
      const aiShelterCandidates = this.garrisonShelterCandidatesScratch;
      aiShelterCandidates.length = 0;
      let aiShelterCandidatesReady = false;
      const getAiShelterCandidates = () => {
        if (aiShelterCandidatesReady) return aiShelterCandidates;
        aiShelterCandidatesReady = true;
        const pendingByBuilding = countPendingGarrisonReservationsByBuilding(
          aiId,
          aiUnits,
          this.aiPendingGarrisonReservationsScratch,
        );
        let candidateIndex = 0;

        for (const building of aiBuildings) {
          if (
            building.hp <= 0 ||
            !building.isConstructed ||
            getBuildingMaxGarrison(building) <= 0
          ) continue;

          const freeSlots = getAvailableGarrisonSlots(
            getBuildingMaxGarrison(building),
            building.garrisonedUnitIds?.length || 0,
            pendingByBuilding.get(building.id) || 0,
          );
          if (freeSlots <= 0) continue;

          let candidate = this.garrisonShelterCandidatePool[candidateIndex];
          if (!candidate) {
            candidate = {
              id: building.id,
              x: building.x,
              z: building.z,
              bldg: building,
              freeSlots,
            };
            this.garrisonShelterCandidatePool.push(candidate);
          }
          candidate.id = building.id;
          candidate.x = building.x;
          candidate.z = building.z;
          candidate.bldg = building;
          candidate.freeSlots = freeSlots;
          candidate.order = undefined;
          aiShelterCandidates.push(candidate);
          candidateIndex++;
        }
        return aiShelterCandidates;
      };

      // Auto-assign idle AI fishing boats to deep/shore fish
      for (const boat of aiNavalBoats) {
        if (boat.state === 'idle') {
          const fishNode = findBestFoodResourceNode(boat.x, boat.z, this.resourceNodes, 120, true, true);
          if (fishNode) {
            boat.targetResourceNodeId = fishNode.id;
            boat.waypoints = undefined;
            boat.state = 'gathering';
            boat.currentActionText = '⛵ 前往捕魚';
          }
        }
      }

      const aiPop = this.getPopulationStats(aiId);
      const aiMaxPop = aiPop.max;
      const aiAge = this.ageByFaction[aiId] || 1;

      // Mongol AI keeps each Ovoo in Yam mode for production, healing, or nearby threats;
      // sacred extraction is preferred only when the local area is safe and a mine is nearby.
      if (aiCiv.id === 'mongol') {
        for (const ovoo of aiOvooBuildings) {
          const nearEnemy = hasNearbyHostileUnit(
            ovoo,
            this.units,
            (enemy) => this.isHostile(ovoo, enemy),
            18,
          );
          const nearbyState = scanMongolOvooNearbyState(
            ovoo,
            this.resourceNodes,
            aiBuildings,
            aiArmy,
          );
          const nearMine = nearbyState.nearbyMine !== null;
          const activeProduction = nearbyState.hasActiveProduction;
          const wounded = nearbyState.hasWoundedArmy;
          const nearbyFriendlyArmy = nearbyState.hasNearbyFriendlyArmy;
          const policy = evaluateMongolOvooPolicy({
            currentMode: ovoo.ovooMode ?? 'yam_relay',
            hasNearbyHostiles: nearEnemy,
            hasNearbyMine: nearMine,
            hasActiveProduction: activeProduction,
            hasWoundedArmy: wounded,
            hasNearbyFriendlyArmy: nearbyFriendlyArmy,
            hornCooldown: ovoo.ovooHornCooldown ?? 0,
          });
          if (policy.shouldChangeMode) this.toggleOvooMode(ovoo.id);
          if (policy.shouldTriggerWarHorn) this.triggerOvooWarHorn(ovoo.id);
        }
      }

      // Auto-trigger special abilities in combat for AI army units
      for (const u of aiArmy) {
        if (u.hp > 0 && u.unitDef.specialAbility && u.abilityCooldown <= 0 && u.state === 'attacking') {
          this.activateUnitAbility(u);
        }
      }

      // Collect hostile entities in original world order into reusable buffers.
      // Team lookups are cached once for the AI batch, and hostile workers/army
      // counts are derived in the same pass instead of filtering the roster again.
      const aiReference = { faction: aiId, team: aiTeam };
      const aiHostileUnits = collectAiHostileEntitiesInOrder(
        this.units,
        aiId,
        aiTeam,
        teamByFaction,
        this.aiHostileUnitRosterScratch,
      );
      const aiHostileBuildings = collectAiHostileEntitiesInOrder(
        this.buildings,
        aiId,
        aiTeam,
        teamByFaction,
        this.aiHostileBuildingRosterScratch,
      );
      const aiHostileWorkers = this.aiHostileWorkerRosterScratch;
      aiHostileWorkers.length = 0;
      let enemyArmyCount = 0;
      for (const enemy of aiHostileUnits) {
        if (enemy.garrisonedInBuildingId) continue;
        if (enemy.unitDef.category === 'worker') aiHostileWorkers.push(enemy);
        else enemyArmyCount++;
      }

      const anchorX = aiTC?.x ?? aiBuildings[0]?.x ?? 0;
      const anchorZ = aiTC?.z ?? aiBuildings[0]?.z ?? 0;
      const toCenterAngle = Math.atan2(-anchorZ, -anchorX);

      // 1. Evaluate threats near base & recently attacked entities
      let underAttack = 0;
      let baseThreat: UnitEntity | null = null;
      for (const enemy of aiHostileUnits) {
        if (enemy.hp <= 0 || enemy.garrisonedInBuildingId) continue;
        if (!baseThreat) {
          // Preserve the original strict 60-unit acquisition radius without
          // taking a square root for every hostile candidate.
          if (isInsideRadius2D(anchorX, anchorZ, enemy.x, enemy.z, 60)) {
            baseThreat = enemy;
          }
        } else if (
          compareDistance2D(
            enemy.x,
            enemy.z,
            baseThreat.x,
            baseThreat.z,
            anchorX,
            anchorZ,
          ) < 0
        ) {
          baseThreat = enemy;
        }
      }
      const nearestEnemyDist = baseThreat
        ? getDistance(anchorX, anchorZ, baseThreat.x, baseThreat.z)
        : 60;
      const nowMs = performance.now();
      const recentBaseDmg = aiBuildings.some((b) => (b as any).lastDamagedTime && nowMs - (b as any).lastDamagedTime < 3500);
      const recentUnitDmg = aiUnits.some(
        (u) => u.lastDamagedTime && nowMs - u.lastDamagedTime < 3000 && isInsideRadius2D(anchorX, anchorZ, u.x, u.z, 28)
      );
      if (nearestEnemyDist < 20 || recentBaseDmg || recentUnitDmg) {
        underAttack = 1;
      }

      // Use any surviving garrison-capable building; a destroyed Town Center must not disable retreats.
      if (underAttack === 1) {
        const aiShelters = getAiShelterCandidates();
        if (aiShelters.length > 0) {
          const exposed = this.aiObjectiveUnitScratch;
          exposed.length = 0;
          for (const worker of aiActiveWorkers) {
            const isNearBase = isWithinRadius2D(anchorX, anchorZ, worker.x, worker.z, 22);
            if (
              worker.state === 'building' ||
              worker.state === 'garrisoning' ||
              !isNearBase
            ) continue;
            exposed.push(worker);
            if (exposed.length >= 5) break;
          }
          for (const ew of exposed) {
            const open = selectNearestGarrisonShelter(ew.x, ew.z, aiShelters);
            if (!open) break;
            open.freeSlots--;
            ew.targetGarrisonBuildingId = open.bldg.id;
            ew.targetResourceNodeId = undefined;
            ew.targetEntityId = undefined;
            ew.targetBuildingId = undefined;
            ew.waypoints = undefined;
            ew.pathGoal = undefined;
            ew.attackMoveGoal = null;
            ew.state = 'garrisoning';
            ew.currentActionText = '🔔 緊急避難';
          }
        }

        // Preserve expensive frontline troops: critically wounded non-siege units retreat
        // to the nearest available friendly shelter instead of fighting to the last HP.
        const vulnerableArmy = this.aiVulnerableArmyScratch;
        vulnerableArmy.length = 0;
        for (const unit of aiArmy) {
          if (
            unit.state !== 'garrisoning' &&
            !unit.garrisonedInBuildingId &&
            shouldAiUnitSeekShelter(unit.hp, unit.maxHp, unit.unitDef.category, personality) &&
            isWithinRadius2D(anchorX, anchorZ, unit.x, unit.z, 28)
          ) {
            vulnerableArmy.push(unit);
          }
        }
        // The reused roster keeps filter's original order; stable sort preserves
        // that tie order when health and distance are identical.
        vulnerableArmy.sort((a, b) => {
          const healthDifference =
            a.hp / Math.max(1, a.maxHp) - b.hp / Math.max(1, b.maxHp);
          if (healthDifference !== 0) return healthDifference;
          const aDx = a.x - anchorX;
          const aDz = a.z - anchorZ;
          const bDx = b.x - anchorX;
          const bDz = b.z - anchorZ;
          return aDx * aDx + aDz * aDz - (bDx * bDx + bDz * bDz);
        });

        for (const wounded of vulnerableArmy) {
          const open = selectNearestGarrisonShelter(wounded.x, wounded.z, aiShelters);
          if (!open) break;
          open.freeSlots--;

          wounded.targetGarrisonBuildingId = open.bldg.id;
          wounded.targetEntityId = undefined;
          wounded.targetBuildingId = undefined;
          wounded.targetResourceNodeId = undefined;
          wounded.attackMoveGoal = null;
          wounded.wallPatrolRoute = undefined;
          wounded.wallPatrolIndex = undefined;
          wounded.waypoints = undefined;
          wounded.pathGoal = undefined;
          wounded.pathCooldown = 0;
          wounded.state = 'garrisoning';
          wounded.currentActionText = '🛡️ 戰損撤退 · 尋找掩體';
        }
      } else if (nearestEnemyDist > 26 && !recentBaseDmg && !recentUnitDmg) {
        for (const b of aiBuildings) {
          if (b.garrisonedUnitIds && b.garrisonedUnitIds.length > 0) {
            this.ungarrisonRecoveredAiUnits(b.id, 0.72);
          }
        }
      }

      // Cavalry operating away from the base also need a way to break contact.
      // Only evaluate already-wounded riders, then compare local combat numbers
      // so healthy scouts and evenly matched charges are not pulled out of battle.
      const disengagingCavalry = this.aiDisengagingCavalryScratch;
      disengagingCavalry.length = 0;
      const isHostileToAi = (enemy: UnitEntity) => this.isHostile(aiReference, enemy);
      const cavalryRetreatThreshold = personality === 'defensive' ? 0.58 : 0.5;
      for (const unit of aiArmy) {
        if (
          unit.unitDef.category !== 'cavalry' ||
          unit.hp <= 0 ||
          unit.garrisonedInBuildingId ||
          unit.state === 'garrisoning' ||
          !(unit.hp / Math.max(1, unit.maxHp) <= cavalryRetreatThreshold)
        ) continue;

        const nearbyUnits = queryCombatSpatialIndex(
          this.combatSpatialIndex!,
          unit.x,
          unit.z,
          11.5,
          this.cavalryRetreatQueryScratch,
        ).units;
        const { nearbyEnemyCount, nearbyAllyCount } = countNearbyCombatForces(
          nearbyUnits,
          aiId,
          isHostileToAi,
        );
        if (shouldAiCavalryDisengage({
          hp: unit.hp,
          maxHp: unit.maxHp,
          nearbyEnemyCount,
          nearbyAllyCount,
          personality,
        })) disengagingCavalry.push(unit);
      }
      disengagingCavalry.sort(
        (a, b) =>
          a.hp / Math.max(1, a.maxHp) -
          b.hp / Math.max(1, b.maxHp)
      );

      if (disengagingCavalry.length > 0) {
        const fieldShelters = getAiShelterCandidates();

        for (const rider of disengagingCavalry) {
          const shelter = selectNearestGarrisonShelter(rider.x, rider.z, fieldShelters);
          if (!shelter) continue;
          shelter.freeSlots--;
          this.clearFormationMovement(rider);
          rider.targetGarrisonBuildingId = shelter.bldg.id;
          rider.targetEntityId = undefined;
          rider.targetBuildingId = undefined;
          rider.targetResourceNodeId = undefined;
          rider.attackMoveGoal = null;
          rider.commandQueue = undefined;
          rider.wallPatrolRoute = undefined;
          rider.wallPatrolIndex = undefined;
          rider.waypoints = undefined;
          rider.pathGoal = undefined;
          rider.pathCooldown = 0;
          setUnitVelocity(rider, 0, 0);
          rider.state = 'garrisoning';
          rider.currentActionText = '🐎 騎兵脫戰 · 反包圍撤退';
        }
      }

      // Enemy army count and exposed worker roster were collected with the hostile units above.

      // 1b. Map control: contested shrines + deny high-value resources
      if (participant.aiPersonality !== 'defensive' || underAttack) {
        const contestTimeGate = personality === 'hard' ? 30 : personality === 'easy' ? 100 : 45;
        const contestArmyMin = personality === 'hard' ? 2 : personality === 'easy' ? 4 : 2;
        if (aiArmy.length >= contestArmyMin && this.contestedPoints.length > 0 && this.stats.gameDuration > contestTimeGate) {
          let focus: ContestedPoint | null = null;
          let bestFocusScore = 40;
          for (const cp of this.contestedPoints) {
            const mine = cp.ownerFaction === aiId;
            const nearbyUnits = queryCombatSpatialIndex(
              this.combatSpatialIndex!,
              cp.x,
              cp.z,
              cp.radius + 8,
              this.combatTargetQueryScratch,
            ).units;
            const threat = nearbyUnits.some(
              (unit) =>
                unit.hp > 0 &&
                !unit.garrisonedInBuildingId &&
                this.isHostile(aiReference, unit),
            );
            let score = 0;
            if (cp.ownerFaction === 'neutral') score = 65;
            else if (!mine) score = 90 + (cp.siegeSupplyActive ? 15 : 0);
            else if (mine && (threat || !cp.siegeSupplyActive)) score = 55;
            else score = 8;
            score += (1 - cp.captureProgress) * 12;
            // Choose objectives that solve the AI's current strategic shortage.
            if (cp.shrineType === 'harvest' && aiRes.food < 500) score += 24;
            if (cp.shrineType === 'forge' && (aiRes.gold < 450 || aiRes.stone < 180)) score += 20;
            if (cp.shrineType === 'war' && aiArmy.length >= 8) score += 14;
            const distHome = getDistance(anchorX, anchorZ, cp.x, cp.z);
            score += Math.max(0, 40 - distHome * 0.35);
            // Keep the first point on ties, matching stable descending sort order.
            if (score >= 40 && (!focus || score > bestFocusScore)) {
              focus = cp;
              bestFocusScore = score;
            }
          }

          if (focus) {
            const idleMil = this.aiObjectiveUnitScratch;
            idleMil.length = 0;
            for (const unit of aiArmy) {
              if (
                unit.unitDef.category !== 'siege' &&
                (unit.state === 'idle' ||
                  (unit.state === 'moving' && !unit.attackMoveGoal && !unit.targetEntityId) ||
                  unit.currentActionText === '奪取據點')
              ) idleMil.push(unit);
            }
            const want = Math.min(
              8,
              Math.max(3, Math.floor(aiArmy.length * (focus.ownerFaction === aiId ? 0.25 : 0.45)))
            );
            const squad = idleMil.length >= 2 ? idleMil : aiNonSiegeArmy;
            const squadCount = Math.min(want, squad.length);
            for (let squadIndex = 0; squadIndex < squadCount; squadIndex++) {
              const u = squad[squadIndex];
              if (u.state === 'attacking' || u.state === 'garrisoning') continue;
              if (isSameAiObjectiveOrder(u.currentActionText, u.attackMoveGoal, '奪取據點', focus)) continue;
              const offset = getStableAiObjectiveOffset(u.id, focus.id, 2.5);
              u.targetEntityId = undefined;
              u.targetBuildingId = undefined;
              u.targetResourceNodeId = undefined;
              u.attackMoveGoal = { x: focus.x, z: focus.z };
              u.targetX = focus.x + offset.x;
              u.targetZ = focus.z + offset.z;
              u.state = 'moving';
              u.waypoints = undefined;
              u.currentActionText = '奪取據點';
            }
          }
        }

        const raidTimeGate = personality === 'hard' ? 40 : personality === 'easy' ? 150 : 55;
        const raidArmyMin = personality === 'hard' ? 3 : personality === 'easy' ? 6 : 4;
        if (
          personality !== 'easy' &&
          aiArmy.length >= raidArmyMin &&
          this.stats.gameDuration > raidTimeGate
        ) {
          const enemyWorkers = aiHostileWorkers;
          let bestRaid: { x: number; z: number; score: number; targetId?: string } | null = null;
          for (const ew of enemyWorkers) {
            let score = 20;
            if (ew.state === 'gathering' || ew.targetResourceNodeId) {
              const node = ew.targetResourceNodeId
                ? this.getResourceNodeById(ew.targetResourceNodeId)
                : null;
              if (node?.resourceType === 'gold') score += 55;
              else if (node?.resourceType === 'stone') score += 40;
              else if (node?.subtype === 'hunt' || node?.subtype === 'berry') score += 25;
              else score += 15;
            }
            const nearTheirTc = (buildingsByFaction.get(ew.faction) || []).some(
              (building) =>
                building.buildingType === 'town_center' &&
                building.hp > 0 &&
                isInsideRadius2D(building.x, building.z, ew.x, ew.z, 14)
            );
            if (nearTheirTc) score -= 25;
            else score += 20;
            if (!bestRaid || score > bestRaid.score) {
              bestRaid = { x: ew.x, z: ew.z, score, targetId: ew.id };
            }
          }
          for (const b of aiHostileBuildings) {
            if (b.hp <= 0 || !b.isConstructed) continue;
            if (b.buildingType !== 'farm' && b.buildingType !== 'dock' && b.buildingType !== 'mining_camp') continue;
            const guarded = (unitsByFaction.get(b.faction) || []).some(
              (unit) =>
                unit.hp > 0 &&
                unit.unitDef.category !== 'worker' &&
                isInsideRadius2D(unit.x, unit.z, b.x, b.z, 12)
            );
            let score = b.buildingType === 'dock' ? 50 : b.buildingType === 'mining_camp' ? 45 : 30;
            if (guarded) score -= 30;
            if (!bestRaid || score > bestRaid.score) {
              bestRaid = { x: b.x, z: b.z, score, targetId: b.id };
            }
          }
          if (bestRaid && bestRaid.score >= 40) {
            const raiders = this.aiObjectiveUnitScratch;
            raiders.length = 0;
            const maxRaiders = Math.min(5, Math.max(2, Math.floor(aiArmy.length * 0.3)));
            for (const unit of aiArmy) {
              if (
                unit.unitDef.category === 'siege' ||
                unit.currentActionText === '奪取據點' ||
                (unit.state !== 'idle' && unit.state !== 'moving')
              ) continue;
              raiders.push(unit);
              if (raiders.length >= maxRaiders) break;
            }
            for (const u of raiders) {
              if (
                u.targetEntityId === bestRaid.targetId &&
                isSameAiObjectiveOrder(u.currentActionText, u.attackMoveGoal, '襲擊經濟', bestRaid)
              ) continue;
              if (bestRaid.targetId) {
                u.targetEntityId = bestRaid.targetId;
                u.state = 'attacking';
              } else {
                u.targetEntityId = undefined;
                u.state = 'moving';
              }
              u.attackMoveGoal = { x: bestRaid.x, z: bestRaid.z };
              u.waypoints = undefined;
              u.currentActionText = '襲擊經濟';
            }
          }
        }

        if (aiArmy.length >= 8 && !underAttack) {
          const localGold = findNearestAiGoldResourceNode(
            this.resourceNodes,
            anchorX,
            anchorZ,
            28,
          );
          if (localGold) {
            const pickets = this.aiObjectiveUnitScratch;
            pickets.length = 0;
            for (const unit of aiArmy) {
              if (
                (unit.unitDef.category === 'melee' || unit.unitDef.category === 'ranged') &&
                (unit.state === 'idle' || unit.currentActionText === '礦區警戒')
              ) {
                pickets.push(unit);
                if (pickets.length >= 2) break;
              }
            }
            for (const u of pickets) {
              if (u.state === 'attacking' || u.state === 'garrisoning') continue;
              if (isSameAiObjectiveOrder(u.currentActionText, u.attackMoveGoal, '礦區警戒', localGold)) continue;
              if (isBeyondRadius2D(u.x, u.z, localGold.x, localGold.z, 6)) {
                const offset = getStableAiObjectiveOffset(u.id, localGold.id, 1.5);
                u.targetX = localGold.x + offset.x;
                u.targetZ = localGold.z + offset.z;
                u.attackMoveGoal = { x: localGold.x, z: localGold.z };
                u.targetEntityId = undefined;
                u.state = 'moving';
                u.currentActionText = '礦區警戒';
              }
            }
          }
        }
      } else if (participant.aiPersonality === 'defensive' && aiArmy.length >= 2) {
        const homeShrine = findNearestAiHomeShrine(
          this.contestedPoints,
          aiId,
          anchorX,
          anchorZ,
          45,
        );
        if (homeShrine && this.stats.gameDuration > 80) {
          const squadCount = Math.min(3, aiNonSiegeArmy.length);
          for (let squadIndex = 0; squadIndex < squadCount; squadIndex++) {
            const u = aiNonSiegeArmy[squadIndex];
            if (u.state !== 'idle' && u.currentActionText !== '奪取據點') continue;
            if (u.state === 'attacking' || u.state === 'garrisoning') continue;
            if (isSameAiObjectiveOrder(u.currentActionText, u.attackMoveGoal, '奪取據點', homeShrine)) continue;
            const offset = getStableAiObjectiveOffset(u.id, homeShrine.id, 2.5);
            u.attackMoveGoal = { x: homeShrine.x, z: homeShrine.z };
            u.targetX = homeShrine.x + offset.x;
            u.targetZ = homeShrine.z + offset.z;
            u.state = 'moving';
            u.currentActionText = '奪取據點';
          }
        }
      }

      // Role counters include units already in production queues. Without queued reservations,
      // the AI can request the same missing role every decision tick and overfill one unit type.
      const queuedRoleCounts = { melee: 0, ranged: 0, cavalry: 0, siege: 0, special: 0 };
      let queuedMongolMountedArchers = 0;
      for (const building of aiBuildings) {
        for (const queuedUnitId of building.queue) {
          const queuedDef = this.findUnitDef(queuedUnitId, aiId);
          if (
            queuedUnitId !== 'transport_boat' &&
            queuedDef &&
            queuedDef.category in queuedRoleCounts
          ) {
            queuedRoleCounts[queuedDef.category as keyof typeof queuedRoleCounts]++;
          }
          // Mangudai are cavalry for combat counters and mounted archers for composition planning.
          if (queuedUnitId === 'mongol_mangudai') queuedMongolMountedArchers++;
          if (queuedDef && queuedDef.category !== 'ranged' && isMongolRangedSupportUnit(queuedUnitId, queuedDef.category)) {
            queuedRoleCounts.ranged++;
          }
        }
      }
      const roleCounts = {
        melee: aliveMeleeCount + queuedRoleCounts.melee,
        ranged: aliveRangedSupportCount + queuedRoleCounts.ranged,
        cavalry: aliveCavalryCount + queuedRoleCounts.cavalry,
        siege: aliveSiegeCount + queuedRoleCounts.siege,
      };
      const maximumArmyCount = getAiMilitaryProductionCap(activeRules);
      let committedMilitaryCount =
        aliveMilitaryCount +
        queuedRoleCounts.melee +
        queuedRoleCounts.ranged +
        queuedRoleCounts.cavalry +
        queuedRoleCounts.siege +
        queuedRoleCounts.special;
      const ownTechComposition = {
        ...roleCounts,
        worker: aiWorkers.length,
        special: aliveSpecialCount,
        mongolMountedArchers:
          aliveMongolMountedArcherCount + queuedMongolMountedArchers,
      };

      const snapshot = {
        food: aiRes.food,
        wood: aiRes.wood,
        gold: aiRes.gold,
        stone: aiRes.stone,
        armyCount: aiArmy.length,
        meleeCount: roleCounts.melee,
        rangedCount: roleCounts.ranged,
        cavalryCount: roleCounts.cavalry,
        siegeCount: roleCounts.siege,
        workerCount: aiWorkers.length,
        underAttack,
        enemyProximity: nearestEnemyDist,
        gameTime: this.stats.gameDuration,
        age: aiAge,
        buildingCount: aiBuildings.length,
        enemyArmyCount,
      };

      const plan = evaluateAiPlan(activeRules, snapshot, this.aiPlanScratch);
      const gatherFocus = plan.gatherAction?.targetId || (aiWorkers.length >= 8 ? 'military_eco' : 'balanced_eco');

      // Aurochs and boars are explicit hunting objectives, never automatic
      // villager assignments. When the front is quiet and food is scarce, the
      // AI can commit a four-unit ground party while retaining a home reserve.
      let activeHuntTarget: ResourceNode | null = null;
      for (const unit of aiArmy) {
        if (
          !unit.targetResourceNodeId ||
          (unit.state !== 'gathering' && unit.state !== 'returning_resource')
        ) continue;
        const targetNode = this.getResourceNodeById(unit.targetResourceNodeId);
        if (!targetNode || !isDangerousWildlifeSubtype(targetNode.subtype)) continue;
        if (!activeHuntTarget) activeHuntTarget = targetNode;
        if (
          isWildlifeHuntTargetViable(targetNode)
        ) {
          activeHuntTarget = targetNode;
          break;
        }
      }
      const hasActiveHuntParty = activeHuntTarget !== null;
      const availableHuntUnits = this.aiWildlifeHuntCandidatesScratch;
      availableHuntUnits.length = 0;
      let availableFrontlineHunters = 0;
      for (const unit of aiArmy) {
        if (
          canUnitHuntDangerousWildlife(unit.unitDef, 'aurochs') &&
          unit.state === 'idle' &&
          !unit.targetResourceNodeId &&
          !unit.targetEntityId &&
          !unit.targetBuildingId &&
          unit.targetX === undefined &&
          unit.targetZ === undefined &&
          !unit.attackMoveGoal &&
          !unit.wallPatrolRoute?.length &&
          !unit.formationGroupId &&
          !unit.pathGoal &&
          !unit.waypoints?.length &&
          !unit.targetGarrisonBuildingId &&
          !unit.fieldAssemblyProjectId &&
          !unit.garrisonedInBuildingId &&
          !unit.commandQueue?.length &&
          isAiWildlifeHuntHunterReadyForDeployment(unit) &&
          (!unit.lastDamagedTime || performance.now() - unit.lastDamagedTime > 12_000)
        ) {
          availableHuntUnits.push(unit);
          if (unit.unitDef.category === 'melee' || unit.unitDef.category === 'cavalry') {
            availableFrontlineHunters++;
          }
        }
      }
      // Rotate critically wounded frontliners before checking whether the hunt
      // can still maintain its protected two-unit screen. This prevents a nearly
      // defeated melee unit from remaining the party's only effective tank.
      if (activeHuntTarget) {
        // Use the same finite shelter capacity accounting as emergency retreats.
        // Rotated hunters stay garrisoned until the existing 72% AI recovery rule
        // releases them; without a shelter they remain on a safe homeward standby.
        const huntRecoveryShelters = getAiShelterCandidates();

        for (const hunter of aiArmy) {
          if (
            hunter.targetResourceNodeId !== activeHuntTarget.id ||
            (hunter.state !== 'gathering' && hunter.state !== 'returning_resource') ||
            !isAiWildlifeHuntFrontlinerCriticallyWounded(hunter)
          ) continue;

          const shelter = selectNearestGarrisonShelter(
            hunter.x,
            hunter.z,
            huntRecoveryShelters,
          );
          if (shelter) shelter.freeSlots--;
          this.beginWildlifeHuntRetreat(
            hunter,
            { x: anchorX, z: anchorZ },
            shelter
              ? '🩹 前線輪替 · 進入基地治療'
              : '🩹 前線輪替 · 返回基地休整',
            shelter?.bldg.id,
          );
        }
        const activeFrontlineCount = countActiveWildlifeHuntFrontliners(
          aiArmy,
          activeHuntTarget.id,
        );
        const targetAlive = isWildlifeHuntTargetViable(activeHuntTarget);
        const locationSafe = targetAlive && isWildlifeHuntLocationSafe(
          activeHuntTarget.x,
          activeHuntTarget.z,
          aiHostileUnits,
          aiHostileBuildings,
        );

        if (shouldAiWildlifeHuntWithdraw({
          activeFrontlineCount,
          availableFrontlineCount: availableFrontlineHunters,
          targetAlive,
          locationSafe,
        })) {
          for (const hunter of aiArmy) {
            if (
              hunter.targetResourceNodeId !== activeHuntTarget.id ||
              (hunter.state !== 'gathering' && hunter.state !== 'returning_resource')
            ) continue;
            this.beginWildlifeHuntRetreat(
              hunter,
              { x: anchorX, z: anchorZ },
              '🛡️ 狩獵中止 · 返回基地',
            );
          }
        } else {
          const frontlineShortfall = Math.max(0, 2 - activeFrontlineCount);
          if (frontlineShortfall > 0 && availableFrontlineHunters > 0) {
            const frontlineReinforcements = selectNearestWildlifeHuntParty(
              availableHuntUnits,
              activeHuntTarget.x,
              activeHuntTarget.z,
              frontlineShortfall,
              this.aiWildlifeHuntPartyScratch,
              frontlineShortfall,
              0,
            );
            let replacementFrontlineCount = 0;
            for (const hunter of frontlineReinforcements) {
              if (hunter.unitDef.category === 'melee' || hunter.unitDef.category === 'cavalry') {
                replacementFrontlineCount++;
              }
            }
            let replacementIndex = activeFrontlineCount;
            const totalFrontlineCount = activeFrontlineCount + replacementFrontlineCount;
            const huntRingPhase = getWildlifeHuntFallbackAngle(activeHuntTarget.id);
            for (const hunter of frontlineReinforcements) {
              if (hunter.unitDef.category !== 'melee' && hunter.unitDef.category !== 'cavalry') continue;
              hunter.wildlifeHuntApproachAngle = getWildlifeHuntPartySlotAngle(
                replacementIndex,
                Math.max(2, totalFrontlineCount),
                huntRingPhase,
              );
              hunter.wildlifeHuntApproachTargetNodeId = activeHuntTarget.id;
              hunter.targetResourceNodeId = activeHuntTarget.id;
              hunter.targetEntityId = undefined;
              hunter.targetBuildingId = undefined;
              hunter.targetX = undefined;
              hunter.targetZ = undefined;
              hunter.attackMoveGoal = null;
              hunter.waypoints = undefined;
              hunter.pathGoal = undefined;
              hunter.pathCooldown = 0;
              hunter.state = 'gathering';
              hunter.currentActionText = '🛡️ 補位保護圍獵隊';
              replacementIndex++;
            }
          }
        }
      }

      if (shouldAiOrganizeWildlifeHunt({
        gameTime: this.stats.gameDuration,
        food: aiRes.food,
        armyCount: aiArmy.length,
        availableHunters: availableHuntUnits.length,
        availableFrontlineHunters,
        enemyDistance: nearestEnemyDist,
        underAttack: underAttack === 1,
        hasActiveHuntParty,
      })) {
        let targetWildlife: ResourceNode | null = null;
        let targetScore = Number.POSITIVE_INFINITY;
        for (const node of this.resourceNodes) {
          if (
            !isDangerousWildlifeSubtype(node.subtype) ||
            !isWildlifeHuntTargetViable(node)
          ) continue;

          if (isWildlifeHuntNodeReservedByOtherFaction(
            node.id,
            aiId,
            this.aiWildlifeHuntReservationFactionScratch,
            this.aiWildlifeHuntContestedNodeScratch,
          )) continue;

          const distance = getDistance(anchorX, anchorZ, node.x, node.z);
          if (distance > 48) continue;
          if (!isWildlifeHuntLocationSafe(node.x, node.z, aiHostileUnits, aiHostileBuildings)) continue;

          const yieldBonus = Math.min(8, node.amount / 220);
          const largeGameBonus = node.subtype === 'aurochs' ? 2 : 0;
          const score = distance - yieldBonus - largeGameBonus;
          if (score < targetScore) {
            targetScore = score;
            targetWildlife = node;
          }
        }

        if (targetWildlife) {
          const huntingParty = selectNearestWildlifeHuntParty(
            availableHuntUnits,
            targetWildlife.x,
            targetWildlife.z,
            4,
            this.aiWildlifeHuntPartyScratch,
            2,
            1,
          );
          const animalName = targetWildlife.subtype === 'aurochs' ? '原牛' : '野豬';
          let meleeHunterCount = 0;
          for (const hunter of huntingParty) {
            if (canUnitUseWildlifeMeleeHuntSlot(hunter.unitDef.category)) meleeHunterCount++;
          }
          const huntRingPhase = getWildlifeHuntFallbackAngle(targetWildlife.id);
          let meleeHunterIndex = 0;
          for (const hunter of huntingParty) {
            if (canUnitUseWildlifeMeleeHuntSlot(hunter.unitDef.category)) {
              hunter.wildlifeHuntApproachAngle = getWildlifeHuntPartySlotAngle(
                meleeHunterIndex,
                meleeHunterCount,
                huntRingPhase,
              );
              hunter.wildlifeHuntApproachTargetNodeId = targetWildlife.id;
              meleeHunterIndex++;
            } else {
              hunter.wildlifeHuntApproachAngle = undefined;
              hunter.wildlifeHuntApproachTargetNodeId = undefined;
            }
            hunter.targetResourceNodeId = targetWildlife.id;
            hunter.targetEntityId = undefined;
            hunter.targetBuildingId = undefined;
            hunter.targetX = undefined;
            hunter.targetZ = undefined;
            hunter.attackMoveGoal = null;
            hunter.waypoints = undefined;
            hunter.pathGoal = undefined;
            hunter.pathCooldown = 0;
            hunter.state = 'gathering';
            hunter.currentActionText = `🐾 組隊圍獵${animalName}`;
          }
          recordWildlifeHuntNodeReservation(
            targetWildlife.id,
            aiId,
            this.aiWildlifeHuntReservationFactionScratch,
            this.aiWildlifeHuntContestedNodeScratch,
          );
        }
      }

      // 2. Dynamic Worker Allocation & Rebalancing.
      // Builders are excluded from the gatherer target; they are never reassigned from construction.
      const aiEconomicWorkers = this.aiEconomicWorkerScratch;
      aiEconomicWorkers.length = 0;
      for (const worker of aiActiveWorkers) {
        if (worker.state !== 'building') aiEconomicWorkers.push(worker);
      }

      // Sample net inventory flow over a stable window so the allocation reacts
      // to actual gains/spending, not just a single volatile stock snapshot.
      const economySampleTime = this.stats.gameDuration;
      let economyFlow = this.aiEconomyFlowByFaction.get(aiId);
      if (!economyFlow || economySampleTime < economyFlow.sampledAt) {
        economyFlow = {
          sampledAt: economySampleTime,
          resources: { ...aiRes },
          netRates: {},
        };
        this.aiEconomyFlowByFaction.set(aiId, economyFlow);
      } else if (economySampleTime - economyFlow.sampledAt >= AI_ECONOMY_FLOW_SAMPLE_INTERVAL_SECONDS) {
        const elapsedSeconds = economySampleTime - economyFlow.sampledAt;
        const netRates: Partial<Record<ResourceType, number>> = {};
        for (const type of ['food', 'wood', 'gold', 'stone'] as ResourceType[]) {
          netRates[type] = ((aiRes[type] - economyFlow.resources[type]) / elapsedSeconds) * 60;
        }
        economyFlow = {
          sampledAt: economySampleTime,
          resources: { ...aiRes },
          netRates,
        };
        this.aiEconomyFlowByFaction.set(aiId, economyFlow);
      }

      const desiredAlloc = computeAiWorkerAllocation(
        aiRes,
        aiEconomicWorkers.length,
        gatherFocus,
        aiAge,
        economyFlow.netRates
      );
      const activeCounts: Record<ResourceType, number> = { food: 0, wood: 0, gold: 0, stone: 0 };
      // The match-scoped ID index was rebuilt once above; do not materialize a
      // duplicate map for every AI faction on every economy decision.
      const resourceNodeById = this.resourceNodeLookupById;
      const nodeWorkerCounts = this.aiNodeWorkerCountScratch;
      nodeWorkerCounts.clear();
      const nodeGatherRateById = this.aiNodeGatherRateScratch;
      nodeGatherRateById.clear();
      const aiGatherTechs = this.getResearchedTechs(aiId);
      const aiHasStarOath = (this.starOathUntil[aiId] || 0) > this.simTime;
      for (const w of aiActiveWorkers) {
        if (w.state === 'returning_resource' && w.carryingResource) {
          activeCounts[w.carryingResource.type]++;
        } else if (w.state === 'gathering' && w.targetResourceNodeId) {
          const n = resourceNodeById.get(w.targetResourceNodeId);
          const isWaitingForCarcassSlot =
            !!n &&
            w.unitDef.category === 'worker' &&
            isWildlifeCarcassNode(n) &&
            w.wildlifeCarcassHarvestActive !== true;
          if (n && n.amount > 0 && !isWaitingForCarcassSlot) {
            activeCounts[n.resourceType]++;
            const resourceTechMultiplier = getCachedResourceGatherTechMultiplier(
              this.resourceGatherTechMultiplierCache,
              aiId,
              aiGatherTechs,
              n.resourceType,
            );
            const gatherRate = (w.unitDef.stats.gatherSpeed || 2) *
              getEffectiveGatherMultiplier(n, aiGatherTechs, aiHasStarOath, resourceTechMultiplier);
            nodeGatherRateById.set(
              n.id,
              (nodeGatherRateById.get(n.id) || 0) + gatherRate
            );
          }
        }

        if ((w.state === 'gathering' || w.state === 'returning_resource') && w.targetResourceNodeId) {
          const targetNode = resourceNodeById.get(w.targetResourceNodeId);
          if (targetNode && targetNode.amount > 0) {
            nodeWorkerCounts.set(targetNode.id, (nodeWorkerCounts.get(targetNode.id) || 0) + 1);
          }
        }
      }

      // Routine economy assignment excludes offshore fish and aggressive boars.
      // Build the ordered land-node and available-resource lists in one pass.
      const landNodes = this.aiLandResourceNodeScratch;
      landNodes.length = 0;
      const availableResourceTypes = this.aiAvailableResourceTypeScratch;
      availableResourceTypes.length = 0;
      const seenResourceTypes = this.aiAvailableResourceTypeSetScratch;
      seenResourceTypes.clear();
      for (const node of this.resourceNodes) {
        if (node.subtype === 'deep_fish' || isLiveDangerousWildlife(node)) continue;
        landNodes.push(node);
        if (node.amount > 0 && !seenResourceTypes.has(node.resourceType)) {
          seenResourceTypes.add(node.resourceType);
          availableResourceTypes.push(node.resourceType);
        }
      }
      const assignWorkerToType = (
        worker: UnitEntity,
        prefType: ResourceType,
        excludedNodeIds?: ReadonlySet<string>
      ): boolean => {
        const preferredRange = prefType === 'food' ? 38 : 36;
        const options = { assignedCounts: nodeWorkerCounts, excludedNodeIds };
        const node =
          this.findBestDeliveredResourceNode(worker, prefType, preferredRange, options) ||
          this.findBestDeliveredResourceNode(worker, prefType, 54, options) ||
          this.findBestDeliveredResourceNode(worker, prefType, Infinity, options);
        if (!node) return false;

        worker.targetResourceNodeId = node.id;
        worker.waypoints = undefined;
        worker.state = 'gathering';
        activeCounts[node.resourceType]++;
        nodeWorkerCounts.set(node.id, (nodeWorkerCounts.get(node.id) || 0) + 1);
        return true;
      };

      for (const w of aiEconomicWorkers) {
        if (w.state !== 'idle') continue;
        // Contest forward gold: if we are poor on gold, claim nodes closer to map center / contested
        if (aiRes.gold < 120 && activeCounts.gold < desiredAlloc.gold) {
          // Prefer somewhat forward mines (not only safest). A single-pass
          // maximum preserves stable tie order without allocating/sorting per worker.
          const forwardGold = selectBestForwardGoldNode(
            this.resourceNodes,
            anchorX,
            anchorZ,
            nodeWorkerCounts,
          );
          if (forwardGold && forwardGold.score > -30) {
            w.targetResourceNodeId = forwardGold.node.id;
            w.waypoints = undefined;
            w.state = 'gathering';
            activeCounts.gold++;
            nodeWorkerCounts.set(
              forwardGold.node.id,
              (nodeWorkerCounts.get(forwardGold.node.id) || 0) + 1
            );
            continue;
          }
        }
        const fallbackOrder = selectAiWorkerResourceFallbackOrder(
          activeCounts,
          desiredAlloc,
          availableResourceTypes,
          undefined,
          this.aiWorkerResourceFallbackScratch,
        );
        for (const resourceType of fallbackOrder) {
          if (assignWorkerToType(w, resourceType)) break;
        }
      }

      // Predict node depletion and move one safe gatherer before the group runs dry.
      // The selector is allocation-light and ignores deliveries, queued orders and hunts.
      const nodeRelocationReadyAt = this.aiNodeRelocationReadyAt.get(aiId) || 0;
      if (this.stats.gameDuration >= nodeRelocationReadyAt) {
        // The candidate scan is O(resource nodes × gatherers). Throttle even
        // when no node qualifies or no replacement is reachable, otherwise
        // the same broad scan repeats on every AI planning turn.
        this.aiNodeRelocationReadyAt.set(
          aiId,
          this.stats.gameDuration + AI_NODE_RELOCATION_RETRY_INTERVAL_SECONDS
        );
        const relocation = selectAiResourceNodeRelocation(
          this.resourceNodes,
          nodeGatherRateById,
          aiEconomicWorkers,
          12,
          resourceNodeById,
          this.aiNodeRelocationWorkerByNodeScratch,
        );
        if (relocation) {
          const { node: depletedNode, worker: relocatingWorker } = relocation;
          const replacementNode = this.findBestDeliveredResourceNode(
            relocatingWorker,
            depletedNode.resourceType,
            Infinity,
            {
              assignedCounts: nodeWorkerCounts,
              excludedNodeIds: new Set([depletedNode.id]),
            }
          );

          if (replacementNode) {
            const previousCount = nodeWorkerCounts.get(depletedNode.id) || 0;
            nodeWorkerCounts.set(depletedNode.id, Math.max(0, previousCount - 1));
            nodeWorkerCounts.set(
              replacementNode.id,
              (nodeWorkerCounts.get(replacementNode.id) || 0) + 1
            );
            relocatingWorker.targetResourceNodeId = replacementNode.id;
            relocatingWorker.waypoints = undefined;
            relocatingWorker.pathGoal = undefined;
            const replacementMeta = this.getResourceDisplayMeta(replacementNode);
            relocatingWorker.currentActionText = `${replacementMeta.icon} 資源將耗盡，轉往${replacementMeta.action}`;
          }
        }
      }

      // Gradually rebalance one gatherer per decision when a resource has a clear surplus
      // and another has a clear deficit. Carrying workers and builders keep their current task.
      const workerReassignment = selectAiWorkerReassignment(
        activeCounts,
        desiredAlloc,
        availableResourceTypes
      );
      const rebalanceReadyAt = this.aiWorkerRebalanceReadyAt.get(aiId) || 0;
      if (workerReassignment && this.stats.gameDuration >= rebalanceReadyAt) {
        const candidateIndex = selectAiWorkerReassignmentCandidateIndex(
          aiEconomicWorkers,
          workerReassignment.from,
          resourceNodeById,
          this.aiWorkerRebalanceCursorByFaction.get(aiId) || 0,
        );
        const reassignable = candidateIndex >= 0 ? aiEconomicWorkers[candidateIndex] : undefined;
        if (candidateIndex >= 0) {
          this.aiWorkerRebalanceCursorByFaction.set(
            aiId,
            (candidateIndex + 1) % Math.max(1, aiEconomicWorkers.length)
          );
        }
        if (reassignable && reassignable.targetResourceNodeId) {
          // Failed destination/path searches are throttled too; otherwise the
          // same worker can trigger another expensive route scan every AI turn.
          this.aiWorkerRebalanceReadyAt.set(
            aiId,
            this.stats.gameDuration + AI_WORKER_REBALANCE_INTERVAL_SECONDS
          );
          const previousNodeId = reassignable.targetResourceNodeId;
          activeCounts[workerReassignment.from]--;
          const previousCount = nodeWorkerCounts.get(previousNodeId) || 0;
          nodeWorkerCounts.set(previousNodeId, Math.max(0, previousCount - 1));

          let reassigned = assignWorkerToType(reassignable, workerReassignment.to);
          if (!reassigned) {
            // If the top-ranked resource has no reachable deposit, try the
            // next genuine deficit before restoring the worker's old assignment.
            const excludedResourceTypes = this.aiWorkerFallbackExcludedTypesScratch;
            excludedResourceTypes.clear();
            excludedResourceTypes.add(workerReassignment.to);
            const fallbackOrder = selectAiWorkerResourceFallbackOrder(
              activeCounts,
              desiredAlloc,
              availableResourceTypes,
              excludedResourceTypes,
              this.aiWorkerResourceFallbackScratch,
            );
            for (const resourceType of fallbackOrder) {
              if (assignWorkerToType(reassignable, resourceType)) {
                reassigned = true;
                break;
              }
            }
          }

          if (!reassigned) {
            // Failed destination searches must leave the old gatherer / node counts intact.
            activeCounts[workerReassignment.from]++;
            nodeWorkerCounts.set(previousNodeId, previousCount);
          }
        }
      }

      // 3. Base Expansion, Orphaned Construction Resume, Defenses & Landmark Age Advancement
      const ageUpReadiness = getAiAgeUpReadinessTargets(activeRules, aiAge, {
        minimumWorkers: aiAge === 1 ? 5 : aiAge === 2 ? 6 : aiAge === 3 ? 8 : Infinity,
        minimumGameTime: aiAge === 1 ? 35 : aiAge === 2 ? 90 : aiAge === 3 ? 180 : Infinity,
      });
      const nextAgeLandmark: LandmarkType | null =
        aiAge === 1 ? 'landmark_barracks' : aiAge === 2 ? 'landmark_citadel' : aiAge === 3 ? 'landmark_arsenal' : null;
      const nextAgeLandmarkActive = !!nextAgeLandmark && (
        !!this.landmarksByFaction[aiId]?.includes(nextAgeLandmark) ||
        aiBuildings.some((building) => building.buildingType === nextAgeLandmark)
      );
      const nextAgeCost = nextAgeLandmark && !nextAgeLandmarkActive
        ? DEFAULT_BUILDINGS[nextAgeLandmark].cost
        : null;
      const reserveFood = nextAgeCost?.food || 0;
      const reserveGold = nextAgeCost?.gold || 0;
      const startNextAgeLandmark = shouldAiStartNextAgeLandmark({
        age: aiAge,
        gameTime: this.stats.gameDuration,
        workerCount: aiWorkers.length,
        minimumWorkers: ageUpReadiness.minimumWorkers,
        minimumGameTime: ageUpReadiness.minimumGameTime,
        landmarkActive: nextAgeLandmarkActive,
        resources: aiRes,
        ageUpCost: nextAgeCost,
        underAttack,
      });

      const resumeCandidates = this.aiConstructionResumeCandidatesScratch;
      const resumeSelection = this.aiConstructionResumeSelectionScratch;
      let hasAnyBuildingInProgress = false;
      for (const inc of aiBuildings) {
        if (inc.isConstructed) continue;
        hasAnyBuildingInProgress = true;
        selectAiConstructionResumeWorkers(
          aiActiveWorkers,
          inc.id,
          inc.x,
          inc.z,
          resumeCandidates,
          resumeSelection,
        );
        if (resumeSelection.activeBuilderCount === 0 && aiActiveWorkers.length > 0) {
          // When a landmark can start now, keep one healthy worker uncommitted
          // so orphaned optional construction cannot consume the age-up builder.
          const reservedLandmarkBuilder = startNextAgeLandmark ? 1 : 0;
          const resumeWorkerLimit = Math.min(
            2,
            Math.max(0, resumeSelection.availableWorkerCount - reservedLandmarkBuilder)
          );
          for (let candidateIndex = 0; candidateIndex < resumeWorkerLimit; candidateIndex++) {
            const worker = resumeCandidates[candidateIndex];
            if (!worker) break;
            worker.targetBuildingId = inc.id;
            worker.targetResourceNodeId = undefined;
            worker.targetEntityId = undefined;
            worker.waypoints = undefined;
            worker.pathGoal = undefined;
            worker.state = 'building';
            worker.currentActionText = `🔨 復工建造${inc.buildingDef.name.split(' ')[0]}`;
          }
        }
        resumeCandidates.length = 0;
      }

      const hasDeepFish = this.resourceNodes.some((n) => n.amount > 0 && n.subtype === 'deep_fish');

      const needsHouse = aiPop.totalReserved >= Math.max(1, aiMaxPop - 1) && aiMaxPop < 90;

      const hasAvailableLandmarkBuilder = aiActiveWorkers.some(
        (worker) =>
          worker.hp > 0 &&
          worker.state !== 'building' &&
          worker.state !== 'returning_resource' &&
          worker.state !== 'garrisoning'
      );
      if (
        aiTC &&
        hasAnyBuildingInProgress &&
        startNextAgeLandmark &&
        nextAgeLandmark &&
        hasAvailableLandmarkBuilder
      ) {
        // A strategic age-up may proceed beside an optional structure. The existing
        // project keeps its builders; only a separate free worker is redirected.
        this.tryAiConstructBuilding(
          aiId,
          nextAgeLandmark,
          aiActiveWorkers,
          anchorX,
          anchorZ,
          toCenterAngle + 0.5
        );
      }
      if (aiTC && aiActiveWorkers.length > 0 && !hasAnyBuildingInProgress) {
        const buildCmd = plan.buildAction;
        if (needsHouse && aiRes.wood >= DEFAULT_BUILDINGS.house.cost.wood) {
          this.tryAiConstructBuilding(
            aiId,
            'house',
            aiActiveWorkers,
            anchorX,
            anchorZ,
            toCenterAngle + Math.PI * 0.55 + (aiBuildings.length % 5) * 0.35
          );
        } else if (startNextAgeLandmark && nextAgeLandmark) {
          // Age advancement is a strategic milestone, not just another build candidate.
          // Once the full cost and difficulty gate are met, do not let optional camps,
          // extra barracks or low-priority tech buildings consume the landmark window.
          this.tryAiConstructBuilding(
            aiId,
            nextAgeLandmark,
            aiActiveWorkers,
            anchorX,
            anchorZ,
            toCenterAngle + 0.5
          );
        } else if (
          buildCmd?.type === 'build' &&
          buildCmd.targetId &&
          aiCiv.buildableBuildings.includes(buildCmd.targetId as BuildingType) &&
          (!(DEFAULT_BUILDINGS[buildCmd.targetId as BuildingType]?.requiredAge) ||
            aiAge >= (DEFAULT_BUILDINGS[buildCmd.targetId as BuildingType]?.requiredAge || 1))
        ) {
          this.tryAiConstructBuilding(aiId, buildCmd.targetId as BuildingType, aiActiveWorkers, anchorX, anchorZ, toCenterAngle);
        } else if (aiBarracksList.length === 0 && aiWorkers.length >= 4 && aiRes.wood >= 150 && this.stats.gameDuration > 10) {
          this.tryAiConstructBuilding(aiId, 'barracks', aiActiveWorkers, anchorX, anchorZ, toCenterAngle + 0.25);
        } else if (aiAge >= 2 && !aiArcheryList.length && this.stats.gameDuration > 16) {
          this.tryAiConstructBuilding(aiId, 'archery_range', aiActiveWorkers, anchorX, anchorZ, toCenterAngle - 0.65);
        } else if (aiAge >= 2 && !aiStableList.length && this.stats.gameDuration > 24) {
          this.tryAiConstructBuilding(aiId, 'stable', aiActiveWorkers, anchorX, anchorZ, toCenterAngle + 0.35);
        } else if (aiAge >= 3 && !aiSiegeWorkshopList.length && this.stats.gameDuration > 55) {
          this.tryAiConstructBuilding(aiId, 'siege_workshop', aiActiveWorkers, anchorX, anchorZ, toCenterAngle - 0.85);
        } else if (!aiUniqueBldg && this.stats.gameDuration > 24) {
          this.tryAiConstructBuilding(aiId, aiCiv.uniqueBuildingType, aiActiveWorkers, anchorX, anchorZ, toCenterAngle + 0.75);
        } else {
          // Sustainable Farms when wild food nearby depletes, Shoreline Docks for deep fish, & fortifications starting Age I
          let nearbyWildFood = 0;
          for (const node of landNodes) {
            if (
              node.amount > 0 &&
              node.resourceType === 'food' &&
              node.subtype !== 'farm' &&
              isWithinRadius2D(anchorX, anchorZ, node.x, node.z, 28)
            ) {
              nearbyWildFood++;
            }
          }
          const aiFarms = aiFarmCount;
          const aiTowers = aiTowerCount;
          const aiCastles = aiCastleCount;
          const aiLumberCamps = aiLumberCampCount;
          const aiMiningCamps = aiMiningCampCount;
          const woodCampNode =
            aiLumberCamps === 0 && aiRes.wood >= 140 && this.stats.gameDuration > 45
              ? selectNearestResourceCampNode(landNodes, 'lumber_camp', anchorX, anchorZ, 15, 36)
              : null;
          const mineCampNode =
            aiMiningCamps === 0 && aiRes.wood >= 140 && this.stats.gameDuration > 55
              ? selectNearestResourceCampNode(landNodes, 'mining_camp', anchorX, anchorZ, 15, 38)
              : null;

          if (hasDeepFish && aiDocks.length === 0 && aiWorkers.length >= 5 && aiRes.wood >= 150 && this.stats.gameDuration > 28) {
            this.tryAiConstructBuilding(aiId, 'dock', aiActiveWorkers, anchorX, anchorZ, toCenterAngle, 14, 54);
          } else if (nearbyWildFood < 2 && aiFarms < 4 && aiRes.wood >= 60) {
            this.tryAiConstructBuilding(aiId, 'farm', aiActiveWorkers, anchorX, anchorZ, toCenterAngle + Math.PI * 0.8);
          } else if (
            aiAge >= 1 &&
            aiTowers < (participant.aiPersonality === 'defensive' ? 4 : 2) &&
            aiRes.wood >= 100 &&
            aiRes.stone >= 35 &&
            this.stats.gameDuration > 30
          ) {
            this.tryAiConstructBuilding(aiId, 'tower', aiActiveWorkers, anchorX, anchorZ, toCenterAngle);
          } else if (aiAge >= 3 && aiCastles === 0 && aiRes.stone >= 650 && aiRes.wood >= 200) {
            this.tryAiConstructBuilding(aiId, 'castle', aiActiveWorkers, anchorX, anchorZ, toCenterAngle + 0.15);
          } else if (aiArmy.length >= 6 && aiBarracksList.length < 2 && aiRes.wood >= 220) {
            this.tryAiConstructBuilding(aiId, 'barracks', aiActiveWorkers, anchorX, anchorZ, toCenterAngle + 0.25);
          } else if (woodCampNode) {
            if (this.tryAiConstructBuilding(aiId, 'lumber_camp', aiActiveWorkers, woodCampNode.x, woodCampNode.z)) {
              this.aiCampPlacementReadyAt.set(aiId, this.stats.gameDuration + 45);
            }
          } else if (mineCampNode) {
            if (this.tryAiConstructBuilding(aiId, 'mining_camp', aiActiveWorkers, mineCampNode.x, mineCampNode.z)) {
              this.aiCampPlacementReadyAt.set(aiId, this.stats.gameDuration + 45);
            }
          } else if (
            aiRes.wood >= 140 &&
            aiWorkers.length >= 6 &&
            this.stats.gameDuration >= (this.aiCampPlacementReadyAt.get(aiId) || 0)
          ) {
            // Add camps only when a sustained gatherer cluster can repay its route savings.
            // Reuse pair/profile records and all temporary collections; the former
            // flatMap/filter/map/reduce pipeline allocated a fresh set for each AI turn.
            const assignedGatherers = this.aiAssignedGatherersScratch;
            assignedGatherers.length = 0;
            let assignedGathererCount = 0;
            for (const worker of aiEconomicWorkers) {
              if (worker.state !== 'gathering' || !worker.targetResourceNodeId) continue;
              const node = resourceNodeById.get(worker.targetResourceNodeId);
              if (!node || node.amount <= 0 ||
                (node.resourceType !== 'wood' && node.resourceType !== 'gold' && node.resourceType !== 'stone')) continue;
              let entry = this.aiAssignedGathererEntryPool[assignedGathererCount];
              if (!entry) {
                entry = { worker, node };
                this.aiAssignedGathererEntryPool[assignedGathererCount] = entry;
              } else {
                entry.worker = worker;
                entry.node = node;
              }
              assignedGatherers.push(entry);
              assignedGathererCount++;
            }

            const processedClusters = this.aiCampProcessedClustersScratch;
            processedClusters.clear();
            let bestCamp: {
              buildingType: 'lumber_camp' | 'mining_camp';
              centerX: number;
              centerZ: number;
              angle: number;
              score: number;
            } | null = null;

            // Keep Map insertion/overwrite behavior, sort order and top-eight cap identical.
            const seedByNodeId = this.aiCampCandidateSeedByNodeScratch;
            seedByNodeId.clear();
            for (const entry of assignedGatherers) seedByNodeId.set(entry.node.id, entry);
            const candidateSeeds = this.aiCampCandidateSeedsScratch;
            candidateSeeds.length = 0;
            for (const entry of seedByNodeId.values()) candidateSeeds.push(entry);
            candidateSeeds.sort((a, b) =>
              (nodeWorkerCounts.get(b.node.id) || 0) - (nodeWorkerCounts.get(a.node.id) || 0) ||
              b.node.amount - a.node.amount ||
              a.node.id.localeCompare(b.node.id)
            );
            if (candidateSeeds.length > 8) candidateSeeds.length = 8;

            const cluster = this.aiCampClusterGatherersScratch;
            const nodeIds = this.aiCampClusterNodeIdsScratch;
            const nodeIdSet = this.aiCampClusterNodeIdSetScratch;
            const profiles = this.aiCampGathererProfilesScratch;
            const profilePool = this.aiCampGathererProfilePool;
            for (const seed of candidateSeeds) {
              cluster.length = 0;
              nodeIds.length = 0;
              nodeIdSet.clear();
              let sumX = 0;
              let sumZ = 0;
              for (const entry of assignedGatherers) {
                if (
                  entry.node.resourceType !== seed.node.resourceType ||
                  !isWithinRadius2D(seed.node.x, seed.node.z, entry.node.x, entry.node.z, 13)
                ) continue;
                cluster.push(entry);
                sumX += entry.node.x;
                sumZ += entry.node.z;
                if (!nodeIdSet.has(entry.node.id)) {
                  nodeIdSet.add(entry.node.id);
                  nodeIds.push(entry.node.id);
                }
              }
              if (cluster.length < 3) continue;
              nodeIds.sort();
              const clusterKey = nodeIds.join('|');
              if (processedClusters.has(clusterKey)) continue;
              processedClusters.add(clusterKey);

              let totalNodeAmount = 0;
              for (const nodeId of nodeIds) {
                totalNodeAmount += Math.max(0, resourceNodeById.get(nodeId)?.amount || 0);
              }
              const centerX = sumX / cluster.length;
              const centerZ = sumZ / cluster.length;
              const buildingType = seed.node.resourceType === 'wood' ? 'lumber_camp' : 'mining_camp';
              const hasNearbyCamp = aiBuildings.some((building) =>
                building.buildingType === buildingType &&
                isWithinRadius2D(centerX, centerZ, building.x, building.z, 14)
              );
              if (hasNearbyCamp) continue;

              const angle = Math.atan2(anchorZ - centerZ, anchorX - centerX);
              const spot = this.findSafeAiBuildSpot(centerX, centerZ, buildingType, angle, 5, 11);
              if (!spot) continue;

              profiles.length = 0;
              let profileCount = 0;
              for (const { worker, node } of cluster) {
                const currentTravelDistance = this.estimateResourceDeliveryTravelDistance(aiId, worker, node);
                if (currentTravelDistance === null) continue;
                let profile = profilePool[profileCount];
                if (!profile) {
                  profile = {
                    gatherPerSecond: 0,
                    carryCapacity: 0,
                    moveSpeed: 0,
                    currentTravelDistance: 0,
                    proposedTravelDistance: 0,
                  };
                  profilePool[profileCount] = profile;
                }
                profile.gatherPerSecond = (worker.unitDef.stats.gatherSpeed || 2) *
                  getEffectiveGatherMultiplier(
                    node,
                    aiGatherTechs,
                    aiHasStarOath,
                    getCachedResourceGatherTechMultiplier(
                      this.resourceGatherTechMultiplierCache,
                      aiId,
                      aiGatherTechs,
                      node.resourceType,
                    ),
                  );
                profile.carryCapacity = worker.unitDef.stats.carryCapacity;
                profile.moveSpeed = worker.unitDef.stats.speed;
                profile.currentTravelDistance = currentTravelDistance;
                profile.proposedTravelDistance = Math.max(2, getDistance(node.x, node.z, spot.x, spot.z) - 4.5);
                profiles.push(profile);
                profileCount++;
              }
              const payback = estimateAiResourceCampPaybackSeconds({
                resourceType: seed.node.resourceType,
                totalNodeAmount,
                gatherers: profiles,
                woodCost: DEFAULT_BUILDINGS[buildingType].cost.wood,
                minimumGatherers: 3,
                minimumDistanceSaved: 8,
                maximumPaybackSeconds: 180,
              });
              if (payback === null) continue;
              let savedTravelDistance = 0;
              for (const profile of profiles) {
                savedTravelDistance += profile.currentTravelDistance - profile.proposedTravelDistance;
              }
              const score = savedTravelDistance - payback * 0.2;
              if (!bestCamp || score > bestCamp.score) bestCamp = { buildingType, centerX, centerZ, angle, score };
            }

            if (bestCamp && this.tryAiConstructBuilding(
              aiId, bestCamp.buildingType, aiActiveWorkers,
              bestCamp.centerX, bestCamp.centerZ, bestCamp.angle, 5, 11
            )) {
              this.aiCampPlacementReadyAt.set(aiId, this.stats.gameDuration + 45);
            }
          }
        }
      }

      // 4. Context-aware counter-tech & economic research from surplus resources (never spend landmark reserve).
      const researched = this.getResearchedTechs(aiId);
      // The landmark reserve was resolved before the build planner so age-up can win the construction queue.
      const enemyComposition = {
        melee: 0,
        ranged: 0,
        cavalry: 0,
        siege: 0,
        fortificationCount: 0,
      };
      for (const u of aiHostileUnits) {
        if (u.hp <= 0) continue;
        if (u.unitDef.category === 'melee') enemyComposition.melee++;
        else if (u.unitDef.category === 'ranged') enemyComposition.ranged++;
        else if (u.unitDef.category === 'cavalry') enemyComposition.cavalry++;
        else if (u.unitDef.category === 'siege') enemyComposition.siege++;
      }
      for (const eb of aiHostileBuildings) {
        if (eb.hp <= 0) continue;
        if (eb.buildingType === 'tower' || eb.buildingType === 'castle' || eb.buildingType === 'wall') {
          enemyComposition.fortificationCount++;
        }
      }
      // Mandatory Age II field engineering gets first access to an idle barracks.
      // Otherwise optional tech scoring could repeatedly occupy the only barracks queue.
      const fieldEngineeringTech = findTechDef(FIELD_RAM_TECH_ID);
      const fieldResearchHall = aiBarracksList.find((b) => b.isConstructed && !b.activeTechId);
      const fieldEngineeringReady = !!fieldEngineeringTech && shouldPrioritizeAiFieldEngineering({
        age: aiAge,
        researched: researched.includes(FIELD_RAM_TECH_ID),
        researchInProgress: aiBuildings.some((b) => b.activeTechId === FIELD_RAM_TECH_ID),
        meleeUnitCount: aliveMeleeArmyCount,
        hasAvailableBarracks: !!fieldResearchHall,
        prerequisitesMet: !!fieldEngineeringTech && canResearchTech(fieldEngineeringTech, researched, aiAge as AgeLevel).ok,
        resources: aiRes,
        reserveFood,
        reserveGold,
        techCost: fieldEngineeringTech?.cost || { food: 0, wood: 0, gold: 0, stone: 0 },
      });
      if (fieldEngineeringReady && fieldEngineeringTech && fieldResearchHall) {
        this.startResearch(fieldResearchHall.id, fieldEngineeringTech.id);
      }

      const techCandidates: Array<{ buildingId: string; tech: TechDefinition }> = [];
      for (const b of aiBuildings) {
        if (!b.isConstructed || b.activeTechId) continue;
        const techs = getAvailableTechsForBuilding(b.buildingType, aiCiv.id, researched, aiAge as AgeLevel);
        for (const tech of techs) {
          techCandidates.push({ buildingId: b.id, tech });
        }
      }
      const chosenTech = evaluateAiTechChoice(techCandidates, {
        resources: aiRes,
        reserveFood,
        reserveGold,
        age: aiAge,
        workerCount: aiWorkers.length,
        aiPersonality: participant.aiPersonality,
        ownComposition: ownTechComposition,
        enemyComposition,
      });
      if (chosenTech) {
        this.startResearch(chosenTech.buildingId, chosenTech.tech.id);
      }

      const aiHasRam = hasAliveBatteringRam;
      const aiRamBuilders: UnitEntity[] = [];
      for (const unit of aiArmy) {
        if (unit.unitDef.category !== 'melee' || (unit.state !== 'idle' && unit.state !== 'moving')) {
          continue;
        }
        aiRamBuilders.push(unit);
        if (aiRamBuilders.length === 4) break;
      }
      if (
        aiAge >= 2 &&
        !aiHasRam &&
        this.getResearchedTechs(aiId).includes(FIELD_RAM_TECH_ID) &&
        aiRamBuilders.length >= 4
      ) {
        this.beginFieldRamAssembly(aiId, aiRamBuilders, false);
      }

      // 5. Reserve the exact landmark cost before optional military production.
      const savingForAgeUp = shouldAiSaveForNextAge({
        age: aiAge,
        gameTime: this.stats.gameDuration,
        workerCount: aiWorkers.length,
        minimumWorkers: ageUpReadiness.minimumWorkers,
        minimumGameTime: ageUpReadiness.minimumGameTime,
        landmarkActive: nextAgeLandmarkActive,
        resources: aiRes,
        ageUpCost: nextAgeCost,
      });
      // Derive the worker cap and next-age workforce target from the active
      // personality's own AI rules, rather than maintaining a second set of
      // hard-coded difficulty values here.
      const workerTrainRule = activeRules.find(
        (rule) =>
          rule.enabled &&
          rule.action.type === 'train_unit' &&
          (!rule.action.targetId || rule.action.targetId === 'villager' || rule.action.targetId === aiCiv.workerUnitId) &&
          rule.conditions.some((condition) => condition.field === 'workerCount' && condition.operator === '<')
      );
      const workerProductionCap =
        workerTrainRule?.conditions.find(
          (condition) => condition.field === 'workerCount' && condition.operator === '<'
        )?.value ?? 12;
      const minimumWorkersForAgeUp = ageUpReadiness.minimumWorkers;
      let queuedWorkerCount = 0;
      for (const building of aiBuildings) {
        for (const queuedUnitId of building.queue) {
          if (queuedUnitId === aiCiv.workerUnitId) queuedWorkerCount++;
        }
      }
      const aiWorkerDefinition = this.findUnitDef(aiCiv.workerUnitId, aiId);

      if (aiPop.totalReserved < aiMaxPop) {
        const readyDock = aiDocks.find((d) => d.isConstructed && d.queue.length < 2);
        if (hasDeepFish && readyDock && aiNavalBoats.length < 2 && aiRes.wood >= 75) {
          this.trainUnit(readyDock.id, 'fishing_boat');
        }

        for (const trainAct of plan.trainActions) {
          const targetId = trainAct.targetId || 'villager';
          const isVillagerTrain = targetId === 'villager' || targetId === aiCiv.workerUnitId;
          if (isVillagerTrain) {
            if (
              !aiWorkerDefinition ||
              !shouldAiQueueWorker({
                workerCount: aiWorkers.length,
                queuedWorkerCount,
                workerCap: workerProductionCap,
                resources: aiRes,
                workerCost: aiWorkerDefinition.stats.cost,
                ageUpReserve: {
                  food: reserveFood,
                  wood: 0,
                  gold: reserveGold,
                  stone: 0,
                },
                minimumWorkersForAgeUp,
              })
            ) {
              continue;
            }
          } else {
            const isSupportVessel = targetId === 'transport_boat' || targetId === 'fishing_boat';
            const deferMilitaryForAgeUp = !isSupportVessel &&
              shouldAiDeferOptionalMilitaryProduction({
                savingForAgeUp,
                armyCount: committedMilitaryCount,
                underAttack,
              });
            if (
              deferMilitaryForAgeUp ||
              (!isSupportVessel &&
                !shouldAiQueueMilitaryUnit(committedMilitaryCount, 0, maximumArmyCount))
            ) {
              continue;
            }
          }
          const queued = this.resolveAiTrainRequest(aiId, aiCiv, targetId, aiBuildings, aiUnits);
          if (queued) {
            if (isVillagerTrain) {
              queuedWorkerCount++;
            } else if (targetId !== 'transport_boat' && targetId !== 'fishing_boat') {
              committedMilitaryCount++;
            }
          }
        }
      }


      const combatCmd = plan.combatAction;
      const siegePushEnabled =
        !!combatCmd &&
        (combatCmd.type === 'cluster_attack' || combatCmd.type === 'attack_player') &&
        personality !== 'defensive' &&
        personality !== 'easy' &&
        aiAge >= 2 &&
        aiArmy.length >= (personality === 'hard' ? 4 : 5) &&
        this.stats.gameDuration > (personality === 'hard' ? 70 : 100);
      const siegeUnits = siegePushEnabled ? aiSiegeArmy : [];
      const enemyTc = siegePushEnabled
        ? aiHostileBuildings.find(
            (building) => building.hp > 0 && building.isConstructed && building.buildingType === 'town_center',
          ) || null
        : null;
      const siegeEscortAssignments = enemyTc && siegeUnits.length > 0
        ? selectSiegeEscortAssignments(
            siegeUnits,
            aiArmy,
            Math.min(4, Math.max(2, siegeUnits.length * 2)),
          )
        : [];
      const assignedEscortIds = new Set(siegeEscortAssignments.map((assignment) => assignment.escort.id));

      // Release escorts whose siege engine died, whose target changed, or whose army
      // stopped pushing. They rejoin the regular combat plan in this same AI tick.
      for (const unit of aiArmy) {
        if (!unit.siegeEscortTargetId || assignedEscortIds.has(unit.id)) continue;
        unit.siegeEscortTargetId = undefined;
        if (unit.currentActionText?.startsWith('攻城護衛')) {
          this.clearFormationMovement(unit);
          unit.targetEntityId = undefined;
          unit.targetX = undefined;
          unit.targetZ = undefined;
          unit.attackMoveGoal = null;
          unit.waypoints = undefined;
          unit.pathGoal = undefined;
          unit.state = 'idle';
          unit.currentActionText = '💤 待命中 (閒置)';
        }
      }

      if (enemyTc && siegeUnits.length > 0) {
        for (const siege of siegeUnits) {
          if (
            siege.state !== 'attacking' ||
            siege.targetEntityId !== enemyTc.id ||
            !siege.attackMoveGoal ||
            isBeyondRadius2D(siege.attackMoveGoal.x, siege.attackMoveGoal.z, enemyTc.x, enemyTc.z, 2)
          ) {
            siege.targetEntityId = enemyTc.id;
            siege.attackMoveGoal = { x: enemyTc.x, z: enemyTc.z };
            siege.waypoints = undefined;
            siege.state = 'attacking';
            siege.currentActionText = '攻城推進';
          }
        }

        const siegeById = new Map(siegeUnits.map((siege) => [siege.id, siege] as const));
        for (const { escort, siegeId, slotIndex } of siegeEscortAssignments) {
          const siege = siegeById.get(siegeId);
          if (!siege) continue;
          escort.siegeEscortTargetId = siege.id;
          const toObjectiveX = enemyTc.x - siege.x;
          const toObjectiveZ = enemyTc.z - siege.z;
          const objectiveLength = Math.hypot(toObjectiveX, toObjectiveZ) || 1;
          const dirX = toObjectiveX / objectiveLength;
          const dirZ = toObjectiveZ / objectiveLength;
          const sideX = -dirZ;
          const sideZ = dirX;
          const side = slotIndex % 2 === 0 ? -1 : 1;
          const rank = Math.floor(slotIndex / 2);
          const lateral = side * (3.2 + rank * 1.8);
          const followX = Math.max(-84, Math.min(84, siege.x - dirX * 5.5 + sideX * lateral));
          const followZ = Math.max(-84, Math.min(84, siege.z - dirZ * 5.5 + sideZ * lateral));
          const followGoal = { x: followX, z: followZ };
          const nearbyThreat = this.selectNearbyCombatTarget(escort, 12, false);

          this.clearFormationMovement(escort);
          escort.attackMoveGoal = followGoal;
          if (nearbyThreat) {
            if (escort.state !== 'attacking' || escort.targetEntityId !== nearbyThreat.id) {
              escort.targetEntityId = nearbyThreat.id;
              escort.waypoints = undefined;
              escort.pathGoal = undefined;
              escort.state = 'attacking';
            }
            escort.currentActionText = '攻城護衛 · 截擊';
            continue;
          }

          if (isBeyondRadius2D(escort.x, escort.z, followX, followZ, 2.2)) {
            const goalChanged =
              escort.targetX === undefined ||
              escort.targetZ === undefined ||
              isBeyondRadius2D(escort.targetX, escort.targetZ, followX, followZ, 1.5);
            if (escort.state !== 'moving' || goalChanged || escort.targetEntityId) {
              escort.targetEntityId = undefined;
              escort.targetX = followX;
              escort.targetZ = followZ;
              escort.waypoints = undefined;
              escort.pathGoal = undefined;
              escort.pathCooldown = 0;
              escort.state = 'moving';
            }
            escort.currentActionText = '攻城護衛 · 跟進';
          } else {
            escort.targetEntityId = undefined;
            escort.targetX = undefined;
            escort.targetZ = undefined;
            escort.waypoints = undefined;
            escort.state = 'idle';
            escort.currentActionText = '攻城護衛 · 護衛位置';
          }
        }
      }

      // 6. Execute Tactical Combat Actions (Defend, Rally/Patrol, 1v1 Counter & Cluster Push)
      if (!combatCmd || aiArmy.length === 0) continue;

      // A previous step of this same AI decision may have added a building.
      // This guard is cheap on a stable roster and refreshes either index only
      // when the backing array identity or membership count actually changed.
      this.rebuildCombatEntityLookups();
      // Reuse match-scoped indexes rather than copying every unit and building
      // into new Maps and tuple arrays on each AI combat decision.
      const combatUnitById = this.combatUnitLookupById;
      const combatBuildingById = this.combatBuildingLookupById;

      if (combatCmd.type === 'defend_base' || combatCmd.type === 'retreat_to_base') {
        const defendAnchor = { x: anchorX, z: anchorZ, radius: 26 };
        const baseClusterTarget = selectClusterFocusTarget(aiArmy, this.units, this.buildings, {
          maxEnemyRangeFromCentroid: 40,
          defendAnchor,
        });
        const activeThreat = baseThreat && nearestEnemyDist <= 28 ? baseThreat : null;

        aiArmy.forEach((unit, idx) => {
          if (unit.siegeEscortTargetId) return;
          const targetContext = {
            defendAnchor,
            clusterFocusTargetId: baseClusterTarget?.id,
            maxSearchRange: 30,
          };
          const bestTarget =
            this.selectNearbyCombatTarget(unit, targetContext.maxSearchRange || 30, false, targetContext) || activeThreat;

          if (bestTarget) {
            const currentTarget =
              (unit.targetEntityId ? combatUnitById.get(unit.targetEntityId) : undefined) ||
              (unit.targetEntityId ? combatBuildingById.get(unit.targetEntityId) : undefined) ||
              null;
            const needsRetarget = shouldSwitchCombatTarget(
              unit,
              currentTarget,
              bestTarget,
              this.units,
              { defendAnchor, maxSearchRange: targetContext.maxSearchRange },
              18
            );
            const needsAnchorSync =
              !unit.attackMoveGoal ||
              isBeyondRadius2D(unit.attackMoveGoal.x, unit.attackMoveGoal.z, anchorX, anchorZ, 1);
            if (unit.state !== 'attacking' || needsRetarget || needsAnchorSync) {
              unit.targetEntityId = bestTarget.id;
              unit.attackMoveGoal = { x: anchorX, z: anchorZ };
              unit.waypoints = undefined;
              unit.state = 'attacking';
            }
          } else {
            // Stable, deterministic defensive arc slots prevent every AI tick from issuing a new random path.
            const centeredIndex = idx - (aiArmy.length - 1) / 2;
            const guardAngle = toCenterAngle + centeredIndex * 0.13;
            const gx = Math.max(-84, Math.min(84, anchorX + Math.cos(guardAngle) * 8));
            const gz = Math.max(-84, Math.min(84, anchorZ + Math.sin(guardAngle) * 8));
            const guardGoalChanged =
              unit.targetX === undefined ||
              unit.targetZ === undefined ||
              isBeyondRadius2D(unit.targetX, unit.targetZ, gx, gz, 1.5);
            if (
              (isBeyondRadius2D(unit.x, unit.z, anchorX, anchorZ, 13) || unit.state === 'idle') &&
              (unit.state !== 'moving' || guardGoalChanged)
            ) {
              unit.targetX = gx;
              unit.targetZ = gz;
              unit.targetEntityId = undefined;
              unit.attackMoveGoal = { x: gx, z: gz };
              unit.waypoints = undefined;
              unit.state = 'moving';
            }
          }
        });
      } else if (combatCmd.type === 'patrol_mid') {
        // Stage a cohesive forward guard group 36% toward map center (not wandering solo into enemy TC!)
        const stageX = anchorX * 0.62;
        const stageZ = anchorZ * 0.62;
        const cols = Math.max(2, Math.ceil(Math.sqrt(aiArmy.length)));

        aiArmy.forEach((unit, idx) => {
          if (unit.siegeEscortTargetId) return;
          if (unit.state === 'idle') {
            const nearbyEnemy = this.selectNearbyCombatTarget(unit, 14, false);
            if (nearbyEnemy) {
              unit.targetEntityId = nearbyEnemy.id;
              unit.waypoints = undefined;
              unit.state = 'attacking';
            } else if (isBeyondRadius2D(unit.x, unit.z, stageX, stageZ, 7.5)) {
              const row = Math.floor(idx / cols);
              const col = idx % cols;
              const gx = Math.max(-84, Math.min(84, stageX + (col - (cols - 1) / 2) * 2.2));
              const gz = Math.max(-84, Math.min(84, stageZ + (row - 1) * 2.2));
              unit.targetX = gx;
              unit.targetZ = gz;
              unit.attackMoveGoal = { x: gx, z: gz };
              unit.waypoints = undefined;
              unit.state = 'moving';
            }
          }
        });
      } else if (combatCmd.type === 'cluster_attack' || combatCmd.type === 'attack_player') {
        const enemyTc =
          aiHostileBuildings.find(
            (building) => building.hp > 0 && building.isConstructed && building.buildingType === 'town_center',
          ) || null;
        const stronghold =
          enemyTc ||
          findClosestEnemy(anchorX, anchorZ, aiId, aiHostileBuildings, Infinity, aiTeam) ||
          findClosestEnemy(anchorX, anchorZ, aiId, aiHostileUnits, Infinity, aiTeam);

        if (stronghold) {
          const strikeUnits = this.aiStrikeUnitScratch;
          strikeUnits.length = 0;
          for (const unit of aiArmy) {
            if (
              !unit.siegeEscortTargetId &&
              unit.currentActionText !== '奪取據點' &&
              unit.currentActionText !== '礦區警戒' &&
              (unit.state === 'idle' || unit.state === 'moving' || unit.state === 'attacking')
            ) strikeUnits.push(unit);
          }

          // Preferred soft targets: exposed enemy villagers. Their IDs already
          // resolve through the match-scoped unit index; no second worker Map is needed.
          const exposedWorkers = aiHostileWorkers;
          const exposedWorkerById = combatUnitById;
          const raiderUnits = this.aiRaiderUnitScratch;
          raiderUnits.length = 0;
          for (let index = 0; index < strikeUnits.length; index++) {
            const unit = strikeUnits[index];
            if (
              unit.unitDef.category === 'cavalry' ||
              index % 3 === 0 ||
              unit.unitDef.stats.speed >= 3.6
            ) raiderUnits.push(unit);
          }
          const raidTargetByUnit = this.aiRaidTargetByUnitScratch;
          raidTargetByUnit.clear();
          const raidAssignments = assignRaidTargets(
            raiderUnits,
            exposedWorkers,
            2,
            this.aiRaidTargetAssignmentScratch,
          );
          for (const assignment of raidAssignments) {
            raidTargetByUnit.set(assignment.raiderId, assignment.targetId);
          }

          // Choose the nearest economic target in one pass. Sorting a filtered copy
          // used repeated square roots and temporary score records for a single winner.
          let ecoBuilding: BuildingEntity | null = null;
          let nearestEcoBuildingDistanceSquared = Number.POSITIVE_INFINITY;
          for (const building of aiHostileBuildings) {
            if (
              building.hp <= 0 ||
              !building.isConstructed ||
              (building.buildingType !== 'farm' &&
                building.buildingType !== 'dock' &&
                building.buildingType !== 'mining_camp' &&
                building.buildingType !== 'lumber_camp')
            ) continue;
            const dx = building.x - anchorX;
            const dz = building.z - anchorZ;
            const distanceSquared = dx * dx + dz * dz;
            if (distanceSquared < nearestEcoBuildingDistanceSquared) {
              nearestEcoBuildingDistanceSquared = distanceSquared;
              ecoBuilding = building;
            }
          }

          const clusterTarget =
            strikeUnits.length > 0
              ? this.selectNearbyClusterFocusTarget(strikeUnits, 32)
              : null;
          // Keep the main ranged line on one high-value target. Raiding units
          // are excluded so their worker-harassment orders remain independent.
          const rangedStrikeUnits = this.aiRangedStrikeUnitScratch;
          rangedStrikeUnits.length = 0;
          for (let index = 0; index < strikeUnits.length; index++) {
            const unit = strikeUnits[index];
            if (
              unit.unitDef.category === 'ranged' &&
              index % 3 !== 0 &&
              unit.unitDef.stats.speed < 3.6
            ) rangedStrikeUnits.push(unit);
          }
          const rangedFocusTarget =
            rangedStrikeUnits.length >= 2
              ? this.selectNearbyClusterFocusTarget(rangedStrikeUnits, 32)
              : null;

          const goalX = stronghold.x;
          const goalZ = stronghold.z;
          const formationGroupId = `ai:${aiId}:${combatCmd.type}:${stronghold.id}`;
          const existingFormationMember = strikeUnits.find(
            (unit) =>
              unit.formationGroupId === formationGroupId &&
              unit.formationOrderOrigin &&
              unit.formationOrderGoal &&
              isWithinRadius2D(unit.formationOrderGoal.x, unit.formationOrderGoal.z, goalX, goalZ, 2),
          );
          const formationOrigin = existingFormationMember?.formationOrderOrigin || {
            x: strikeUnits.reduce((sum, unit) => sum + unit.x, 0) / Math.max(1, strikeUnits.length),
            z: strikeUnits.reduce((sum, unit) => sum + unit.z, 0) / Math.max(1, strikeUnits.length),
          };
          const formationSlots = this.aiCombatFormationSlotByUnitIdScratch;
          formationSlots.clear();
          const formationSlotEntries = layoutCombatFormation(
            strikeUnits,
            { x: goalX, z: goalZ },
            84,
            this.aiCombatFormationLayoutScratch,
          );
          for (const entry of formationSlotEntries) {
            formationSlots.set(entry.unitId, entry);
          }

          strikeUnits.forEach((unit) => {
            if (unit.unitDef.category !== 'worker') {
              if (
                unit.formationGroupId !== formationGroupId ||
                !unit.formationOrderGoal ||
                isBeyondRadius2D(unit.formationOrderGoal.x, unit.formationOrderGoal.z, goalX, goalZ, 2)
              ) {
                this.assignFormationMovement(unit, formationGroupId, formationOrigin, { x: goalX, z: goalZ });
              }
            } else {
              this.clearFormationMovement(unit);
            }
          });

          strikeUnits.forEach((unit, idx) => {
            const slot = formationSlots.get(unit.id);
            const currentFormationTarget =
              (unit.targetEntityId ? combatUnitById.get(unit.targetEntityId) : undefined) ||
              (unit.targetEntityId ? combatBuildingById.get(unit.targetEntityId) : undefined) ||
              null;
            const targetIsNear =
              !!currentFormationTarget &&
              currentFormationTarget.hp > 0 &&
              isWithinRadius2D(unit.x, unit.z, currentFormationTarget.x, currentFormationTarget.z,
                Math.max(13, Math.min(24, unit.unitDef.stats.range + 2)));
            const slotNotReached = !!slot && isBeyondRadius2D(unit.x, unit.z, slot.x, slot.z, 1.8);

            // Keep an active target when it is within the unit's engagement envelope; otherwise stage into the role lane.
            if (slotNotReached && !targetIsNear) {
              const slotChanged =
                unit.targetX === undefined ||
                unit.targetZ === undefined ||
                isBeyondRadius2D(unit.targetX, unit.targetZ, slot.x, slot.z, 1.5);
              const formationGoalChanged =
                !unit.attackMoveGoal ||
                isBeyondRadius2D(unit.attackMoveGoal.x, unit.attackMoveGoal.z, slot.x, slot.z, 1.5);
              const shouldStage =
                unit.state !== 'moving' ||
                slotChanged ||
                formationGoalChanged ||
                !unit.currentActionText?.startsWith('陣型推進');
              if (shouldStage) {
                unit.targetEntityId = undefined;
                unit.targetX = slot.x;
                unit.targetZ = slot.z;
                // Keep the attack-move fallback on the formation slot, not the objective center,
                // so a unit that wins an interception returns to its assigned lane.
                unit.attackMoveGoal = { x: slot.x, z: slot.z };
                unit.waypoints = undefined;
                unit.pathGoal = undefined;
                unit.pathCooldown = 0;
                unit.state = 'moving';
                const roleText =
                  slot.role === 'frontline'
                    ? '前排集結'
                    : slot.role === 'backline'
                      ? '遠程就位'
                      : slot.role === 'flank'
                        ? '騎兵包抄'
                        : slot.role === 'siege'
                          ? '攻城後列'
                          : '支援就位';
                unit.currentActionText = `陣型推進 · ${roleText}`;
              }
              return;
            }

            // Fast units / every 3rd unit: harass workers & eco
            const isRaider =
              unit.unitDef.category === 'cavalry' ||
              idx % 3 === 0 ||
              unit.unitDef.stats.speed >= 3.6;

            const assignedPreyId = raidTargetByUnit.get(unit.id);
            const prey = assignedPreyId ? exposedWorkerById.get(assignedPreyId) : undefined;
            if (isRaider && prey) {
              this.clearFormationMovement(unit);
              const goalChanged =
                !unit.attackMoveGoal ||
                isBeyondRadius2D(unit.attackMoveGoal.x, unit.attackMoveGoal.z, prey.x, prey.z, 3);
              if (unit.state !== 'attacking' || unit.targetEntityId !== prey.id || goalChanged) {
                unit.targetEntityId = prey.id;
                unit.attackMoveGoal = { x: prey.x, z: prey.z };
                unit.waypoints = undefined;
                unit.state = 'attacking';
              }
              unit.currentActionText = '獵殺村民';
              return;
            }

            // A stable subset of raiders pressures economy buildings; avoid a fresh random roll every AI tick.
            if (isRaider && ecoBuilding && idx % 3 === 1) {
              this.clearFormationMovement(unit);
              const goalChanged =
                !unit.attackMoveGoal ||
                isBeyondRadius2D(unit.attackMoveGoal.x, unit.attackMoveGoal.z, ecoBuilding.x, ecoBuilding.z, 3);
              if (unit.state !== 'attacking' || unit.targetEntityId !== ecoBuilding.id || goalChanged) {
                unit.targetEntityId = ecoBuilding.id;
                unit.attackMoveGoal = { x: ecoBuilding.x, z: ecoBuilding.z };
                unit.waypoints = undefined;
                unit.state = 'attacking';
              }
              unit.currentActionText = '破壞經濟';
              return;
            }

            // Main body: push toward stronghold, retarget opportunistically
            const targetContext = {
              clusterFocusTargetId: clusterTarget?.id,
              maxSearchRange: 28,
            };
            const optimalLocal = this.selectNearbyCombatTarget(
              unit,
              targetContext.maxSearchRange || 28,
              true,
              targetContext,
            );
            const chosen =
              unit.unitDef.category === 'ranged' && rangedFocusTarget && rangedFocusTarget.hp > 0
                ? rangedFocusTarget
                : clusterTarget || optimalLocal || stronghold;
            const currentTarget =
              (unit.targetEntityId ? combatUnitById.get(unit.targetEntityId) : undefined) ||
              (unit.targetEntityId ? combatBuildingById.get(unit.targetEntityId) : undefined) ||
              null;
            // Compare candidates without the transient cluster-focus bonus. Otherwise a new
            // focus ID can manufacture a +42 score jump and bypass target hysteresis.
            const targetChanged = shouldSwitchCombatTarget(
              unit,
              currentTarget,
              chosen,
              this.units,
              { maxSearchRange: targetContext.maxSearchRange },
              18,
            );
            const goalChanged =
              !unit.attackMoveGoal ||
              isBeyondRadius2D(unit.attackMoveGoal.x, unit.attackMoveGoal.z, goalX, goalZ, 2);
            if (unit.state !== 'attacking' || targetChanged || goalChanged) {
              unit.targetEntityId = chosen.id;
              unit.attackMoveGoal = { x: goalX, z: goalZ };
              unit.waypoints = undefined;
              unit.state = 'attacking';
              unit.currentActionText =
                unit.unitDef.category === 'ranged' && rangedFocusTarget
                  ? '🏹 集中火力 · 共同目標'
                  : '集群進攻';
            }
          });
        }
      }
    }
  }

  // ------------------ WIN / LOSS ------------------

  private checkWinLossConditions() {
    const outcome = resolveMatchOutcome(this.participants, this.units, this.buildings);
    if (outcome.isOver) {
      this.gameOverWinner = outcome.winner || null;
      this.triggerGameOver(outcome.result || 'victory');
    }
  }

  private triggerGameOver(result: 'victory' | 'defeat') {
    this.gameState = 'gameover';
    this.gameOverResult = result;
    document.body.dataset.state = 'gameover';

    if (result === 'victory') sound.playVictory();
    else sound.playDefeat();

    this.onStateChange?.();
  }

  // ------------------ EVENT BINDINGS ------------------

  private bindEvents() {
    const onKeyDown = (e: KeyboardEvent) => {
      const targetTag = (e.target as HTMLElement)?.tagName;
      const isTyping = targetTag === 'INPUT' || targetTag === 'TEXTAREA' || targetTag === 'SELECT';
      const hasOpenUiModal =
        e.defaultPrevented ||
        !!document.querySelector('[data-hotkeys-modal="true"], [data-age-modal="true"], [data-tech-tree-modal="true"]');

      this.keysHeld.add(e.code);
      if (hasOpenUiModal) return;

      if (!isTyping && e.code === 'F3') {
        e.preventDefault();
        this.togglePerformanceOverlay();
        return;
      }

      if (!isTyping && !e.altKey && !e.ctrlKey && !e.metaKey && e.code === 'F4') {
        e.preventDefault();
        this.exportPerformanceTelemetry();
        return;
      }

      if (!isTyping && e.code === 'Delete' && !e.altKey && !e.ctrlKey && !e.metaKey) {
        e.preventDefault();
        if (this.gameState === 'playing' && !this.isSpectatorMode && !e.repeat) {
          this.beginDeleteHold();
        }
        return;
      }

      if (!isTyping && (e.code === 'Escape' || e.code === 'KeyP')) {
        this.cancelDeleteHold();
        if (this.gameState === 'playing') {
          if (this.placementBuildingType) {
            this.cancelPlacement();
            return;
          }
          if (this.pendingCommandMode !== 'normal') {
            this.pendingCommandMode = 'normal';
            this.onSelectionChange?.();
            return;
          }
          this.gameState = 'paused';
          document.body.dataset.state = 'paused';
          this.onStateChange?.();
        } else if (this.gameState === 'paused') {
          this.gameState = 'playing';
          document.body.dataset.state = 'playing';
          this.onStateChange?.();
        }
      }
      if (!isTyping && this.gameState === 'playing' && !this.isSpectatorMode) {
        if (e.code === 'Space' && !e.ctrlKey && !e.metaKey && !e.altKey) {
          e.preventDefault();
          this.selectAllMilitary();
          return;
        }
        if (e.code === 'KeyI' && !e.ctrlKey && !e.metaKey && !e.altKey) {
          this.cycleIdleWorker();
          return;
        }
        if (e.code === 'KeyH' && !e.ctrlKey && !e.metaKey && !e.altKey) {
          this.cycleBuildingByKind('town_center');
          return;
        }
        if (e.code === 'KeyB' && !e.ctrlKey && !e.metaKey && !e.altKey) {
          this.cycleBuildingByKind('military');
          return;
        }

        if (e.code === 'KeyQ' && this.selectedUnitIds.length > 0) {
          this.activateSelectedUnitsAbility();
        } else if (e.code === 'KeyU' && this.selectedUnitIds.length > 0) {
          this.unloadSelectedTransports();
        } else if (e.code === 'KeyX' && this.selectedUnitIds.length > 0) {
          this.stopSelectedUnits();
        } else if (e.code === 'KeyF' && this.selectedUnitIds.length > 0) {
          this.pendingCommandMode = this.pendingCommandMode === 'attack_move' ? 'normal' : 'attack_move';
          this.onSelectionChange?.();
        } else if (!e.ctrlKey && !e.metaKey && !e.altKey) {
          const keyLabel = eventCodeToHotkeyLabel(e.code);
          if (keyLabel) {
            const hasWorkerSelected = this.selectedUnitIds.some((uid) => {
              const u = this.getUnitById(uid);
              return !!u && u.hp > 0 && u.unitDef.category === 'worker' && this.isHumanControlled(u.faction);
            });

            if (hasWorkerSelected) {
              if (keyLabel === AGE_ADVANCE_HOTKEY && this.playerAge < 4) {
                this.onRequestOpenAgeModal?.();
                return;
              }
              const humanCiv = this.getCivilizationForFaction(this.humanPlayerId);
              const currentAge = this.ageByFaction[this.humanPlayerId] || 1;
              const buildableTypes = getBuildableTypesForCiv(humanCiv, currentAge);
              const bType = findBuildingTypeByHotkey(keyLabel, buildableTypes);
              if (bType) {
                this.startPlacement(bType);
                this.onSelectionChange?.();
                return;
              }
            } else if (this.selectedUnitIds.length === 0 && this.selectedBuildingId) {
              const bldg = this.getBuildingById(this.selectedBuildingId);
              if (bldg && bldg.isConstructed && this.isHumanControlled(bldg.faction)) {
                if (keyLabel === UNGARRISON_HOTKEY && (bldg.garrisonedUnitIds?.length || 0) > 0) {
                  this.ungarrisonAll(bldg.id);
                  return;
                }
                const unitToTrain = findTrainingUnitByHotkey(keyLabel, bldg.buildingDef.trainableUnits);
                if (unitToTrain) {
                  this.trainUnit(bldg.id, unitToTrain);
                  return;
                }
                const bCiv = bldg.civilization || this.getCivilizationForFaction(bldg.faction);
                const techIds = getAllTechsForBuilding(bldg.buildingType, bCiv).map((t) => t.id);
                const techToResearch = findTechIdByHotkey(keyLabel, techIds);
                if (techToResearch) {
                  this.startResearch(bldg.id, techToResearch);
                  return;
                }
              }
            } else if (this.selectedUnitIds.length > 0 && keyLabel === FIELD_ENGINEERING_HOTKEY) {
              this.startFieldRamAssembly();
              return;
            }
          }
        }
      }
      if (!isTyping && e.code === 'KeyM') {
        sound.muted = !sound.muted;
        this.onStateChange?.();
      }

      // Control Group Hotkeys (1-9): Ctrl+N assigns, Shift+N appends, N selects (double-tap centers camera)
      if (!isTyping && this.gameState === 'playing' && !this.isSpectatorMode && /^Digit[1-9]$/.test(e.code)) {
        const num = Number(e.code.replace('Digit', ''));
        if (e.ctrlKey || e.metaKey) {
          e.preventDefault();
          this.assignControlGroup(num, false);
        } else if (e.shiftKey) {
          e.preventDefault();
          this.assignControlGroup(num, true);
        } else {
          const now = performance.now();
          const lastTap = this.lastGroupKeyTime[num] || 0;
          const isDoubleTap = now - lastTap < 360;
          this.lastGroupKeyTime[num] = now;
          this.selectControlGroup(num, isDoubleTap);
        }
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      this.keysHeld.delete(e.code);
      if (e.code === 'Delete') this.cancelDeleteHold();
    };

    const onBlur = () => {
      this.cancelDeleteHold();
      this.keysHeld.clear();
      this.clearEdgeScroll();
    };

    const onMouseLeave = () => {
      this.clearEdgeScroll();
    };

    const onPointerMove = (e: PointerEvent) => {
      if (this.gameState !== 'playing') {
        this.clearEdgeScroll();
        return;
      }
      if (document.querySelector('[data-hotkeys-modal="true"], [data-age-modal="true"], [data-tech-tree-modal="true"]')) {
        this.clearEdgeScroll();
        return;
      }
      this.setEdgeScrollFromClient(e.clientX, e.clientY);
    };

    const onWheel = (e: WheelEvent) => {
      if (this.gameState !== 'playing') return;
      const targetEl = e.target as HTMLElement | null;
      if (
        targetEl?.closest(
          '[data-hotkeys-modal="true"], [data-age-modal="true"], [data-tech-tree-modal="true"], .overflow-y-auto',
        )
      ) {
        return;
      }
      e.preventDefault();
      this.adjustCameraZoom(e.deltaY);
    };

    const onResize = () => {
      if (!this.container) return;
      const width = this.container.clientWidth;
      const height = this.container.clientHeight;
      this.camera.aspect = width / height;
      this.camera.updateProjectionMatrix();
      this.renderer.setSize(width, height);
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onBlur);
    document.addEventListener('mouseleave', onMouseLeave);
    window.addEventListener('pointermove', onPointerMove, { passive: true });
    window.addEventListener('wheel', onWheel, { passive: false });
    window.addEventListener('resize', onResize);

    this.cleanupWindowListeners.push(
      () => window.removeEventListener('keydown', onKeyDown),
      () => window.removeEventListener('keyup', onKeyUp),
      () => window.removeEventListener('blur', onBlur),
      () => document.removeEventListener('mouseleave', onMouseLeave),
      () => window.removeEventListener('pointermove', onPointerMove),
      () => window.removeEventListener('wheel', onWheel),
      () => window.removeEventListener('resize', onResize)
    );
  }

  public screenToWorld(clientX: number, clientY: number): THREE.Vector3 | null {
    const rect = this.container.getBoundingClientRect();
    this.pointerNdc.set(
      ((clientX - rect.left) / rect.width) * 2 - 1,
      -((clientY - rect.top) / rect.height) * 2 + 1
    );

    this.raycaster.setFromCamera(this.pointerNdc, this.camera);

    const terrain = this.terrainMesh || this.scene.getObjectByName('terrain');
    if (!terrain) return null;
    const intersects = this.raycaster.intersectObject(terrain);
    if (intersects.length > 0) {
      return intersects[0].point;
    }
    return null;
  }


  /** Rebuild unit silhouettes when age or visual techs change. */
  public refreshFactionUnitMeshes(faction: FactionId) {
    const age = this.ageByFaction[faction] || 1;
    const techs = this.getResearchedTechs(faction);
    for (const unit of this.units) {
      if (unit.faction !== faction || unit.hp <= 0) continue;
      if (unit.garrisonedInBuildingId?.startsWith('transport:')) continue;
      const old = this.unitMeshes.get(unit.id);
      if (!old) continue;
      const pos = old.position.clone();
      const rotY = old.rotation.y;
      this.scene.remove(old);
      // Only dispose non-shared geometries (named unique parts); skip materials
      old.traverse((obj) => {
        const mesh = obj as THREE.Mesh;
        if (!mesh.isMesh || !mesh.geometry) return;
        if (mesh.name === 'agePlume' || mesh.name === 'weaponGlow' || mesh.userData?.uniqueGeo) {
          mesh.geometry.dispose();
        }
      });
      const next = createUnitMesh(unit.unitDef, faction, {
        age,
        researchedTechIds: techs,
        unitId: unit.unitDefId,
        level: unit.level || 1,
        visualSeed: unit.id,
      });
      this.prepareUnitMeshForDecorationBatch(next);
      // A replacement mesh starts with the same zeroed animation cadence as
      // the prior mesh did when its accumulator was first observed.
      next.userData.unitAnimationAccumulator = 0;
      next.position.copy(pos);
      next.rotation.y = rotY;
      Object.assign(next.userData, {
        type: 'unit',
        id: unit.id,
        faction,
        team: unit.team,
      });
      this.scene.add(next);
      this.unitMeshes.set(unit.id, next);
    }
  }

  public advanceAge(faction: FactionId, landmarkType: LandmarkType): void {
    const landmarkDef = DEFAULT_BUILDINGS[landmarkType];
    const currentAge = this.ageByFaction[faction] || 1;
    const targetAge = landmarkDef?.landmarkAgeAdvance || ((currentAge + 1) as AgeLevel);
    this.ageByFaction[faction] = targetAge;
    for (const building of this.buildings) {
      if (building.faction !== faction || building.hp <= 0) continue;
      const buildingMesh = this.buildingMeshes.get(building.id);
      if (buildingMesh && updateBuildingAgeVisuals(buildingMesh, targetAge)) {
        this.ageEvolutionTransitionMeshes.add(buildingMesh);
      }
    }
    this.refreshFactionUnitMeshes(faction);
    if (!this.landmarksByFaction[faction]) this.landmarksByFaction[faction] = [];
    if (!this.landmarksByFaction[faction].includes(landmarkType)) {
      this.landmarksByFaction[faction].push(landmarkType);
    }

    // Recompute unit stats using updated Age + Landmarks + Unique Building Aura + Researched Techs
    this.refreshFactionUnitStats(faction);

    const ageNames: Record<AgeLevel, string> = {
      1: '黑暗時代',
      2: '封建時代',
      3: '城堡時代',
      4: '帝王時代',
    };

    if (this.isHumanControlled(faction)) {
      this.playerAge = targetAge;
      this.playerLandmarks = [...this.landmarksByFaction[faction]];
      sound.playAgeUp();
      this.addFloatingText(
        this.cameraTarget.x,
        4.5,
        this.cameraTarget.z,
        `🎉 晉升至【${ageNames[targetAge]}】！已啟用：${landmarkDef?.name?.split(' ')[0] || '地標'}`,
        '#facc15'
      );
    } else {
      this.enemyAge = targetAge;
      if (!this.enemyLandmarks.includes(landmarkType)) {
        this.enemyLandmarks.push(landmarkType);
      }
      const tc = this.buildings.find((b) => b.faction === faction && b.buildingType === 'town_center');
      if (tc) {
        const pName = this.getParticipant(faction)?.name || faction;
        this.addFloatingText(
          tc.x,
          5.0,
          tc.z,
          `🏛️ ${pName} 晉升【${ageNames[targetAge]}】`,
          '#facc15'
        );
      }
    }

    this.onStateChange?.();
  }

  public raycastInteractive(clientX: number, clientY: number): {
    hitType: 'unit' | 'building' | 'resource' | 'contested' | 'terrain' | 'none';
    unit?: UnitEntity;
    building?: BuildingEntity;
    resource?: ResourceNode;
    contested?: ContestedPoint;
    point: THREE.Vector3 | null;
  } {
    const rect = this.container.getBoundingClientRect();
    this.pointerNdc.set(
      ((clientX - rect.left) / rect.width) * 2 - 1,
      -((clientY - rect.top) / rect.height) * 2 + 1
    );

    this.raycaster.setFromCamera(this.pointerNdc, this.camera);

    const hasWorkerSelected = this.selectedUnitIds.some((uid) => {
      const u = this.getUnitById(uid);
      return !!u && u.hp > 0 && u.unitDef.category === 'worker' && this.isHumanControlled(u.faction);
    });

    // 1. First test 3D ray intersection against interactive meshes
    const candidateMeshes: THREE.Object3D[] = [];
    this.unitMeshes.forEach((mesh) => candidateMeshes.push(mesh));
    this.buildingMeshes.forEach((mesh) => candidateMeshes.push(mesh));
    this.nodeMeshes.forEach((mesh) => candidateMeshes.push(mesh));
    this.contestedMeshes.forEach((mesh) => candidateMeshes.push(mesh));

    const hits = this.raycaster.intersectObjects(candidateMeshes, true);
    for (const hit of hits) {
      let obj: THREE.Object3D | null = hit.object;
      while (obj && obj !== this.scene) {
        const uData = obj.userData;
        if (uData && uData.type === 'unit') {
          const u = this.getUnitById(uData.id);
          if (u && u.hp > 0) return { hitType: 'unit', unit: u, point: hit.point };
        }
        if (uData && uData.type === 'building') {
          const b = this.getBuildingById(uData.id);
          if (b && b.hp > 0) {
            // If player has workers selected and hits a completed friendly Farm, target its food resource directly!
            if (hasWorkerSelected && b.buildingType === 'farm' && b.isConstructed && !this.isHostileToPlayer(b)) {
              const farmNode = this.getOrCreateFarmFoodNode(b);
              if (farmNode && farmNode.amount > 0) {
                return { hitType: 'resource', resource: farmNode, point: hit.point };
              }
            }
            return { hitType: 'building', building: b, point: hit.point };
          }
        }
        if (uData && uData.type === 'resource') {
          const n = this.getResourceNodeById(uData.id);
          if (n && n.amount > 0) return { hitType: 'resource', resource: n, point: hit.point };
        }
        if (uData && uData.type === 'contested') {
          const cp = this.contestedPoints.find((point) => point.id === uData.id);
          if (cp) return { hitType: 'contested', contested: cp, point: hit.point };
        }
        obj = obj.parent;
      }
    }

    // 2. Fallback to terrain intersection
    const terrain = this.terrainMesh || this.scene.getObjectByName('terrain');
    let groundPoint: THREE.Vector3 | null = null;
    if (terrain) {
      const terrainHits = this.raycaster.intersectObject(terrain);
      if (terrainHits.length > 0) {
        groundPoint = terrainHits[0].point;
      }
    }

    if (groundPoint) {
      // 3. Proximity check around ground point for forgiving clicks
      let closestUnit: UnitEntity | null = null;
      for (const u of this.units) {
        if (u.hp <= 0 || u.garrisonedInBuildingId) continue;
        if (!isInsideRadius2D(u.x, u.z, groundPoint.x, groundPoint.z, 2.2)) continue;
        if (
          !closestUnit ||
          compareDistance2D(u.x, u.z, closestUnit.x, closestUnit.z, groundPoint.x, groundPoint.z) < 0
        ) closestUnit = u;
      }
      if (closestUnit) {
        return { hitType: 'unit', unit: closestUnit, point: groundPoint };
      }

      for (const b of this.buildings) {
        if (b.hp <= 0) continue;
        if (isInsideRadius2D(b.x, b.z, groundPoint.x, groundPoint.z, b.buildingDef.size)) {
          if (hasWorkerSelected && b.buildingType === 'farm' && b.isConstructed && !this.isHostileToPlayer(b)) {
            const farmNode = this.getOrCreateFarmFoodNode(b);
            if (farmNode && farmNode.amount > 0) {
              return { hitType: 'resource', resource: farmNode, point: groundPoint };
            }
          }
          return { hitType: 'building', building: b, point: groundPoint };
        }
      }

      for (const n of this.resourceNodes) {
        if (n.amount <= 0) continue;
        const pickR =
          n.resourceType === 'gold'
            ? 3.0
            : n.resourceType === 'stone'
            ? 2.6
            : n.resourceType === 'wood'
            ? 1.5
            : 2.1;
        if (isInsideRadius2D(n.x, n.z, groundPoint.x, groundPoint.z, pickR)) {
          return { hitType: 'resource', resource: n, point: groundPoint };
        }
      }

      for (const cp of this.contestedPoints) {
        if (isInsideRadius2D(cp.x, cp.z, groundPoint.x, groundPoint.z, 2.8)) {
          return { hitType: 'contested', contested: cp, point: groundPoint };
        }
      }

      return { hitType: 'terrain', point: groundPoint };
    }

    return { hitType: 'none', point: null };
  }

  public destroy() {
    if (this.isDestroyed) return;
    this.isDestroyed = true;
    // SoftwareGL advances through timer-driven fence polling rather than requestAnimationFrame.
    // Stop that timer and release its outstanding fence before renderer disposal begins.
    this.frameTimeoutController.dispose();
    cancelAnimationFrame(this.frameId);
    this.frameId = 0;
    if (this.pendingFrameSync) {
      try {
        (this.renderer.getContext() as WebGL2RenderingContext).deleteSync(this.pendingFrameSync);
      } catch {
        // A lost WebGL context may already have invalidated the fence.
      }
      this.pendingFrameSync = null;
    }
    for (const mesh of this.unitMeshes.values()) {
      disposeUnitVisualResources(mesh);
      this.scene.remove(mesh);
    }
    this.unitMeshes.clear();
    this.activeSelectionRings.length = 0;
    this.activeParticlePoolIndices.length = 0;
    this.wildlifeResourceNodeIndices.length = 0;
    this.wildlifeResourceRosterSource = null;
    this.wildlifeResourceRosterLength = -1;
    for (const effect of this.dyingEffects) {
      disposeUnitVisualResources(effect.mesh);
      this.scene.remove(effect.mesh);
    }
    this.dyingEffects = [];
    this.clearPendingConstructionCancellations();
    this.activeConstructionWorkerCountByBuilding.clear();
    this.constructionApproachFailedWorkersByBuilding.clear();
    this.constructionHandoffQueryScratch.units.length = 0;
    this.constructionHandoffQueryScratch.buildings.length = 0;
    this.constructionHandoffExcludedWorkerIds.clear();
    this.constructionApproachOccupiedPointsScratch.length = 0;
    this.constructionApproachOccupiedPointPool.length = 0;
    this.constructionApproachSpatialIndex.beginRebuild();
    this.constructionApproachSpatialCandidatesScratch.length = 0;
    this.ageEvolutionTransitionMeshes.clear();
    this.wallEndpointIndex.clear();
    this.wallEndpointIndexDirty = true;
    this.wallEndpointIndexBuildingSource = null;
    this.wallEndpointIndexBuildingCount = -1;
    this.wallEndpointIndexFaction = null;
    this.moraleShockQueryScratch.length = 0;
    this.moraleRoutQueryScratch.length = 0;
    this.townBellEvacuationWorkerIdsByFaction.clear();
    this.townBellWorkerScratch.length = 0;
    this.townBellShelteredBuildingScratch.length = 0;
    this.unitDecorationInstanceSnapshots.length = 0;
    this.unitDecorationMatrixDirty = false;
    this.unitFactionRingColorDirty = false;
    this.unitRoleCrestTransformSnapshots.length = 0;
    this.unitRoleSiegeTransformSnapshots.length = 0;
    this.unitRoleCrestMatrixDirty = false;
    this.unitRoleSiegeMatrixDirty = false;
    this.unitBuffRingTransformSnapshots.length = 0;
    this.unitBuffRingMatrixDirty = false;
    this.garrisonShelterCandidatesScratch.length = 0;
    this.garrisonShelterCandidatePool.length = 0;
    this.aiPendingGarrisonReservationsScratch.clear();
    this.aiStrikeUnitScratch.length = 0;
    this.aiRaiderUnitScratch.length = 0;
    this.aiRangedStrikeUnitScratch.length = 0;
    clearRaidTargetAssignmentScratch(this.aiRaidTargetAssignmentScratch);
    this.aiRaidTargetByUnitScratch.clear();
    clearCombatFormationLayoutScratch(this.aiCombatFormationLayoutScratch);
    this.aiCombatFormationSlotByUnitIdScratch.clear();
    this.aiNodeRelocationWorkerByNodeScratch.clear();
    this.participantLookupById.clear();
    this.participantLookupSource = null;
    this.participantLookupLength = -1;
    this.resourceGatherTechMultiplierCache.clear();
    this.returnDropOffBuildingsByKey.clear();
    this.returnDropOffReadyKeys.clear();
    this.returnDropOffBuildingsSource = null;
    this.returnDropOffBuildingsLength = -1;
    this.economyDeliveryNearestDropOffByKey.clear();
    this.aiConstructionResumeCandidatesScratch.length = 0;
    this.aiConstructionResumeSelectionScratch.activeBuilderCount = 0;
    this.aiConstructionResumeSelectionScratch.availableWorkerCount = 0;
    this.aiDecisionFactionIds.length = 0;
    this.aiFactionIds.clear();
    this.aiDecisionSchedulerState.accumulatorSeconds = 0;
    this.aiDecisionSchedulerState.cursor = 0;
    this.combatTargetContextScratch.defendAnchor = undefined;
    this.combatTargetContextScratch.clusterFocusTargetId = undefined;
    this.combatTargetContextScratch.maxSearchRange = undefined;
    this.cancelDeleteHold(false);
    this.cancelPlacement();
    this.fieldSiegeProjects.forEach((project) => this.disposeFieldSiegeProject(project));
    this.fieldSiegeProjects = [];
    this.groundZones.forEach((zone) => {
      this.scene.remove(zone.mesh);
      zone.mesh.traverse((object) => {
        const mesh = object as THREE.Mesh;
        if (!mesh.isMesh) return;
        mesh.geometry?.dispose();
        if (Array.isArray(mesh.material)) mesh.material.forEach((material) => material.dispose());
        else mesh.material?.dispose();
      });
    });
    this.groundZones = [];
    this.cleanupWindowListeners.forEach((fn) => fn());
    this.cleanupWindowListeners = [];
    this.performanceOverlay?.remove();
    this.performanceOverlay = null;
    const particleGeometry = this.particleSolidBatch?.geometry || this.particleSmokeBatch?.geometry;
    if (this.particleSolidBatch) {
      this.scene.remove(this.particleSolidBatch);
      (this.particleSolidBatch.material as THREE.Material).dispose();
      this.particleSolidBatch = null;
    }
    if (this.particleSmokeBatch) {
      this.scene.remove(this.particleSmokeBatch);
      (this.particleSmokeBatch.material as THREE.Material).dispose();
      this.particleSmokeBatch = null;
    }
    particleGeometry?.dispose();
    this.renderer.dispose();
  }
}
