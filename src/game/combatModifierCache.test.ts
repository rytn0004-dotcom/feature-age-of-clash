import assert from 'node:assert/strict';
import test from 'node:test';
import { getMoraleCombatModifierBand, getMoraleCombatModifiers } from './combatMorale';
import { getSuppressionCombatModifierBand, getSuppressionCombatModifiers } from './combatSuppression';
import {
  createUnitCombatModifierCache,
  updateUnitCombatModifierCache,
  UNIT_COMBAT_MORALE_CACHE_DIRTY,
  UNIT_COMBAT_SUPPRESSION_CACHE_DIRTY,
} from './combatModifierCache';

test('unit combat modifier cache matches authoritative values at every morale/suppression boundary', () => {
  const cache = createUnitCombatModifierCache();
  const morale = [100, 70, 69.99, 35, 34.99, 12, 11.99, 0, Number.NaN];
  const suppression = [0, 20, 19.99, 45, 44.99, 75, 74.99, 100, Number.NaN];

  for (let index = 0; index < morale.length; index++) {
    updateUnitCombatModifierCache(cache, morale[index], suppression[index]);
    const expectedMorale = getMoraleCombatModifiers(morale[index]);
    const expectedSuppression = getSuppressionCombatModifiers(suppression[index]);
    assert.equal(cache.moraleMovementSpeedMultiplier, expectedMorale.movementSpeedMultiplier);
    assert.equal(cache.moraleAttackRateMultiplier, expectedMorale.attackRateMultiplier);
    assert.equal(cache.suppressionMovementSpeedMultiplier, expectedSuppression.movementSpeedMultiplier);
    assert.equal(cache.suppressionAttackRateMultiplier, expectedSuppression.attackRateMultiplier);
    assert.equal(cache.moraleBand, getMoraleCombatModifierBand(morale[index]));
    assert.equal(cache.suppressionBand, getSuppressionCombatModifierBand(suppression[index]));
  }
});

test('unit combat modifier cache fast-paths every neutral input without changing threshold boundaries', () => {
  const cache = createUnitCombatModifierCache();
  for (const morale of [100, 99, 85, 70, Number.NaN, Number.POSITIVE_INFINITY]) {
    for (const suppression of [0, 5, 19.99, -1, Number.NaN, Number.POSITIVE_INFINITY]) {
      assert.equal(updateUnitCombatModifierCache(cache, morale, suppression), 0);
      assert.equal(cache.moraleBand, 0);
      assert.equal(cache.suppressionBand, 0);
      assert.equal(cache.moraleMovementSpeedMultiplier, 1);
      assert.equal(cache.suppressionMovementSpeedMultiplier, 1);
    }
  }

  assert.equal(
    updateUnitCombatModifierCache(cache, 69.99, 0),
    UNIT_COMBAT_MORALE_CACHE_DIRTY,
    'the first value below steady morale must enter the correct non-neutral band',
  );
  assert.equal(
    updateUnitCombatModifierCache(cache, 69.99, 20),
    UNIT_COMBAT_SUPPRESSION_CACHE_DIRTY,
    'suppression reaching 20 must leave the neutral clear band',
  );
});

test('unit combat modifier cache skips continuous score changes inside the same bands', () => {
  const cache = createUnitCombatModifierCache();
  assert.equal(updateUnitCombatModifierCache(cache, 100, 0), 0, 'steady/clear is the neutral initial cache');

  assert.equal(
    updateUnitCombatModifierCache(cache, 69.9, 10),
    UNIT_COMBAT_MORALE_CACHE_DIRTY,
  );
  assert.equal(updateUnitCombatModifierCache(cache, 55, 11), 0);
  assert.equal(updateUnitCombatModifierCache(cache, 35, 19.9), 0, '35 remains in the shaken band');
  assert.equal(
    updateUnitCombatModifierCache(cache, 34.5, 20),
    UNIT_COMBAT_MORALE_CACHE_DIRTY | UNIT_COMBAT_SUPPRESSION_CACHE_DIRTY,
    '34.5 and 20 cross their respective modifier thresholds',
  );
  assert.equal(updateUnitCombatModifierCache(cache, 30, 44.99), 0);
  assert.equal(
    updateUnitCombatModifierCache(cache, 11.99, 45),
    UNIT_COMBAT_MORALE_CACHE_DIRTY | UNIT_COMBAT_SUPPRESSION_CACHE_DIRTY,
  );
  assert.equal(updateUnitCombatModifierCache(cache, 10, 74.99), 0);
  assert.equal(updateUnitCombatModifierCache(cache, 10, 75), UNIT_COMBAT_SUPPRESSION_CACHE_DIRTY);
});

test('unit combat modifier cache treats NaN as steady/clear neutral fallback', () => {
  const cache = createUnitCombatModifierCache();
  assert.equal(updateUnitCombatModifierCache(cache, Number.NaN, Number.NaN), 0);
  assert.equal(updateUnitCombatModifierCache(cache, Number.NaN, Number.NaN), 0);
  assert.equal(cache.moraleMovementSpeedMultiplier, 1);
  assert.equal(cache.suppressionMovementSpeedMultiplier, 1);
});

test('neutral units do not require a per-unit modifier cache until a gameplay threshold is crossed', async () => {
  const { requiresUnitCombatModifierCache, NEUTRAL_UNIT_COMBAT_MODIFIER_CACHE } = await import('./combatModifierCache');
  for (const morale of [100, 99, 85, 70, Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY]) {
    for (const suppression of [0, 5, 19.99, -1, Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY]) {
      assert.equal(requiresUnitCombatModifierCache(morale, suppression), false);
    }
  }

  assert.equal(requiresUnitCombatModifierCache(69.99, 0), true);
  assert.equal(requiresUnitCombatModifierCache(100, 20), true);
  assert.equal(requiresUnitCombatModifierCache(69.99, 20), true);
  assert.equal(Object.isFrozen(NEUTRAL_UNIT_COMBAT_MODIFIER_CACHE), true);
  assert.deepEqual(NEUTRAL_UNIT_COMBAT_MODIFIER_CACHE, {
    moraleBand: 0,
    suppressionBand: 0,
    moraleMovementSpeedMultiplier: 1,
    moraleAttackRateMultiplier: 1,
    suppressionMovementSpeedMultiplier: 1,
    suppressionAttackRateMultiplier: 1,
  });
});
