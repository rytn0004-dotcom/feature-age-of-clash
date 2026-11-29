import { getMoraleCombatModifiers } from './combatMorale';
import { getSuppressionCombatModifiers } from './combatSuppression';

/**
 * Unit-local cache for the immutable combat modifiers derived from morale and
 * suppression. The inputs are compared exactly so impacts applied mid-frame
 * invalidate the corresponding side before the next movement calculation.
 */
export interface UnitCombatModifierCache {
  moraleScore: number;
  suppressionScore: number;
  moraleMovementSpeedMultiplier: number;
  moraleAttackRateMultiplier: number;
  suppressionMovementSpeedMultiplier: number;
  suppressionAttackRateMultiplier: number;
}

export const UNIT_COMBAT_MORALE_CACHE_DIRTY = 1;
export const UNIT_COMBAT_SUPPRESSION_CACHE_DIRTY = 2;

export function createUnitCombatModifierCache(): UnitCombatModifierCache {
  return {
    moraleScore: Number.NaN,
    suppressionScore: Number.NaN,
    moraleMovementSpeedMultiplier: 1,
    moraleAttackRateMultiplier: 1,
    suppressionMovementSpeedMultiplier: 1,
    suppressionAttackRateMultiplier: 1,
  };
}

/** Refreshes only modifier bands whose source values have actually changed. */
export function updateUnitCombatModifierCache(
  cache: UnitCombatModifierCache,
  morale: number,
  suppression: number,
): number {
  let dirty = 0;
  if (!Object.is(cache.moraleScore, morale)) {
    const modifiers = getMoraleCombatModifiers(morale);
    cache.moraleScore = morale;
    cache.moraleMovementSpeedMultiplier = modifiers.movementSpeedMultiplier;
    cache.moraleAttackRateMultiplier = modifiers.attackRateMultiplier;
    dirty |= UNIT_COMBAT_MORALE_CACHE_DIRTY;
  }
  if (!Object.is(cache.suppressionScore, suppression)) {
    const modifiers = getSuppressionCombatModifiers(suppression);
    cache.suppressionScore = suppression;
    cache.suppressionMovementSpeedMultiplier = modifiers.movementSpeedMultiplier;
    cache.suppressionAttackRateMultiplier = modifiers.attackRateMultiplier;
    dirty |= UNIT_COMBAT_SUPPRESSION_CACHE_DIRTY;
  }
  return dirty;
}
