import test from "node:test";
import assert from "node:assert/strict";
import { aggregateBattleStressSamples } from "./battle-stress-telemetry.mjs";

function makeSample(overrides = {}) {
  return {
    elapsedSeconds: 0.5,
    fps: 2,
    frameAverageMs: 10,
    frameP95Ms: 12,
    maxHitchMs: 15,
    simulationUpdateAverageMs: 8,
    simulationUpdateMaxMs: 9,
    unitUpdateAverageMs: 2,
    unitUpdatePreparationAverageMs: 0.5,
    unitUpdateLoopAverageMs: 2,
    unitUpdateCleanupAverageMs: 0.2,
    unitUpdateMaintenanceAverageMs: 0.6,
    unitUpdateBehaviorAverageMs: 0.9,
    unitUpdateBadgeAverageMs: 0.2,
    unitUpdateOtherAverageMs: 0.3,
    fieldSiegeAverageMs: 0.1,
    unitCollisionAverageMs: 1,
    buildingCollisionAverageMs: 0.5,
    resourceCollisionAverageMs: 0.25,
    combatSpatialIndexAverageMs: 1,
    unitVisualSyncAverageMs: 1.25,
    simulationOtherAverageMs: 3,
    renderCallAverageMs: 3,
    renderCallMaxMs: 4,
    aiDecisionLastMs: 1,
    aiDecisionAverageMs: 2,
    aiDecisionMaxMs: 3,
    aiDecisionTimingSamples: 4,
    aiDecisionCount: 5,
    aiDecisionAccumulatorSeconds: 0.3,
    aiEmptyPathSearches: 1,
    aliveUnits: 100,
    aiAliveUnits: 90,
    aiStalledUnits: 4,
    aiPathRecoveryCount: 12,
    aiMaxStuckSeconds: 3.5,
    aiIdleUnits: 10,
    aiMovingUnits: 20,
    aiAttackingUnits: 30,
    aiGatheringUnits: 20,
    aiReturningUnits: 5,
    aiBuildingUnits: 3,
    aiAssemblingUnits: 1,
    aiGarrisoningUnits: 1,
    aiQueuedUnits: 7,
    aiResearchingBuildings: 2,
    projectileCount: 14,
    activeParticles: 80,
    particleCapacity: 512,
    pixelRatio: 1,
    qualityLevel: 2,
    stressUnitCount: 100,
    stressSeed: 20261122,
    mapPreset: "highland_basin",
    gameDurationSeconds: 3.5,
    gameSpeed: 1,
    gameState: "playing",
    participantCount: 4,
    aiParticipantCount: 4,
    viewportWidth: 1280,
    viewportHeight: 800,
    pathSearchSamples: 10,
    aiPathSearchSamples: 9,
    emptyPathSearches: 1,
    pathSearchAverageMs: 0.2,
    pathSearchMaxMs: 0.6,
    drawCalls: 100,
    triangles: 1000,
    rendererMode: "Software GL",
    ...overrides,
  };
}

test("battle stress report aggregates all F3 windows with bounded weighted statistics", () => {
  const report = aggregateBattleStressSamples([
    makeSample(),
    makeSample({
      elapsedSeconds: 1.5,
      fps: 1,
      frameAverageMs: 30,
      frameP95Ms: 40,
      maxHitchMs: 45,
      simulationUpdateAverageMs: 24,
      simulationUpdateMaxMs: 30,
      unitUpdateAverageMs: 8,
      unitUpdatePreparationAverageMs: 1,
      unitUpdateLoopAverageMs: 7,
      unitUpdateCleanupAverageMs: 0.8,
      unitUpdateMaintenanceAverageMs: 1.4,
      unitUpdateBehaviorAverageMs: 4.8,
      unitUpdateBadgeAverageMs: 0.3,
      unitUpdateOtherAverageMs: 0.5,
      fieldSiegeAverageMs: 0.4,
      unitCollisionAverageMs: 4,
      buildingCollisionAverageMs: 2,
      resourceCollisionAverageMs: 1,
      combatSpatialIndexAverageMs: 4,
      unitVisualSyncAverageMs: 5,
      simulationOtherAverageMs: 3.6,
      renderCallAverageMs: 9,
      renderCallMaxMs: 12,
      aiDecisionLastMs: 5,
      aiDecisionAverageMs: 6,
      aiDecisionMaxMs: 7,
      aiDecisionTimingSamples: 8,
      aiDecisionCount: 9,
      pathSearchSamples: 30,
      aiPathSearchSamples: 29,
      emptyPathSearches: 2,
      pathSearchAverageMs: 0.4,
      pathSearchMaxMs: 1.2,
      drawCalls: 200,
      triangles: 2000,
    }),
  ]);

  assert.equal(report.samples, 2);
  assert.ok(Math.abs(report.fps - (4 / 3)) < 1e-9);
  assert.equal(report.frameAverageMs, 20);
  assert.ok(Math.abs(report.p95Ms - 38.6) < 1e-9);
  assert.equal(report.hitchMs, 45);
  assert.equal(report.simulationAverageMs, 16);
  assert.equal(report.simulationMaxMs, 30);
  assert.equal(report.unitUpdateAverageMs, 5);
  assert.equal(report.unitUpdatePreparationAverageMs, 0.75);
  assert.equal(report.unitUpdateLoopAverageMs, 4.5);
  assert.equal(report.unitUpdateCleanupAverageMs, 0.5);
  assert.equal(report.unitUpdateMaintenanceAverageMs, 1);
  assert.equal(report.unitUpdateBehaviorAverageMs, 2.85);
  assert.equal(report.unitUpdateBadgeAverageMs, 0.25);
  assert.equal(report.unitUpdateOtherAverageMs, 0.4);
  assert.equal(report.fieldSiegeAverageMs, 0.25);
  assert.equal(report.unitCollisionAverageMs, 2.5);
  assert.equal(report.buildingCollisionAverageMs, 1.25);
  assert.equal(report.resourceCollisionAverageMs, 0.625);
  assert.equal(report.combatSpatialIndexAverageMs, 2.5);
  assert.equal(report.unitVisualSyncAverageMs, 3.125);
  assert.equal(report.simulationOtherAverageMs, 3.3);
  assert.equal(report.renderAverageMs, 6);
  assert.equal(report.renderMaxMs, 12);
  assert.equal(report.aiDecisionLastMs, 5);
  assert.equal(report.aiDecisionAverageMs, 6);
  assert.equal(report.aiDecisionMaxMs, 7);
  assert.equal(report.aiDecisionSamples, 8);
  assert.equal(report.aiHeartbeat, 9);
  assert.equal(report.aStarSearches, 30);
  assert.equal(report.aStarAiSearches, 29);
  assert.equal(report.aStarEmptyPaths, 2);
  assert.equal(report.aStarAverageMs, 0.4);
  assert.equal(report.aStarMaxMs, 1.2);
  assert.equal(report.drawCalls, 167);
  assert.equal(report.drawCallsMax, 200);
  assert.equal(report.triangles, 1667);
  assert.equal(report.trianglesMax, 2000);
  assert.equal(report.renderer, "Software GL");
});

test("battle stress report rejects an empty capture and handles missing timing weights", () => {
  assert.throws(() => aggregateBattleStressSamples([]), RangeError);
  const report = aggregateBattleStressSamples([
    makeSample({
      elapsedSeconds: 0,
      fps: 0,
      frameAverageMs: 16,
    }),
    makeSample({
      elapsedSeconds: 0,
      fps: 0,
      frameAverageMs: 24,
    }),
  ]);
  assert.equal(report.fps, 0);
  assert.equal(report.frameAverageMs, 20);
});


test("battle stress report preserves latest AI stall, work-state, renderer and scenario diagnostics", () => {
  const report = aggregateBattleStressSamples([
    makeSample({ elapsedSeconds: 0.5, aiStalledUnits: 2, aiPathRecoveryCount: 3, projectileCount: 4, activeParticles: 20, stressUnitCount: 100 }),
    makeSample({
      elapsedSeconds: 1, aiDecisionAccumulatorSeconds: 0.85, aiEmptyPathSearches: 0,
      aliveUnits: 392, aiAliveUnits: 392, aiStalledUnits: 7, aiPathRecoveryCount: 18, aiMaxStuckSeconds: 5.25,
      aiIdleUnits: 20, aiMovingUnits: 100, aiAttackingUnits: 140, aiGatheringUnits: 80, aiReturningUnits: 18,
      aiBuildingUnits: 12, aiAssemblingUnits: 10, aiGarrisoningUnits: 12, aiQueuedUnits: 35, aiResearchingBuildings: 3,
      projectileCount: 44, activeParticles: 216, particleCapacity: 512, pixelRatio: 1, qualityLevel: 1,
      stressUnitCount: 400, stressSeed: 20261122, mapPreset: "highland_basin", gameDurationSeconds: 8.5,
      gameSpeed: 10, gameState: "playing", participantCount: 4, aiParticipantCount: 4, viewportWidth: 1280, viewportHeight: 800,
    }),
  ]);
  assert.equal(report.aiDecisionAccumulatorSeconds, 0.85);
  assert.equal(report.aStarAiEmptyPaths, 0);
  assert.equal(report.aliveUnits, 392);
  assert.equal(report.aiAliveUnits, 392);
  assert.equal(report.aiStalledUnits, 7);
  assert.equal(report.aiPathRecoveryCount, 18);
  assert.equal(report.aiMaxStuckSeconds, 5.25);
  assert.equal(report.aiIdleUnits, 20);
  assert.equal(report.aiMovingUnits, 100);
  assert.equal(report.aiAttackingUnits, 140);
  assert.equal(report.aiGatheringUnits, 80);
  assert.equal(report.aiReturningUnits, 18);
  assert.equal(report.aiBuildingUnits, 12);
  assert.equal(report.aiAssemblingUnits, 10);
  assert.equal(report.aiGarrisoningUnits, 12);
  assert.equal(report.aiQueuedUnits, 35);
  assert.equal(report.aiResearchingBuildings, 3);
  assert.equal(report.projectileCount, 44);
  assert.equal(report.activeParticles, 216);
  assert.equal(report.particleCapacity, 512);
  assert.equal(report.pixelRatio, 1);
  assert.equal(report.qualityLevel, 1);
  assert.equal(report.stressUnitCount, 400);
  assert.equal(report.stressSeed, 20261122);
  assert.equal(report.mapPreset, "highland_basin");
  assert.equal(report.gameDurationSeconds, 8.5);
  assert.equal(report.gameSpeed, 10);
  assert.equal(report.gameState, "playing");
  assert.equal(report.participantCount, 4);
  assert.equal(report.aiParticipantCount, 4);
  assert.equal(report.viewportWidth, 1280);
  assert.equal(report.viewportHeight, 800);
});
