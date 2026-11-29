import { getMoraleCombatModifierBand, getMoraleCombatModifiers } from './combatMorale';
import { getSuppressionCombatModifierBand, getSuppressionCombatModifiers } from './combatSuppression';

/**
 * Unit-local cache for the immutable combat modifiers derived from discrete
 * morale/suppression bands. Smooth score recovery within one band does not
 * affect the multipliers and therefore must not invalidate this cache.
 */
export interface UnitCombatModifierCache {
  moraleBand: 0 | 1 | 2 | 3;
  suppressionBand: 0 | 1 | 2 | 3;
  moraleMovementSpeedMultiplier: number;
  moraleAttackRateMultiplier: number;
  suppressionMovementSpeedMultiplier: number;
  suppressionAttackRateMultiplier: number;
}

export const UNIT_COMBAT_MORALE_CACHE_DIRTY = 1;
export const UNIT_COMBAT_SUPPRESSION_CACHE_DIRTY = 2;

/** Initial steady/clear bands already carry the neutral x1 multipliers. */
export function createUnitCombatModifierCache(): UnitCombatModifierCache {
  return {
    moraleBand: 0,
    suppressionBand: 0,
    moraleMovementSpeedMultiplier: 1,
    moraleAttackRateMultiplier: 1,
    suppressionMovementSpeedMultiplier: 1,
    suppressionAttackRateMultiplier: 1,
  };
}

/** Refreshes only when a source crosses a gameplay-relevant modifier threshold. */
export function updateUnitCombatModifierCache(
  cache: UnitCombatModifierCache,
  morale: number,
  suppression: number,
): number {
  let dirty = 0;
  const moraleBand = getMoraleCombatModifierBand(morale);
  if (cache.moraleBand !== moraleBand) {
    const modifiers = getMoraleCombatModifiers(morale);
    cache.moraleBand = moraleBand;
    cache.moraleMovementSpeedMultiplier = modifiers.movementSpeedMultiplier;
    cache.moraleAttackRateMultiplier = modifiers.attackRateMultiplier;
    dirty |= UNIT_COMBAT_MORALE_CACHE_DIRTY;
  }

  const suppressionBand = getSuppressionCombatModifierBand(suppression);
  if (cache.suppressionBand !== suppressionBand) {
    const modifiers = getSuppressionCombatModifiers(suppression);
    cache.suppressionBand = suppressionBand;
    cache.suppressionMovementSpeedMultiplier = modifiers.movementSpeedMultiplier;
    cache.suppressionAttackRateMultiplier = modifiers.attackRateMultiplier;
    dirty |= UNIT_COMBAT_SUPPRESSION_CACHE_DIRTY;
  }
  return dirty;
}
