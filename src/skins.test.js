import test from "node:test";
import assert from "node:assert/strict";
import { readdirSync } from "node:fs";
import { SKINS, MILESTONES, RARITIES, reachedMilestones, parseEquipped, rarityOf, rollRarity, DROP_TABLE, DROP_POOLS, isFeedWorthy, DUPLICATE_BONUS, MAX_PENDING_BONUS } from "./skins.js";

test("milestones map to rarities in order", () => {
  assert.deepEqual(MILESTONES.map((m) => m.threshold), [25, 50, 100, 250, 500]);
  assert.deepEqual(RARITIES, ["common", "uncommon", "rare", "epic", "legendary"]);
  assert.equal(rarityOf(100), "rare");
  assert.equal(rarityOf(99), null);
});

test("reachedMilestones", () => {
  assert.deepEqual(reachedMilestones(24), []);
  assert.deepEqual(reachedMilestones(25), [25]);
  assert.deepEqual(reachedMilestones(260), [25, 50, 100, 250]);
});

test("every rarity has a ball and a paddle skin, with unique ids", () => {
  assert.equal(new Set(SKINS.map((s) => s.id)).size, SKINS.length);
  for (const rarity of RARITIES) for (const slot of ["ball", "paddle"]) assert.ok(SKINS.some((s) => s.rarity === rarity && s.slot === slot), `${rarity} ${slot}`);
});

test("parseEquipped drops junk and wrong-slot ids", () => {
  assert.deepEqual(parseEquipped(null), { ball: null, paddle: null });
  assert.deepEqual(parseEquipped("nope"), { ball: null, paddle: null });
  assert.deepEqual(parseEquipped(JSON.stringify({ ball: "ball-ice", paddle: "ball-ice" })), { ball: "ball-ice", paddle: null });
});

test("illustrated skins have matching assets and triple weight in their rarity", () => {
  const files = readdirSync(new URL("../assets/textures/skins/", import.meta.url));
  assert.deepEqual(files.sort(), SKINS.filter((skin) => skin.artwork).map((skin) => `${skin.id}.webp`).sort());
  for (const skin of SKINS) {
    assert.equal(DROP_POOLS[skin.rarity].filter((id) => id === skin.id).length, skin.artwork ? 3 : 1, skin.id);
  }
});

test("duplicate bonus covers every rarity and can never reach the first milestone", () => {
  for (const r of RARITIES) assert.ok(Number.isInteger(DUPLICATE_BONUS[r]) && DUPLICATE_BONUS[r] > 0, r);
  assert.ok(MAX_PENDING_BONUS < MILESTONES[0].threshold);
  assert.ok(Math.max(...Object.values(DUPLICATE_BONUS)) <= MAX_PENDING_BONUS);
});

test("every box can drop every rarity, and better boxes skew higher", () => {
  const odds = (box) => {
    const row = DROP_TABLE[box], total = Object.values(row).reduce((a, b) => a + b, 0);
    return RARITIES.map((r) => row[r] / total);
  };
  const expected = (box) => odds(box).reduce((sum, p, i) => sum + p * i, 0);
  for (const box of RARITIES) {
    assert.deepEqual(Object.keys(DROP_TABLE[box]).sort(), [...RARITIES].sort(), box);
    assert.ok(odds(box).every((p) => p > 0), box);
    assert.ok(Math.abs(odds(box).reduce((a, b) => a + b, 0) - 1) < 1e-9);
  }
  for (let i = 1; i < RARITIES.length; i++) {
    const lower = RARITIES[i - 1], higher = RARITIES[i];
    assert.ok(expected(higher) > expected(lower), `${higher} box beats ${lower} box`);
    assert.ok(odds(higher).at(-1) > odds(lower).at(-1), `${higher} box has better odds of legendary`);
  }
  assert.ok(Math.abs(odds("legendary").at(-1) - 0.1) < 1e-9);
});

test("rollRarity walks the table in rarity order", () => {
  assert.equal(rollRarity("legendary", () => 0), "common");
  assert.equal(rollRarity("legendary", () => 0.999), "legendary");
  assert.equal(rollRarity("common", () => 0.5), "common");
  assert.equal(rollRarity("mythic", () => 0.5), "mythic");
});

test("only epic and legendary drops are announced to the feed", () => {
  assert.deepEqual(RARITIES.filter(isFeedWorthy), ["epic", "legendary"]);
  assert.equal(isFeedWorthy("mythic"), false);
  assert.equal(isFeedWorthy(undefined), false);
});
