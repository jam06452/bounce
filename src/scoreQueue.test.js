import test from "node:test";
import assert from "node:assert/strict";
import { createScoreQueue } from "./scoreQueue.js";

test("team scores survive closing a tab and acknowledging a lower in-flight score", () => {
  const data = new Map();
  const storage = () => ({
    get length() { return data.size; },
    key: (i) => [...data.keys()][i],
    getItem: (key) => data.get(key),
    setItem: (key, value) => data.set(key, value),
    removeItem: (key) => data.delete(key)
  });
  const team = ["A", "B"];
  const tab = createScoreQueue(storage);
  tab.add("A", 2, team, 20);
  const reopened = createScoreQueue(storage);
  const [sent] = reopened.pending("A").values();
  assert.deepEqual(sent.team, team);
  assert.equal(sent.score, 20);
  assert.equal(reopened.pending("B").size, 0);
  tab.add("A", 2, team, 30);
  reopened.remove(sent.keys);
  tab.add("A", 2, team, 25);
  const [next] = reopened.pending("A").values();
  assert.equal(next.score, 30);
  reopened.remove([next.highestKey]);
  const [lower] = reopened.pending("A").values();
  assert.equal(lower.score, 25);
  reopened.remove(lower.keys);
  assert.equal(tab.pending("A").size, 0);
});
