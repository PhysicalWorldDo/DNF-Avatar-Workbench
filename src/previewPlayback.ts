export type SerialPlaybackLoop = {
  start: () => void;
  stop: () => void;
  isRunning: () => boolean;
};

export function createSerialPlaybackLoop<TimerHandle>(options: {
  intervalMs: number;
  step: () => Promise<void>;
  schedule: (callback: () => void, delayMs: number) => TimerHandle;
  cancel: (handle: TimerHandle) => void;
  onError?: (error: unknown) => void;
}): SerialPlaybackLoop {
  const intervalMs = Math.max(0, options.intervalMs);
  let running = false;
  let timer: TimerHandle | null = null;
  let runId = 0;

  const scheduleNext = (expectedRunId: number): void => {
    if (!running || runId !== expectedRunId || timer !== null) return;
    timer = options.schedule(() => {
      timer = null;
      void runStep(expectedRunId);
    }, intervalMs);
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
