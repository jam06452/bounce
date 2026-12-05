import { test } from "node:test";
import assert from "node:assert/strict";
import { createNet } from "./net.js";

test("an existing higher seat connects to a replacement in a lower seat", async (t) => {
  const globals = ["WebSocket", "location", "RTCPeerConnection", "fetch"];
  const previous = globals.map((key) => Object.getOwnPropertyDescriptor(globalThis, key));
  t.after(() => globals.forEach((key, i) => {
    if (previous[i]) Object.defineProperty(globalThis, key, previous[i]);
    else delete globalThis[key];
  }));
  let socket, rejectOldOffer, offers = 0;
  globalThis.location = new URL("https://game.test");
  globalThis.fetch = async () => Response.json({ iceServers: [] });
  globalThis.WebSocket = class {
    constructor() { socket = this; queueMicrotask(() => this.onopen()); }
    close() {}
    send() {}
  };
  globalThis.RTCPeerConnection = class {
    createDataChannel() { return {}; }
    async setLocalDescription() {
      if (++offers === 1) await new Promise((_, reject) => { rejectOldOffer = reject; });
    }
    close() {}
  };
  const client = createNet();
  await client.join("ABCD");
  const message = (data) => socket.onmessage({ data: JSON.stringify(data) });
  message({ type: "joined", code: "ABCD", size: 4, index: 2, peers: [0] });
  message({ type: "peer-joined", index: 1 });
  message({ type: "peer-left", index: 1 });
  message({ type: "peer-joined", index: 1 });
  assert.equal(offers, 2);
  rejectOldOffer(new Error("Closed peer"));
  await new Promise(setImmediate);
  assert.equal(client.state, "waiting");
  client.leave();
});
