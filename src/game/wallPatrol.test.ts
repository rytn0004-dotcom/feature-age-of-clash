import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildWallPatrolRoutes,
  findNearestWallPatrolRoute,
} from './wallPatrol';

test('wall patrol routes: chain order is stable and patrol stays on the town-center-facing side', () => {
  const walls = [
    { id: 'east', x: 20, z: 0, rotationY: 0, wallChainId: 'north', wallChainIndex: 1 },
    { id: 'west', x: 10, z: 0, rotationY: 0, wallChainId: 'north', wallChainIndex: 0 },
  ];
  const routes = buildWallPatrolRoutes(walls, { x: 0, z: 20 });
  const route = routes.get('chain:north');

  assert.ok(route);
  assert.equal(route.length, 4);
  assert.ok(Math.abs(route[0].x - 8.85) < 1e-9);
  assert.ok(Math.abs(route[0].z - 2.25) < 1e-9);
  assert.deepEqual(route[1], { x: 10, z: 2.25 });
  assert.deepEqual(route[2], { x: 20, z: 2.25 });
  assert.ok(Math.abs(route[3].x - 21.15) < 1e-9);
  assert.ok(Math.abs(route[3].z - 2.25) < 1e-9);
});

test('wall patrol routes: standalone walls get a short two-way patrol lane', () => {
  const routes = buildWallPatrolRoutes([
    { id: 'solo', x: 4, z: 7, rotationY: 0 },
  ], null);
  const route = routes.get('wall:solo');
  assert.ok(route);
  assert.equal(route.length, 3);
  assert.deepEqual(route[0], { x: 2.85, z: 9.25 });
  assert.deepEqual(route[1], { x: 4, z: 9.25 });
  assert.deepEqual(route[2], { x: 5.15, z: 9.25 });
});

test('wall patrol lookup: each guard selects the nearest wall chain in one stable pass', () => {
  const walls = [
    { id: 'left', x: -5, z: 0, wallChainId: 'left-chain', wallChainIndex: 0 },
    { id: 'right', x: 5, z: 0, wallChainId: 'right-chain', wallChainIndex: 0 },
  ];
  const routes = buildWallPatrolRoutes(walls, null);
  const left = routes.get('chain:left-chain');
  const right = routes.get('chain:right-chain');

  assert.equal(findNearestWallPatrolRoute(-4, 0, walls, routes), left);
  assert.equal(findNearestWallPatrolRoute(4, 0, walls, routes), right);
  assert.equal(findNearestWallPatrolRoute(0, 0, walls, routes), left,
    'equal-distance walls preserve the original insertion-order tie break');
  assert.equal(findNearestWallPatrolRoute(Number.NaN, 0, walls, routes), null);
});
