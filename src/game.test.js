import test from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";

test("a countdown handoff enters play once and preserves its rally", async (t) => {
  const renderer = `export default {
    Scene: class {}, Game: class { constructor(config) { this.scene = config.scene; } },
    Scale: { NONE: 0 }, Math: { Clamp: (v, min, max) => Math.max(min, Math.min(max, v)) }
  }`;
  const hook = registerHooks({
    resolve(id, context, next) {
      let source;
      if (id === "phaser") source = renderer;
      else if (id === "./auth.js") source = "export const auth = { user: null }";
      else if (id === "./skin-artwork.js") source = "export const skinArtwork = {}";
      else if (/\.(png|wav)$/.test(id)) source = 'export default ""';
      else return next(id, context);
      return { url: "data:text/javascript," + encodeURIComponent(source), shortCircuit: true };
    }
  });
  t.after(() => hook.deregister());
  const { createGame } = await import("./game.js");
  const Court = createGame().scene;
  const scene = new Court();
  let deliveries = 0;
  Object.assign(scene, {
    phase: "countdown", online: true, seat: 2, rally: 0,
    ball: { setPosition() { deliveries++; }, setVisible() {} }
  });
  const pass = { edge: "top", x: 0.25, y: 0, vx: 5, vy: -8, rally: 101 };
  scene.receiveBall({ ...pass, x: NaN });
  scene.receiveBall(pass);
  assert.equal(deliveries, 0);
  scene.beginPlay();
  assert.equal(scene.hasBall, true);
  assert.equal(scene.rally, 101);
  assert.equal(scene.pendingHandoff, null);
  scene.receiveBall(pass);
  assert.equal(deliveries, 1);
});
