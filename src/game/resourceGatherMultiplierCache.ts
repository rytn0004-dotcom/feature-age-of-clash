import { getResourceGatherTechMultiplier } from './civilizations';
import type { ResourceType } from '../types/game';

export interface ResourceGatherTechMultiplierCacheEntry {
  researchedTechIds: readonly string[];
  researchedTechCount: number;
  multipliers: Partial<Record<ResourceType, number>>;
}

export type ResourceGatherTechMultiplierCache = Map<string, ResourceGatherTechMultiplierCacheEntry>;

export function createResourceGatherTechMultiplierCache(): ResourceGatherTechMultiplierCache {
  return new Map<string, ResourceGatherTechMultiplierCacheEntry>();
}

/**
 * Return the researched-tech gather multiplier for one faction/resource pair.
 * The expensive tech scan and rounding happen once per resource type until the
 * faction's research roster changes. Identity and length are both checked so
 * replacing a tech roster or appending a newly completed tech invalidates it.
 */
export function getCachedResourceGatherTechMultiplier(
  cache: ResourceGatherTechMultiplierCache,
  factionId: string,
  researchedTechIds: readonly string[],
  resourceType: ResourceType,
): number {
  let entry = cache.get(factionId);
  if (
    !entry ||
    entry.researchedTechIds !== researchedTechIds ||
    entry.researchedTechCount !== researchedTechIds.length
  ) {
    entry = {
      researchedTechIds,
      researchedTechCount: researchedTechIds.length,
      multipliers: {},
    };
    cache.set(factionId, entry);
  }

  const cached = entry.multipliers[resourceType];
  if (cached !== undefined) return cached;

  const multiplier = getResourceGatherTechMultiplier(
    researchedTechIds as string[],
    resourceType,
  );
  entry.multipliers[resourceType] = multiplier;
  return multiplier;
}

/** Explicitly invalidate a faction when a technology completes. */
export function invalidateResourceGatherTechMultiplierCache(
  cache: ResourceGatherTechMultiplierCache,
  factionId: string,
): void {
  cache.delete(factionId);
}
