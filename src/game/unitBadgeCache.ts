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
 * sampled by the normal 5 Hz cadence; hit-flash and combat simulation remain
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

/**
 * Match the routine badge scan budget to elapsed wall time. At 60 FPS this
 * visits roughly one refresh interval's share of the roster per frame instead
 * of checking half the army every frame. Long frames grow the budget with the
 * missed interval but cap at half the roster so a severe hitch is spread over
 * at most two subsequent presentation passes.
 */
export function getUnitBadgeRefreshBudget(
  unitCount: number,
  elapsedWallMs = UNIT_BADGE_REFRESH_INTERVAL_MS,
): number {
  if (!Number.isFinite(unitCount) || unitCount <= 0) return 0;
  const safeCount = Math.floor(unitCount);
  const elapsedRatio = Number.isFinite(elapsedWallMs)
    ? Math.max(0, elapsedWallMs) / UNIT_BADGE_REFRESH_INTERVAL_MS
    : 1;
  const budgetRatio = Math.min(0.5, elapsedRatio);
  return Math.min(safeCount, Math.max(1, Math.ceil(safeCount * budgetRatio)));
}

/** Returns whether a roster index belongs to this circular refresh window. */
export function isUnitBadgeRefreshIndexScheduled(
  unitIndex: number,
  startIndex: number,
  unitCount: number,
  budget: number,
): boolean {
  if (
    !Number.isFinite(unitIndex) ||
    !Number.isFinite(startIndex) ||
    !Number.isFinite(unitCount) ||
    !Number.isFinite(budget) ||
    unitCount <= 0 ||
    budget <= 0
  ) return false;
  const count = Math.floor(unitCount);
  const index = Math.floor(unitIndex);
  const start = ((Math.floor(startIndex) % count) + count) % count;
  const safeBudget = Math.min(count, Math.max(0, Math.floor(budget)));
  const offset = ((index - start) % count + count) % count;
  return index >= 0 && index < count && offset < safeBudget;
}

/** Advances the circular cursor so overdue badges cannot be starved by slow frames. */
export function advanceUnitBadgeRefreshCursor(
  startIndex: number,
  budget: number,
  unitCount: number,
): number {
  if (!Number.isFinite(unitCount) || unitCount <= 0) return 0;
  const count = Math.floor(unitCount);
  if (count <= 0) return 0;
  const start = Number.isFinite(startIndex)
    ? ((Math.floor(startIndex) % count) + count) % count
    : 0;
  const step = Number.isFinite(budget)
    ? Math.min(count, Math.max(0, Math.floor(budget)))
    : 0;
  return (start + step) % count;
}

/** Badge text/health are presentation data; refresh at 5 Hz of real time. */
export const UNIT_BADGE_REFRESH_INTERVAL_MS = 200;

function getInitialUnitBadgeRefreshDelayMs(unitId: string): number {
  let hash = 2166136261;
  for (let index = 0; index < unitId.length; index++) {
    hash = Math.imul(hash ^ unitId.charCodeAt(index), 16777619);
  }
  return ((hash >>> 0) / 0x100000000) * UNIT_BADGE_REFRESH_INTERVAL_MS;
}

/**
 * Spreads each unit's first badge refresh across a stable 200ms phase, then
 * schedules from monotonic wall time. Game speed cannot increase redraw work;
 * missed intervals coalesce into one refresh instead of a catch-up burst.
 */
export function consumeUnitBadgeRefreshCadence(
  state: UnitBadgeRefreshState,
  wallClockNowMs: number,
): boolean {
  if (!Number.isFinite(wallClockNowMs)) return false;

  let nextAtMs = state.badgeRefreshNextAtMs;
  if (typeof nextAtMs !== 'number' || !Number.isFinite(nextAtMs)) {
    nextAtMs = wallClockNowMs + getInitialUnitBadgeRefreshDelayMs(state.id);
  }
  state.badgeRefreshNextAtMs = nextAtMs;

  if (wallClockNowMs < nextAtMs) return false;

  state.badgeRefreshNextAtMs = wallClockNowMs + UNIT_BADGE_REFRESH_INTERVAL_MS;
  return true;
}


/**
 * A resolved badge hidden by distance LOD does not need per-frame state checks
 * or CanvasTexture redraws. Global visibility transitions bypass this skip so
 * newly enabled badges still receive their immediate refresh.
 */
export function shouldSkipUnitBadgePresentationRefresh(
  hasCachedBadge: boolean,
  badgeVisible: boolean | undefined,
  visibilityChanged: boolean,
): boolean {
  return hasCachedBadge && badgeVisible === false && !visibilityChanged;
}
