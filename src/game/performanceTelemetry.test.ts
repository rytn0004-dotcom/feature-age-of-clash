import test from 'node:test';
import assert from 'node:assert/strict';
import {
  formatPerformanceTelemetryCsv,
  summarizeRuntimeEntityTelemetry,
  getAverageAiDecisionMs,
  recordAiDecisionTiming,
  getAveragePathSearchMs,
  recordPathSearchTiming,
  EMPTY_PATH_SEARCH_TIMING,
} from './performanceTelemetry';
import { EMPTY_AI_DECISION_TIMING } from './performanceTelemetry';
import type { AiDecisionTiming, PerformanceSample } from './performanceTelemetry';

function makeSample(overrides: Partial<PerformanceSample> = {}): PerformanceSample {
  return {
    elapsedSeconds: 0.5,
    wallTime: '2026-11-22T02:00:00.000Z',
    fps: 59.8,
    frameAverageMs: 16.2,
    frameP95Ms: 21.4,
    maxHitchMs: 42.1,
    simulationUpdateAverageMs: 8.1,
    simulationUpdateMaxMs: 17.4,
    unitUpdateAverageMs: 2.2,
    unitUpdatePreparationAverageMs: 0.4,
    unitUpdateLoopAverageMs: 1.7,
    unitUpdateCleanupAverageMs: 0.1,
    unitUpdateMaintenanceAverageMs: 0.6,
    unitUpdateBehaviorAverageMs: 0.9,
    unitUpdateBadgeAverageMs: 0.2,
    unitUpdateOtherAverageMs: 0,
    fieldSiegeAverageMs: 0.1,
    unitCollisionAverageMs: 1.3,
    buildingCollisionAverageMs: 0.6,
    resourceCollisionAverageMs: 0.4,
    combatSpatialIndexAverageMs: 0.37,
    wildlifeUpdateAverageMs: 0.28,
    contestedUpdateAverageMs: 0.19,
    unitVisualSyncAverageMs: 1.5,
    simulationOtherAverageMs: 2,
    renderCallAverageMs: 3.7,
    renderCallMaxMs: 6.2,
    pathSearchSamples: 23,
    aiPathSearchSamples: 18,
    emptyPathSearches: 2,
    aiEmptyPathSearches: 2,
    pathSearchAverageMs: 0.34,
    pathSearchMaxMs: 2.1,
    drawCalls: 120,
    triangles: 45000,
    geometries: 88,
    textures: 34,
    aliveUnits: 100,
    aiAliveUnits: 86,
    aiStalledUnits: 3,
    aiPathRecoveryCount: 5,
    aiMaxStuckSeconds: 2.25,
    aiIdleUnits: 5,
    aiMovingUnits: 20,
    aiAttackingUnits: 30,
    aiGatheringUnits: 18,
    aiReturningUnits: 9,
    aiBuildingUnits: 3,
    aiAssemblingUnits: 1,
    aiGarrisoningUnits: 0,
    aiQueuedUnits: 7,
    aiResearchingBuildings: 2,
    aiDecisionCount: 12,
    aiDecisionAccumulatorSeconds: 0.4,
    aiDecisionTimingSamples: 9,
    aiDecisionLastMs: 5.2,
    aiDecisionAverageMs: 3.1,
    aiDecisionMaxMs: 8.7,
    projectileCount: 12,
    activeParticles: 28,
    particleCapacity: 256,
    pixelRatio: 1.5,
    rendererMode: 'Hardware GL',
    qualityLevel: 2,
    stressUnitCount: 100,
    stressSeed: 20261122,
    mapPreset: 'highland_basin',
    gameDurationSeconds: 14.5,
    gameSpeed: 1,
    gameState: 'playing',
    participantCount: 4,
    aiParticipantCount: 4,
    viewportWidth: 1920,
    viewportHeight: 1080,
    ...overrides,
  };
}

test('performance telemetry: exports stable columns and numeric samples', () => {
  const csv = formatPerformanceTelemetryCsv([makeSample()]);
  const [header, row] = csv.replace(/^\uFEFF/, '').split('\r\n');
  assert.match(header, /^elapsedSeconds,wallTime,fps,frameAverageMs,frameP95Ms,maxHitchMs,simulationUpdateAverageMs,simulationUpdateMaxMs,unitUpdateAverageMs,unitUpdatePreparationAverageMs,unitUpdateLoopAverageMs,unitUpdateCleanupAverageMs,unitUpdateMaintenanceAverageMs,unitUpdateBehaviorAverageMs,unitUpdateBadgeAverageMs,unitUpdateOtherAverageMs,fieldSiegeAverageMs,unitCollisionAverageMs,buildingCollisionAverageMs,resourceCollisionAverageMs,combatSpatialIndexAverageMs,wildlifeUpdateAverageMs,contestedUpdateAverageMs,unitVisualSyncAverageMs,simulationOtherAverageMs,renderCallAverageMs,renderCallMaxMs,/);
  assert.match(header, /aiAliveUnits,aiStalledUnits,aiPathRecoveryCount,aiMaxStuckSeconds/);
  assert.match(header, /aiDecisionCount,aiDecisionAccumulatorSeconds,aiDecisionTimingSamples,aiDecisionLastMs,aiDecisionAverageMs,aiDecisionMaxMs/);
  assert.ok(row.includes('59.8'));
  assert.ok(row.includes('45000'));
  assert.ok(row.includes('highland_basin'));
  assert.ok(row.includes('2.25'));
  assert.ok(row.includes('17.4'));
  assert.ok(row.includes('2.2'));
  assert.ok(row.includes('1.3'));
  assert.ok(row.includes('0.37'));
  assert.ok(row.includes('0.28'));
  assert.ok(row.includes('0.19'));
  assert.ok(row.includes('6.2'));
  assert.ok(row.includes('2.1'));
});

test('performance telemetry: empty captures still produce a usable header', () => {
  const csv = formatPerformanceTelemetryCsv([]);
  assert.ok(csv.startsWith('\uFEFFelapsedSeconds,wallTime,fps'));
  assert.equal(csv.split('\r\n').length, 1);
});

test('performance telemetry: text fields escape quotes, commas, and line breaks', () => {
  const csv = formatPerformanceTelemetryCsv([
    makeSample({ rendererMode: 'Hardware, "WebGL2"\nGPU' }),
  ]);
  assert.ok(csv.includes('"Hardware, ""WebGL2""\nGPU"'));
});

test('performance telemetry: spreadsheet formulas are neutralized and non-finite numbers are blank', () => {
  const csv = formatPerformanceTelemetryCsv([
    makeSample({ mapPreset: '=HYPERLINK("https://example.invalid")', fps: Number.NaN }),
  ]);
  assert.ok(csv.includes("\"'=HYPERLINK(\"\"https://example.invalid\"\")\""));
  const [, row] = csv.replace(/^\uFEFF/, '').split('\r\n');
  assert.equal(row.split(',')[2], '');
});

test('AI decision timing: accumulates count, last, average, and max without retaining frame history', () => {
  let timing: AiDecisionTiming = EMPTY_AI_DECISION_TIMING;
  timing = recordAiDecisionTiming(timing, 2);
  timing = recordAiDecisionTiming(timing, 4);
  timing = recordAiDecisionTiming(timing, 10);

  assert.equal(timing.sampleCount, 3);
  assert.equal(timing.totalMs, 16);
  assert.equal(timing.lastMs, 10);
  assert.equal(timing.maxMs, 10);
  assert.equal(getAverageAiDecisionMs(timing), 16 / 3);
});

test('AI decision timing: empty and invalid measurements are safe', () => {
  assert.equal(getAverageAiDecisionMs(EMPTY_AI_DECISION_TIMING), 0);
  assert.equal(recordAiDecisionTiming(EMPTY_AI_DECISION_TIMING, Number.NaN), EMPTY_AI_DECISION_TIMING);
  assert.equal(recordAiDecisionTiming(EMPTY_AI_DECISION_TIMING, Number.POSITIVE_INFINITY), EMPTY_AI_DECISION_TIMING);
  assert.equal(recordAiDecisionTiming(EMPTY_AI_DECISION_TIMING, -1), EMPTY_AI_DECISION_TIMING);
});

test('path-search timing: counts AI and empty routes separately', () => {
  let timing = EMPTY_PATH_SEARCH_TIMING;
  timing = recordPathSearchTiming(timing, 0.2, true, true);
  timing = recordPathSearchTiming(timing, 0.6, false, true);
  timing = recordPathSearchTiming(timing, 1.4, true, false);

  assert.equal(timing.sampleCount, 3);
  assert.equal(timing.aiSampleCount, 2);
  assert.equal(timing.emptyPathCount, 1);
  assert.equal(timing.aiEmptyPathCount, 1);
  assert.ok(Math.abs(timing.totalMs - 2.2) < 1e-9, 'elapsed time should add within floating-point tolerance');
  assert.equal(timing.maxMs, 1.4);
  assert.equal(getAveragePathSearchMs(timing), 2.2 / 3);
});

test('path-search timing: empty and invalid measurements are safe', () => {
  assert.equal(getAveragePathSearchMs(EMPTY_PATH_SEARCH_TIMING), 0);
  assert.equal(recordPathSearchTiming(EMPTY_PATH_SEARCH_TIMING, Number.NaN, true, false), EMPTY_PATH_SEARCH_TIMING);
  assert.equal(recordPathSearchTiming(EMPTY_PATH_SEARCH_TIMING, -1, false, true), EMPTY_PATH_SEARCH_TIMING);
});


test('runtime telemetry: counts alive AI states, path stalls and eligible AI buildings in one pass', () => {
  const units = [
    { hp: 100, faction: 'ai-a', state: 'moving' as const, stuckDuration: 4 },
    { hp: 100, faction: 'ai-b', state: 'attacking' as const, stuckDuration: 2 },
    { hp: 100, faction: 'ai-a', state: 'idle' as const, stuckDuration: 30 },
    { hp: 100, faction: 'human', state: 'moving' as const, stuckDuration: 50 },
    { hp: 0, faction: 'ai-a', state: 'moving' as const, stuckDuration: 90 },
  ];
  const buildings = [
    { hp: 500, faction: 'ai-a', isConstructed: true, queue: ['spearman', 'archer'], activeTechId: 'iron-casting' },
    { hp: 500, faction: 'ai-b', isConstructed: true, queue: [], activeTechId: null },
    { hp: 500, faction: 'ai-a', isConstructed: false, queue: ['knight'], activeTechId: 'ignored-foundation-tech' },
    { hp: 0, faction: 'ai-a', isConstructed: true, queue: ['ignored-dead-unit'], activeTechId: 'ignored-destroyed-tech' },
    { hp: 500, faction: 'human', isConstructed: true, queue: ['human-unit'], activeTechId: 'human-tech' },
  ];

  const summary = summarizeRuntimeEntityTelemetry(units, buildings, new Set(['ai-a', 'ai-b']), 3);

  assert.equal(summary.aliveUnits, 4);
  assert.equal(summary.aiAliveUnits, 3);
  assert.equal(summary.aiStalledUnits, 1);
  assert.equal(summary.aiMaxStuckSeconds, 4, 'only moving/attacking AI units contribute to max stuck time');
  assert.equal(summary.aiStateCounts.moving, 1);
  assert.equal(summary.aiStateCounts.attacking, 1);
  assert.equal(summary.aiStateCounts.idle, 1);
  assert.equal(summary.aiStateCounts.gathering, 0);
  assert.equal(summary.aiQueuedUnits, 2);
  assert.equal(summary.aiResearchingBuildings, 1);
});
