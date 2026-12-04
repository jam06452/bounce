const turn = import.meta.env?.VITE_TURN_URL;
const BASE_ICE_SERVERS = [
  { urls: "stun:stun.l.google.com:19302" },
  ...turn ? [{ urls: turn, username: import.meta.env?.VITE_TURN_USERNAME, credential: import.meta.env?.VITE_TURN_CREDENTIAL }] : []
];
let ICE_SERVERS = BASE_ICE_SERVERS;
async function loadIceServers() {
  try {
    const base = new URL(import.meta.env?.VITE_SIGNALING_URL || `${location.protocol}//${location.host}/signal`);
    base.protocol = base.protocol === "wss:" ? "https:" : base.protocol === "ws:" ? "http:" : base.protocol;
    base.pathname = "/turn";
    base.search = "";
    const res = await fetch(base, { signal: AbortSignal.timeout(3e3) });
    const { iceServers } = await res.json();
    if (Array.isArray(iceServers) && iceServers.length) ICE_SERVERS = [...BASE_ICE_SERVERS, ...iceServers];
  } catch {
  }
}
const signalingUrl = ({ code: joinCode, quick, stale } = {}) => {
  const url = new URL(import.meta.env?.VITE_SIGNALING_URL || `${location.protocol === "https:" ? "wss" : "ws"}://${location.host}/signal`);
  if (joinCode) url.searchParams.set("code", joinCode);
  if (quick) url.searchParams.set("quick", quick);
  if (stale) url.searchParams.set("stale", stale);
  return url.toString();
};
const ERRORS = {
  "no-such-room": "No room with that code.",
  "room-full": "That room is full or already started.",
  "server-busy": "The server is busy. Try again shortly.",
  "already-in-room": "Already in a room.",
  "bad-message": "The server rejected a message."
};
export function createNet() {
  const events = new EventTarget();
  let socket = null, role = null, code = null, size = 0, index = -1, players = 0;
  const peers =  new Map();
  let pingTimer = null, session = 0, state = "idle";
  const emit = (type, detail) => events.dispatchEvent(new CustomEvent(type, { detail }));
  const setState = (next, message) => {
    state = next;
    emit("status", { state, role, code, size, index, players, message });
  };
  const signal = (to, data) => socket?.readyState === 1 && socket.send(JSON.stringify({ type: "signal", to, data }));
  function closePeer(seat) {
    const peer = peers.get(seat);
    if (!peer) return;
    peer.pc.onicecandidate = peer.pc.onconnectionstatechange = peer.pc.ondatachannel = null;
    for (const ch of Object.values(peer.channels)) ch.onopen = ch.onclose = ch.onmessage = null;
    peer.pc.close();
    peers.delete(seat);
  }
  function teardown() {
    session++;
    clearInterval(pingTimer);
    pingTimer = null;
    if (socket) {
      socket.onclose = socket.onmessage = socket.onerror = null;
      socket.close();
    }
    socket = null;
    for (const seat of [...peers.keys()]) closePeer(seat);
  }
  function requeue(deadCode) {
    if (!quickSize || quickTries >= QUICK_RETRIES) return false;
    quickTries++;
    connect("quick", { type: "quick", size: quickSize }, { quick: quickSize, stale: deadCode });
    return true;
  }
  function fail(message) {
    teardown();
    setState("error", message);
  }
  function openSocket(query) {
    return new Promise((resolve, reject) => {
      let ws;
      const url = signalingUrl(query), where = new URL(url).host;
      try {
        ws = new WebSocket(url);
      } catch {
        return reject(new Error(`Bad signaling URL (${url}).`));
      }
      ws.onopen = () => resolve(ws);
      ws.onerror = () => reject(new Error(`Cannot reach the signaling server at ${where}.`));
    });
  }
  const QUICK_RETRIES = 3;
  let quickSize = 0, quickTries = 0;
  async function connect(asRole, firstMessage, query = { code: firstMessage.code }) {
    teardown();
    role = asRole;
    code = null;
    size = players = 0;
    index = -1;
    const mine = session;
    setState("connecting");
    try {
      await loadIceServers();
      if (mine !== session) return;
      const ws = await openSocket(query);
      if (mine !== session) return ws.close();
      socket = ws;
      ws.onmessage = (e) => handleSignaling(e.data);
      ws.onclose = () => {
        if (["connecting", "waiting", "negotiating"].includes(state)) fail("Lost connection to the signaling server.");
      };
      ws.send(JSON.stringify(firstMessage));
    } catch (error) {
      if (mine === session) fail(error.message);
    }
  }
  const lobbyState = () => players < size ? "waiting" : "negotiating";
  function handleSignaling(raw) {
    let message;
    try {
      message = JSON.parse(raw);
    } catch {
      return;
    }
    switch (message.type) {
      case "created":
        ({ code, size, index } = message);
        players = 1;
        return setState("waiting");
      case "joined":
        ({ code, size, index } = message);
        players = message.peers.length + 1;
        return setState(lobbyState());
      case "peer-joined":
        players++;
        setState(lobbyState());
        startPeer(message.index, true);
        return;
      case "signal":
        return onSignal(message.from, message.data);
      case "peer-left":
        if (state === "connected") return;
        closePeer(message.index);
        players--;
        return setState("waiting");
      case "room-closed":
        if (quickSize && requeue(code)) return;
        return fail("The host closed the room.");
      case "error":
        if (quickSize && ["no-such-room", "room-full"].includes(message.reason) && requeue(message.code ?? code)) return;
        return fail(ERRORS[message.reason] ?? "Signaling error.");
    }
  }
  function startPeer(seat, offerer) {
    const peer = { pc: new RTCPeerConnection({ iceServers: ICE_SERVERS }), channels: {}, queued: [], rtt: null };
    const { pc } = peer;
    peers.set(seat, peer);
    const current = () => peers.get(seat) === peer;
    pc.onicecandidate = (e) => current() && e.candidate && signal(seat, { candidate: e.candidate });
    pc.onconnectionstatechange = () => {
      if (!current()) return;
      if (pc.connectionState === "failed") fail(`Could not connect to player ${seat + 1}. A strict network may need a TURN relay.`);
      else if (pc.connectionState === "disconnected" && state === "connected") setState("reconnecting");
      else if (state === "reconnecting" && [...peers.values()].every((p) => p.pc.connectionState === "connected")) setState("connected");
    };
    if (offerer) {
      wire(seat, peer, pc.createDataChannel("state", { ordered: false, maxRetransmits: 0 }));
      wire(seat, peer, pc.createDataChannel("events"));
      sendDescription(seat, peer);
    } else pc.ondatachannel = (e) => wire(seat, peer, e.channel);
    return peer;
  }
  async function sendDescription(seat, peer) {
    try {
      await peer.pc.setLocalDescription();
      if (peers.get(seat) === peer) signal(seat, { description: peer.pc.localDescription });
    } catch {
      if (peers.get(seat) === peer) fail("Handshake failed.");
    }
  }
  async function onSignal(from, data) {
    if (!Number.isInteger(from) || from === index || !data) return;
    let peer;
    try {
      peer = peers.get(from) ?? startPeer(from, false);
      const { pc } = peer;
      if (data.description) {
        await pc.setRemoteDescription(data.description);
        for (const c of peer.queued.splice(0)) await pc.addIceCandidate(c);
        if (data.description.type === "offer" && peers.get(from) === peer) await sendDescription(from, peer);
      } else if (data.candidate) {
        if (pc.remoteDescription) await pc.addIceCandidate(data.candidate);
        else peer.queued.push(data.candidate);
      }
    } catch {
      if (!peer || peers.get(from) === peer) fail("Handshake failed.");
    }
  }
  function wire(seat, peer, channel) {
    const mine = session;
    peer.channels[channel.label] = channel;
    channel.onopen = () => {
      if (mine === session) checkConnected();
    };
    channel.onclose = () => {
      if (mine === session && ["connected", "reconnecting"].includes(state)) {
        teardown();
        setState("error", "A player disconnected.");
      }
    };
    channel.onmessage = (e) => {
      let data;
      try {
        data = JSON.parse(e.data);
      } catch {
        return;
      }
      if (data?.t === "ping") return send("state", { t: "pong", n: data.n }, seat);
      if (data?.t === "pong") {
        const sample = performance.now() - data.n;
        peer.rtt = peer.rtt === null ? sample : peer.rtt * 0.7 + sample * 0.3;
        const known = [...peers.values()].map((p) => p.rtt).filter((r) => r !== null);
        return emit("rtt", known.reduce((a, b) => a + b, 0) / known.length);
      }
      emit("message", { channel: channel.label, data, from: seat });
    };
  }
  function checkConnected() {
    if (state === "connected" || peers.size !== size - 1) return;
    for (const p of peers.values()) {
      if (p.channels.state?.readyState !== "open" || p.channels.events?.readyState !== "open") return;
    }
    if (socket) {
      socket.onclose = null;
      socket.close();
      socket = null;
    }
    setState("connected");
    pingTimer = setInterval(() => send("state", { t: "ping", n: performance.now() }), 1e3);
  }
  function send(channel, data, to) {
    const targets = to === void 0 ? [...peers.values()] : [peers.get(to)].filter(Boolean);
    const text = JSON.stringify(data);
    let sent = false;
    for (const p of targets) {
      const ch = p.channels[channel];
      if (ch?.readyState === "open") {
        ch.send(text);
        sent = true;
      }
    }
    return sent;
  }
  return {
    events,
    get state() {
      return state;
    },
    get index() {
      return index;
    },
    get size() {
      return size;
    },
    host: (playerCount) => {
      quickSize = 0;
      return connect("host", { type: "create", size: playerCount });
    },
    join: (roomCode) => {
      quickSize = 0;
      return connect("guest", { type: "join", code: roomCode });
    },
    quick: (playerCount) => {
      quickSize = playerCount;
      quickTries = 0;
      return connect("quick", { type: "quick", size: playerCount }, { quick: playerCount });
    },
    leave() {
      quickSize = 0;
      teardown();
      role = code = null;
      size = players = 0;
      index = -1;
      setState("idle");
    },
    send
  };
}
export const net = createNet();
