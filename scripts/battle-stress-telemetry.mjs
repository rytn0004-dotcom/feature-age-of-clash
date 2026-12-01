/**
 * Summarizes the bounded F3 samples collected during one browser stress scenario.
 * Window durations weight FPS and instantaneous renderer counters; estimated frame counts
 * weight frame/simulation/render means. P95 is interpolated from each window's P95 value,
 * while hitch and CPU maxima are the worst window observed in the capture.
 */
export function aggregateBattleStressSamples(samples) {
  if (!Array.isArray(samples) || samples.length === 0) {
    throw new RangeError("At least one F3 performance sample is required.");
  }

  const durations = samples.map((sample, index) => {
    const current = Number(sample.elapsedSeconds);
    const previous = index === 0 ? 0 : Number(samples[index - 1].elapsedSeconds);
    const delta = current - previous;
    return Number.isFinite(delta) && delta > 0 ? delta : 0;
  });
  const hasDurations = durations.some((duration) => duration > 0);
  const timeWeights = hasDurations ? durations : samples.map(() => 1);
  const frameWeights = samples.map((sample, index) => {
    const fps = Number(sample.fps);
    const estimatedFrames = fps * timeWeights[index];
    return Number.isFinite(estimatedFrames) && estimatedFrames > 0
      ? estimatedFrames
      : timeWeights[index];
  });

  const weightedAverage = (key, weights) => {
    let weightedTotal = 0;
    let totalWeight = 0;
    samples.forEach((sample, index) => {
      const value = Number(sample[key]);
      const weight = weights[index];
      if (!Number.isFinite(value) || !Number.isFinite(weight) || weight <= 0) return;
      weightedTotal += value * weight;
      totalWeight += weight;
    });
    return totalWeight > 0 ? weightedTotal / totalWeight : Number.NaN;
  };

  const maximum = (key) => {
    const values = samples.map((sample) => Number(sample[key])).filter(Number.isFinite);
    return values.length > 0 ? Math.max(...values) : Number.NaN;
  };

  const percentile = (key, quantile) => {
    const values = samples
      .map((sample) => Number(sample[key]))
      .filter(Number.isFinite)
      .sort((a, b) => a - b);
    if (values.length === 0) return Number.NaN;
    if (values.length === 1) return values[0];
    const position = (values.length - 1) * quantile;
    const lower = Math.floor(position);
    const upper = Math.ceil(position);
    const fraction = position - lower;
    return values[lower] + (values[upper] - values[lower]) * fraction;
  };

  const latest = samples[samples.length - 1];
  const latestNumber = (key) => {
    const value = Number(latest[key]);
    return Number.isFinite(value) ? value : Number.NaN;
  };
  const latestString = (key) => typeof latest[key] === "string" ? latest[key] : "";
  return {
    samples: samples.length,
    fps: weightedAverage("fps", timeWeights),
    frameAverageMs: weightedAverage("frameAverageMs", frameWeights),
    p95Ms: percentile("frameP95Ms", 0.95),
    hitchMs: maximum("maxHitchMs"),
    simulationAverageMs: weightedAverage("simulationUpdateAverageMs", frameWeights),
    simulationMaxMs: maximum("simulationUpdateMaxMs"),
    unitUpdateAverageMs: weightedAverage("unitUpdateAverageMs", frameWeights),
    unitUpdatePreparationAverageMs: weightedAverage("unitUpdatePreparationAverageMs", frameWeights),
    unitUpdateLoopAverageMs: weightedAverage("unitUpdateLoopAverageMs", frameWeights),
    unitUpdateCleanupAverageMs: weightedAverage("unitUpdateCleanupAverageMs", frameWeights),
    unitUpdateMaintenanceAverageMs: weightedAverage("unitUpdateMaintenanceAverageMs", frameWeights),
    unitUpdateBehaviorAverageMs: weightedAverage("unitUpdateBehaviorAverageMs", frameWeights),
    unitUpdateBadgeAverageMs: weightedAverage("unitUpdateBadgeAverageMs", frameWeights),
    unitUpdateOtherAverageMs: weightedAverage("unitUpdateOtherAverageMs", frameWeights),
    fieldSiegeAverageMs: weightedAverage("fieldSiegeAverageMs", frameWeights),
    unitCollisionAverageMs: weightedAverage("unitCollisionAverageMs", frameWeights),
    buildingCollisionAverageMs: weightedAverage("buildingCollisionAverageMs", frameWeights),
    resourceCollisionAverageMs: weightedAverage("resourceCollisionAverageMs", frameWeights),
    combatSpatialIndexAverageMs: weightedAverage("combatSpatialIndexAverageMs", frameWeights),
    unitVisualSyncAverageMs: weightedAverage("unitVisualSyncAverageMs", frameWeights),
    simulationOtherAverageMs: weightedAverage("simulationOtherAverageMs", frameWeights),
    renderAverageMs: weightedAverage("renderCallAverageMs", frameWeights),
    renderMaxMs: maximum("renderCallMaxMs"),
    aiDecisionLastMs: Number(latest.aiDecisionLastMs),
    aiDecisionAverageMs: Number(latest.aiDecisionAverageMs),
    aiDecisionMaxMs: Number(latest.aiDecisionMaxMs),
    aiDecisionSamples: latestNumber("aiDecisionTimingSamples"),
    aiHeartbeat: latestNumber("aiDecisionCount"),
    aiDecisionAccumulatorSeconds: latestNumber("aiDecisionAccumulatorSeconds"),
    aStarSearches: latestNumber("pathSearchSamples"),
    aStarAiSearches: latestNumber("aiPathSearchSamples"),
    aStarEmptyPaths: latestNumber("emptyPathSearches"),
    aStarAiEmptyPaths: latestNumber("aiEmptyPathSearches"),
    aStarAverageMs: latestNumber("pathSearchAverageMs"),
    aStarMaxMs: latestNumber("pathSearchMaxMs"),
    aliveUnits: latestNumber("aliveUnits"),
    aiAliveUnits: latestNumber("aiAliveUnits"),
    aiStalledUnits: latestNumber("aiStalledUnits"),
    aiPathRecoveryCount: latestNumber("aiPathRecoveryCount"),
    aiMaxStuckSeconds: latestNumber("aiMaxStuckSeconds"),
    aiIdleUnits: latestNumber("aiIdleUnits"),
    aiMovingUnits: latestNumber("aiMovingUnits"),
    aiAttackingUnits: latestNumber("aiAttackingUnits"),
    aiGatheringUnits: latestNumber("aiGatheringUnits"),
    aiReturningUnits: latestNumber("aiReturningUnits"),
    aiBuildingUnits: latestNumber("aiBuildingUnits"),
    aiAssemblingUnits: latestNumber("aiAssemblingUnits"),
    aiGarrisoningUnits: latestNumber("aiGarrisoningUnits"),
    aiQueuedUnits: latestNumber("aiQueuedUnits"),
    aiResearchingBuildings: latestNumber("aiResearchingBuildings"),
    projectileCount: latestNumber("projectileCount"),
    activeParticles: latestNumber("activeParticles"),
    particleCapacity: latestNumber("particleCapacity"),
    pixelRatio: latestNumber("pixelRatio"),
    qualityLevel: latestNumber("qualityLevel"),
    stressUnitCount: latestNumber("stressUnitCount"),
    stressSeed: latestNumber("stressSeed"),
    mapPreset: latestString("mapPreset"),
    gameDurationSeconds: latestNumber("gameDurationSeconds"),
    gameSpeed: latestNumber("gameSpeed"),
    gameState: latestString("gameState"),
    participantCount: latestNumber("participantCount"),
    aiParticipantCount: latestNumber("aiParticipantCount"),
    viewportWidth: latestNumber("viewportWidth"),
    viewportHeight: latestNumber("viewportHeight"),
    drawCalls: Math.round(weightedAverage("drawCalls", timeWeights)),
    drawCallsMax: maximum("drawCalls"),
    triangles: Math.round(weightedAverage("triangles", timeWeights)),
    trianglesMax: maximum("triangles"),
    renderer: latestString("rendererMode") || "unknown",
  };
}
