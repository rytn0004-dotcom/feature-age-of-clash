export const COMBAT_TARGET_SCAN_INTERVAL_SECONDS = 0.16;
const MIN_TARGET_SCAN_INTERVAL_SECONDS = 0.12;
const INITIAL_SCAN_PHASE_BUCKETS = 8;

export interface CombatTargetScanState {
  id: string;
  combatTargetScanCooldown?: number;
  /** Stable per-unit interval cached after the first deterministic ID hash. */
  combatTargetScanIntervalSeconds?: number;
}

function getUnitScanHash(unitId: string): number {
  let hash = 2166136261;
  for (let index = 0; index < unitId.length; index++) {
    hash = Math.imul(hash ^ unitId.charCodeAt(index), 16777619);
  }
  return hash >>> 0;
}

function getUnitScanBucket(unitId: string): number {
  return getUnitScanHash(unitId) % INITIAL_SCAN_PHASE_BUCKETS;
}

/** First smart-retarget scan is spread across the unchanged 0.85s interval. */
export const COMBAT_RETARGET_SCAN_INTERVAL_SECONDS = 0.85;

export function getInitialCombatRetargetPhaseSeconds(unitId: string): number {
  // Avalanche the FNV hash so sequential IDs (unit_0, unit_1, ...) still
  // cover the complete interval instead of clustering in a narrow phase band.
  let hash = getUnitScanHash(unitId);
  hash ^= hash >>> 16;
  hash = Math.imul(hash, 0x7feb352d);
  hash ^= hash >>> 15;
  hash = Math.imul(hash, 0x846ca68b);
  hash ^= hash >>> 16;
  return ((hash >>> 0) / 0x100000000) * COMBAT_RETARGET_SCAN_INTERVAL_SECONDS;
}

function getInitialScanPhaseFromBucket(bucket: number): number {
  return (bucket / INITIAL_SCAN_PHASE_BUCKETS) * COMBAT_TARGET_SCAN_INTERVAL_SECONDS;
}

function getUnitScanIntervalFromBucket(bucket: number): number {
  return MIN_TARGET_SCAN_INTERVAL_SECONDS +
    (bucket / (INITIAL_SCAN_PHASE_BUCKETS - 1)) *
    (COMBAT_TARGET_SCAN_INTERVAL_SECONDS - MIN_TARGET_SCAN_INTERVAL_SECONDS);
}

/**
 * Returns true when a unit should refresh nearby enemy acquisition.
 * Stable ID phases and per-unit intervals spread large groups across the cadence;
 * the maximum added detection delay is 160 ms and does not alter attack timing.
 */
export function consumeCombatTargetScanCooldown(
  unit: CombatTargetScanState,
  dt: number,
): boolean {
  const storedCooldown = unit.combatTargetScanCooldown;
  const storedInterval = unit.combatTargetScanIntervalSeconds;

  // The normal per-frame path has an already validated interval and countdown.
  // Keep this branch branch-light: large moving armies call it much more often
  // than they actually acquire a new target.
  if (
    Number.isFinite(dt) &&
    dt >= 0 &&
    Number.isFinite(storedCooldown) &&
    Number.isFinite(storedInterval) &&
    storedInterval! >= MIN_TARGET_SCAN_INTERVAL_SECONDS &&
    storedInterval! <= COMBAT_TARGET_SCAN_INTERVAL_SECONDS
  ) {
    const remaining = storedCooldown! > dt ? storedCooldown! - dt : 0;
    if (remaining > 0) {
      unit.combatTargetScanCooldown = remaining;
      return false;
    }
    unit.combatTargetScanCooldown = storedInterval!;
    return true;
  }

  const safeDt = Number.isFinite(dt) ? Math.max(0, dt) : 0;
  const hasStoredCooldown = Number.isFinite(storedCooldown);
  const hasCachedInterval =
    Number.isFinite(storedInterval) &&
    storedInterval! >= MIN_TARGET_SCAN_INTERVAL_SECONDS &&
    storedInterval! <= COMBAT_TARGET_SCAN_INTERVAL_SECONDS;

  let interval = hasCachedInterval ? storedInterval as number : 0;
  let initialPhase = 0;
  if (!hasCachedInterval || !hasStoredCooldown) {
    // Hash a stable unit ID only when its schedule is first created or restored.
    // Recurring target scans reuse the cached interval instead of re-hashing it.
    const bucket = getUnitScanBucket(unit.id);
    if (!hasCachedInterval) interval = getUnitScanIntervalFromBucket(bucket);
    if (!hasStoredCooldown) initialPhase = getInitialScanPhaseFromBucket(bucket);
  }
  unit.combatTargetScanIntervalSeconds = interval;

  const currentCooldown = hasStoredCooldown
    ? Math.max(0, storedCooldown as number)
    : initialPhase;
  const remaining = Math.max(0, currentCooldown - safeDt);

  if (remaining > 0) {
    unit.combatTargetScanCooldown = remaining;
    return false;
  }

  unit.combatTargetScanCooldown = interval;
  return true;
}
