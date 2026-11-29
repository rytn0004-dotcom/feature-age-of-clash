export interface WallPatrolWall {
  id: string;
  x: number;
  z: number;
  rotationY?: number;
  wallChainId?: string;
  wallChainIndex?: number;
}

export interface WallPatrolRoutePoint {
  x: number;
  z: number;
}

export interface WallPatrolTownCenter {
  x: number;
  z: number;
}

function getWallPatrolChainKey(wall: WallPatrolWall): string {
  return wall.wallChainId ? `chain:${wall.wallChainId}` : `wall:${wall.id}`;
}

/**
 * Build each eligible wall-chain route once per player command.
 * Route arrays are read-only during patrol and can safely be shared by units.
 */
export function buildWallPatrolRoutes(
  walls: readonly WallPatrolWall[],
  townCenter: WallPatrolTownCenter | null,
): Map<string, WallPatrolRoutePoint[]> {
  const chains = new Map<string, WallPatrolWall[]>();
  for (const wall of walls) {
    const key = getWallPatrolChainKey(wall);
    let chain = chains.get(key);
    if (!chain) {
      chain = [];
      chains.set(key, chain);
    }
    chain.push(wall);
  }

  const routes = new Map<string, WallPatrolRoutePoint[]>();
  for (const [key, chain] of chains) {
    chain.sort((a, b) => (a.wallChainIndex ?? 0) - (b.wallChainIndex ?? 0));
    const route: WallPatrolRoutePoint[] = [];
    for (const wall of chain) {
      const yaw = wall.rotationY || 0;
      const dirX = Math.cos(yaw);
      const dirZ = -Math.sin(yaw);
      const normalX = -dirZ;
      const normalZ = dirX;
      const plusX = wall.x + normalX * 2.25;
      const plusZ = wall.z + normalZ * 2.25;
      const minusX = wall.x - normalX * 2.25;
      const minusZ = wall.z - normalZ * 2.25;
      const usePlus =
        !townCenter ||
        Math.hypot(plusX - townCenter.x, plusZ - townCenter.z) <=
          Math.hypot(minusX - townCenter.x, minusZ - townCenter.z);
      const side = usePlus ? 1 : -1;
      route.push({
        x: wall.x + normalX * 2.25 * side,
        z: wall.z + normalZ * 2.25 * side,
      });
    }

    if (chain.length === 1) {
      const wall = chain[0];
      const yaw = wall.rotationY || 0;
      const dirX = Math.cos(yaw);
      const dirZ = -Math.sin(yaw);
      const centerPoint = route[0];
      route.unshift({
        x: centerPoint.x - dirX * 1.15,
        z: centerPoint.z - dirZ * 1.15,
      });
      route.push({
        x: centerPoint.x + dirX * 1.15,
        z: centerPoint.z + dirZ * 1.15,
      });
    } else if (chain.length > 1) {
      const firstYaw = chain[0].rotationY || 0;
      const lastYaw = chain[chain.length - 1].rotationY || 0;
      route.unshift({
        x: route[0].x - Math.cos(firstYaw) * 1.15,
        z: route[0].z + Math.sin(firstYaw) * 1.15,
      });
      const last = route[route.length - 1];
      route.push({
        x: last.x + Math.cos(lastYaw) * 1.15,
        z: last.z - Math.sin(lastYaw) * 1.15,
      });
    }

    routes.set(key, route);
  }

  return routes;
}

/** Finds the nearest chain route in one pass; equal wall distances keep roster order. */
export function findNearestWallPatrolRoute(
  unitX: number,
  unitZ: number,
  walls: readonly WallPatrolWall[],
  routes: ReadonlyMap<string, WallPatrolRoutePoint[]>,
): WallPatrolRoutePoint[] | null {
  if (!Number.isFinite(unitX) || !Number.isFinite(unitZ)) return null;
  let nearestWall: WallPatrolWall | null = null;
  let nearestDistanceSquared = Number.POSITIVE_INFINITY;

  for (const wall of walls) {
    const dx = unitX - wall.x;
    const dz = unitZ - wall.z;
    const distanceSquared = dx * dx + dz * dz;
    if (distanceSquared < nearestDistanceSquared) {
      nearestWall = wall;
      nearestDistanceSquared = distanceSquared;
    }
  }

  return nearestWall ? routes.get(getWallPatrolChainKey(nearestWall)) ?? null : null;
}
