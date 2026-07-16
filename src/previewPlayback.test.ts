import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

type TimerHandle = number;
type SerialPlaybackLoop = {
  start: () => void;
  stop: () => void;
  isRunning: () => boolean;
};
type CreateSerialPlaybackLoop = (options: {
  intervalMs: number;
  step: () => Promise<void>;
  schedule: (callback: () => void, delayMs: number) => TimerHandle;
  cancel: (handle: TimerHandle) => void;
}) => SerialPlaybackLoop;

const playbackModule = await import("./previewPlayback.ts").catch(() => ({}));
const createSerialPlaybackLoop = Reflect.get(
  playbackModule,
  "createSerialPlaybackLoop",
) as CreateSerialPlaybackLoop | undefined;

assert.equal(
  typeof createSerialPlaybackLoop,
  "function",
  "preview playback must wait for the current async preview before scheduling the next frame",
);

if (createSerialPlaybackLoop) {
  let nextHandle = 1;
  let stepCalls = 0;
  const scheduled = new Map<TimerHandle, () => void>();
  const delays: number[] = [];
  const pendingSteps: Array<() => void> = [];

  const loop = createSerialPlaybackLoop({
    intervalMs: 100,
    step: () => {
      stepCalls += 1;
      return new Promise<void>((resolve) => pendingSteps.push(resolve));
    },
    schedule: (callback, delayMs) => {
      const handle = nextHandle++;
      scheduled.set(handle, callback);
      delays.push(delayMs);
      return handle;
    },
    cancel: (handle) => {
      scheduled.delete(handle);
    },
  });

  const fireNextTimer = (): void => {
    const next = scheduled.entries().next().value as
      | [TimerHandle, () => void]
      | undefined;
    assert.ok(next, "expected a scheduled playback timer");
    scheduled.delete(next[0]);
    next[1]();
  };
  const settlePromises = async (): Promise<void> => {
    await Promise.resolve();
    await Promise.resolve();
  };

  loop.start();
  assert.equal(loop.isRunning(), true);
  assert.equal(scheduled.size, 1);
  assert.deepEqual(delays, [100]);

  fireNextTimer();
  assert.equal(stepCalls, 1);
  assert.equal(
    scheduled.size,
    0,
    "a slow preview must not be invalidated by another playback tick",
  );

  pendingSteps.shift()?.();
  await settlePromises();
  assert.equal(scheduled.size, 1);
  assert.deepEqual(delays, [100, 100]);

  fireNextTimer();
  assert.equal(stepCalls, 2);
  loop.stop();
  pendingSteps.shift()?.();
  await settlePromises();
  assert.equal(loop.isRunning(), false);
  assert.equal(scheduled.size, 0, "stopping during a preview must not restart playback");
}

const mainSource = readFileSync(new URL("./main.ts", import.meta.url), "utf8");
assert.ok(mainSource.includes("createSerialPlaybackLoop"));
assert.ok(mainSource.includes("step: advancePlaybackFrame"));
assert.ok(
  !mainSource.includes("window.setInterval"),
  "preview playback must not keep invalidating slow in-flight preview requests",
);

console.log("preview playback tests passed");
