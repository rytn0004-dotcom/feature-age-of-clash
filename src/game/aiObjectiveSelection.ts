export interface AiGoldResourceNodeLike {
  x: number;
  z: number;
  amount: number;
  resourceType: string;
}

export interface AiHomeShrineLike {
  x: number;
  z: number;
  ownerFaction: string;
}

/**
 * Finds the closest live gold node strictly inside the supplied radius.
 * A single pass preserves first-in-roster tie order without filtering,
 * mapping, or sorting a temporary candidate array.
 */
export function findNearestAiGoldResourceNode<Node extends AiGoldResourceNodeLike>(
  nodes: readonly Node[],
  anchorX: number,
  anchorZ: number,
  maxDistance: number,
): Node | null {
  if (!(maxDistance > 0)) return null;

  let nearest: Node | null = null;
  let nearestDistance = Infinity;
  for (const node of nodes) {
    if (node.resourceType !== 'gold' || !(node.amount > 0)) continue;
    const dx = node.x - anchorX;
    const dz = node.z - anchorZ;
    const distance = Math.sqrt(dx * dx + dz * dz);
    if (distance < maxDistance && distance < nearestDistance) {
      nearest = node;
      nearestDistance = distance;
    }
  }
  return nearest;
}

/**
 * Finds the nearest neutral or faction-owned shrine strictly inside the
 * supplied radius. Stable ties retain the original contested-point order.
 */
export function findNearestAiHomeShrine<Point extends AiHomeShrineLike>(
  points: readonly Point[],
  factionId: string,
  anchorX: number,
  anchorZ: number,
  maxDistance: number,
): Point | null {
  if (!(maxDistance > 0)) return null;

  let nearest: Point | null = null;
  let nearestDistance = Infinity;
  for (const point of points) {
    if (point.ownerFaction !== 'neutral' && point.ownerFaction !== factionId) continue;
    const dx = point.x - anchorX;
    const dz = point.z - anchorZ;
    const distance = Math.sqrt(dx * dx + dz * dz);
    if (distance < maxDistance && distance < nearestDistance) {
      nearest = point;
      nearestDistance = distance;
    }
  }
  return nearest;
}
