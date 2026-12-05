import { test } from "node:test";
import assert from "node:assert/strict";
import { LIVES, freshRoster, isAlive, isMatchOver, winnerSeat } from "./match.js";
const out = (score) => ({ score, lives: 0, out: true });
const live = (score, lives = LIVES) => ({ score, lives, out: false });
test("fresh roster: every seat has full lives and no score", () => {
  assert.deepEqual(freshRoster(2), [live(0), live(0)]);
  assert.equal(freshRoster(4).length, 4);
});
test("solo ends only when the single player is out", () => {
  assert.equal(isMatchOver([live(5)]), false);
  assert.equal(isMatchOver([out(5)]), true);
  assert.equal(winnerSeat([out(5)]), null);
});
test("2 players: the match ends as soon as one is out", () => {
  assert.equal(isMatchOver([live(0), live(0)]), false);
  assert.equal(isMatchOver([live(0), out(3)]), true);
  assert.equal(isMatchOver([out(0), out(0)]), true);
});
test("4 players: the match goes on until one player is left", () => {
  assert.equal(isMatchOver([live(0), out(1), live(2), out(3)]), false);
  assert.equal(isMatchOver([out(0), out(1), live(2), out(3)]), true);
});
test("winner is the last player standing, regardless of score", () => {
  assert.equal(winnerSeat([out(9), live(1)]), 1);
  assert.equal(winnerSeat([out(0), out(4), live(0)]), 2);
});
test("when everyone is out, the highest score wins and ties are draws", () => {
  assert.equal(winnerSeat([out(3), out(7)]), 1);
  assert.equal(winnerSeat([out(3), out(3)]), null);
});
test("isAlive ignores unknown seats", () => {
  assert.equal(isAlive([live(0), out(0)], 0), true);
  assert.equal(isAlive([live(0), out(0)], 1), false);
  assert.equal(isAlive([live(0)], 3), false);
});
