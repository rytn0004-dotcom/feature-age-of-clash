import assert from 'node:assert/strict';
import test from 'node:test';
import {
  createGatherActionLabelCache,
  updateGatherActionLabel,
} from './gatherActionLabelCache';

test('gather action labels preserve the displayed wording for gathering, hunting and waiting', () => {
  const cache = createGatherActionLabelCache();
  assert.equal(updateGatherActionLabel(cache, 'node_food', 'gather', '木材', 12, 10), '⛏️ 採集木材 (12/10)');
  assert.equal(updateGatherActionLabel(cache, 'node_boar', 'hunt', '🐗 圍獵野豬', 84), '🐗 圍獵野豬 (84 HP)');
  assert.equal(updateGatherActionLabel(cache, 'node_aurochs', 'ranged-hunt', '原牛', 240), '🏹 遠程狩獵原牛 (240 HP)');
  assert.equal(updateGatherActionLabel(cache, 'node_carcass', 'carcass-wait', '山羌肉', 0, 3), '⏳ 等待山羌肉採集位置（同時上限 3 人）');
});

test('gather action label cache reuses unchanged quantity text and invalidates changed display fields', () => {
  const cache = createGatherActionLabelCache();
  const first = updateGatherActionLabel(cache, 'node_1', 'gather', '漿果', 8, 10);
  assert.equal(updateGatherActionLabel(cache, 'node_1', 'gather', '漿果', 8, 10), first);
  assert.equal(cache.label, first);
  assert.equal(updateGatherActionLabel(cache, 'node_1', 'gather', '漿果', 9, 10), '⛏️ 採集漿果 (9/10)');
  assert.equal(updateGatherActionLabel(cache, 'node_2', 'gather', '漿果', 9, 10), '⛏️ 採集漿果 (9/10)');
  assert.equal(updateGatherActionLabel(cache, 'node_2', 'hunt', '🦬 多人圍獵原牛', 360), '🦬 多人圍獵原牛 (360 HP)');
});
