import test from 'node:test';
import assert from 'node:assert/strict';
import {
  advanceUnitAttackWindup,
  advanceUnitAttackRecovery,
  getUnitAttackTiming,
  isUnitAttackCommitmentValid,
  getUnitAttackRecoveryMovementMode,
  getUnitAttackRecoveryMovementModeFromSquared,
  isBeyondUnitAttackRangeSquared,
  shouldContinueCommittedUnitAttack,
} from './unitAttackTiming';

test('unit attack timing gives heavier weapons a more readable windup and recovery', () => {
  const melee = getUnitAttackTiming('melee');
  const ranged = getUnitAttackTiming('ranged');
  const cavalry = getUnitAttackTiming('cavalry');
  const siege = getUnitAttackTiming('siege');

  assert.ok(melee.windupSeconds > ranged.windupSeconds);
  assert.ok(cavalry.windupSeconds > melee.windupSeconds);
  assert.ok(siege.windupSeconds > cavalry.windupSeconds);
  assert.ok(siege.recoverySeconds > ranged.recoverySeconds);
});

test('attack windup cannot release before its full telegraph duration', () => {
  const first = advanceUnitAttackWindup(0.22, 0.1, true);
  assert.equal(first.cancelled, false);
  assert.equal(first.ready, false);
  assert.ok(Math.abs(first.remainingSeconds - 0.12) < 1e-9);

  const second = advanceUnitAttackWindup(first.remainingSeconds, 0.1, true);
  assert.equal(second.ready, false);
  assert.ok(Math.abs(second.remainingSeconds - 0.02) < 1e-9);

  const released = advanceUnitAttackWindup(second.remainingSeconds, 0.03, true);
  assert.equal(released.ready, true);
  assert.equal(released.remainingSeconds, 0);
});

test('a committed attack still releases after its target leaves range', () => {
  // The caller creates this commitment only after the target is first confirmed
  // inside the weapon envelope. Moving out of range afterwards does not revoke it.
  const commitment = {
    attackerStillAttacking: true,
    sameTarget: true,
    targetAlive: true,
    effectiveDistance: 8.5,
    attackRange: 1.8,
  };
  assert.equal(shouldContinueCommittedUnitAttack(commitment), true);

  const first = advanceUnitAttackWindup(0.22, 0.12, shouldContinueCommittedUnitAttack(commitment));
  assert.equal(first.cancelled, false);
  assert.equal(first.ready, false);

  const released = advanceUnitAttackWindup(
    first.remainingSeconds,
    0.11,
    shouldContinueCommittedUnitAttack(commitment),
  );
  assert.equal(released.cancelled, false);
  assert.equal(released.ready, true);
});

test('a new move order, a retarget, or a dead target cancels an unreleased attack', () => {
  const validCommitment = {
    attackerStillAttacking: true,
    sameTarget: true,
    targetAlive: true,
  };
  const invalidCommitments = [
    { ...validCommitment, attackerStillAttacking: false },
    { ...validCommitment, sameTarget: false },
    { ...validCommitment, targetAlive: false },
  ];
  for (const commitment of invalidCommitments) {
    assert.equal(shouldContinueCommittedUnitAttack(commitment), false);
    const cancelled = advanceUnitAttackWindup(
      0.01,
      0.05,
      shouldContinueCommittedUnitAttack(commitment),
    );
    assert.deepEqual(cancelled, {
      remainingSeconds: 0,
      ready: false,
      cancelled: true,
    });
  }
});

test('squared attack range checks preserve the effective collision-radius boundary', () => {
  const radius = 0.4;
  const range = 1.8;
  const boundary = radius + range;

  assert.equal(isBeyondUnitAttackRangeSquared(boundary * boundary, radius, range), false);
  assert.equal(isBeyondUnitAttackRangeSquared((boundary - 0.001) ** 2, radius, range), false);
  assert.equal(isBeyondUnitAttackRangeSquared((boundary + 0.001) ** 2, radius, range), true);
  assert.equal(isBeyondUnitAttackRangeSquared(0, radius, -0.1), true);
});

test('squared attack range checks retain safe fallback behavior for invalid inputs', () => {
  assert.equal(isBeyondUnitAttackRangeSquared(Number.NaN, 0.4, 1.8), false);
  assert.equal(isBeyondUnitAttackRangeSquared(Number.POSITIVE_INFINITY, 0.4, 1.8), true);
  assert.equal(isBeyondUnitAttackRangeSquared(4, Number.NaN, 1.8), false);
  assert.equal(isBeyondUnitAttackRangeSquared(4, 0.4, Number.NaN), false);
});

test('attack recovery permits pursuit and tactical repositioning without unlocking another strike', () => {
  assert.equal(getUnitAttackRecoveryMovementMode(0.18, 4.5, 1.8), 'pursue');
  assert.equal(getUnitAttackRecoveryMovementMode(0.18, 1.4, 1.8), 'hold');
  assert.equal(getUnitAttackRecoveryMovementMode(0.18, 1.4, 1.8, true), 'reposition');
  assert.equal(getUnitAttackRecoveryMovementMode(0, 4.5, 1.8, true), 'ready');
  assert.equal(getUnitAttackRecoveryMovementMode(-0.1, 4.5, 1.8), 'ready');
  assert.equal(getUnitAttackRecoveryMovementMode(0.18, Number.NaN, 1.8, true), 'hold');
});

test('attack recovery timer continues to elapse regardless of movement', () => {
  const duringPursuit = advanceUnitAttackRecovery(0.22, 0.1);
  assert.ok(Math.abs(duringPursuit - 0.12) < 1e-9);
  const duringFormationReposition = advanceUnitAttackRecovery(duringPursuit, 0.1);
  assert.ok(Math.abs(duringFormationReposition - 0.02) < 1e-9);
  assert.equal(advanceUnitAttackRecovery(duringFormationReposition, 0.05), 0);
  assert.equal(advanceUnitAttackRecovery(0.1, Number.NaN), 0.1);
  assert.equal(advanceUnitAttackRecovery(Number.NaN, 0.1), 0);
});

test('invalid frame deltas cannot skip the windup', () => {
  const progress = advanceUnitAttackWindup(0.18, Number.NaN, true);
  assert.equal(progress.remainingSeconds, 0.18);
  assert.equal(progress.ready, false);
  assert.equal(progress.cancelled, false);
});


test('primitive attack commitment validation matches the structured commitment helper', () => {
  const cases = [
    [true, true, true, true],
    [false, true, true, false],
    [true, false, true, false],
    [true, true, false, false],
    [false, false, false, false],
  ] as const;

  for (const [attacking, sameTarget, targetAlive, expected] of cases) {
    assert.equal(
      isUnitAttackCommitmentValid(attacking, sameTarget, targetAlive),
      expected,
    );
    assert.equal(
      shouldContinueCommittedUnitAttack({
        attackerStillAttacking: attacking,
        sameTarget,
        targetAlive,
      }),
      expected,
    );
  }
});

test('attack windup can reuse a caller-owned result without retaining stale flags', () => {
  const scratch = { remainingSeconds: 99, ready: true, cancelled: true };

  const first = advanceUnitAttackWindup(0.18, 0.1, true, scratch);
  assert.equal(first, scratch);
  assert.ok(Math.abs(first.remainingSeconds - 0.08) < 1e-9);
  assert.equal(first.ready, false);
  assert.equal(first.cancelled, false);

  const released = advanceUnitAttackWindup(0.08, 0.1, true, scratch);
  assert.equal(released, scratch);
  assert.equal(released.remainingSeconds, 0);
  assert.equal(released.ready, true);
  assert.equal(released.cancelled, false);

  const cancelled = advanceUnitAttackWindup(0.18, 0.1, false, scratch);
  assert.equal(cancelled, scratch);
  assert.equal(cancelled.remainingSeconds, 0);
  assert.equal(cancelled.ready, false);
  assert.equal(cancelled.cancelled, true);
});


test('squared recovery mode is equivalent to the previous effective-distance rule', () => {
  const distances = [0, 0.01, 0.16, 1, 2.25, 4, 9, 25, 100, 400];
  const radii = [0, 0.32, 0.4, 0.58, 0.72, 1.5, 4.52];
  const ranges = [0, 0.5, 1.8, 2.5, 4, 7, 12];
  for (const distanceSquared of distances) {
    for (const targetRadius of radii) {
      for (const attackRange of ranges) {
        for (const tactical of [false, true]) {
          const previous = getUnitAttackRecoveryMovementMode(
            0.18,
            Math.max(0, Math.sqrt(distanceSquared) - targetRadius),
            attackRange,
            tactical,
          );
          const optimized = getUnitAttackRecoveryMovementModeFromSquared(
            0.18,
            distanceSquared,
            targetRadius,
            attackRange,
            tactical,
          );
          assert.equal(optimized, previous,
            'squared recovery must preserve the legacy result at every range boundary');
        }
      }
    }
  }
});

test('squared recovery mode preserves hold behavior for invalid distances and ranges', () => {
  const invalidCases = [
    [Number.NaN, 0.4, 1.8],
    [Number.POSITIVE_INFINITY, 0.4, 1.8],
    [-1, 0.4, 1.8],
    [1, Number.NaN, 1.8],
    [1, 0.4, Number.NaN],
    [1, 0.4, -0.1],
  ] as const;
  for (const [distanceSquared, targetRadius, attackRange] of invalidCases) {
    assert.equal(
      getUnitAttackRecoveryMovementModeFromSquared(
        0.18, distanceSquared, targetRadius, attackRange, true,
      ),
      'hold',
    );
  }
  assert.equal(
    getUnitAttackRecoveryMovementModeFromSquared(0, 100, 0.4, 1.8, true),
    'ready',
  );
});
