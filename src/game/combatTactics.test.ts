import test from 'node:test';
import assert from 'node:assert/strict';
import {
  getDirectionalAttackModifier,
  getDirectionalAttackModifierValues,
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

function getLegacyDirectionalAttackModifier(input: Parameters<typeof getDirectionalAttackModifier>[0]) {
  const values = [
    input.attackerX,
    input.attackerZ,
    input.defenderX,
    input.defenderZ,
    input.defenderFacingX,
    input.defenderFacingZ,
  ];
  if (!values.every(Number.isFinite)) return { zone: 'front' as const, multiplier: 1 };
  if (input.attackerCategory !== 'melee' && input.attackerCategory !== 'cavalry') {
    return { zone: 'front' as const, multiplier: 1 };
  }

  const dx = input.attackerX - input.defenderX;
  const dz = input.attackerZ - input.defenderZ;
  const distance = Math.hypot(dx, dz);
  const facingLength = Math.hypot(input.defenderFacingX, input.defenderFacingZ);
  if (distance < 0.001 || facingLength < 0.001) {
    return { zone: 'front' as const, multiplier: 1 };
  }

  const facingDot =
    (dx / distance) * (input.defenderFacingX / facingLength) +
    (dz / distance) * (input.defenderFacingZ / facingLength);
  if (facingDot >= 0.35) return { zone: 'front' as const, multiplier: 1 };
  const rear = facingDot <= -0.45;
  const cavalry = input.attackerCategory === 'cavalry';
  const vulnerable = input.defenderCategory === 'ranged' || input.defenderCategory === 'siege';
  return rear
    ? { zone: 'rear' as const, multiplier: (cavalry ? 1.32 : 1.24) + (vulnerable ? 0.04 : 0) }
    : { zone: 'flank' as const, multiplier: cavalry ? 1.18 : 1.12 };
}

test('directional attack scalar path reuses the output record and matches the compatibility wrapper', () => {
  const output = { zone: 'front' as const, multiplier: 1 };
  const cases = [
    base,
    { ...base, attackerX: 2, attackerZ: 0 },
    { ...base, attackerZ: -2, attackerCategory: 'cavalry' as const, defenderCategory: 'siege' as const },
    { ...base, defenderFacingX: Number.NaN },
    { ...base, attackerCategory: 'ranged' as const },
    { ...base, attackerX: 1e200, defenderX: -1e200 },
  ];
  for (const input of cases) {
    const expected = getDirectionalAttackModifier(input);
    const actual = getDirectionalAttackModifierValues(
      input.attackerX,
      input.attackerZ,
      input.defenderX,
      input.defenderZ,
      input.defenderFacingX,
      input.defenderFacingZ,
      input.attackerCategory,
      input.defenderCategory,
      output,
    );
    assert.equal(actual, output, 'the caller-provided output object must be reused');
    assert.deepEqual(actual, expected);
  }
});

test('squared directional attack classification matches the previous normalized-dot behavior', () => {
  let randomState = 0x4a6f7921;
  const random = () => {
    randomState = (Math.imul(randomState, 1664525) + 1013904223) >>> 0;
    return randomState / 0x100000000;
  };
  const attackerCategories = ['melee', 'cavalry', 'ranged', 'siege', 'special'] as const;
  const defenderCategories = ['melee', 'cavalry', 'ranged', 'siege', 'special'] as const;

  for (let index = 0; index < 4096; index++) {
    const input = {
      attackerX: random() * 240 - 120,
      attackerZ: random() * 240 - 120,
      defenderX: random() * 240 - 120,
      defenderZ: random() * 240 - 120,
      defenderFacingX: random() * 4 - 2,
      defenderFacingZ: random() * 4 - 2,
      attackerCategory: attackerCategories[index % attackerCategories.length],
      defenderCategory: defenderCategories[Math.floor(index / attackerCategories.length) % defenderCategories.length],
    };
    assert.deepEqual(
      getDirectionalAttackModifier(input),
      getLegacyDirectionalAttackModifier(input),
      'classification changed for deterministic sample ' + index,
    );
  }
});

test('directional attack thresholds and unusual finite magnitudes retain legacy classifications', () => {
  const thresholdInputs = [0.35 - 1e-12, 0.35, 0.35 + 1e-12, -0.45 - 1e-12, -0.45, -0.45 + 1e-12];
  for (const facingDot of thresholdInputs) {
    const input = {
      ...base,
      attackerX: Math.sqrt(1 - facingDot * facingDot),
      attackerZ: facingDot,
    };
    assert.deepEqual(
      getDirectionalAttackModifier(input),
      getLegacyDirectionalAttackModifier(input),
    );
  }

  const unusualInputs = [
    { ...base, attackerX: 1e200, defenderX: -1e200 },
    { ...base, defenderFacingX: 1e200, defenderFacingZ: -1e200 },
    { ...base, attackerX: 0, attackerZ: 0.000999 },
    { ...base, attackerX: 0, attackerZ: 0.001 },
    { ...base, attackerX: 0, attackerZ: 0.001001 },
  ];
  for (const input of unusualInputs) {
    assert.deepEqual(
      getDirectionalAttackModifier(input),
      getLegacyDirectionalAttackModifier(input),
    );
  }
});
