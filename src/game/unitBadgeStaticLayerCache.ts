export const UNIT_BADGE_STATIC_LAYER_CACHE_LIMIT = 96;

export interface UnitBadgeStaticLayerCache<T> {
  entries: Map<string, T>;
  maxEntries: number;
}

export function createUnitBadgeStaticLayerCache<T>(
  maxEntries = UNIT_BADGE_STATIC_LAYER_CACHE_LIMIT,
): UnitBadgeStaticLayerCache<T> {
  const safeMaxEntries = Number.isFinite(maxEntries)
    ? Math.max(0, Math.floor(maxEntries))
    : UNIT_BADGE_STATIC_LAYER_CACHE_LIMIT;
  return { entries: new Map<string, T>(), maxEntries: safeMaxEntries };
}

/**
 * Builds a collision-free static-layer key without allocating an array or
 * invoking JSON serialization on every badge redraw. Length prefixes keep
 * arbitrary mod-provided titles/icons unambiguous.
 */
export function createUnitBadgeStaticLayerKey(
  desiredHeight: number,
  isEnemy: boolean,
  isResource: boolean,
  isUnderAttack: boolean,
  icon: string,
  title: string,
): string {
  return desiredHeight + ':' +
    (isEnemy ? 1 : 0) +
    (isResource ? 1 : 0) +
    (isUnderAttack ? 1 : 0) +
    ':' + icon.length + ':' + icon +
    ':' + title.length + ':' + title;
}

/**
 * Reuses shared static badge layers with least-recently-used eviction. The
 * cache is deliberately bounded because custom mods can add arbitrary units.
 */
export function getCachedUnitBadgeStaticLayer<T>(
  cache: UnitBadgeStaticLayerCache<T>,
  key: string,
  create: () => T,
): T {
  const existing = cache.entries.get(key);
  if (existing !== undefined || cache.entries.has(key)) {
    cache.entries.delete(key);
    cache.entries.set(key, existing as T);
    return existing as T;
  }

  const value = create();
  if (cache.maxEntries <= 0) return value;

  cache.entries.set(key, value);
  while (cache.entries.size > cache.maxEntries) {
    const oldestKey = cache.entries.keys().next().value;
    if (oldestKey === undefined) break;
    cache.entries.delete(oldestKey);
  }
  return value;
}
