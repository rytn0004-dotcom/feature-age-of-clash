import assert from 'node:assert/strict';
import test from 'node:test';
import { createPathfindingScratch, findPath, hasLineOfSight, isNavGridPointWalkable, worldToGrid, type NavGrid } from './pathfinding';

function createGrid(dim: number, blocked: Uint8Array): NavGrid {
  return { cellSize: 1, dim, halfExtent: dim / 2, blocked };
}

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

