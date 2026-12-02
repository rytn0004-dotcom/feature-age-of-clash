export interface VisualUpdateCadenceState {
  accumulatedSeconds: number;
}

/** Returns elapsed time since the previous refresh when due, preserving remainder and avoiding catch-up bursts. */
export function advanceVisualUpdateCadence(
  state: VisualUpdateCadenceState,
  deltaSeconds: number,
  intervalSeconds: number,
): number {
  if (!Number.isFinite(intervalSeconds) || intervalSeconds <= 0) return 0;
  const previous = Number.isFinite(state.accumulatedSeconds) ? Math.max(0, state.accumulatedSeconds) : 0;
  const elapsed = Number.isFinite(deltaSeconds) && deltaSeconds > 0 ? deltaSeconds : 0;
  const accumulated = previous + elapsed;
  if (accumulated < intervalSeconds) {
    state.accumulatedSeconds = accumulated;
    return 0;
  }
  let remainder = accumulated % intervalSeconds;
  const remainderEpsilon = Math.max(1e-12, intervalSeconds * 1e-10);
  if (remainder < remainderEpsilon || intervalSeconds - remainder < remainderEpsilon) {
    remainder = 0;
  }
  state.accumulatedSeconds = remainder;
  return accumulated;
}


/** Frame-bound visual work should run once, on the last simulation substep of a rendered frame. */
export function isFinalSimulationSubstep(substepIndex: number, substepCount: number): boolean {
  return Number.isInteger(substepIndex) &&
    Number.isInteger(substepCount) &&
    substepCount > 0 &&
    substepIndex === substepCount - 1;
}
