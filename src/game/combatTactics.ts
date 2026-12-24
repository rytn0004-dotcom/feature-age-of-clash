import type { UnitCategory } from '../types/game';

export type DirectionalAttackZone = 'front' | 'flank' | 'rear';

export interface MeleeCombatApproachPoint {
  x: number;
  z: number;
}

export interface MeleeCombatApproachInput {
  attackerX: number;
  attackerZ: number;
  targetX: number;
  targetZ: number;
  targetRadius: number;
  attackRange: number;
}

/**
 * Writes a close-combat destination just inside weapon reach instead of the
 * target's centre. This prevents multiple melee units from converging on and
 * overshooting the same occupied point while still stopping inside attack range.
 */
export function writeMeleeCombatApproachPoint(
  output: MeleeCombatApproachPoint,
  input: MeleeCombatApproachInput,
): MeleeCombatApproachPoint {
  const { attackerX, attackerZ, targetX, targetZ, targetRadius, attackRange } = input;
  output.x = Number.isFinite(targetX) ? targetX : Number.isFinite(attackerX) ? attackerX : 0;
  output.z = Number.isFinite(targetZ) ? targetZ : Number.isFinite(attackerZ) ? attackerZ : 0;

  if (
    !Number.isFinite(attackerX) ||
    !Number.isFinite(attackerZ) ||
    !Number.isFinite(targetX) ||
    !Number.isFinite(targetZ) ||
    !Number.isFinite(targetRadius) ||
    !Number.isFinite(attackRange) ||
    targetRadius < 0 ||
    attackRange < 0
  ) return output;

  const dx = attackerX - targetX;
  const dz = attackerZ - targetZ;
  const distance = Math.hypot(dx, dz);
  if (distance < 1e-6) return output;

  const desiredEffectiveGap = Math.min(attackRange, Math.max(0.2, attackRange * 0.82));
  const desiredCentreDistance = targetRadius + desiredEffectiveGap;
  output.x = targetX + (dx / distance) * desiredCentreDistance;
  output.z = targetZ + (dz / distance) * desiredCentreDistance;
  return output;
}

export interface DirectionalAttackResult {
  zone: DirectionalAttackZone;
  multiplier: number;
}

export interface DirectionalAttackInput {
  attackerX: number;
  attackerZ: number;
  defenderX: number;
  defenderZ: number;
  /** Unit facing vector, where (0, 1) faces positive Z. */
  defenderFacingX: number;
  defenderFacingZ: number;
  attackerCategory: UnitCategory;
  defenderCategory: UnitCategory;
}

const FRONT_RESULT: DirectionalAttackResult = { zone: 'front', multiplier: 1 };

function writeDirectionalAttackResult(
  output: DirectionalAttackResult | undefined,
  zone: DirectionalAttackZone,
  multiplier: number,
): DirectionalAttackResult {
  if (!output) {
    return zone === 'front' && multiplier === 1
      ? FRONT_RESULT
      : { zone, multiplier };
  }
  output.zone = zone;
  output.multiplier = multiplier;
  return output;
}

/**
 * Allocation-free directional attack calculation for combat hot paths.
 * Supplying an output record reuses it for front, flank and rear results.
 */
export function getDirectionalAttackModifierValues(
  attackerX: number,
  attackerZ: number,
  defenderX: number,
  defenderZ: number,
  defenderFacingX: number,
  defenderFacingZ: number,
  attackerCategory: UnitCategory,
  defenderCategory: UnitCategory,
  output?: DirectionalAttackResult,
): DirectionalAttackResult {
  if (
    !Number.isFinite(attackerX) ||
    !Number.isFinite(attackerZ) ||
    !Number.isFinite(defenderX) ||
    !Number.isFinite(defenderZ) ||
    !Number.isFinite(defenderFacingX) ||
    !Number.isFinite(defenderFacingZ)
  ) return writeDirectionalAttackResult(output, 'front', 1);
  if (attackerCategory !== 'melee' && attackerCategory !== 'cavalry') {
    return writeDirectionalAttackResult(output, 'front', 1);
  }

  const dx = attackerX - defenderX;
  const dz = attackerZ - defenderZ;
  const facingX = defenderFacingX;
  const facingZ = defenderFacingZ;
  const distanceSquared = dx * dx + dz * dz;
  const facingLengthSquared = facingX * facingX + facingZ * facingZ;

  // Compare squared cosine thresholds on ordinary battlefield coordinates.
  // This avoids two Math.hypot calls and the associated divisions on the
  // common path. Near either threshold, retain the original normalized-dot
  // calculation so floating-point edge cases keep their exact classification.
  let isRearAttack = false;
  let classificationResolved = false;
  const minimumLengthSquared = 1e-6 * (1 + Number.EPSILON * 8);
  if (
    Number.isFinite(distanceSquared) &&
    Number.isFinite(facingLengthSquared) &&
    distanceSquared > minimumLengthSquared &&
    facingLengthSquared > minimumLengthSquared
  ) {
    const dot = dx * facingX + dz * facingZ;
    const combinedSquared = distanceSquared * facingLengthSquared;
    const dotSquared = dot * dot;
    if (
      Number.isFinite(dot) &&
      Number.isFinite(combinedSquared) &&
      Number.isFinite(dotSquared)
    ) {
      const frontLimitSquared = 0.35 * 0.35 * combinedSquared;
      const rearLimitSquared = 0.45 * 0.45 * combinedSquared;
      const comparisonScale = Math.max(
        dotSquared,
        frontLimitSquared,
        rearLimitSquared,
        Number.MIN_VALUE,
      );
      const comparisonSlack = comparisonScale * Number.EPSILON * 8;

      if (dot >= 0) {
        if (dotSquared > frontLimitSquared + comparisonSlack) return writeDirectionalAttackResult(output, 'front', 1);
        if (dotSquared < frontLimitSquared - comparisonSlack) {
          classificationResolved = true;
        }
      } else {
        if (dotSquared > rearLimitSquared + comparisonSlack) {
          isRearAttack = true;
          classificationResolved = true;
        } else if (dotSquared < rearLimitSquared - comparisonSlack) {
          classificationResolved = true;
        }
      }
    }
  }

  if (!classificationResolved) {
    const distance = Math.hypot(dx, dz);
    const facingLength = Math.hypot(facingX, facingZ);
    if (distance < 0.001 || facingLength < 0.001) return writeDirectionalAttackResult(output, 'front', 1);

    const facingDot =
      (dx / distance) * (facingX / facingLength) +
      (dz / distance) * (facingZ / facingLength);
    if (facingDot >= 0.35) return writeDirectionalAttackResult(output, 'front', 1);
    isRearAttack = facingDot <= -0.45;
  }

  const isCavalry = input.attackerCategory === 'cavalry';
  const vulnerableBackline =
    input.defenderCategory === 'ranged' || input.defenderCategory === 'siege';

  if (isRearAttack) {
    return writeDirectionalAttackResult(
      output,
      'rear',
      (isCavalry ? 1.32 : 1.24) + (vulnerableBackline ? 0.04 : 0),
    );
  }

  return writeDirectionalAttackResult(output, 'flank', isCavalry ? 1.18 : 1.12);
}

/**
 * Object-shaped compatibility wrapper for tools/tests and non-hot callers.
 * The engine uses getDirectionalAttackModifierValues with a reusable output.
 */
export function getDirectionalAttackModifier(
  input: DirectionalAttackInput,
): DirectionalAttackResult {
  return getDirectionalAttackModifierValues(
    input.attackerX,
    input.attackerZ,
    input.defenderX,
    input.defenderZ,
    input.defenderFacingX,
    input.defenderFacingZ,
    input.attackerCategory,
    input.defenderCategory,
  );
}
