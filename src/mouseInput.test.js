import { test } from "node:test";
import assert from "node:assert/strict";
import { createMouseInput } from "./mouseInput.js";
const GAIN = 1.5;
const area = { getBoundingClientRect: () => ({ left: 100, top: 50, width: 800, height: 400 }), style: {} };
function setup() {
  const target = new EventTarget();
  const published = [];
  const input = createMouseInput({ area: () => area, target, publish: (d) => published.push(d), gain: GAIN });
  const fire = (type, clientX = 0, clientY = 0, button = 0) => {
    const e = new Event(type);
    Object.assign(e, { clientX, clientY, button });
    target.dispatchEvent(e);
  };
  return { input, published, fire, target };
}
test("nothing is published until the mouse is enabled", () => {
  const { published, fire } = setup();
  fire("pointermove", 300, 250);
  assert.equal(published.length, 0);
});
test("cursor maps onto the court, undoing the paddle gain", () => {
  const { input, published, fire } = setup();
  input.start();
  fire("pointermove", 100, 50); // top-left corner of the court
  fire("pointermove", 900, 450); // bottom-right corner
  fire("pointermove", 500, 250); // centre
  const [tl, br, c] = published.map((d) => d.position);
  assert.deepEqual(tl, { x: 0.5 - 0.5 / GAIN, y: 0.5 - 0.5 / GAIN });
  assert.deepEqual(br, { x: 0.5 + 0.5 / GAIN, y: 0.5 + 0.5 / GAIN });
  assert.deepEqual(c, { x: 0.5, y: 0.5 });
  assert.ok(published.every((d) => d.tracked === true));
});
test("cursor outside the court is clamped to its edge", () => {
  const { input, published, fire } = setup();
  input.start();
  fire("pointermove", 0, 0);
  assert.deepEqual(published[0].position, { x: 0.5 - 0.5 / GAIN, y: 0.5 - 0.5 / GAIN });
});
test("holding the left button catches, releasing returns to neutral", () => {
  const { input, published, fire } = setup();
  input.start();
  fire("pointerdown", 500, 250, 0);
  assert.equal(published.at(-1).gesture, "catch");
  assert.equal(published.at(-1).fistClosed, true);
  fire("pointerup", 500, 250, 0);
  assert.equal(published.at(-1).gesture, "neutral");
  assert.equal(published.at(-1).tracked, true);
  assert.deepEqual(published.at(-1).position, { x: 0.5, y: 0.5 });
});
test("right-click does not catch", () => {
  const { input, published, fire } = setup();
  input.start();
  fire("pointerdown", 500, 250, 2);
  assert.ok(published.every((d) => d.gesture !== "catch"));
});
test("release without a prior move still publishes a neutral state", () => {
  const { input, published, fire } = setup();
  input.start();
  fire("pointerdown", 500, 250, 0);
  fire("pointerup", 500, 250, 0);
  assert.equal(published.at(-1).gesture, "neutral");
  assert.deepEqual(published.at(-1).position, { x: 0.5, y: 0.5 });
});
test("pause suppresses input and resume restores it", () => {
  const { input, published, fire } = setup();
  input.start();
  fire("pointermove", 500, 250);
  input.pause();
  const before = published.length;
  assert.equal(published.at(-1).tracked, false);
  fire("pointermove", 600, 250);
  fire("pointerdown", 600, 250, 0);
  assert.equal(published.length, before, "no events while paused");
  input.resume();
  fire("pointermove", 600, 250);
  assert.equal(published.at(-1).tracked, true);
});
test("stop removes listeners, clears touch-action and publishes untracked", () => {
  const { input, published, fire } = setup();
  input.start();
  assert.equal(area.style.touchAction, "none");
  input.stop();
  assert.equal(area.style.touchAction, "");
  assert.equal(input.enabled, false);
  assert.equal(published.at(-1).tracked, false);
  const count = published.length;
  fire("pointermove", 500, 250);
  assert.equal(published.length, count);
});
test("start and stop are idempotent", () => {
  const { input, published, fire } = setup();
  input.start();
  input.start();
  fire("pointermove", 500, 250);
  assert.equal(published.length, 1, "a second start must not double-subscribe");
  input.stop();
  input.stop();
  assert.equal(published.filter((d) => d.tracked === false).length, 1);
});
