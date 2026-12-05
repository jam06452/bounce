import test from "node:test";
import assert from "node:assert/strict";
import { createIdleTimer } from "./idle.js";

function fakeClock() {
  let next = 1;
  const pending = new Map();
  return {
    setTimer: (fn, ms) => {
      const id = next++;
      pending.set(id, { fn, ms });
      return id;
    },
    clearTimer: (id) => pending.delete(id),
    fire: () => {
      for (const [id, { fn }] of [...pending]) {
        pending.delete(id);
        fn();
      }
    },
    count: () => pending.size,
    lastMs: () => [...pending.values()].at(-1)?.ms
  };
}

test("idle fires once after the timeout without pokes", () => {
  const clock = fakeClock();
  let idle = 0;
  const timer = createIdleTimer({ timeoutMs: 60000, onIdle: () => idle++, ...clock });
  timer.poke();
  assert.equal(clock.lastMs(), 60000);
  clock.fire();
  assert.equal(idle, 1);
});

test("a poke replaces the pending timeout instead of stacking", () => {
  const clock = fakeClock();
  let idle = 0;
  const timer = createIdleTimer({ timeoutMs: 60000, onIdle: () => idle++, ...clock });
  timer.poke();
  timer.poke();
  timer.poke();
  assert.equal(clock.count(), 1);
  clock.fire();
  assert.equal(idle, 1);
});

test("stop cancels the pending timeout", () => {
  const clock = fakeClock();
  let idle = 0;
  const timer = createIdleTimer({ timeoutMs: 60000, onIdle: () => idle++, ...clock });
  timer.poke();
  timer.stop();
  clock.fire();
  assert.equal(idle, 0);
});
