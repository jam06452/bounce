import test from "node:test";
import assert from "node:assert/strict";
import { LandmarkFilter, palmNeedsTurning } from "./trackingFilter.js";

function palm(index, pinky) {
  const point = ([x, y, z]) => ({ x, y, z });
  return { 0: point([0, 0, 0]), 5: point(index), 17: point(pinky) };
}

test("a forward palm works for either hand in the unmirrored camera frame", () => {
  const thumbOnRight = palm([1, -2, 0], [-1, -2, 0]);
  const thumbOnLeft = palm([-1, -2, 0], [1, -2, 0]);
  assert.equal(palmNeedsTurning(thumbOnRight, "Right"), false);
  assert.equal(palmNeedsTurning(thumbOnLeft, "Left"), false);
  assert.equal(palmNeedsTurning(thumbOnLeft, "Right"), true);
  assert.equal(palmNeedsTurning(thumbOnRight, "Left"), true);
});

test("a sideways palm triggers the hint while a moderate tilt is accepted", () => {
  assert.equal(palmNeedsTurning(palm([0, -2, 1], [0, -2, -1]), "Right"), true);
  assert.equal(palmNeedsTurning(palm([1, -2, 1], [-1, -2, -1]), "Right"), false);
});

test("unknown handedness or collapsed landmarks suppress the hint", () => {
  assert.equal(palmNeedsTurning(palm([1, -2, 0], [-1, -2, 0]), null), false);
  assert.equal(palmNeedsTurning(palm([0, -2, 0], [0, -2, 0]), "Left"), false);
});

test("the active hand keeps control across detection reordering and temporary loss", () => {
  const filter = new LandmarkFilter();
  const frame = (...hands) => {
    const landmarks = hands.map((hand) => Array.from({ length: 21 }, () => ({
      x: hand === "Left" ? 0.25 : 0.75, y: 0, z: 0
    })));
    return {
      handedness: hands.map((categoryName) => [{ categoryName }]),
      landmarks,
      worldLandmarks: landmarks
    };
  };

  const activeHand = filter.update(frame("Left"), 1).label;
  assert.equal(activeHand, "Left");
  assert.equal(filter.update(frame("Right", "Left"), 1.1, activeHand).landmarks[0].x, 0.25);
  assert.equal(filter.update(frame("Right"), 1.2, activeHand).landmarks, null);
  assert.equal(filter.update(frame("Right", "Left"), 1.3, activeHand).landmarks[0].x, 0.25);
});
