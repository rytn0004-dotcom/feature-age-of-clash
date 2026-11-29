import test from 'node:test';
import assert from 'node:assert/strict';
import {
  getDirectionalAttackModifier,
  writeMeleeCombatApproachPoint,
} from './combatTactics';

const base = {
  attackerX: 0,
  attackerZ: 2,
  defenderX: 0,
  defenderZ: 0,
  defenderFacingX: 0,
  defenderFacingZ: 1,
  attackerCategory: 'melee' as const,
  defenderCategory: 'melee' as const,
};

test('a frontal melee attack keeps normal damage', () => {
  assert.deepEqual(getDirectionalAttackModifier(base), {
    zone: 'front',
    multiplier: 1,
  });
});

test('a side attack gives infantry a modest flanking bonus', () => {
  const result = getDirectionalAttackModifier({
    ...base,
    attackerX: 2,
    attackerZ: 0,
  });
  assert.equal(result.zone, 'flank');
  assert.equal(result.multiplier, 1.12);
});

test('a rear attack rewards melee infantry more than a side attack', () => {
  const result = getDirectionalAttackModifier({
    ...base,
    attackerZ: -2,
  });
  assert.equal(result.zone, 'rear');
  assert.equal(result.multiplier, 1.24);
});

test('cavalry has a stronger flank and rear attack than infantry', () => {
  const flank = getDirectionalAttackModifier({
    ...base,
    attackerX: 2,
    attackerZ: 0,
    attackerCategory: 'cavalry',
  });
  const rear = getDirectionalAttackModifier({
    ...base,
    attackerZ: -2,
    attackerCategory: 'cavalry',
  });
  assert.equal(flank.multiplier, 1.18);
  assert.equal(rear.multiplier, 1.32);
});

test('rear attacks are especially effective against ranged and siege units', () => {
  const result = getDirectionalAttackModifier({
    ...base,
    attackerZ: -2,
    attackerCategory: 'cavalry',
    defenderCategory: 'ranged',
  });
  assert.equal(result.zone, 'rear');
  assert.equal(result.multiplier, 1.36);
});

test('ranged, siege and special attackers do not gain melee positional bonuses', () => {
  for (const category of ['ranged', 'siege', 'special'] as const) {
    const result = getDirectionalAttackModifier({
      ...base,
      attackerZ: -2,
      attackerCategory: category,
    });
    assert.equal(result.zone, 'front');
    assert.equal(result.multiplier, 1);
  }
});

test('an invalid or overlapping attack position safely falls back to normal damage', () => {
  assert.equal(
    getDirectionalAttackModifier({ ...base, attackerX: Number.NaN }).multiplier,
    1,
  );
  assert.equal(
    getDirectionalAttackModifier({ ...base, attackerX: 0, attackerZ: 0 }).multiplier,
    1,
  );
  assert.equal(
    getDirectionalAttackModifier({ ...base, defenderFacingZ: 0 }).multiplier,
    1,
  );
});


test('melee approach points stop inside weapon range without targeting the enemy centre', () => {
  const output = { x: 0, z: 0 };
  const result = writeMeleeCombatApproachPoint(output, {
    attackerX: 0,
    attackerZ: 8,
    targetX: 0,
    targetZ: 0,
    targetRadius: 0.7,
    attackRange: 1.5,
  });
  assert.equal(result, output, 'the caller-owned point is reused');
  const centreDistance = Math.hypot(result.x, result.z);
  assert.ok(Math.abs(centreDistance - (0.7 + 1.5 * 0.82)) < 1e-9);
  assert.ok(centreDistance > 0.7);
  assert.ok(centreDistance - 0.7 < 1.5);
});

test('melee approach point follows the attacker-facing side of a moving target', () => {
  const output = { x: 0, z: 0 };
  writeMeleeCombatApproachPoint(output, {
    attackerX: 8,
    attackerZ: 4,
    targetX: 2,
    targetZ: 1,
    targetRadius: 0.6,
    attackRange: 1.2,
  });
  assert.ok(output.x > 2);
  assert.ok(output.z > 1);

  writeMeleeCombatApproachPoint(output, {
    attackerX: -8,
    attackerZ: 4,
    targetX: 2,
    targetZ: 1,
    targetRadius: 0.6,
    attackRange: 1.2,
  });
  assert.ok(output.x < 2, 'the approach side updates when the attacker moves around the target');
});

test('invalid approach inputs remain finite and fail safe to the target point', () => {
  const output = { x: 0, z: 0 };
  writeMeleeCombatApproachPoint(output, {
    attackerX: Number.NaN,
    attackerZ: 4,
    targetX: 7,
    targetZ: -3,
    targetRadius: 0.5,
    attackRange: 1.2,
  });
  assert.deepEqual(output, { x: 7, z: -3 });

  writeMeleeCombatApproachPoint(output, {
    attackerX: 0,
    attackerZ: 0,
    targetX: 7,
    targetZ: -3,
    targetRadius: Number.NaN,
    attackRange: 1.2,
  });
  assert.deepEqual(output, { x: 7, z: -3 });
});
