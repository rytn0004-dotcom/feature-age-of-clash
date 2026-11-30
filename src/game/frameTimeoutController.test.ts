import assert from 'node:assert/strict';
import test from 'node:test';
import { createFrameTimeoutController } from './frameTimeoutController';

class FakeTimeoutScheduler {
  nextId = 1;
  callbacks = new Map<number, { callback: () => void; delayMs: number }>();

  setTimeout(callback: () => void, delayMs: number): number {
    const id = this.nextId++;
    this.callbacks.set(id, { callback, delayMs });
    return id;
  }

  clearTimeout(id: number): void {
    this.callbacks.delete(id);
  }

  runNext(): boolean {
    const next = this.callbacks.entries().next();
    if (next.done) return false;
    const [id, entry] = next.value;
    this.callbacks.delete(id);
    entry.callback();
    return true;
  }
}

test('frame timeout controller keeps only the newest scheduled continuation', () => {
  const scheduler = new FakeTimeoutScheduler();
  const controller = createFrameTimeoutController(scheduler);
  const calls: string[] = [];

  controller.schedule(() => calls.push('stale'), 5);
  controller.schedule(() => calls.push('current'), 60);

  assert.equal(scheduler.callbacks.size, 1);
  assert.equal(controller.hasPendingTimeout, true);
  assert.equal(scheduler.runNext(), true);
  assert.deepEqual(calls, ['current']);
  assert.equal(controller.hasPendingTimeout, false);
});

test('frame timeout controller supports a poll callback scheduling its next poll', () => {
  const scheduler = new FakeTimeoutScheduler();
  const controller = createFrameTimeoutController(scheduler);
  let pollCount = 0;

  const poll = () => {
    pollCount += 1;
    if (pollCount < 3) controller.schedule(poll, 5);
  };

  controller.schedule(poll, 5);
  assert.equal(scheduler.runNext(), true);
  assert.equal(controller.hasPendingTimeout, true);
  assert.equal(scheduler.runNext(), true);
  assert.equal(controller.hasPendingTimeout, true);
  assert.equal(scheduler.runNext(), true);
  assert.equal(pollCount, 3);
  assert.equal(controller.hasPendingTimeout, false);
});

test('disposing the frame timeout controller cancels pending work and is idempotent', () => {
  const scheduler = new FakeTimeoutScheduler();
  const controller = createFrameTimeoutController(scheduler);
  let calls = 0;

  controller.schedule(() => calls += 1, 5);
  assert.equal(controller.hasPendingTimeout, true);

  controller.dispose();
  controller.dispose();

  assert.equal(controller.isDisposed, true);
  assert.equal(controller.hasPendingTimeout, false);
  assert.equal(scheduler.callbacks.size, 0);
  assert.equal(controller.schedule(() => calls += 1, 5), false);
  assert.equal(scheduler.runNext(), false);
  assert.equal(calls, 0);
});
