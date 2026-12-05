import type { UnitCategory } from '../types/game';

export interface UnitAttackTiming {
  /** Time spent telegraphing an attack before it can deal damage or launch a shot. */
  windupSeconds: number;
  /** Brief recovery after release; units may move while the timer prevents another strike. */
  recoverySeconds: number;
}

const ATTACK_TIMINGS: Readonly<Record<UnitCategory, UnitAttackTiming>> = Object.freeze({
  worker: Object.freeze({ windupSeconds: 0.2, recoverySeconds: 0.18 }),
  melee: Object.freeze({ windupSeconds: 0.22, recoverySeconds: 0.22 }),
  ranged: Object.freeze({ windupSeconds: 0.18, recoverySeconds: 0.18 }),
  cavalry: Object.freeze({ windupSeconds: 0.27, recoverySeconds: 0.26 }),
  siege: Object.freeze({ windupSeconds: 0.42, recoverySeconds: 0.38 }),
  special: Object.freeze({ windupSeconds: 0.22, recoverySeconds: 0.22 }),
});

export function getUnitAttackTiming(category: UnitCategory): UnitAttackTiming {
  return ATTACK_TIMINGS[category] ?? ATTACK_TIMINGS.melee;
}

export interface AttackWindupProgress {
  remainingSeconds: number;
  ready: boolean;
  cancelled: boolean;
}

/** Advance a committed windup while its target/order remain valid; range is checked only when the swing begins. */
export interface AttackWindupCommitmentState {
  attackerStillAttacking: boolean;
  sameTarget: boolean;
  targetAlive: boolean;
  /** Diagnostic values: they are intentionally ignored after a valid in-range commitment begins. */
  effectiveDistance?: number;
  attackRange?: number;
}

/** Primitive fast path for per-unit combat loops; avoids a temporary state object per attacker. */
export function isUnitAttackCommitmentValid(
  attackerStillAttacking: boolean,
  sameTarget: boolean,
  targetAlive: boolean,
): boolean {
  return attackerStillAttacking && sameTarget && targetAlive;
}

/** Once a swing starts in range, distance is no longer a cancellation condition. */
export function shouldContinueCommittedUnitAttack(
  state: AttackWindupCommitmentState,
): boolean {
  return isUnitAttackCommitmentValid(
    state.attackerStillAttacking,
    state.sameTarget,
    state.targetAlive,
  );
}

/** Advance the recovery clock independently of whether the unit is moving, holding or repositioning. */
export function advanceUnitAttackRecovery(
  remainingSeconds: number,
  deltaSeconds: number,
): number {
  if (!Number.isFinite(remainingSeconds) || remainingSeconds <= 0) return 0;
  const safeDelta = Number.isFinite(deltaSeconds) ? Math.max(0, deltaSeconds) : 0;
  return Math.max(0, remainingSeconds - safeDelta);
}

/**
 * Fast in/out-of-range test for hot combat loops. For finite non-negative
 * distances, radii and ranges, comparing squared distance avoids a square root.
 * Invalid values fall back to the original effective-distance expression.
 */
export function isBeyondUnitAttackRangeSquared(
  distanceSquared: number,
  targetRadius: number,
  attackRange: number,
): boolean {
  if (
    Number.isFinite(distanceSquared) &&
    distanceSquared >= 0 &&
    Number.isFinite(targetRadius) &&
    Number.isFinite(attackRange)
  ) {
    if (attackRange < 0) return true;
    const effectiveRange = targetRadius + attackRange;
    return effectiveRange < 0 || distanceSquared > effectiveRange * effectiveRange;
  }
  return Math.max(0, Math.sqrt(distanceSquared) - targetRadius) > attackRange;
}

export type UnitAttackRecoveryMovementMode = 'ready' | 'hold' | 'pursue' | 'reposition';

/** Recovery remains active while moving; out-of-range targets may be pursued during it. */
export function getUnitAttackRecoveryMovementMode(
  remainingSeconds: number,
  effectiveDistance: number,
  attackRange: number,
  tacticalRepositionNeeded = false,
): UnitAttackRecoveryMovementMode {
  if (!Number.isFinite(remainingSeconds) || remainingSeconds <= 0) return 'ready';
  if (!Number.isFinite(effectiveDistance) || !Number.isFinite(attackRange) || attackRange < 0) {
    return 'hold';
  }
  if (effectiveDistance > attackRange) return 'pursue';
  return tacticalRepositionNeeded ? 'reposition' : 'hold';
}

export function advanceUnitAttackWindup(
  remainingSeconds: number,
  deltaSeconds: number,
  canContinue: boolean,
  output?: AttackWindupProgress,
): AttackWindupProgress {
  const result = output ?? { remainingSeconds: 0, ready: false, cancelled: false };
  if (!canContinue || !Number.isFinite(remainingSeconds) || remainingSeconds < 0) {
    result.remainingSeconds = 0;
    result.ready = false;
    result.cancelled = true;
    return result;
  }

  const safeDelta = Number.isFinite(deltaSeconds) ? Math.max(0, deltaSeconds) : 0;
  const remaining = Math.max(0, remainingSeconds - safeDelta);
  result.remainingSeconds = remaining;
  result.ready = remaining <= 1e-9;
  result.cancelled = false;
  return result;
}


/**
 * Recovery-mode fast path for the combat loop. The previous expression was
 * max(0, sqrt(distanceSquared) - targetRadius) > attackRange; for finite
 * non-negative squared distances this is exactly distanceSquared >
 * (targetRadius + attackRange)^2. Avoid the square root for every recovering
 * attacker while retaining the existing invalid-input and negative-range
 * behavior.
 */
export function getUnitAttackRecoveryMovementModeFromSquared(
  remainingSeconds: number,
  distanceSquared: number,
  targetRadius: number,
  attackRange: number,
  tacticalRepositionNeeded = false,
): UnitAttackRecoveryMovementMode {
  if (!Number.isFinite(remainingSeconds) || remainingSeconds <= 0) return 'ready';
  if (
    !Number.isFinite(distanceSquared) ||
    distanceSquared < 0 ||
    !Number.isFinite(targetRadius) ||
    !Number.isFinite(attackRange) ||
    attackRange < 0
  ) return 'hold';

  const effectiveRange = targetRadius + attackRange;
  const needsPursuit = effectiveRange < 0 ||
    distanceSquared > effectiveRange * effectiveRange;
  if (needsPursuit) return 'pursue';
  return tacticalRepositionNeeded ? 'reposition' : 'hold';
}
