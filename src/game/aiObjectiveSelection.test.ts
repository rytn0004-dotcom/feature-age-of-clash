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


test('AI objective selectors preserve first-roster tie order and strict boundaries after squared-distance filtering', () => {
  const goldNodes = [
    { id: 'strict-boundary', x: 28, z: 0, amount: 100, resourceType: 'gold' },
    { id: 'first-tie', x: 3, z: 4, amount: 100, resourceType: 'gold' },
    { id: 'second-tie', x: -3, z: -4, amount: 100, resourceType: 'gold' },
    { id: 'nearer', x: 1.5, z: 2, amount: 100, resourceType: 'gold' },
  ];
  assert.equal(findNearestAiGoldResourceNode(goldNodes, 0, 0, 28), goldNodes[3]);
  assert.equal(findNearestAiGoldResourceNode(goldNodes.slice(1, 3), 0, 0, 5.001), goldNodes[1]);
  assert.equal(findNearestAiGoldResourceNode(goldNodes.slice(0, 1), 0, 0, 28), null);

  const shrines = [
    { id: 'enemy', x: 0.1, z: 0, ownerFaction: 'enemy' },
    { id: 'strict-boundary', x: 45, z: 0, ownerFaction: 'neutral' },
    { id: 'first-tie', x: 0, z: 5, ownerFaction: 'ai' },
    { id: 'second-tie', x: 0, z: -5, ownerFaction: 'neutral' },
  ];
  assert.equal(findNearestAiHomeShrine(shrines, 'ai', 0, 0, 45), shrines[2]);
  assert.equal(findNearestAiHomeShrine(shrines.slice(1, 2), 'ai', 0, 0, 45), null);
});

test('AI objective selectors reject non-finite candidates and keep infinite-radius compatibility', () => {
  const nodes = [
    { id: 'nan', x: Number.NaN, z: 0, amount: 100, resourceType: 'gold' },
    { id: 'infinite', x: Number.POSITIVE_INFINITY, z: 0, amount: 100, resourceType: 'gold' },
    { id: 'valid', x: 2, z: 3, amount: 100, resourceType: 'gold' },
  ];
  assert.equal(findNearestAiGoldResourceNode(nodes, 0, 0, Infinity), nodes[2]);

  const shrines = [
    { id: 'nan', x: Number.NaN, z: 0, ownerFaction: 'neutral' },
    { id: 'valid', x: 2, z: 3, ownerFaction: 'neutral' },
  ];
  assert.equal(findNearestAiHomeShrine(shrines, 'ai', 0, 0, Infinity), shrines[1]);
});
