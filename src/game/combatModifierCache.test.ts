import assert from 'node:assert/strict';
import test from 'node:test';
import { getMoraleCombatModifiers } from './combatMorale';
import { getSuppressionCombatModifiers } from './combatSuppression';
import {
  createUnitCombatModifierCache,
  updateUnitCombatModifierCache,
  UNIT_COMBAT_MORALE_CACHE_DIRTY,
  UNIT_COMBAT_SUPPRESSION_CACHE_DIRTY,
} from './combatModifierCache';

test('unit combat modifier cache matches the authoritative morale and suppression bands', () => {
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
  }
});

test('unit combat modifier cache skips unchanged bands and refreshes only changed source values', () => {
  const cache = createUnitCombatModifierCache();
  assert.equal(
    updateUnitCombatModifierCache(cache, 82, 10),
    UNIT_COMBAT_MORALE_CACHE_DIRTY | UNIT_COMBAT_SUPPRESSION_CACHE_DIRTY,
  );
  assert.equal(updateUnitCombatModifierCache(cache, 82, 10), 0);

  assert.equal(updateUnitCombatModifierCache(cache, 48, 10), UNIT_COMBAT_MORALE_CACHE_DIRTY);
  assert.equal(cache.moraleMovementSpeedMultiplier, getMoraleCombatModifiers(48).movementSpeedMultiplier);
  assert.equal(cache.suppressionMovementSpeedMultiplier, getSuppressionCombatModifiers(10).movementSpeedMultiplier);

  assert.equal(updateUnitCombatModifierCache(cache, 48, 54), UNIT_COMBAT_SUPPRESSION_CACHE_DIRTY);
  assert.equal(cache.moraleAttackRateMultiplier, getMoraleCombatModifiers(48).attackRateMultiplier);
  assert.equal(cache.suppressionAttackRateMultiplier, getSuppressionCombatModifiers(54).attackRateMultiplier);
});

test('unit combat modifier cache treats NaN inputs as stable until the input changes', () => {
  const cache = createUnitCombatModifierCache();
  // An uninitialized cache already uses neutral x1 modifiers, which are also
  // the authoritative fallback for NaN; therefore no GPU/gameplay value changes.
  assert.equal(updateUnitCombatModifierCache(cache, Number.NaN, Number.NaN), 0);
  assert.equal(updateUnitCombatModifierCache(cache, Number.NaN, Number.NaN), 0);
  assert.equal(cache.moraleMovementSpeedMultiplier, 1);
  assert.equal(cache.suppressionMovementSpeedMultiplier, 1);
});
