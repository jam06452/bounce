export function createMouseInput({ area, bounds = () => area().getBoundingClientRect(), target = window, publish, gain = 1 }) {
  let enabled = false, paused = false, down = false, seen = false, last = null;
  const clamp = (v) => Math.min(1, Math.max(0, v));
  const toCourt = (e) => {
    const r = bounds();
    const x = clamp((e.clientX - r.left) / r.width), y = clamp((e.clientY - r.top) / r.height);
    return { x: clamp(0.5 + (x - 0.5) / gain), y: clamp(0.5 + (y - 0.5) / gain) };
  };
  const send = (tracked, position = null) => publish({
    tracked,
    position,
    timestamp: performance.now(),
    gesture: tracked && down ? "catch" : "neutral",
    fistClosed: tracked && down
  });
  const onMove = (e) => {
    if (paused) return;
    seen = true;
    last = toCourt(e);
    send(true, last);
  };
  const onDown = (e) => {
    if (paused || e.button !== 0) return;
    down = true;
    seen = true;
    last = toCourt(e);
    send(true, last);
  };
  const onUp = () => {
    if (!down) return;
    down = false;
    if (!paused && seen) send(true, last);
  };
  const handlers = [["pointermove", onMove], ["pointerdown", onDown], ["pointerup", onUp], ["pointercancel", onUp], ["blur", onUp]];
  return {
    get enabled() {
      return enabled;
    },
    start() {
      if (enabled) return;
      enabled = true;
      seen = false;
      area().style.touchAction = "none";
      for (const [type, fn] of handlers) target.addEventListener(type, fn, type === "pointerdown" ? { passive: true } : undefined);
    },
    stop() {
      if (!enabled) return;
      enabled = false;
      down = false;
      area().style.touchAction = "";
      for (const [type, fn] of handlers) target.removeEventListener(type, fn);
      publish({ tracked: false, timestamp: performance.now(), gesture: "none", position: null, fistClosed: false });
    },
    // Used while a loot box is opening: stop sending gestures without losing the enabled state.
    pause() {
      if (!enabled || paused) return;
      paused = true;
      down = false;
      publish({ tracked: false, timestamp: performance.now(), gesture: "none", position: null, fistClosed: false });
    },
    resume() {
      if (!paused) return;
      paused = false;
    }
  };
}
