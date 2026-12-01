import {
  FORMATION_REGROUP_ABANDON_STALL_SECONDS,
  getFormationNarrowPassageTrafficScaleForMember,
  type FormationNarrowPassage,
  type FormationTrafficMember,
} from './formationMovement';

interface FormationTrafficProjection {
  id: string;
  along: number;
  idRank: number;
}

export interface FormationTrafficBatchScratch {
  /** Projection records are reused across regroup refreshes and squad groups. */
  projectionPool: FormationTrafficProjection[];
  /** The same records are sorted independently by ID and corridor position. */
  byId: FormationTrafficProjection[];
  byAlong: FormationTrafficProjection[];
  /** IDs waiting at the entrance; only blocked IDs are written to the output map. */
  queuedMemberIds: string[];
  /** Fenwick counts for deterministic ID-priority ties in the 0.4-unit window. */
  fenwickTree: Int32Array;
}

const SMALL_FORMATION_TRAFFIC_BATCH_THRESHOLD = 16;
const FORMATION_TRAFFIC_TIE_DISTANCE = 0.4;

function compareProjectionId(
  first: FormationTrafficProjection,
  second: FormationTrafficProjection,
): number {
  return first.id < second.id ? -1 : first.id > second.id ? 1 : 0;
}

function compareProjectionAlong(
  first: FormationTrafficProjection,
  second: FormationTrafficProjection,
): number {
  if (first.along < second.along) return -1;
  if (first.along > second.along) return 1;
  return compareProjectionId(first, second);
}

function updateFenwickTree(
  tree: Int32Array,
  uniqueIdCount: number,
  zeroBasedRank: number,
  delta: number,
): void {
  for (
    let index = zeroBasedRank + 1;
    index <= uniqueIdCount;
    index += index & -index
  ) {
    tree[index] += delta;
  }
}

/** Counts IDs whose rank is strictly smaller than the supplied zero-based rank. */
function queryFenwickPrefix(tree: Int32Array, exclusiveRank: number): number {
  let total = 0;
  for (let index = exclusiveRank; index > 0; index -= index & -index) {
    total += tree[index];
  }
  return total;
}

export function createFormationTrafficBatchScratch(): FormationTrafficBatchScratch {
  return {
    projectionPool: [],
    byId: [],
    byAlong: [],
    queuedMemberIds: [],
    fenwickTree: new Int32Array(1),
  };
}

/** Release pooled unit IDs and typed storage when the owning engine is destroyed. */
export function clearFormationTrafficBatchScratch(scratch: FormationTrafficBatchScratch): void {
  for (const projection of scratch.projectionPool) {
    projection.id = '';
    projection.along = 0;
    projection.idRank = 0;
  }
  scratch.projectionPool.length = 0;
  scratch.byId.length = 0;
  scratch.byAlong.length = 0;
  scratch.queuedMemberIds.length = 0;
  scratch.fenwickTree = new Int32Array(1);
}

/**
 * Precomputes narrow-passage movement scales for a whole formation.
 *
 * Small groups keep the simple reference path (bounded to at most 16 members).
 * Larger groups project the corridor roster once, sort reusable records, then
 * use a sliding 0.4-unit ID-priority window with a Fenwick tree. This replaces
 * the engine's repeated full-roster scan for every member with O(n log n) work.
 *
 * The engine guarantees unique unit IDs within a formation. Only blocked
 * members are stored, so the movement loop retains its existing default scale
 * of 1 for every member absent from the map.
 */
export function buildFormationNarrowPassageTrafficScales(
  members: readonly FormationTrafficMember[],
  passage: FormationNarrowPassage,
  output: Map<string, number>,
  scratch: FormationTrafficBatchScratch,
): void {
  output.clear();

  if (members.length <= SMALL_FORMATION_TRAFFIC_BATCH_THRESHOLD) {
    for (const member of members) {
      if (getFormationNarrowPassageTrafficScaleForMember(member, members, passage) === 0) {
        output.set(member.id, 0);
      }
    }
    return;
  }

  const halfLength = Math.max(1.6, passage.halfLength);
  const corridorHalfWidth = Math.max(0.5, passage.width * 0.5 + 0.45);
  const lateralX = -passage.directionZ;
  const lateralZ = passage.directionX;
  const capacity = Math.max(1, Math.floor((passage.width + 0.2) / 1.35));

  const projectionPool = scratch.projectionPool;
  const byId = scratch.byId;
  const byAlong = scratch.byAlong;
  const queuedMemberIds = scratch.queuedMemberIds;
  byId.length = 0;
  byAlong.length = 0;
  queuedMemberIds.length = 0;

  let projectionCount = 0;
  for (const member of members) {
    if (
      !Number.isFinite(member.x) ||
      !Number.isFinite(member.z) ||
      (Number.isFinite(member.stuckDuration) &&
        (member.stuckDuration as number) >= FORMATION_REGROUP_ABANDON_STALL_SECONDS)
    ) continue;

    const dx = member.x - passage.x;
    const dz = member.z - passage.z;
    const along = dx * passage.directionX + dz * passage.directionZ;
    const lateral = dx * lateralX + dz * lateralZ;
    if (!Number.isFinite(along) || !Number.isFinite(lateral)) continue;

    const isInside =
      Math.abs(along) <= halfLength &&
      Math.abs(lateral) <= corridorHalfWidth;

    if (isInside) {
      let projection = projectionPool[projectionCount];
      if (!projection) {
        projection = { id: '', along: 0, idRank: 0 };
        projectionPool[projectionCount] = projection;
      }
      projection.id = member.id;
      projection.along = along;
      projection.idRank = 0;
      byId.push(projection);
      byAlong.push(projection);
      projectionCount++;
      continue;
    }

    const isQueuingAtEntrance =
      along < -halfLength &&
      along >= -halfLength - 3.8 &&
      Math.abs(lateral) <= corridorHalfWidth + 3.0;
    if (isQueuingAtEntrance) queuedMemberIds.push(member.id);
  }

  const occupantCount = byAlong.length;
  if (occupantCount >= capacity) {
    for (const memberId of queuedMemberIds) output.set(memberId, 0);
  }
  if (occupantCount === 0) return;

  // IDs use the same code-unit lexical priority as the original comparison.
  byId.sort(compareProjectionId);
  let idRank = -1;
  let previousId: string | undefined;
  for (const projection of byId) {
    if (idRank < 0 || projection.id !== previousId) idRank++;
    projection.idRank = idRank;
    previousId = projection.id;
  }
  const uniqueIdCount = idRank + 1;

  const requiredTreeLength = uniqueIdCount + 1;
  if (scratch.fenwickTree.length < requiredTreeLength) {
    scratch.fenwickTree = new Int32Array(requiredTreeLength);
  } else {
    scratch.fenwickTree.fill(0, 0, requiredTreeLength);
  }
  const fenwickTree = scratch.fenwickTree;

  byAlong.sort(compareProjectionAlong);

  // Sweep the sorted corridor roster. The active Fenwick window uses Math.abs
  // exactly like the reference rule; a separate upper-bound cursor preserves
  // the strict ahead comparison without changing its floating-point boundary.
  let windowStart = 0;
  let windowEnd = 0;
  let strictAheadEnd = 0;
  for (const current of byAlong) {
    while (
      windowStart < windowEnd &&
      Math.abs(byAlong[windowStart].along - current.along) > FORMATION_TRAFFIC_TIE_DISTANCE
    ) {
      updateFenwickTree(fenwickTree, uniqueIdCount, byAlong[windowStart].idRank, -1);
      windowStart++;
    }

    while (windowEnd < occupantCount) {
      const difference = byAlong[windowEnd].along - current.along;
      if (Math.abs(difference) <= FORMATION_TRAFFIC_TIE_DISTANCE) {
        updateFenwickTree(fenwickTree, uniqueIdCount, byAlong[windowEnd].idRank, 1);
        windowEnd++;
      } else if (difference < -FORMATION_TRAFFIC_TIE_DISTANCE) {
        // The next sorted point is already behind the moving window. Every
        // earlier active point has expired, so skip it without touching counts.
        windowEnd++;
        windowStart = windowEnd;
      } else {
        break;
      }
    }

    const strictAheadLimit = current.along + FORMATION_TRAFFIC_TIE_DISTANCE;
    while (
      strictAheadEnd < occupantCount &&
      byAlong[strictAheadEnd].along <= strictAheadLimit
    ) {
      strictAheadEnd++;
    }

    const strictAheadCount = occupantCount - strictAheadEnd;
    const lowerIdTieCount = queryFenwickPrefix(fenwickTree, current.idRank);
    if (strictAheadCount + lowerIdTieCount >= capacity) {
      output.set(current.id, 0);
    }
  }
}
