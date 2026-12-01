export interface CombatActionLabelCache<TTarget> {
  target?: TTarget;
  targetFaction?: string;
  targetTeam?: number;
  observedFactionId?: string;
  observedTeam?: number;
  targetNameSource?: string;
  targetName?: string;
  actionText?: string;
}

/** Checks every mutable input that can change the visible target label. */
export function isCombatActionLabelCacheCurrent<TTarget>(
  cache: CombatActionLabelCache<TTarget>,
  target: TTarget,
  targetFaction: string,
  targetTeam: number | undefined,
  observedFactionId: string,
  observedTeam: number | undefined,
  targetNameSource: string,
): boolean {
  return cache.target === target &&
    cache.targetFaction === targetFaction &&
    cache.targetTeam === targetTeam &&
    cache.observedFactionId === observedFactionId &&
    cache.observedTeam === observedTeam &&
    cache.targetNameSource === targetNameSource &&
    typeof cache.targetName === 'string' &&
    typeof cache.actionText === 'string';
}

/** Rebuilds presentation strings only when the target or observer context changes. */
export function updateCombatActionLabelCache<TTarget>(
  cache: CombatActionLabelCache<TTarget>,
  target: TTarget,
  targetFaction: string,
  targetTeam: number | undefined,
  observedFactionId: string,
  observedTeam: number | undefined,
  targetNameSource: string,
  targetName: string,
  isHostileToObserver: boolean,
): void {
  cache.target = target;
  cache.targetFaction = targetFaction;
  cache.targetTeam = targetTeam;
  cache.observedFactionId = observedFactionId;
  cache.observedTeam = observedTeam;
  cache.targetNameSource = targetNameSource;
  cache.targetName = targetName;
  cache.actionText = `⚔️ 交戰中: ${isHostileToObserver ? '敵軍·' : ''}${targetName}`;
}
