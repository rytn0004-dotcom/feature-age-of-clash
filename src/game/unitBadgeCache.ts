export interface UnitBadgeLookupCache<T> {
  unitBadge?: T | null;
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
 * Damage and level events are urgent; ordinary action-text changes are
 * sampled by the normal 10 Hz cadence to prevent combat status churn from
 * forcing sprite redraws every simulation substep.
 */
export function hasUrgentUnitBadgeChange(
  badgeWasEnabled: boolean,
  damageTimestampChanged: boolean,
  levelChanged: boolean,
): boolean {
  return badgeWasEnabled && (damageTimestampChanged || levelChanged);
}

export interface UnitBadgeRefreshState {
  id: string;
  badgeRefreshCooldownSeconds?: number;
}

/** Badge text/health are presentation data; refresh at 10 Hz without delaying combat simulation. */
export const UNIT_BADGE_REFRESH_INTERVAL_SECONDS = 0.1;

function getInitialUnitBadgeRefreshDelay(unitId: string): number {
  let hash = 2166136261;
  for (let index = 0; index < unitId.length; index++) {
    hash = Math.imul(hash ^ unitId.charCodeAt(index), 16777619);
  }
  return ((hash >>> 0) / 0x100000000) * UNIT_BADGE_REFRESH_INTERVAL_SECONDS;
}

/**
 * Spreads the first badge refresh by stable unit ID, then keeps a bounded 100ms
 * refresh interval. Missing/invalid delta time is treated as zero and never
 * creates a catch-up burst. Combat and simulation state remain frame-driven.
 */
export function consumeUnitBadgeRefreshCadence(
  state: UnitBadgeRefreshState,
  deltaSeconds: number,
): boolean {
  const elapsed = Number.isFinite(deltaSeconds) && deltaSeconds > 0 ? deltaSeconds : 0;
  let remaining = state.badgeRefreshCooldownSeconds;
  if (!Number.isFinite(remaining)) {
    remaining = getInitialUnitBadgeRefreshDelay(state.id);
  } else if ((remaining as number) < 0) {
    remaining = 0;
  }

  if ((remaining as number) > elapsed) {
    state.badgeRefreshCooldownSeconds = (remaining as number) - elapsed;
    return false;
  }

  state.badgeRefreshCooldownSeconds = UNIT_BADGE_REFRESH_INTERVAL_SECONDS;
  return true;
}
