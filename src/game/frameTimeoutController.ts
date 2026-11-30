export interface FrameTimeoutScheduler {
  setTimeout(callback: () => void, delayMs: number): number;
  clearTimeout(timeoutId: number): void;
}

export interface FrameTimeoutController {
  schedule(callback: () => void, delayMs: number): boolean;
  dispose(): void;
  readonly isDisposed: boolean;
  readonly hasPendingTimeout: boolean;
}

/**
 * Owns the single timeout used to continue the SoftwareGL frame loop.
 * Disposing the engine cancels the poll/callback instead of passing a timeout
 * handle to cancelAnimationFrame, which cannot cancel browser timers.
 */
export function createFrameTimeoutController(
  scheduler: FrameTimeoutScheduler,
): FrameTimeoutController {
  let timeoutId: number | null = null;
  let disposed = false;

  return {
    schedule(callback, delayMs) {
      if (disposed) return false;
      if (timeoutId !== null) scheduler.clearTimeout(timeoutId);

      const safeDelay = Number.isFinite(delayMs) ? Math.max(0, delayMs) : 0;
      timeoutId = scheduler.setTimeout(() => {
        timeoutId = null;
        if (disposed) return;
        callback();
      }, safeDelay);
      return true;
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      if (timeoutId !== null) {
        scheduler.clearTimeout(timeoutId);
        timeoutId = null;
      }
    },
    get isDisposed() {
      return disposed;
    },
    get hasPendingTimeout() {
      return timeoutId !== null;
    },
  };
}
