import {
  BuildingEntity,
  ResourceNode,
  TerrainBlockedDisc,
  TerrainBlockedRect,
  TerrainPassableBridge,
} from '../types/game';
import {
  getBuildingCollisionRadius,
  getResourceColliderRadius,
  isPointInTerrainObstacle,
} from './collision';

export interface Point2D {
  x: number;
  z: number;
}

export interface TerrainNavObstacles {
  rects?: TerrainBlockedRect[];
  discs?: TerrainBlockedDisc[];
  bridges?: TerrainPassableBridge[];
}

export const MAP_HALF_EXTENT = 104;
export const NAV_CELL_SIZE = 1.0;
export const NAV_GRID_DIM = Math.ceil((MAP_HALF_EXTENT * 2) / NAV_CELL_SIZE); // 208x208

export interface NavGrid {
  cellSize: number;
  dim: number;
  halfExtent: number;
  blocked: Uint8Array;
}

/**
 * Reusable working storage for synchronous A* requests.
 *
 * Generation stamps lazily initialize cells touched by the current search,
 * avoiding a full-grid fill/allocation for every unit route. The caller must
 * not run overlapping searches through the same scratch object.
 */
export interface PathfindingScratch {
  capacity: number;
  searchGeneration: number;
  gScore: Float32Array;
  fScore: Float32Array;
  cameFrom: Int32Array;
  seenGeneration: Uint32Array;
  closedGeneration: Uint32Array;
  heapNodes: number[];
  heapPositions: Int32Array;
  heapPositionGenerations: Uint32Array;
  pathIndices: number[];
  heap: MinHeap | null;
}

export function createPathfindingScratch(dim = NAV_GRID_DIM): PathfindingScratch {
  const capacity = Math.max(1, Math.floor(dim * dim));
  return {
    capacity,
    searchGeneration: 0,
    gScore: new Float32Array(capacity),
    fScore: new Float32Array(capacity),
    cameFrom: new Int32Array(capacity),
    seenGeneration: new Uint32Array(capacity),
    closedGeneration: new Uint32Array(capacity),
    heapNodes: [],
    heapPositions: new Int32Array(capacity),
    heapPositionGenerations: new Uint32Array(capacity),
    pathIndices: [],
    heap: null,
  };
}

function preparePathfindingScratch(scratch: PathfindingScratch, total: number): number {
  if (scratch.capacity !== total) {
    scratch.capacity = total;
    scratch.searchGeneration = 0;
    scratch.gScore = new Float32Array(total);
    scratch.fScore = new Float32Array(total);
    scratch.cameFrom = new Int32Array(total);
    scratch.seenGeneration = new Uint32Array(total);
    scratch.closedGeneration = new Uint32Array(total);
    scratch.heapPositions = new Int32Array(total);
    scratch.heapPositionGenerations = new Uint32Array(total);
    scratch.heapNodes.length = 0;
    scratch.pathIndices.length = 0;
  }

  scratch.searchGeneration = (scratch.searchGeneration + 1) >>> 0;
  if (scratch.searchGeneration === 0) {
    // Extremely long-running sessions can eventually wrap the stamp counter.
    scratch.seenGeneration.fill(0);
    scratch.closedGeneration.fill(0);
    scratch.heapPositionGenerations.fill(0);
    scratch.searchGeneration = 1;
  }
  scratch.heapNodes.length = 0;
  scratch.pathIndices.length = 0;
  return scratch.searchGeneration;
}

export function worldToGrid(
  wx: number,
  wz: number,
  halfExtent = MAP_HALF_EXTENT,
  cellSize = NAV_CELL_SIZE,
  dim = NAV_GRID_DIM
): { gx: number; gz: number } {
  const gx = Math.max(0, Math.min(dim - 1, Math.floor((wx + halfExtent) / cellSize)));
  const gz = Math.max(0, Math.min(dim - 1, Math.floor((wz + halfExtent) / cellSize)));
  return { gx, gz };
}

/**
 * Tests a world coordinate against the navigation grid without allocating a
 * temporary grid-coordinate object. Coordinates retain worldToGrid's edge clamp.
 */
export function isNavGridPointWalkable(grid: NavGrid, x: number, z: number): boolean {
  if (!Number.isFinite(x) || !Number.isFinite(z)) return false;
  const gx = Math.max(0, Math.min(
    grid.dim - 1,
    Math.floor((x + grid.halfExtent) / grid.cellSize),
  ));
  const gz = Math.max(0, Math.min(
    grid.dim - 1,
    Math.floor((z + grid.halfExtent) / grid.cellSize),
  ));
  return grid.blocked[gz * grid.dim + gx] === 0;
}

export function gridToWorld(
  gx: number,
  gz: number,
  halfExtent = MAP_HALF_EXTENT,
  cellSize = NAV_CELL_SIZE
): Point2D {
  return {
    x: -halfExtent + (gx + 0.5) * cellSize,
    z: -halfExtent + (gz + 0.5) * cellSize,
  };
}

/**
 * Builds a high-resolution (1m) walkability grid over the battlefield.
 * Uses solid building collision cores + unit clearance so flush-placed buildings
 * automatically retain walkable 1-unit corridors, and carves bridges/fords through rivers.
 */
export function buildNavGrid(
  buildings: BuildingEntity[],
  nodes: ResourceNode[],
  terrain?: TerrainNavObstacles,
  unitPadding = 0.36
): NavGrid {
  const dim = NAV_GRID_DIM;
  const blocked = new Uint8Array(dim * dim);

  const markDisc = (cx: number, cz: number, radius: number) => {
    if (radius <= 0) return;
    const minGx = Math.max(0, Math.floor((cx - radius + MAP_HALF_EXTENT) / NAV_CELL_SIZE));
    const maxGx = Math.min(dim - 1, Math.floor((cx + radius + MAP_HALF_EXTENT) / NAV_CELL_SIZE));
    const minGz = Math.max(0, Math.floor((cz - radius + MAP_HALF_EXTENT) / NAV_CELL_SIZE));
    const maxGz = Math.min(dim - 1, Math.floor((cz + radius + MAP_HALF_EXTENT) / NAV_CELL_SIZE));

    const rSq = radius * radius;
    for (let gz = minGz; gz <= maxGz; gz++) {
      const wz = -MAP_HALF_EXTENT + (gz + 0.5) * NAV_CELL_SIZE;
      for (let gx = minGx; gx <= maxGx; gx++) {
        const wx = -MAP_HALF_EXTENT + (gx + 0.5) * NAV_CELL_SIZE;
        const dx = wx - cx;
        const dz = wz - cz;
        if (dx * dx + dz * dz <= rSq) {
          blocked[gz * dim + gx] = 1;
        }
      }
    }
  };

  // 1. Natural terrain obstacles (deep water, cliff ridges) minus bridges/fords
  const rects = terrain?.rects || [];
  const discs = terrain?.discs || [];
  const bridges = terrain?.bridges || [];
  if (rects.length > 0 || discs.length > 0) {
    for (let gz = 0; gz < dim; gz++) {
      const wz = -MAP_HALF_EXTENT + (gz + 0.5) * NAV_CELL_SIZE;
      for (let gx = 0; gx < dim; gx++) {
        const wx = -MAP_HALF_EXTENT + (gx + 0.5) * NAV_CELL_SIZE;
        if (isPointInTerrainObstacle(wx, wz, rects, discs, bridges)) {
          blocked[gz * dim + gx] = 1;
        }
      }
    }
  }

  // 2. Buildings (use inner solid core + unitPadding so adjacent buildings keep walkable alleys)
  for (const b of buildings) {
    if (b.hp <= 0) continue;
    const coreRadius = getBuildingCollisionRadius(b);
    if (coreRadius <= 0) continue; // Walkable farms
    markDisc(b.x, b.z, coreRadius + unitPadding);
  }

  // 3. Resource nodes (skip walkable farms & hunt animals)
  for (const n of nodes) {
    if (n.amount <= 0) continue;
    if (n.resourceType === 'food' && (!n.subtype || n.subtype === 'farm' || n.subtype === 'hunt')) continue;
    const r = getResourceColliderRadius(n.resourceType, n.subtype);
    markDisc(n.x, n.z, r + unitPadding * 0.65);
  }

  return {
    cellSize: NAV_CELL_SIZE,
    dim,
    halfExtent: MAP_HALF_EXTENT,
    blocked,
  };
}

/**
 * Builds a navigable waterway grid specifically for Fishing Boats:
 * Open water cells (water rects / discs) are walkable (0); dry land, cliff obstacles,
 * fish nodes, and inland docks/structures are blocked (1) except narrow shoreline dock buffer.
 */
export function buildWaterNavGrid(
  buildings: BuildingEntity[],
  nodes: ResourceNode[],
  terrain?: TerrainNavObstacles
): NavGrid {
  const dim = NAV_GRID_DIM;
  const blocked = new Uint8Array(dim * dim);
  blocked.fill(1);

  const rects = (terrain?.rects || []).filter((r) => r.kind === 'water');
  const discs = (terrain?.discs || []).filter((d) => d.kind === 'water');
  if (rects.length > 0 || discs.length > 0) {
    for (let gz = 0; gz < dim; gz++) {
      const wz = -MAP_HALF_EXTENT + (gz + 0.5) * NAV_CELL_SIZE;
      for (let gx = 0; gx < dim; gx++) {
        const wx = -MAP_HALF_EXTENT + (gx + 0.5) * NAV_CELL_SIZE;
        if (isPointInTerrainObstacle(wx, wz, rects, discs, [])) {
          blocked[gz * dim + gx] = 0;
        }
      }
    }
  }

  // Allow slight shoreline pier apron around built docks so boats can pull right up to unload
  for (const b of buildings) {
    if (b.hp <= 0 || b.buildingType !== 'dock') continue;
    const dockReach = 2.6;
    const minGx = Math.max(0, Math.floor((b.x - dockReach + MAP_HALF_EXTENT) / NAV_CELL_SIZE));
    const maxGx = Math.min(dim - 1, Math.floor((b.x + dockReach + MAP_HALF_EXTENT) / NAV_CELL_SIZE));
    const minGz = Math.max(0, Math.floor((b.z - dockReach + MAP_HALF_EXTENT) / NAV_CELL_SIZE));
    const maxGz = Math.min(dim - 1, Math.floor((b.z + dockReach + MAP_HALF_EXTENT) / NAV_CELL_SIZE));
    for (let gz = minGz; gz <= maxGz; gz++) {
      const wz = -MAP_HALF_EXTENT + (gz + 0.5) * NAV_CELL_SIZE;
      for (let gx = minGx; gx <= maxGx; gx++) {
        const wx = -MAP_HALF_EXTENT + (gx + 0.5) * NAV_CELL_SIZE;
        const d = Math.hypot(wx - b.x, wz - b.z);
        if (d > 1.2 && d <= dockReach && isPointInTerrainObstacle(wx, wz, rects, discs, [])) {
          blocked[gz * dim + gx] = 0;
        }
      }
    }
  }

  return {
    cellSize: NAV_CELL_SIZE,
    dim,
    halfExtent: MAP_HALF_EXTENT,
    blocked,
  };
}

/** Converts world coordinates directly to a clamped linear cell index. */
function worldToGridIndex(
  wx: number,
  wz: number,
  grid: NavGrid,
): number {
  const gx = Math.max(0, Math.min(
    grid.dim - 1,
    Math.floor((wx + grid.halfExtent) / grid.cellSize),
  ));
  const gz = Math.max(0, Math.min(
    grid.dim - 1,
    Math.floor((wz + grid.halfExtent) / grid.cellSize),
  ));
  return gz * grid.dim + gx;
}

/**
 * The two endpoint searches use radii 10 and 14 in live movement. Precompute
 * their ring offsets in the exact legacy (radius, dz, dx) order, including the
 * original Math.hypot result, so blocked-endpoint resolution does not rebuild
 * perimeter predicates or square roots for every A* request.
 */
interface WalkableSearchRingOffset {
  dx: number;
  dz: number;
  distanceFromTarget: number;
}

const MAX_PRECOMPUTED_WALKABLE_SEARCH_RADIUS = 14;
const WALKABLE_SEARCH_RING_OFFSETS: readonly WalkableSearchRingOffset[][] = (() => {
  const rings: WalkableSearchRingOffset[][] = Array.from(
    { length: MAX_PRECOMPUTED_WALKABLE_SEARCH_RADIUS + 1 },
    () => [],
  );
  for (let radius = 1; radius <= MAX_PRECOMPUTED_WALKABLE_SEARCH_RADIUS; radius++) {
    const ring = rings[radius];
    for (let dz = -radius; dz <= radius; dz++) {
      for (let dx = -radius; dx <= radius; dx++) {
        if (Math.abs(dx) !== radius && Math.abs(dz) !== radius) continue;
        ring.push({ dx, dz, distanceFromTarget: Math.hypot(dx, dz) });
      }
    }
  }
  return rings;
})();

/**
 * Resolves a blocked endpoint to the nearest walkable ring cell.
 * A linear cell index avoids creating temporary {gx, gz} objects for every route.
 */
function findNearestWalkableCell(
  grid: NavGrid,
  targetIndex: number,
  maxRadius = 14,
  biasFromIndex?: number,
): number {
  const targetGx = targetIndex % grid.dim;
  const targetGz = Math.floor(targetIndex / grid.dim);
  const biasFromGx = biasFromIndex === undefined ? undefined : biasFromIndex % grid.dim;
  const biasFromGz = biasFromIndex === undefined ? undefined : Math.floor(biasFromIndex / grid.dim);
  if (grid.blocked[targetIndex] === 0) return targetIndex;

  let bestIndex = -1;
  let bestScore = Infinity;

  for (let r = 1; r <= maxRadius; r++) {
    if (r <= MAX_PRECOMPUTED_WALKABLE_SEARCH_RADIUS) {
      const ring = WALKABLE_SEARCH_RING_OFFSETS[r];
      for (let offsetIndex = 0; offsetIndex < ring.length; offsetIndex++) {
        const offset = ring[offsetIndex];
        const nx = targetGx + offset.dx;
        const nz = targetGz + offset.dz;
        if (nx < 0 || nx >= grid.dim || nz < 0 || nz >= grid.dim) continue;
        const candidateIndex = nz * grid.dim + nx;
        if (grid.blocked[candidateIndex] !== 0) continue;

        const distFromStart =
          biasFromGx !== undefined && biasFromGz !== undefined
            ? Math.hypot(nx - biasFromGx, nz - biasFromGz) * 0.25
            : 0;
        const score = offset.distanceFromTarget + distFromStart;
        if (score < bestScore) {
          bestScore = score;
          bestIndex = candidateIndex;
        }
      }
    } else {
      // Preserve support for callers using custom search radii beyond the
      // precomputed live-game range, with the original exact iteration order.
      for (let dz = -r; dz <= r; dz++) {
        for (let dx = -r; dx <= r; dx++) {
          if (Math.abs(dx) !== r && Math.abs(dz) !== r) continue;
          const nx = targetGx + dx;
          const nz = targetGz + dz;
          if (nx < 0 || nx >= grid.dim || nz < 0 || nz >= grid.dim) continue;
          const candidateIndex = nz * grid.dim + nx;
          if (grid.blocked[candidateIndex] !== 0) continue;

          const distFromTarget = Math.hypot(dx, dz);
          const distFromStart =
            biasFromGx !== undefined && biasFromGz !== undefined
              ? Math.hypot(nx - biasFromGx, nz - biasFromGz) * 0.25
              : 0;
          const score = distFromTarget + distFromStart;
          if (score < bestScore) {
            bestScore = score;
            bestIndex = candidateIndex;
          }
        }
      }
    }
    if (bestIndex >= 0) return bestIndex;
  }

  return targetIndex;
}

/**
 * Checks whether a thick corridor (center + perpendicular wing offsets) between two world points
 * is obstacle-free on the grid so string-pull smoothing never clips corners.
 */
function isBlockedAtWorldPoint(grid: NavGrid, x: number, z: number): boolean {
  return !isNavGridPointWalkable(grid, x, z);
}

function hasLineOfSightCoordinates(
  grid: NavGrid,
  p1x: number,
  p1z: number,
  p2x: number,
  p2z: number,
  halfWidth = 0.34,
): boolean {
  const dx = p2x - p1x;
  const dz = p2z - p1z;
  const dist = Math.hypot(dx, dz);
  if (dist < 0.001) return true;

  const nx = -dz / dist;
  const nz = dx / dist;
  const steps = Math.max(2, Math.ceil(dist / (grid.cellSize * 0.45)));

  for (let i = 1; i < steps; i++) {
    const t = i / steps;
    const wx = p1x + dx * t;
    const wz = p1z + dz * t;

    if (isBlockedAtWorldPoint(grid, wx, wz)) return false;
    if (halfWidth > 0) {
      if (
        isBlockedAtWorldPoint(grid, wx + nx * halfWidth, wz + nz * halfWidth) ||
        isBlockedAtWorldPoint(grid, wx - nx * halfWidth, wz - nz * halfWidth)
      ) return false;
    }
  }
  return true;
}

/**
 * Checks whether a thick corridor (center + perpendicular wing offsets) between two world points
 * is obstacle-free on the grid so string-pull smoothing never clips corners.
 */
export function hasLineOfSight(
  grid: NavGrid,
  p1: Point2D,
  p2: Point2D,
  halfWidth = 0.34,
): boolean {
  return hasLineOfSightCoordinates(grid, p1.x, p1.z, p2.x, p2.z, halfWidth);
}

/**
 * Min-heap for fast A* open set extraction.
 */
class MinHeap {
  private nodes: number[];
  private scores: Float32Array;
  private positions: Int32Array;
  private positionGenerations: Uint32Array;
  private generation: number;

  constructor(
    scores: Float32Array,
    reusableNodes: number[],
    positions: Int32Array,
    positionGenerations: Uint32Array,
    generation: number,
  ) {
    this.scores = scores;
    this.nodes = reusableNodes;
    this.positions = positions;
    this.positionGenerations = positionGenerations;
    this.generation = generation;
    this.nodes.length = 0;
  }

  reset(
    scores: Float32Array,
    generation: number,
    positions: Int32Array,
    positionGenerations: Uint32Array,
  ): void {
    this.scores = scores;
    this.generation = generation;
    this.positions = positions;
    this.positionGenerations = positionGenerations;
    this.nodes.length = 0;
  }

  get size() {
    return this.nodes.length;
  }

  /** Insert a new open cell, or decrease its key in place when already queued. */
  pushOrDecrease(idx: number): void {
    if (this.positionGenerations[idx] === this.generation) {
      this.bubbleUp(this.positions[idx]);
      return;
    }

    const position = this.nodes.length;
    this.nodes.push(idx);
    this.positionGenerations[idx] = this.generation;
    this.positions[idx] = position;
    this.bubbleUp(position);
  }

  pop(): number {
    const top = this.nodes[0];
    const last = this.nodes.pop()!;
    // Generation zero is reserved as the "not in heap" marker.
    this.positionGenerations[top] = 0;
    if (this.nodes.length > 0) {
      this.nodes[0] = last;
      this.positions[last] = 0;
      this.sinkDown(0);
    }
    return top;
  }

  private bubbleUp(n: number): void {
    const item = this.nodes[n];
    const score = this.scores[item];
    while (n > 0) {
      const parentN = (n - 1) >> 1;
      const parent = this.nodes[parentN];
      if (score >= this.scores[parent]) break;
      this.nodes[n] = parent;
      this.positions[parent] = n;
      n = parentN;
    }
    this.nodes[n] = item;
    this.positions[item] = n;
  }

  private sinkDown(n: number): void {
    const length = this.nodes.length;
    const item = this.nodes[n];
    const score = this.scores[item];
    while (true) {
      const leftN = (n << 1) + 1;
      const rightN = leftN + 1;
      let swapN = -1;
      let swapScore = score;

      if (leftN < length) {
        const leftScore = this.scores[this.nodes[leftN]];
        if (leftScore < swapScore) {
          swapScore = leftScore;
          swapN = leftN;
        }
      }
      if (rightN < length) {
        const rightScore = this.scores[this.nodes[rightN]];
        if (rightScore < swapScore) swapN = rightN;
      }
      if (swapN === -1) break;

      const child = this.nodes[swapN];
      this.nodes[n] = child;
      this.positions[child] = n;
      this.nodes[swapN] = item;
      this.positions[item] = swapN;
      n = swapN;
    }
  }
}

// The runtime navigation grid is fixed at 208 × 208. Precompute every
// integer cell-offset heuristic once so each A* neighbor relaxation is a
// pair of absolute differences plus one table read instead of abs/max/min/mul.
const OCTILE_LOOKUP_DIM = NAV_GRID_DIM;
const OCTILE_DISTANCE_LOOKUP = new Float64Array(OCTILE_LOOKUP_DIM * OCTILE_LOOKUP_DIM);
for (let dx = 0; dx < OCTILE_LOOKUP_DIM; dx++) {
  for (let dz = 0; dz < OCTILE_LOOKUP_DIM; dz++) {
    OCTILE_DISTANCE_LOOKUP[dx * OCTILE_LOOKUP_DIM + dz] =
      Math.max(dx, dz) + (Math.SQRT2 - 1) * Math.min(dx, dz);
  }
}

/** Octile A* heuristic; the fallback supports custom grids larger than the runtime map. */
export function getOctileDistance(
  gx: number,
  gz: number,
  goalX: number,
  goalZ: number,
): number {
  const dx = Math.abs(gx - goalX);
  const dz = Math.abs(gz - goalZ);
  if (
    Number.isInteger(dx) &&
    Number.isInteger(dz) &&
    dx < OCTILE_LOOKUP_DIM &&
    dz < OCTILE_LOOKUP_DIM
  ) {
    return OCTILE_DISTANCE_LOOKUP[dx * OCTILE_LOOKUP_DIM + dz];
  }
  return Math.max(dx, dz) + (Math.SQRT2 - 1) * Math.min(dx, dz);
}

// Parallel immutable direction arrays avoid tuple destructuring in the A* inner loop.
const DIR_DX = [1, -1, 0, 0, 1, 1, -1, -1] as const;
const DIR_DZ = [0, 0, 1, -1, 1, -1, 1, -1] as const;
const DIR_STEP_COST = [1, 1, 1, 1, Math.SQRT2, Math.SQRT2, Math.SQRT2, Math.SQRT2] as const;

/**
 * Computes shortest obstacle-free smoothed path from (startX, startZ) to (goalX, goalZ).
 */
export function findPath(
  startX: number,
  startZ: number,
  goalX: number,
  goalZ: number,
  grid: NavGrid,
  reusableScratch?: PathfindingScratch,
): Point2D[] {
  const dim = grid.dim;
  const startRawIndex = worldToGridIndex(startX, startZ, grid);
  const goalRawIndex = worldToGridIndex(goalX, goalZ, grid);
  const startIndex = findNearestWalkableCell(grid, startRawIndex, 10, goalRawIndex);
  const goalIndex = findNearestWalkableCell(grid, goalRawIndex, 14, startIndex);

  const startGx = startIndex % dim;
  const startGz = Math.floor(startIndex / dim);
  const startPointX = startIndex === startRawIndex
    ? startX
    : -grid.halfExtent + (startGx + 0.5) * grid.cellSize;
  const startPointZ = startIndex === startRawIndex
    ? startZ
    : -grid.halfExtent + (startGz + 0.5) * grid.cellSize;
  const goalGx = goalIndex % dim;
  const goalGz = Math.floor(goalIndex / dim);
  const goalPoint: Point2D = goalIndex === goalRawIndex
    ? { x: goalX, z: goalZ }
    : {
        x: -grid.halfExtent + (goalGx + 0.5) * grid.cellSize,
        z: -grid.halfExtent + (goalGz + 0.5) * grid.cellSize,
      };

  // Fast-path straight line only when thick LOS is unobstructed.
  if (
    grid.blocked[startIndex] === 0 &&
    grid.blocked[goalIndex] === 0 &&
    hasLineOfSightCoordinates(grid, startPointX, startPointZ, goalPoint.x, goalPoint.z)
  ) {
    return [goalPoint];
  }

  if (startIndex === goalIndex) {
    return [goalPoint];
  }

  const total = dim * dim;
  const scratch = reusableScratch ?? createPathfindingScratch(dim);
  const generation = preparePathfindingScratch(scratch, total);
  const gScore = scratch.gScore;
  const fScore = scratch.fScore;
  const cameFrom = scratch.cameFrom;
  const seenGeneration = scratch.seenGeneration;
  const closedGeneration = scratch.closedGeneration;

  const startIdx = startIndex;
  const goalIdx = goalIndex;

  seenGeneration[startIdx] = generation;
  gScore[startIdx] = 0;
  fScore[startIdx] = getOctileDistance(startGx, startGz, goalGx, goalGz);

  const existingHeap: MinHeap | null = scratch.heap;
  let open: MinHeap;
  if (existingHeap) {
    open = existingHeap;
    // A dimension change replaces the Float32Array, so always refresh the
    // heap's score reference while retaining its node buffer and instance.
    open.reset(fScore, generation, scratch.heapPositions, scratch.heapPositionGenerations);
  } else {
    open = new MinHeap(
      fScore,
      scratch.heapNodes,
      scratch.heapPositions,
      scratch.heapPositionGenerations,
      generation,
    );
    scratch.heap = open;
  }
  open.pushOrDecrease(startIdx);

  let found = false;
  let iterations = 0;
  const maxIterations = total;

  while (open.size > 0 && iterations < maxIterations) {
    iterations++;
    const current: number = open.pop();
    if (current === goalIdx) {
      found = true;
      break;
    }
    if (closedGeneration[current] === generation) continue;
    closedGeneration[current] = generation;

    const cx: number = current % dim;
    const cz: number = (current - cx) / dim;
    const currentG = gScore[current];

    for (let i = 0; i < DIR_DX.length; i++) {
      const dx = DIR_DX[i];
      const dz = DIR_DZ[i];
      const stepCost = DIR_STEP_COST[i];
      const nx: number = cx + dx;
      const nz: number = cz + dz;
      if (nx < 0 || nx >= dim || nz < 0 || nz >= dim) continue;

      const nIdx = nz * dim + nx;
      if (closedGeneration[nIdx] === generation || grid.blocked[nIdx] === 1) continue;

      // Prevent diagonal corner cutting through blocked orthogonal neighbors.
      if (dx !== 0 && dz !== 0) {
        if (grid.blocked[cz * dim + nx] === 1 || grid.blocked[nz * dim + cx] === 1) {
          continue;
        }
      }

      const tentativeG = currentG + stepCost;
      const previousG = seenGeneration[nIdx] === generation
        ? gScore[nIdx]
        : Number.POSITIVE_INFINITY;
      if (tentativeG < previousG) {
        seenGeneration[nIdx] = generation;
        cameFrom[nIdx] = current;
        gScore[nIdx] = tentativeG;
        fScore[nIdx] = tentativeG + getOctileDistance(nx, nz, goalGx, goalGz);
        open.pushOrDecrease(nIdx);
      }
    }
  }

  if (!found) return [];

  // Reconstruct cell indices into reusable scratch rather than allocating one
  // Point2D object for every A* cell before smoothing.
  const rawPath = scratch.pathIndices;
  let curr = goalIdx;
  while (curr !== -1 && curr !== startIdx) {
    rawPath.push(curr);
    curr = cameFrom[curr];
  }
  rawPath.reverse();

  if (rawPath.length <= 1) return [goalPoint];

  // String-pull smoothing with thick LOS capsule. Only final route waypoints
  // become objects; intermediate cell coordinates stay scalar values.
  const smoothed: Point2D[] = [];
  let anchorX = startPointX;
  let anchorZ = startPointZ;
  let i = 0;
  while (i < rawPath.length) {
    let furthest = i;
    for (let j = rawPath.length - 1; j > i; j--) {
      const candidateIdx = rawPath[j];
      const candidateX = candidateIdx === goalIdx
        ? goalPoint.x
        : -grid.halfExtent + ((candidateIdx % dim) + 0.5) * grid.cellSize;
      const candidateZ = candidateIdx === goalIdx
        ? goalPoint.z
        : -grid.halfExtent + (Math.floor(candidateIdx / dim) + 0.5) * grid.cellSize;
      if (hasLineOfSightCoordinates(grid, anchorX, anchorZ, candidateX, candidateZ)) {
        furthest = j;
        break;
      }
    }

    const selectedIdx = rawPath[furthest];
    const selectedX = selectedIdx === goalIdx
      ? goalPoint.x
      : -grid.halfExtent + ((selectedIdx % dim) + 0.5) * grid.cellSize;
    const selectedZ = selectedIdx === goalIdx
      ? goalPoint.z
      : -grid.halfExtent + (Math.floor(selectedIdx / dim) + 0.5) * grid.cellSize;
    const selectedPoint = selectedIdx === goalIdx
      ? goalPoint
      : { x: selectedX, z: selectedZ };
    smoothed.push(selectedPoint);
    anchorX = selectedX;
    anchorZ = selectedZ;
    i = furthest + 1;
  }

  return smoothed;
}
