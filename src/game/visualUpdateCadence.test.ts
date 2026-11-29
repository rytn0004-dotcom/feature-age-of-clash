import assert from 'node:assert/strict';
import test from 'node:test';
import { advanceVisualUpdateCadence } from './visualUpdateCadence';

test('visual cadence waits for the configured interval and preserves fractional remainder', () => {
  const state = { accumulatedSeconds: 0 };
  assert.equal(advanceVisualUpdateCadence(state, 0.016, 0.05), 0);
  assert.equal(advanceVisualUpdateCadence(state, 0.016, 0.05), 0);
  assert.ok(Math.abs(advanceVisualUpdateCadence(state, 0.018, 0.05) - 0.05) < 1e-9);
  assert.ok(Math.abs(state.accumulatedSeconds) < 1e-9);
  assert.equal(advanceVisualUpdateCadence(state, 0.02, 0.05), 0);
});

test('visual cadence emits one refresh after a hitch and preserves the fractional remainder', () => {
  const state = { accumulatedSeconds: 0.01 };
  const elapsed = advanceVisualUpdateCadence(state, 0.24, 0.05);
  assert.ok(Math.abs(elapsed - 0.25) < 1e-9);
  assert.ok(state.accumulatedSeconds < 0.05);
  assert.ok(Math.abs(state.accumulatedSeconds) < 1e-9);
});

test('visual cadence rejects invalid intervals and safely recovers invalid state', () => {
  const state = { accumulatedSeconds: Number.NaN };
  assert.equal(advanceVisualUpdateCadence(state, 0.1, 0), 0);
  assert.equal(Number.isNaN(state.accumulatedSeconds), true);
  assert.equal(advanceVisualUpdateCadence(state, Number.NaN, 0.05), 0);
  assert.equal(state.accumulatedSeconds, 0);
});
