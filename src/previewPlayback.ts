export type SerialPlaybackLoop = {
  start: () => void;
  stop: () => void;
  isRunning: () => boolean;
};

export const DEFAULT_PLAYBACK_INTERVAL_MS = 50;

export function normalizePlaybackInterval(value: unknown): number {
  const parsed = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(parsed)) return DEFAULT_PLAYBACK_INTERVAL_MS;
  return Math.max(10, Math.min(1_000, Math.round(parsed)));
}

export function createSerialPlaybackLoop<TimerHandle>(options: {
  intervalMs: number | (() => number);
  step: () => Promise<void>;
  schedule: (callback: () => void, delayMs: number) => TimerHandle;
  cancel: (handle: TimerHandle) => void;
  onError?: (error: unknown) => void;
}): SerialPlaybackLoop {
  let running = false;
  let timer: TimerHandle | null = null;
  let runId = 0;

  const scheduleNext = (expectedRunId: number): void => {
    if (!running || runId !== expectedRunId || timer !== null) return;
    timer = options.schedule(() => {
      timer = null;
      void runStep(expectedRunId);
    }, normalizePlaybackInterval(
      typeof options.intervalMs === "function" ? options.intervalMs() : options.intervalMs,
    ));
  };

  const runStep = async (expectedRunId: number): Promise<void> => {
    if (!running || runId !== expectedRunId) return;
    try {
      await options.step();
    } catch (error) {
      options.onError?.(error);
    }
    scheduleNext(expectedRunId);
  };

  return {
    start: () => {
      if (running) return;
      running = true;
      runId += 1;
      scheduleNext(runId);
    },
    stop: () => {
      running = false;
      runId += 1;
      if (timer === null) return;
      options.cancel(timer);
      timer = null;
    },
    isRunning: () => running,
  };
}
