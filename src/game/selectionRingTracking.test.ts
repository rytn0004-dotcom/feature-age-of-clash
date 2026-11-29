import assert from 'node:assert/strict';
import test from 'node:test';
import { hideActiveSelectionRings, showAndTrackSelectionRing } from './selectionRingTracking';

test('selection ring tracking hides only the previously active rings and clears its compact list', () => {
  const historical = { visible: false };
  const active = [{ visible: true }, { visible: true }];
  hideActiveSelectionRings(active);
  assert.deepEqual(active, []);
  assert.equal(historical.visible, false);
});

test('selection ring tracking marks current rings visible and reuses the caller-owned list', () => {
  const active: Array<{ visible: boolean }> = [];
  const identity = active;
  const ring = { visible: false };
  showAndTrackSelectionRing(active, ring);
  assert.equal(active, identity);
  assert.equal(ring.visible, true);
  assert.deepEqual(active, [ring]);
});
