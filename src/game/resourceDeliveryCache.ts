import type { ResourceType } from '../types/game';

export const RETURN_DROPOFF_TARGET_REFRESH_SECONDS = 0.5;

export interface ResourceDeliveryTargetCache {
  /** null means a completed lookup found no target; undefined means never initialized. */
  buildingId?: string | null;
  resourceType?: ResourceType;
  isNaval?: boolean;
  refreshRemainingSeconds: number;
}

export function createResourceDeliveryTargetCache(): ResourceDeliveryTargetCache {
  return { refreshRemainingSeconds: 0 };
}

/**
 * Avoids scanning every drop-off building on every simulation substep. A live
 * cached target is retained for at most half a simulation second; destroyed,
 * unfinished or captured targets invalidate immediately. Resource mode changes
 * also force a fresh lookup before the worker continues its delivery route.
 */
export function shouldRefreshResourceDeliveryTarget(
  cache: ResourceDeliveryTargetCache,
  elapsedSeconds: number,
  resourceType: ResourceType,
  isNaval: boolean,
  cachedTargetValid: boolean,
): boolean {
  if (
    cache.buildingId === undefined ||
    cache.resourceType !== resourceType ||
    cache.isNaval !== isNaval ||
    !Number.isFinite(cache.refreshRemainingSeconds)
  ) return true;

  if (cache.buildingId !== null && !cachedTargetValid) return true;

  const elapsed = Number.isFinite(elapsedSeconds) && elapsedSeconds > 0
    ? elapsedSeconds
    : 0;
  cache.refreshRemainingSeconds = Math.max(0, cache.refreshRemainingSeconds - elapsed);
  return cache.refreshRemainingSeconds <= 0;
}

export function rememberResourceDeliveryTarget(
  cache: ResourceDeliveryTargetCache,
  buildingId: string | null,
  resourceType: ResourceType,
  isNaval: boolean,
  refreshSeconds = RETURN_DROPOFF_TARGET_REFRESH_SECONDS,
): void {
  cache.buildingId = buildingId;
  cache.resourceType = resourceType;
  cache.isNaval = isNaval;
  cache.refreshRemainingSeconds = Number.isFinite(refreshSeconds) && refreshSeconds > 0
    ? refreshSeconds
    : RETURN_DROPOFF_TARGET_REFRESH_SECONDS;
}

export function resetResourceDeliveryTargetCache(cache: ResourceDeliveryTargetCache): void {
  cache.buildingId = undefined;
  cache.resourceType = undefined;
  cache.isNaval = undefined;
  cache.refreshRemainingSeconds = 0;
}
