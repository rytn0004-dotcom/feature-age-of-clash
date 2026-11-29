import assert from 'node:assert/strict';
import test from 'node:test';
import type { ResourceNode } from '../types/game';
import { rebuildWildlifeResourceNodeIndices } from './wildlifeResourceRoster';

test('wildlife roster: indexes only animal nodes and preserves full-resource indices', () => {
  const nodes: Array<Pick<ResourceNode, 'subtype'>> = [
    { subtype: 'wood' },
    { subtype: 'hunt' },
    { subtype: 'farm' },
    { subtype: 'boar' },
    { subtype: 'deep_fish' },
    { subtype: 'aurochs' },
    { subtype: undefined },
  ];
  const output: number[] = [];
  assert.equal(rebuildWildlifeResourceNodeIndices(nodes, output), output);
  assert.deepEqual(output, [1, 3, 5]);
});

test('wildlife roster: reuses and clears the prior index list when no wildlife remains', () => {
  const output = [1, 4, 9];
  const identity = output;
  rebuildWildlifeResourceNodeIndices([{ subtype: 'wood' }, { subtype: 'gold' }], output);
  assert.equal(output, identity);
  assert.deepEqual(output, []);
});

test('wildlife roster: includes each supported animal subtype exactly once in roster order', () => {
  const output = rebuildWildlifeResourceNodeIndices(
    [{ subtype: 'aurochs' }, { subtype: 'hunt' }, { subtype: 'boar' }, { subtype: 'hunt' }],
    [],
  );
  assert.deepEqual(output, [0, 1, 2, 3]);
});
