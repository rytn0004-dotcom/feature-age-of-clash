import test from 'node:test';
import assert from 'node:assert/strict';
import {
  isCombatActionLabelCacheCurrent,
  updateCombatActionLabelCache,
  type CombatActionLabelCache,
} from './combatActionLabelCache';

test('combat action label cache reuses the same target presentation without rebuilding strings', () => {
  const target = { id: 'enemy-1' };
  const cache: CombatActionLabelCache<typeof target> = {};
  const keys = {
    target,
    targetFaction: 'red',
    targetTeam: 2,
    observedFactionId: 'blue',
    observedTeam: 1,
    targetNameSource: 'Elite Spearman',
  };

  assert.equal(isCombatActionLabelCacheCurrent(cache, keys.target, keys.targetFaction, keys.targetTeam,
    keys.observedFactionId, keys.observedTeam, keys.targetNameSource), false);
  updateCombatActionLabelCache(cache, target, 'red', 2, 'blue', 1, 'Elite Spearman', 'Elite', true);

  assert.equal(cache.targetName, 'Elite');
  assert.equal(cache.actionText, '⚔️ 交戰中: 敵軍·Elite');
  assert.equal(isCombatActionLabelCacheCurrent(cache, target, 'red', 2, 'blue', 1, 'Elite Spearman'), true);
});

test('combat action label cache invalidates when target, faction, team, observer or name changes', () => {
  const target = { id: 'enemy-1' };
  const otherTarget = { id: 'enemy-2' };
  const cache: CombatActionLabelCache<typeof target> = {};
  updateCombatActionLabelCache(cache, target, 'red', 2, 'blue', 1, 'Elite Spearman', 'Elite', true);

  const base = [target, 'red', 2, 'blue', 1, 'Elite Spearman'] as const;
  const changed: Array<[typeof target, string, number, string, number, string]> = [
    [otherTarget, 'red', 2, 'blue', 1, 'Elite Spearman'],
    [target, 'green', 2, 'blue', 1, 'Elite Spearman'],
    [target, 'red', 3, 'blue', 1, 'Elite Spearman'],
    [target, 'red', 2, 'fantasy', 1, 'Elite Spearman'],
    [target, 'red', 2, 'blue', 4, 'Elite Spearman'],
    [target, 'red', 2, 'blue', 1, 'Elite Cavalry'],
  ];

  assert.equal(isCombatActionLabelCacheCurrent(cache, ...base), true);
  for (const [entryTarget, faction, team, observer, observerTeam, name] of changed) {
    assert.equal(
      isCombatActionLabelCacheCurrent(cache, entryTarget, faction, team, observer, observerTeam, name),
      false,
    );
  }
});

test('combat action label cache formats friendly and hostile labels distinctly', () => {
  const target = { id: 'target' };
  const cache: CombatActionLabelCache<typeof target> = {};
  updateCombatActionLabelCache(cache, target, 'blue', 1, 'blue', 1, 'Town Guard', 'Town', false);
  assert.equal(cache.actionText, '⚔️ 交戰中: Town');

  updateCombatActionLabelCache(cache, target, 'red', 2, 'blue', 1, 'Town Guard', 'Town', true);
  assert.equal(cache.actionText, '⚔️ 交戰中: 敵軍·Town');
});
