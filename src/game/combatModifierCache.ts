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
  // Most healthy units stay inside the neutral morale / clear suppression
  // bands for an entire match. The cache starts neutral, so skip both band
  // lookups until either source can actually cross a gameplay threshold.
  if (
    cache.moraleBand === 0 &&
    cache.suppressionBand === 0 &&
    (!Number.isFinite(morale) || morale >= 70) &&
    (!Number.isFinite(suppression) || suppression < 20)
  ) return 0;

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

/** Shared read-only fallback for units that have never left neutral morale/pressure. */
export const NEUTRAL_UNIT_COMBAT_MODIFIER_CACHE: Readonly<UnitCombatModifierCache> = Object.freeze({
  moraleBand: 0,
  suppressionBand: 0,
  moraleMovementSpeedMultiplier: 1,
  moraleAttackRateMultiplier: 1,
  suppressionMovementSpeedMultiplier: 1,
  suppressionAttackRateMultiplier: 1,
});

/**
 * A per-unit mutable cache is only needed once a score crosses a gameplay
 * modifier threshold. NaN/infinities keep the same neutral fallback as the
 * authoritative band helpers.
 */
export function requiresUnitCombatModifierCache(morale: number, suppression: number): boolean {
  return (
    (Number.isFinite(morale) && morale < 70) ||
    (Number.isFinite(suppression) && suppression >= 20)
  );
}
