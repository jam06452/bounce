import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { readdirSync, readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { handleAuth } from "./auth.js";
import { SKINS, DUPLICATE_BONUS, skinById } from "../../src/skins.js";

test("overlapping earns, upgrades and opens apply each reward once", async (t) => {
  const db = new DatabaseSync(":memory:");
  try {
    const migrations = new URL("../../migrations/", import.meta.url);
    for (const name of readdirSync(migrations).sort()) db.exec(readFileSync(new URL(name, migrations), "utf8"));
    db.exec("INSERT INTO users (sub, slack_id, created_at) VALUES ('player', 'ABC', 0)");
    const token = "local-test-session-token";
    db.prepare("INSERT INTO sessions VALUES (?, 1, ?)").run(createHash("sha256").update(token).digest("hex"), Date.now() + 60000);
    let beforeBatch;
    const env = { DB: {
      prepare(sql) {
        return { bind(...args) {
          const stmt = db.prepare(sql);
          return {
            first: () => stmt.get(...args),
            all: () => ({ results: stmt.all(...args) }),
            run: () => stmt.run(...args)
          };
        } };
      },
      batch(statements) {
        beforeBatch?.();
        beforeBatch = null;
        db.exec("BEGIN");
        try {
          const results = statements.map((stmt) => stmt.all());
          db.exec("COMMIT");
          return results;
        } catch (error) {
          db.exec("ROLLBACK");
          throw error;
        }
      }
    } };
    const post = (path, data) => {
      const url = new URL("/api/" + path, "https://game.test");
      return handleAuth(new Request(url, { method: "POST", headers: { Authorization: "Bearer " + token }, body: JSON.stringify(data) }), env, url, { waitUntil() {} });
    };
    const earned = await Promise.all([post("box/earn", { threshold: 25, requestId: "first" }), post("box/earn", { threshold: 25, requestId: "other" })]);
    assert.deepEqual(earned.map((r) => r.status).sort(), [200, 429]);
    const winner = earned.findIndex((r) => r.ok);
    const original = await earned[winner].json();
    const firstRequest = { threshold: 25, requestId: ["first", "other"][winner] };
    const recovered = await (await post("box/earn", firstRequest)).json();
    assert.deepEqual(recovered, original);
    const { box } = recovered;
    const upgradeRequest = { threshold: 50, upgrade: box.id, requestId: "upgrade" };
    const upgrades = await Promise.all([post("box/earn", upgradeRequest), post("box/earn", upgradeRequest)]);
    for (const response of upgrades) {
      assert.deepEqual(await response.json(), { box: { id: box.id, threshold: 50, rarity: "uncommon" }, upgraded: true });
    }
    assert.deepEqual(await (await post("box/earn", firstRequest)).json(), original);
    assert.equal(db.prepare("SELECT COUNT(*) AS n FROM box_awards").get().n, 1);
    const fresh = new Map(SKINS.map((skin) => [skin.rarity, skin.id]));
    for (const skin of SKINS) {
      if (fresh.get(skin.rarity) !== skin.id) db.prepare("INSERT INTO inventory VALUES (1, ?, 0, 1)").run(skin.id);
    }
    beforeBatch = () => db.prepare("UPDATE box_awards SET threshold = 500 WHERE id = ?").run(box.id);
    t.mock.method(Math, "random", () => 0.6);
    const reward = await (await post("box/open", { id: box.id })).json();
    assert.equal(reward.rarity, "legendary");
    assert.equal(reward.skin, fresh.get("epic"));
    assert.equal(reward.duplicate, false);
    assert.equal(reward.bonus, 0);
    assert.ok(db.prepare("SELECT 1 FROM inventory WHERE skin_id = ?").get(reward.skin));
    const awardedSkin = skinById(reward.skin);
    assert.ok(awardedSkin.artwork);
    const equip = await post("equip", { slot: awardedSkin.slot, skin: awardedSkin.id });
    assert.equal(equip.status, 200);
    assert.equal((await equip.json()).equipped[awardedSkin.slot], awardedSkin.id);
    assert.equal(db.prepare("SELECT pending_bonus FROM users").get().pending_bonus, 0);
    for (const skin of SKINS) db.prepare("INSERT OR IGNORE INTO inventory VALUES (1, ?, 0, 1)").run(skin.id);
    const duplicateId = db.prepare("INSERT INTO box_awards (user_id, threshold, awarded_at) VALUES (1, 25, 0)").run().lastInsertRowid;
    const opened = await Promise.all([post("box/open", { id: duplicateId }), post("box/open", { id: duplicateId })]);
    assert.deepEqual(opened.map((r) => r.status).sort(), [200, 404]);
    const receipt = await opened.find((r) => r.ok).json();
    assert.equal(receipt.duplicate, true);
    assert.equal(db.prepare("SELECT pending_bonus FROM users").get().pending_bonus, DUPLICATE_BONUS[skinById(receipt.skin).rarity]);
  } finally {
    db.close();
  }
});
