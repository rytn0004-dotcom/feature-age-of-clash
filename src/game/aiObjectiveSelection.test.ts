import test from 'node:test';
import assert from 'node:assert/strict';
import {
  findNearestAiGoldResourceNode,
  findNearestAiHomeShrine,
} from './aiObjectiveSelection';

test('AI gold selection skips depleted, non-gold, and out-of-range nodes', () => {
  const nodes = [
    { id: 'depleted', x: 1, z: 0, amount: 0, resourceType: 'gold' },
    { id: 'wood', x: 0.5, z: 0, amount: 100, resourceType: 'wood' },
    { id: 'far', x: 28, z: 0, amount: 100, resourceType: 'gold' },
    { id: 'near', x: 12, z: 5, amount: 100, resourceType: 'gold' },
  ];
  assert.equal(findNearestAiGoldResourceNode(nodes, 0, 0, 28), nodes[3]);
});

test('AI gold selection preserves the first resource on equal-distance ties', () => {
  const nodes = [
    { id: 'first', x: 3, z: 4, amount: 1, resourceType: 'gold' },
    { id: 'second', x: -3, z: -4, amount: 10, resourceType: 'gold' },
  ];
  assert.equal(findNearestAiGoldResourceNode(nodes, 0, 0, 28), nodes[0]);
});

test('AI gold selection handles invalid anchors and radii without a fallback target', () => {
  const nodes = [{ id: 'gold', x: 1, z: 1, amount: 1, resourceType: 'gold' }];
  assert.equal(findNearestAiGoldResourceNode(nodes, Number.NaN, 0, 28), null);
  assert.equal(findNearestAiGoldResourceNode(nodes, 0, 0, 0), null);
  assert.equal(findNearestAiGoldResourceNode(nodes, 0, 0, Number.NaN), null);
});

test('AI defensive shrine selection considers only neutral or owned shrines', () => {
  const points = [
    { id: 'enemy', x: 1, z: 0, ownerFaction: 'enemy' },
    { id: 'neutral', x: 4, z: 3, ownerFaction: 'neutral' },
    { id: 'owned', x: 0, z: 7, ownerFaction: 'ai' },
  ];
  assert.equal(findNearestAiHomeShrine(points, 'ai', 0, 0, 45), points[1]);
});

test('AI defensive shrine selection preserves tie order and strict range boundary', () => {
  const points = [
    { id: 'first', x: 0, z: 5, ownerFaction: 'ai' },
    { id: 'second', x: 0, z: -5, ownerFaction: 'neutral' },
    { id: 'boundary', x: 45, z: 0, ownerFaction: 'neutral' },
  ];
  assert.equal(findNearestAiHomeShrine(points, 'ai', 0, 0, 45), points[0]);
  assert.equal(findNearestAiHomeShrine(points, 'ai', 0, 0, 5), null);
});
