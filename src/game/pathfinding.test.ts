import assert from 'node:assert/strict';
import test from 'node:test';
import { createPathfindingScratch, findPath, getOctileDistance, hasLineOfSight, isNavGridPointWalkable, worldToGrid, type NavGrid } from './pathfinding';

function createGrid(dim: number, blocked: Uint8Array): NavGrid {
  return { cellSize: 1, dim, halfExtent: dim / 2, blocked };
}

test('octile heuristic lookup exactly matches the original formula for runtime grid offsets', () => {
  for (let dx = 0; dx < 208; dx++) {
    for (let dz = 0; dz < 208; dz++) {
      const expected = Math.max(dx, dz) + (Math.SQRT2 - 1) * Math.min(dx, dz);
      assert.equal(getOctileDistance(dx, dz, 0, 0), expected, `offset ${dx},${dz}`);
      assert.equal(getOctileDistance(0, 0, dx, dz), expected, `reverse offset ${dx},${dz}`);
    }
  }
});

test('octile heuristic fallback supports custom grids beyond the runtime lookup size', () => {
  const dx = 240;
  const dz = 311;
  assert.equal(
    getOctileDistance(dx, dz, 0, 0),
    Math.max(dx, dz) + (Math.SQRT2 - 1) * Math.min(dx, dz),
  );
});

test('findPath reports disconnected regions instead of returning a straight-line fallback', () => {
  const dim = 9;
  const blocked = new Uint8Array(dim * dim);
  for (let gz = 0; gz < dim; gz++) blocked[gz * dim + 4] = 1;
  const grid = createGrid(dim, blocked);

  const route = findPath(-2, 0, 2, 0, grid);
  assert.deepEqual(route, []);
});

test('findPath still routes around a wall with an open end', () => {
  const dim = 9;
  const blocked = new Uint8Array(dim * dim);
  for (let gz = 1; gz < dim - 1; gz++) blocked[gz * dim + 4] = 1;
  const grid = createGrid(dim, blocked);

  const route = findPath(-2, 0, 2, 0, grid);
  assert.ok(route.length > 0);
  assert.ok(route.some((point) => point.z < -3 || point.z > 3) || route.length > 1);
});

test('findPath reuses a workspace without leaking search state or mutating returned routes', () => {
  const dim = 13;
  const blocked = new Uint8Array(dim * dim);
  for (let gz = 2; gz < dim - 2; gz++) blocked[gz * dim + 6] = 1;
  const scratch = createPathfindingScratch();
  const grid = createGrid(dim, blocked);

  const firstRoute = findPath(-5, -3, 5, 3, grid, scratch);
  const firstSnapshot = firstRoute.map((point) => ({ ...point }));
  assert.ok(firstRoute.length > 0);

  // A second search on a different route must not rewrite the first result.
  const secondRoute = findPath(-5, 3, 5, -3, grid, scratch);
  assert.ok(secondRoute.length > 0);
  assert.deepEqual(firstRoute, firstSnapshot);

  // The same workspace must not reuse visited/closed state after obstacles change.
  for (let gz = 0; gz < dim; gz++) blocked[gz * dim + 6] = 1;
  assert.deepEqual(findPath(-5, 0, 5, 0, grid, scratch), []);
  blocked.fill(0);
  for (let gz = 2; gz < dim - 2; gz++) blocked[gz * dim + 6] = 1;
  const recovered = findPath(-5, 0, 5, 0, grid, scratch);
  assert.ok(recovered.length > 0);
  assert.deepEqual(recovered, findPath(-5, 0, 5, 0, grid));
});

test('findPath resizes reusable workspaces when navigation-grid dimensions change', () => {
  const scratch = createPathfindingScratch(9);
  const smallBlocked = new Uint8Array(9 * 9);
  for (let gz = 2; gz < 7; gz++) smallBlocked[gz * 9 + 4] = 1;
  const small = createGrid(9, smallBlocked);
  const largeBlocked = new Uint8Array(17 * 17);
  for (let gz = 2; gz < 15; gz++) largeBlocked[gz * 17 + 8] = 1;
  const large = createGrid(17, largeBlocked);

  assert.ok(findPath(-3, -2, 3, 2, small, scratch).length > 0);
  assert.equal(scratch.capacity, 9 * 9);
  assert.ok(findPath(-7, -4, 7, 4, large, scratch).length > 0);
  assert.equal(scratch.capacity, 17 * 17);
  assert.ok(findPath(-3, -2, 3, 2, small, scratch).length > 0);
  assert.equal(scratch.capacity, 9 * 9);
});

test('hasLineOfSight checks the full thick corridor without changing edge clamping', () => {
  const dim = 11;
  const blocked = new Uint8Array(dim * dim);
  const grid = createGrid(dim, blocked);

  assert.equal(hasLineOfSight(grid, { x: -4, z: 0.4 }, { x: 4, z: 0.4 }), true);
  // A blocked cell intersecting only the positive lateral wing must reject the route.
  blocked[6 * dim + 5] = 1;
  assert.equal(hasLineOfSight(grid, { x: -4, z: 0.4 }, { x: 4, z: 0.4 }), false);
  // Samples beyond the map clamp to its edge cells, as in worldToGrid.
  blocked.fill(0);
  assert.equal(hasLineOfSight(grid, { x: -20, z: 0 }, { x: -18, z: 0 }), true);
  blocked[5 * dim] = 1;
  assert.equal(hasLineOfSight(grid, { x: -20, z: 0 }, { x: -18, z: 0 }), false);
});

test('scalar nav-grid walkability matches worldToGrid clamping and rejects malformed coordinates', () => {
  const dim = 7;
  const blocked = new Uint8Array(dim * dim);
  blocked[0] = 1;
  blocked[3 * dim + 3] = 1;
  blocked[6 * dim + 6] = 1;
  const grid = createGrid(dim, blocked);
  const points = [
    [-20, -20],
    [-3.5, -3.5],
    [0, 0],
    [3.49, 3.49],
    [20, 20],
    [-20, 20],
    [20, -20],
  ] as const;

  for (const [x, z] of points) {
    const cell = worldToGrid(x, z, grid.halfExtent, grid.cellSize, grid.dim);
    assert.equal(
      isNavGridPointWalkable(grid, x, z),
      blocked[cell.gz * grid.dim + cell.gx] === 0,
    );
  }
  assert.equal(isNavGridPointWalkable(grid, Number.NaN, 0), false);
  assert.equal(isNavGridPointWalkable(grid, 0, Number.POSITIVE_INFINITY), false);
});


test('A* indexed heap keeps one live entry per open cell and consistent positions', () => {
  const dim = 31;
  const blocked = new Uint8Array(dim * dim);
  for (let gz = 2; gz < dim - 2; gz++) {
    if (gz === 7 || gz === 15 || gz === 23) continue;
    for (let gx = 3; gx < dim - 3; gx++) {
      if ((gx * 7 + gz * 11) % 13 < 4) blocked[gz * dim + gx] = 1;
    }
  }
  blocked[15 * dim + 15] = 0;
  const grid = createGrid(dim, blocked);
  const scratch = createPathfindingScratch(dim);

  const assertHeapIndexes = () => {
    const nodes = scratch.heapNodes;
    assert.equal(new Set(nodes).size, nodes.length, 'an open cell should have only one heap entry');
    for (let index = 0; index < nodes.length; index++) {
      const node = nodes[index];
      assert.equal(scratch.heapPositionGenerations[node], scratch.searchGeneration);
      assert.equal(scratch.heapPositions[node], index);
      if (index > 0) {
        const parent = nodes[(index - 1) >> 1];
        assert.ok(
          scratch.fScore[parent] <= scratch.fScore[node],
          'the indexed heap must retain min-heap ordering after decrease-key',
        );
      }
    }
  };

  const firstRoute = findPath(-14, -14, 14, 14, grid, scratch);
  assert.ok(firstRoute.length > 0, 'the deterministic obstacle field should remain traversable');
  assertHeapIndexes();
  const firstSnapshot = firstRoute.map((point) => ({ ...point }));

  const secondRoute = findPath(-14, 14, 14, -14, grid, scratch);
  assert.ok(secondRoute.length > 0);
  assertHeapIndexes();
  assert.deepEqual(firstRoute, firstSnapshot, 'later searches must not mutate prior unit routes');
  assert.deepEqual(
    secondRoute,
    findPath(-14, 14, 14, -14, grid, createPathfindingScratch(dim)),
    'indexed-heap searches should remain deterministic',
  );
});
test('A* reuses the same min-heap instance and refreshes its score array after resizing', () => {
  const scratch = createPathfindingScratch(9);
  const smallBlocked = new Uint8Array(9 * 9);
  for (let gz = 2; gz < 7; gz++) smallBlocked[gz * 9 + 4] = 1;
  const small = createGrid(9, smallBlocked);
  const largeBlocked = new Uint8Array(17 * 17);
  for (let gz = 2; gz < 15; gz++) largeBlocked[gz * 17 + 8] = 1;
  const large = createGrid(17, largeBlocked);

  assert.ok(findPath(-3, -2, 3, 2, small, scratch).length > 0);
  const heap = scratch.heap;
  assert.ok(heap);
  const firstScoreArray = scratch.fScore;

  assert.ok(findPath(-7, -4, 7, 4, large, scratch).length > 0);
  assert.equal(scratch.heap, heap);
  assert.notEqual(scratch.fScore, firstScoreArray);

  const resizedScoreArray = scratch.fScore;
  assert.ok(findPath(-3, -2, 3, 2, small, scratch).length > 0);
  assert.equal(scratch.heap, heap);
  assert.notEqual(scratch.fScore, resizedScoreArray);
});


test('blocked endpoint ring lookup keeps deterministic nearest-cell ties across map edges', () => {
  const dim = 31;
  const grid = createGrid(dim, new Uint8Array(dim * dim));
  const cases = [
    { start: [-14, -14] as const, goal: [14, 14] as const, blocked: [0, 0] as const },
    { start: [-12, 9] as const, goal: [13, -8] as const, blocked: [13, -8] as const },
    { start: [0, 0] as const, goal: [-14, 14] as const, blocked: [-14, 14] as const },
  ];

  for (const item of cases) {
    const [blockedX, blockedZ] = item.blocked;
    const cell = worldToGrid(blockedX, blockedZ, grid.halfExtent, grid.cellSize, grid.dim);
    grid.blocked[cell.gz * dim + cell.gx] = 1;
    const routeA = findPath(item.start[0], item.start[1], item.goal[0], item.goal[1], grid, createPathfindingScratch(dim));
    const routeB = findPath(item.start[0], item.start[1], item.goal[0], item.goal[1], grid, createPathfindingScratch(dim));
    assert.deepEqual(routeA, routeB, 'blocked endpoint resolution must remain deterministic');
    assert.ok(routeA.length > 0);
    assert.ok(
      isNavGridPointWalkable(grid, routeA[routeA.length - 1].x, routeA[routeA.length - 1].z),
      'the resolved endpoint must remain walkable',
    );
    grid.blocked[cell.gz * dim + cell.gx] = 0;
  }
});

test('findPath resolves blocked endpoints with stable cell indices and reusable scratch', () => {
  const dim = 15;
  const blocked = new Uint8Array(dim * dim);
  const grid = createGrid(dim, blocked);
  // Block both requested endpoint cells so the ring search must select nearby
  // walkable cells and preserve its original start/goal bias.
  const startCell = 7 * dim + 2;
  const goalCell = 7 * dim + 12;
  blocked[startCell] = 1;
  blocked[goalCell] = 1;

  const scratch = createPathfindingScratch(dim);
  const route = findPath(-5, 0, 5, 0, grid, scratch);
  assert.ok(route.length > 0);
  assert.ok(
    isNavGridPointWalkable(grid, route[route.length - 1].x, route[route.length - 1].z),
    'the resolved goal must be walkable',
  );
  assert.notDeepEqual(route[route.length - 1], { x: 5, z: 0 });

  const snapshot = route.map((point) => ({ ...point }));
  const reusedRoute = findPath(-5, 0, 5, 0, grid, scratch);
  assert.deepEqual(reusedRoute, snapshot);
  assert.deepEqual(reusedRoute, findPath(-5, 0, 5, 0, grid, createPathfindingScratch(dim)));
});
