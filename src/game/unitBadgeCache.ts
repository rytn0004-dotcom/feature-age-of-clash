export interface UnitBadgeLookupCache<T> {
  unitBadge?: T | null;
}

export interface UnitBadgePresentationCache {
  unitDefinition: object;
  factionId: string;
  observerFactionId: string;
  observerTeam: number;
  humanPlayerId: string;
  humanTeam: number;
  spectatorMode: boolean;
  shortName: string;
  icon: string;
  prefix: string;
  hostile: boolean;
}

/** Reuse static badge presentation until the unit or observer context changes. */
export function isUnitBadgePresentationCacheCurrent(
  cache: UnitBadgePresentationCache | undefined,
  unitDefinition: object,
  factionId: string,
  observerFactionId: string,
  observerTeam: number,
  humanPlayerId: string,
  humanTeam: number,
  spectatorMode: boolean,
): cache is UnitBadgePresentationCache {
  return !!cache &&
    cache.unitDefinition === unitDefinition &&
    cache.factionId === factionId &&
    cache.observerFactionId === observerFactionId &&
    cache.observerTeam === observerTeam &&
    cache.humanPlayerId === humanPlayerId &&
    cache.humanTeam === humanTeam &&
    cache.spectatorMode === spectatorMode;
}

/**
 * Unit badges are stable children of their unit mesh. Resolve the recursive
 * Object3D lookup once and reuse the reference; if a mesh has no badge yet,
 * keep retrying so late-attached badges preserve the previous behavior.
 */
export function getCachedUnitBadge<T>(
  cache: UnitBadgeLookupCache<T>,
  lookup: () => T | null,
): T | null {
  if (cache.unitBadge) return cache.unitBadge;
  const badge = lookup();
  if (badge) cache.unitBadge = badge;
  return badge;
}

/**
 * Resolves a named child without allocating a lookup callback on every unit update.
 * Missing children are retried so late-attached badges preserve existing behavior.
 */
export function getCachedUnitBadgeByName<T>(
  cache: UnitBadgeLookupCache<T>,
  root: { getObjectByName(name: string): unknown },
  name = 'unitBadge',
): T | null {
  if (cache.unitBadge) return cache.unitBadge;
  const badge = root.getObjectByName(name) as T | undefined;
  if (badge) cache.unitBadge = badge;
  return badge ?? null;
}

const UNIT_ROLE_BADGE_ICONS: Readonly<Record<string, string>> = Object.freeze({
  villager: '⛏️',
  boat: '⛵',
  swordsman: '⚔️',
  archer: '🏹',
  knight: '🐎',
  ninja: '🥷',
  saiyan: '⚡',
  mage: '🔮',
  ram: '🐏',
  cannon: '💣',
});

/** Static role icon mapping shared by all units rather than rebuilt per badge refresh. */
export function getUnitRoleBadgeIcon(modelType: string, isSiege: boolean): string {
  if (modelType === 'golem') return isSiege ? '🪨' : '🪵';
  return UNIT_ROLE_BADGE_ICONS[modelType] || '⚔️';
}


/**
 * Level changes are urgent. Damage/health labels and ordinary action text are
 * sampled by the selected badge refresh cadence; hit-flash and combat simulation remain
 * frame-driven, so presentation coalescing cannot delay damage application.
 */
export function hasUrgentUnitBadgeChange(
  badgeWasEnabled: boolean,
  levelChanged: boolean,
): boolean {
  return badgeWasEnabled && levelChanged;
}

export interface UnitBadgeRefreshState {
  id: string;
  badgeRefreshNextAtMs?: number;
}

/**
 * A badge health bar only communicates broad battlefield status. Twenty steps
 * avoid redrawing the CanvasTexture for every small HP change during mass combat.
 * The exact HP value is refreshed when the next bucket is crossed.
 */
export const UNIT_BADGE_HEALTH_BUCKET_COUNT = 20;

export function getUnitBadgeHealthBucket(
  ratio: number,
  bucketCount = UNIT_BADGE_HEALTH_BUCKET_COUNT,
): number {
  const safeBucketCount = Number.isFinite(bucketCount)
    ? Math.max(1, Math.floor(bucketCount))
    : UNIT_BADGE_HEALTH_BUCKET_COUNT;
  const safeRatio = Number.isFinite(ratio)
    ? Math.max(0, Math.min(1, ratio))
    : 0;
  return Math.ceil(safeRatio * safeBucketCount);
}

/** Normal badge text/health refresh cadence: five updates per second. */
export const UNIT_BADGE_REFRESH_INTERVAL_MS = 200;
export const UNIT_BADGE_LARGE_ROSTER_THRESHOLD = 200;
export const UNIT_BADGE_LARGE_ROSTER_REFRESH_INTERVAL_MS = 250;

/** Reduce CanvasTexture refresh work only in large battles; combat stays frame-driven. */
export function getUnitBadgeRefreshIntervalMs(unitCount: number): number {
  return Number.isFinite(unitCount) && unitCount >= UNIT_BADGE_LARGE_ROSTER_THRESHOLD
    ? UNIT_BADGE_LARGE_ROSTER_REFRESH_INTERVAL_MS
    : UNIT_BADGE_REFRESH_INTERVAL_MS;
}

function getInitialUnitBadgeRefreshDelayMs(unitId: string, intervalMs: number): number {
  let hash = 2166136261;
  for (let index = 0; index < unitId.length; index++) {
    hash = Math.imul(hash ^ unitId.charCodeAt(index), 16777619);
  }
  return ((hash >>> 0) / 0x100000000) * intervalMs;
}

/**
 * Spreads each unit's first badge refresh across a stable phase of the selected
 * interval, then schedules from monotonic wall time. Game speed cannot increase
 * redraw work; missed intervals coalesce into one refresh instead of a catch-up burst.
 */
export function consumeUnitBadgeRefreshCadence(
  state: UnitBadgeRefreshState,
  wallClockNowMs: number,
  intervalMs = UNIT_BADGE_REFRESH_INTERVAL_MS,
): boolean {
  if (!Number.isFinite(wallClockNowMs)) return false;
  const refreshIntervalMs = Number.isFinite(intervalMs) && intervalMs > 0
    ? intervalMs
    : UNIT_BADGE_REFRESH_INTERVAL_MS;

  let nextAtMs = state.badgeRefreshNextAtMs;
  if (typeof nextAtMs !== 'number' || !Number.isFinite(nextAtMs)) {
    nextAtMs = wallClockNowMs + getInitialUnitBadgeRefreshDelayMs(state.id, refreshIntervalMs);
  }
  state.badgeRefreshNextAtMs = nextAtMs;

  if (wallClockNowMs < nextAtMs) return false;

  state.badgeRefreshNextAtMs = wallClockNowMs + refreshIntervalMs;
  return true;
}
