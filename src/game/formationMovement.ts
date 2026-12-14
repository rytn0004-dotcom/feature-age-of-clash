import type { UnitCategory } from '../types/game';
import { isAtLeastRadius2D } from './unitMotion';

export interface FormationMovementMember {
  id: string;
  x: number;
  z: number;
  stuckDuration?: number;
  formationOrderOrigin: { x: number; z: number };
  formationOrderGoal: { x: number; z: number };
}

export interface FormationRegroupState {
  slowestProgress: number;
  activeMemberCount: number;
  stalledMemberCount: number;
}

export const FORMATION_REGROUP_STALL_SECONDS = 1.8;
export const FORMATION_REGROUP_ABANDON_STALL_SECONDS = 4.5;

export interface FormationStallCandidate {
  id: string;
  formationGroupId?: string;
  hp: number;
  stuckDuration?: number;
}

/** Groups recoverable stalled units once per update instead of rescanning the full army per squad. */
export function groupStalledFormationUnits<T extends FormationStallCandidate>(
  units: readonly T[],
): Map<string, T[]> {
  const groups = new Map<string, T[]>();

  for (const unit of units) {
    const groupId = unit.formationGroupId;
    const stuckDuration = unit.stuckDuration || 0;
    if (
      !groupId ||
      unit.hp <= 0 ||
      stuckDuration < FORMATION_REGROUP_STALL_SECONDS ||
      stuckDuration >= FORMATION_REGROUP_ABANDON_STALL_SECONDS
    ) {
      continue;
    }

    const members = groups.get(groupId) || [];
    members.push(unit);
    groups.set(groupId, members);
  }

  for (const members of groups.values()) {
    members.sort(
      (a, b) =>
        (b.stuckDuration || 0) - (a.stuckDuration || 0) ||
        a.id.localeCompare(b.id),
    );
  }

  return groups;
}

/** Returns clamped progress along a squad's shared order vector (0 = start, 1 = goal). */
export function getFormationMoveProgress(
  x: number,
  z: number,
  origin: { x: number; z: number },
  goal: { x: number; z: number },
): number {
  if (
    !Number.isFinite(x) ||
    !Number.isFinite(z) ||
    !Number.isFinite(origin.x) ||
    !Number.isFinite(origin.z) ||
    !Number.isFinite(goal.x) ||
    !Number.isFinite(goal.z)
  ) return 0;
  const dx = goal.x - origin.x;
  const dz = goal.z - origin.z;
  const lengthSquared = dx * dx + dz * dz;
  if (lengthSquared <= 0.0001) return 1;

  const projected = ((x - origin.x) * dx + (z - origin.z) * dz) / lengthSquared;
  return Math.max(0, Math.min(1, projected));
}

/**
 * Starts a short squad regroup window when at least one member has been blocked
 * long enough to trigger path recovery. A member blocked for too long is excluded
 * so one permanently unreachable unit cannot freeze the entire army.
 */
export function measureFormationRegroup(
  members: readonly FormationMovementMember[],
): FormationRegroupState | null {
  if (members.length < 2) return null;

  let activeMemberCount = 0;
  let stalledMemberCount = 0;
  let slowestProgress = 1;

  // Keep this hot-path reducer allocation-free; it runs during group refreshes
  // and can be called for many squads in large battles.
  for (const member of members) {
    if (
      !Number.isFinite(member.x) ||
      !Number.isFinite(member.z) ||
      !Number.isFinite(member.formationOrderOrigin.x) ||
      !Number.isFinite(member.formationOrderOrigin.z) ||
      !Number.isFinite(member.formationOrderGoal.x) ||
      !Number.isFinite(member.formationOrderGoal.z)
    ) continue;

    const stuckDuration = member.stuckDuration;
    if (
      Number.isFinite(stuckDuration) &&
      (stuckDuration as number) >= FORMATION_REGROUP_ABANDON_STALL_SECONDS
    ) continue;

    activeMemberCount++;
    if (
      Number.isFinite(stuckDuration) &&
      (stuckDuration as number) >= FORMATION_REGROUP_STALL_SECONDS
    ) {
      stalledMemberCount++;
    }

    const progress = getFormationMoveProgress(
      member.x,
      member.z,
      member.formationOrderOrigin,
      member.formationOrderGoal,
    );
    if (progress < slowestProgress) slowestProgress = progress;
  }

  if (activeMemberCount < 2 || stalledMemberCount === 0) return null;

  return {
    slowestProgress,
    activeMemberCount,
    stalledMemberCount,
  };
}

/** Slows only the units that have pulled ahead while a blocked squadmate catches up. */
export function getFormationCohesionSpeedScale(
  progress: number,
  slowestProgress: number,
  regrouping: boolean,
): number {
  if (!regrouping || !Number.isFinite(progress) || !Number.isFinite(slowestProgress)) return 1;
  const gap = Math.max(0, progress - slowestProgress);
  const freeGap = 0.08;
  if (gap <= freeGap) return 1;
  return Math.max(0.25, Math.min(1, 1 - (gap - freeGap) * 2.4));
}


export interface FormationNarrowPassage {
  x: number;
  z: number;
  directionX: number;
  directionZ: number;
  width: number;
  halfLength: number;
}

export interface FormationTrafficMember {
  id: string;
  x: number;
  z: number;
  stuckDuration?: number;
}

/**
 * Finds the first sustained narrow section along an already-computed A* route.
 * widthAt must return the walkable cross-section width at the supplied route point.
 */
function createNarrowPassageFromSamples(
  sampleCount: number,
  sumX: number,
  sumZ: number,
  sumDirectionX: number,
  sumDirectionZ: number,
  minimumWidth: number,
  firstDistance: number,
  lastDistance: number,
): FormationNarrowPassage | null {
  if (sampleCount < 2) return null;

  const directionLength = Math.hypot(sumDirectionX, sumDirectionZ) || 1;
  const span = Math.max(0, lastDistance - firstDistance);
  return {
    x: sumX / sampleCount,
    z: sumZ / sampleCount,
    directionX: sumDirectionX / directionLength,
    directionZ: sumDirectionZ / directionLength,
    width: minimumWidth,
    halfLength: Math.max(1.6, Math.min(5.5, span * 0.5 + 1.1)),
  };
}

/**
 * Finds the first sustained narrow section along an already-computed A* route.
 * widthAt must return the walkable cross-section width at the supplied route point.
 *
 * An optional start point lets movement recovery inspect the live route without
 * copying it into a new array. Segment and sample data are accumulated as scalars.
 */
export function findNarrowPassageOnRoute(
  route: readonly { x: number; z: number }[],
  widthAt: (x: number, z: number, directionX: number, directionZ: number) => number,
  maxWidth = 3.25,
  startPoint?: { x: number; z: number },
): FormationNarrowPassage | null {
  const routeOffset = startPoint ? 1 : 0;
  const pointCount = route.length + routeOffset;
  if (pointCount < 2 || !Number.isFinite(maxWidth) || maxWidth <= 0) return null;

  let totalLength = 0;
  for (let segmentIndex = 0; segmentIndex < pointCount - 1; segmentIndex++) {
    const start = routeOffset && segmentIndex === 0
      ? startPoint!
      : route[segmentIndex - routeOffset];
    const end = route[segmentIndex + 1 - routeOffset];
    const dx = end.x - start.x;
    const dz = end.z - start.z;
    const length = Math.hypot(dx, dz);
    if (!Number.isFinite(length) || length < 0.05) continue;
    totalLength += length;
  }
  if (totalLength < 7) return null;

  let travelled = 0;
  let runCount = 0;
  let runSumX = 0;
  let runSumZ = 0;
  let runSumDirectionX = 0;
  let runSumDirectionZ = 0;
  let runMinimumWidth = Number.POSITIVE_INFINITY;
  let runFirstDistance = 0;
  let runEndDistance = Number.NEGATIVE_INFINITY;

  for (let segmentIndex = 0; segmentIndex < pointCount - 1; segmentIndex++) {
    const start = routeOffset && segmentIndex === 0
      ? startPoint!
      : route[segmentIndex - routeOffset];
    const end = route[segmentIndex + 1 - routeOffset];
    const dx = end.x - start.x;
    const dz = end.z - start.z;
    const length = Math.hypot(dx, dz);
    if (!Number.isFinite(length) || length < 0.05) continue;

    const directionX = dx / length;
    const directionZ = dz / length;
    const steps = Math.max(1, Math.ceil(length / 0.85));
    for (let step = 0; step <= steps; step++) {
      if (step === 0 && travelled > 0) continue;
      const localDistance = (step / steps) * length;
      const routeDistance = travelled + localDistance;
      if (routeDistance < 3 || totalLength - routeDistance < 3) continue;

      const t = localDistance / length;
      const x = start.x + dx * t;
      const z = start.z + dz * t;
      const measuredWidth = widthAt(x, z, directionX, directionZ);
      const isNarrow =
        Number.isFinite(measuredWidth) &&
        measuredWidth >= 0.75 &&
        measuredWidth <= maxWidth;

      if (isNarrow) {
        if (runCount > 0 && routeDistance - runEndDistance > 1.55) {
          const passage = createNarrowPassageFromSamples(
            runCount,
            runSumX,
            runSumZ,
            runSumDirectionX,
            runSumDirectionZ,
            runMinimumWidth,
            runFirstDistance,
            runEndDistance,
          );
          if (passage) return passage;

          runCount = 0;
          runSumX = 0;
          runSumZ = 0;
          runSumDirectionX = 0;
          runSumDirectionZ = 0;
          runMinimumWidth = Number.POSITIVE_INFINITY;
        }

        if (runCount === 0) runFirstDistance = routeDistance;
        runCount++;
        runSumX += x;
        runSumZ += z;
        runSumDirectionX += directionX;
        runSumDirectionZ += directionZ;
        if (measuredWidth < runMinimumWidth) runMinimumWidth = measuredWidth;
        runEndDistance = routeDistance;
      } else if (runCount > 0) {
        const passage = createNarrowPassageFromSamples(
          runCount,
          runSumX,
          runSumZ,
          runSumDirectionX,
          runSumDirectionZ,
          runMinimumWidth,
          runFirstDistance,
          runEndDistance,
        );
        if (passage) return passage;

        runCount = 0;
        runSumX = 0;
        runSumZ = 0;
        runSumDirectionX = 0;
        runSumDirectionZ = 0;
        runMinimumWidth = Number.POSITIVE_INFINITY;
        runEndDistance = Number.NEGATIVE_INFINITY;
      }
    }
    travelled += length;
  }

  return createNarrowPassageFromSamples(
    runCount,
    runSumX,
    runSumZ,
    runSumDirectionX,
    runSumDirectionZ,
    runMinimumWidth,
    runFirstDistance,
    runEndDistance,
  );
}

/**
 * Serializes units through a narrow route section. A unit that has already exited
 * is released immediately; abandoned, unreachable units never occupy a traffic slot.
 */
/**
 * Computes one member's traffic scale against an already-snapshotted group roster.
 * The engine precomputes these values once per regroup refresh so the per-frame
 * movement loop performs an O(1) ID lookup instead of rescanning the squad.
 */
export function getFormationNarrowPassageTrafficScaleForMember(
  currentMember: FormationTrafficMember,
  members: readonly FormationTrafficMember[],
  passage: FormationNarrowPassage,
): number {
  const currentX = currentMember.x;
  const currentZ = currentMember.z;
  if (
    !Number.isFinite(currentX) ||
    !Number.isFinite(currentZ) ||
    (Number.isFinite(currentMember.stuckDuration) &&
      (currentMember.stuckDuration as number) >= FORMATION_REGROUP_ABANDON_STALL_SECONDS)
  ) return 1;

  const halfLength = Math.max(1.6, passage.halfLength);
  const corridorHalfWidth = Math.max(0.5, passage.width * 0.5 + 0.45);
  const lateralX = -passage.directionZ;
  const lateralZ = passage.directionX;
  const currentDx = currentX - passage.x;
  const currentDz = currentZ - passage.z;
  const currentAlong = currentDx * passage.directionX + currentDz * passage.directionZ;
  const currentLateral = currentDx * lateralX + currentDz * lateralZ;
  const currentInside =
    Math.abs(currentAlong) <= halfLength &&
    Math.abs(currentLateral) <= corridorHalfWidth;
  const capacity = Math.max(1, Math.floor((passage.width + 0.2) / 1.35));

  // An in-corridor member only cares about members ahead. Once the capacity
  // threshold is reached, the remaining roster cannot change its traffic scale.
  // A member outside the corridor only needs a full occupancy check when it is
  // actually waiting at the entrance; all other members can leave immediately.
  const isQueuingAtEntrance = !currentInside &&
    currentAlong < -halfLength &&
    currentAlong >= -halfLength - 3.8 &&
    Math.abs(currentLateral) <= corridorHalfWidth + 3.0;
  if (!currentInside && !isQueuingAtEntrance) return 1;

  let relevantCount = 0;
  for (const member of members) {
    if (
      member.id === currentMember.id ||
      !Number.isFinite(member.x) ||
      !Number.isFinite(member.z) ||
      (Number.isFinite(member.stuckDuration) &&
        (member.stuckDuration as number) >= FORMATION_REGROUP_ABANDON_STALL_SECONDS)
    ) continue;

    const dx = member.x - passage.x;
    const dz = member.z - passage.z;
    const along = dx * passage.directionX + dz * passage.directionZ;
    const lateral = dx * lateralX + dz * lateralZ;
    if (Math.abs(along) > halfLength || Math.abs(lateral) > corridorHalfWidth) continue;

    if (!currentInside) {
      relevantCount++;
    } else if (
      along > currentAlong + 0.4 ||
      (Math.abs(along - currentAlong) <= 0.4 && member.id < currentMember.id)
    ) {
      relevantCount++;
    }

    if (relevantCount >= capacity) return 0;
  }

  return 1;
}

/** Compatibility wrapper for callers that only have a member ID. */
export function getFormationNarrowPassageTrafficScale(
  memberId: string,
  members: readonly FormationTrafficMember[],
  passage: FormationNarrowPassage,
): number {
  for (const member of members) {
    if (
      member.id === memberId &&
      Number.isFinite(member.x) &&
      Number.isFinite(member.z) &&
      (!Number.isFinite(member.stuckDuration) ||
        (member.stuckDuration as number) < FORMATION_REGROUP_ABANDON_STALL_SECONDS)
    ) {
      return getFormationNarrowPassageTrafficScaleForMember(member, members, passage);
    }
  }
  return 1;
}

export type FormationTacticalRole = 'frontline' | 'backline' | 'flank' | 'siege';

export interface FormationTacticalMember {
  id: string;
  category: UnitCategory;
}

/** True when a group has at least two melee units available to screen ranged allies. */
export function hasFormationShieldWallComposition(
  members: readonly FormationTacticalMember[],
): boolean {
  let meleeCount = 0;
  let hasRanged = false;
  for (const member of members) {
    if (member.category === 'melee') meleeCount++;
    else if (member.category === 'ranged') hasRanged = true;
    if (meleeCount >= 2 && hasRanged) return true;
  }
  return false;
}

export interface FormationTacticalSlot {
  x: number;
  z: number;
  role: FormationTacticalRole;
  lateralOffset: number;
  distanceFromTarget: number;
  /** True when melee form a compact screen in front of ranged allies. */
  shieldWall: boolean;
}

export interface FormationTacticalSlotInput {
  unitId: string;
  members: readonly FormationTacticalMember[];
  category: UnitCategory;
  groupOrigin: { x: number; z: number };
  memberPosition: { x: number; z: number };
  target: { x: number; z: number; radius: number };
  attackRange: number;
  unitRadius: number;
}

/** Stable, role-aware combat positions around a target. All slots remain inside weapon reach. */
export function getFormationTacticalSlot(
  input: FormationTacticalSlotInput,
  output?: FormationTacticalSlot,
): FormationTacticalSlot | null {
  const {
    unitId,
    members,
    category,
    groupOrigin,
    memberPosition,
    target,
  } = input;
  const attackRange = Number.isFinite(input.attackRange)
    ? Math.max(0.8, Math.min(24, input.attackRange))
    : 0.8;
  const targetRadius = Number.isFinite(target.radius)
    ? Math.max(0, target.radius)
    : 0;
  const unitRadius = Number.isFinite(input.unitRadius)
    ? Math.max(0.1, input.unitRadius)
    : 0.4;

  if (
    category === 'worker' ||
    members.length < 2 ||
    !Number.isFinite(groupOrigin.x) ||
    !Number.isFinite(groupOrigin.z) ||
    !Number.isFinite(memberPosition.x) ||
    !Number.isFinite(memberPosition.z) ||
    !Number.isFinite(target.x) ||
    !Number.isFinite(target.z)
  ) {
    return null;
  }

  const role: FormationTacticalRole =
    category === 'cavalry'
      ? 'flank'
      : category === 'siege'
        ? 'siege'
        : attackRange > 2.5 && (category === 'ranged' || category === 'special')
          ? 'backline'
          : 'frontline';
  // Compute role composition and the stable ID rank in one pass. Tactical
  // slots refresh when a target moves materially; sorting/copying the complete
  // squad for every member at that moment created avoidable allocation bursts.
  let meleeCount = 0;
  let hasRanged = false;
  let sameRoleMemberCount = 0;
  let slotIndex = 0;
  let foundUnit = false;
  for (const member of members) {
    if (member.category === 'melee') meleeCount++;
    else if (member.category === 'ranged') hasRanged = true;

    if (member.category !== category) continue;
    sameRoleMemberCount++;
    if (member.id === unitId) foundUnit = true;
    else if (member.id.localeCompare(unitId) < 0) slotIndex++;
  }
  const shieldWall = meleeCount >= 2 && hasRanged;
  if (!foundUnit || sameRoleMemberCount === 0) return null;

  let forwardX = target.x - groupOrigin.x;
  let forwardZ = target.z - groupOrigin.z;
  let forwardLength = Math.hypot(forwardX, forwardZ);
  if (forwardLength < 0.001) {
    forwardX = target.x - memberPosition.x;
    forwardZ = target.z - memberPosition.z;
    forwardLength = Math.hypot(forwardX, forwardZ);
  }
  if (forwardLength < 0.001) {
    forwardX = 1;
    forwardZ = 0;
    forwardLength = 1;
  }
  forwardX /= forwardLength;
  forwardZ /= forwardLength;
  const sideX = -forwardZ;
  const sideZ = forwardX;

  const maxCenterDistance = Math.max(
    targetRadius + unitRadius + 0.12,
    attackRange + targetRadius - 0.22,
  );
  let baseDistance = targetRadius + unitRadius + 0.42;
  let lateralOffset = 0;

  if (role === 'flank') {
    // Alternate cavalry across both sides, then widen each side by rank.
    const side = slotIndex % 2 === 0 ? -1 : 1;
    const rank = Math.floor(slotIndex / 2);
    baseDistance = Math.min(0.48, maxCenterDistance * 0.22);
    const maxLateral = Math.sqrt(Math.max(0, maxCenterDistance ** 2 - baseDistance ** 2));
    lateralOffset = side * Math.min(maxLateral, 1.15 + rank * 0.78);
  } else if (role === 'backline' || role === 'siege') {
    const preferredStandOff = attackRange * (role === 'siege' ? 0.8 : 0.72);
    baseDistance = targetRadius + Math.max(2.4, Math.min(role === 'siege' ? 14 : 11, preferredStandOff));
    baseDistance = Math.min(baseDistance, Math.max(targetRadius + 0.35, maxCenterDistance - 0.18));
    const spacing = role === 'siege' ? 2.3 : 1.85;
    const centered = (slotIndex - (sameRoleMemberCount - 1) / 2) * spacing;
    const maxLateral = Math.sqrt(Math.max(0, maxCenterDistance ** 2 - baseDistance ** 2));
    lateralOffset = Math.max(-maxLateral, Math.min(maxLateral, centered));
  } else {
    // Mixed squads close infantry gaps so the front row acts as a screen for archers.
    const spacing = shieldWall ? 1.05 : 1.35;
    const centered = (slotIndex - (sameRoleMemberCount - 1) / 2) * spacing;
    baseDistance = Math.min(baseDistance, Math.max(targetRadius + 0.25, maxCenterDistance - 0.2));
    const maxLateral = Math.sqrt(Math.max(0, maxCenterDistance ** 2 - baseDistance ** 2));
    lateralOffset = Math.max(-maxLateral, Math.min(maxLateral, centered));
  }

  const x =
    target.x -
    forwardX * baseDistance +
    sideX * lateralOffset;
  const z =
    target.z -
    forwardZ * baseDistance +
    sideZ * lateralOffset;
  const distanceFromTarget = Math.hypot(x - target.x, z - target.z);

  const result = output ?? {
    x,
    z,
    role,
    lateralOffset,
    distanceFromTarget,
    shieldWall,
  };
  result.x = x;
  result.z = z;
  result.role = role;
  result.lateralOffset = lateralOffset;
  result.distanceFromTarget = distanceFromTarget;
  result.shieldWall = shieldWall;
  return result;
}

/** Avoids rebuilding tactical slots every frame; moving targets refresh only after a meaningful displacement. */
export function shouldRefreshFormationTacticalSlot(
  currentTargetId: string | undefined,
  currentAnchor: { x: number; z: number } | undefined,
  nextTargetId: string,
  nextTargetX: number,
  nextTargetZ: number,
  refreshDistance = 3.25,
): boolean {
  if (currentTargetId !== nextTargetId || !currentAnchor) return true;
  if (
    !Number.isFinite(currentAnchor.x) ||
    !Number.isFinite(currentAnchor.z) ||
    !Number.isFinite(nextTargetX) ||
    !Number.isFinite(nextTargetZ) ||
    !Number.isFinite(refreshDistance) ||
    refreshDistance < 0
  ) {
    return true;
  }
  return isAtLeastRadius2D(currentAnchor.x, currentAnchor.z, nextTargetX, nextTargetZ, refreshDistance);
}


export interface AiCavalryDisengageInput {
  hp: number;
  maxHp: number;
  nearbyEnemyCount: number;
  nearbyAllyCount: number;
  personality?: 'easy' | 'standard' | 'hard' | 'defensive';
}

/**
 * Allows cavalry to break contact when wounded and locally outnumbered.
 * Different AI personalities use different risk tolerances; the numeric
 * threshold is intentionally separate from the existing base-garrison rule.
 */
export function shouldAiCavalryDisengage(input: AiCavalryDisengageInput): boolean {
  const { hp, maxHp, nearbyEnemyCount, nearbyAllyCount, personality = 'standard' } = input;
  if (
    ![hp, maxHp, nearbyEnemyCount, nearbyAllyCount].every(Number.isFinite) ||
    maxHp <= 0 ||
    nearbyEnemyCount < 2 ||
    nearbyAllyCount < 1
  ) {
    return false;
  }

  const hpThreshold =
    personality === 'defensive'
      ? 0.58
      : personality === 'easy'
        ? 0.4
        : personality === 'hard'
          ? 0.44
          : 0.5;
  const healthRatio = Math.max(0, Math.min(1, hp / maxHp));
  const enemyCount = Math.max(0, Math.floor(nearbyEnemyCount));
  const allyCount = Math.max(1, Math.floor(nearbyAllyCount));
  return healthRatio <= hpThreshold && enemyCount > allyCount;
}
