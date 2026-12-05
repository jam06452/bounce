import { auth } from "./auth.js";
import Phaser from "phaser";
import { net } from "./net.js";
import ballUrl from "../assets/textures/ball.png";
import bgUrl from "../assets/textures/bg.png";
import logUrl from "../assets/textures/log.png";
import musicUrl from "../assets/audio/BBacking-loop.wav";
import bounce1Url from "../assets/audio/Bounce1.wav";
import bounce2Url from "../assets/audio/Bounce2.wav";
import bounce3Url from "../assets/audio/Bounce3.wav";
import woosh1Url from "../assets/audio/Woosh1.wav";
import woosh2Url from "../assets/audio/Woosh2.wav";
import woosh3Url from "../assets/audio/Woosh3.wav";
import { exitTarget, entryState, predictExit } from "./topology.js";
import { LIVES, COUNTDOWN_MS, freshRoster, isAlive, isMatchOver, winnerSeat } from "./match.js";
import { SKINS, skinById, MILESTONES, MAX_PENDING_BONUS } from "./skins.js";
import { skinArtwork } from "./skin-artwork.js";
import { volume as vol, volumeEvents, caseOpen } from "./volume.js";
export const court = { width: 800, height: 450 };
const MIN_ASPECT = 1.2, MAX_ASPECT = 2.4;
const PADDLE = { length: 180, thickness: 24, hitPad: 12 };
const MAX_STEP = 6;
const CATCH_ARC = Math.PI * 1.15;
const CATCH_SPEED = 24;
const SEGMENTS = 32;
const BALL = { radius: 18, gravity: 700, onlineGravity: 300, wallBounce: 0.85, paddleBounce: 0.9, maxSpeed: 1400, bounceDamping: 0.9, returnBoost: 1.05, heatReturns: 8, trailMax: 28 };
export const MODES = [1, 2, 4];
const bestKey = (mode) => {
  const key = mode === 1 ? "bounce.bestScore" : `bounce.bestScore.${mode}`;
  return auth.user ? `${key}.user.${auth.user.slackId}` : key;
};
export const loadBest = (mode) => {
  try {
    return Math.max(0, parseInt(localStorage.getItem(bestKey(mode)), 10) || 0);
  } catch {
    return 0;
  }
};
export const saveBest = (mode, n) => {
  try {
    localStorage.setItem(bestKey(mode), String(n));
  } catch {
  }
};
const MUSIC_VOLUME = 0.5;
let equipped = { ball: null, paddle: null };
let pendingBonus = 0, claimBonus = null;
export function setPendingBonus(n) {
  pendingBonus = Math.max(0, Math.min(MAX_PENDING_BONUS, Math.floor(n) || 0));
}
export function setBonusClaimer(fn) {
  claimBonus = fn;
}
let menuOpen = true;
export function setMenuOpen(open) {
  menuOpen = !!open;
}
export function setEquippedSkins(next) {
  equipped = { ball: next?.ball ?? null, paddle: next?.paddle ?? null };
}
const hueColor = (hue) => Phaser.Display.Color.HSVToRGB(((hue % 1) + 1) % 1, 0.55, 1).color;
const currentMode = () => ["connected", "reconnecting"].includes(net.state) && MODES.includes(net.size) ? net.size : 1;
const RETURN_GAP_MS = 350;
const WARN_LEAD_MS = 1200;
const CATCH_REACH = 60;
const CUP_RADIUS = PADDLE.length / CATCH_ARC;
const PADDLE_VELOCITY_SMOOTHING = 25;
const LEAD_MS = 20, MAX_EXTRAPOLATE_MS = 50;
const TRACKING_WARNING_MS = 250;
export const HAND_GAIN = 1.5;
function paddlePoints(curl) {
  const angle = curl * CATCH_ARC;
  const points = [];
  for (let i = 0; i <= SEGMENTS; i++) {
    const s = (i / SEGMENTS - 0.5) * PADDLE.length;
    if (angle < 1e-3) {
      points.push({ x: s, y: 0 });
      continue;
    }
    const radius = PADDLE.length / angle, phi = s / radius;
    points.push({ x: radius * Math.sin(phi), y: -radius * (1 - Math.cos(phi)) });
  }
  const ys = points.map((p) => p.y), shift = (Math.min(...ys) + Math.max(...ys)) / 2;
  return points.map((p) => ({ x: p.x, y: p.y - shift }));
}
function closestOnSegment(p, a, b) {
  const abx = b.x - a.x, aby = b.y - a.y, len2 = abx * abx + aby * aby;
  const t = len2 === 0 ? 0 : Phaser.Math.Clamp(((p.x - a.x) * abx + (p.y - a.y) * aby) / len2, 0, 1);
  return { x: a.x + abx * t, y: a.y + aby * t };
}
const BOUNCE_KEYS = ["bounce1", "bounce2", "bounce3"], WOOSH_KEYS = ["woosh1", "woosh2", "woosh3"];
const LOG_HEIGHT = 34;
const rallyPaddles = Object.fromEntries(SKINS.filter((skin) => skin.slot === "paddle" && skin.artwork)
  .map((skin) => [skin.rarity, skin.id]));
class CourtScene extends Phaser.Scene {
  preload() {
    this.load.image("bg", bgUrl);
    this.load.image("ball", ballUrl);
    this.load.image("log", logUrl);
    for (const [id, url] of Object.entries(skinArtwork)) this.load.image(id, url);
    this.load.audio("music", musicUrl);
    BOUNCE_KEYS.forEach((k, i) => this.load.audio(k, [bounce1Url, bounce2Url, bounce3Url][i]));
    WOOSH_KEYS.forEach((k, i) => this.load.audio(k, [woosh1Url, woosh2Url, woosh3Url][i]));
  }
  sfx(keys, channel, volume = 0.8) {
    if (caseOpen.active) return;
    this.sound.play(Phaser.Utils.Array.GetRandom(keys), { volume: volume * vol[channel] });
  }
  fitView() {
    const canvas = this.game.canvas, parent = canvas.parentElement;
    const dpr = Math.min(window.devicePixelRatio || 1, 3);
    const cssW = parent.clientWidth, cssH = parent.clientHeight;
    court.height = 450;
    court.width = court.height * Phaser.Math.Clamp(cssW / cssH, MIN_ASPECT, MAX_ASPECT);
    this.scale.resize(Math.round(cssW * dpr), Math.round(cssH * dpr));
    canvas.style.width = `${cssW}px`;
    canvas.style.height = `${cssH}px`;
    const { width: bufW, height: bufH } = this.scale.gameSize;
    // zoom = canvas pixels per court unit; text is rendered at the same resolution so it stays sharp.
    const zoom = Math.min(bufW / court.width, bufH / court.height);
    this.cameras.main.setZoom(zoom).centerOn(court.width / 2, court.height / 2);
    this.bg.setPosition(court.width / 2, court.height / 2);
    // Cover the visible world (court plus whatever shows beyond its walls) so no bars appear.
    const bgImage = this.textures.get("bg").getSourceImage();
    this.bg.setScale(Math.max(bufW / zoom / bgImage.width, bufH / zoom / bgImage.height));
    this.hud?.setPosition(court.width - 14, 10).setResolution(zoom);
    this.banner?.setPosition(court.width / 2, court.height / 2).setResolution(zoom);
    this.trackingHint?.setResolution(zoom);
  }
  create() {
    this.sound.play("music", { loop: true, volume: MUSIC_VOLUME * vol.music });
    this.onVolume = () => this.sound.get("music")?.setVolume(MUSIC_VOLUME * vol.music);
    volumeEvents.addEventListener("change", this.onVolume);
    this.events.once("shutdown", () => volumeEvents.removeEventListener("change", this.onVolume));
    this.bg = this.add.image(0, 0, "bg").setDepth(-2);
    const paddleTextures = ["log", ...Object.keys(skinArtwork).filter((id) => skinById(id)?.slot === "paddle")];
    for (const key of paddleTextures) {
      if (!this.textures.exists(key)) continue;
      const texture = this.textures.get(key), { width, height } = texture.getSourceImage();
      for (let i = 0; i < SEGMENTS; i++) {
        const x = Math.floor(i * width / SEGMENTS);
        texture.add(`s${i}`, 0, x, 0, Math.min(width - x, Math.ceil(width / SEGMENTS) + 1), height);
      }
    }
    this.logSprites = Array.from({ length: SEGMENTS }, (_, i) => this.add.image(0, 0, "log", `s${i}`).setVisible(false));
    this.target = null;
    this.targetTime = 0;
    this.targetVelocity = { x: 0, y: 0 };
    this.catching = false;
    this.freezeUntil = 0;
    this.tracking = false;
    this.curl = 0;
    this.paddle = this.add.graphics().setDepth(-1);
    this.mode = 1;
    this.best = loadBest(1);
    this.hud = this.add.text(0, 10, "", { fontFamily: "monospace", fontSize: "16px", color: "#ffffff", align: "right", stroke: "#000000", strokeThickness: 3 }).setOrigin(1, 0).setDepth(20);
    this.hudText = "";
    this.banner = this.add.text(0, 0, "", { fontFamily: "monospace", fontSize: "34px", color: "#ffffff", align: "center", stroke: "#000000", strokeThickness: 6 }).setOrigin(0.5).setDepth(30);
    this.trackingHint = this.add.text(0, 0, "", {
      fontFamily: "monospace", fontSize: "16px", color: "#ffe0a6", backgroundColor: "#16120e",
      padding: { x: 8, y: 5 }
    }).setOrigin(0.5).setDepth(21).setVisible(false);
    this.fitView();
    this.onWindowResize = () => this.fitView();
    window.addEventListener("resize", this.onWindowResize);
    this.events.once("shutdown", () => window.removeEventListener("resize", this.onWindowResize));
    this.phase = "idle";
    this.phaseAt = 0;
    this.online = false;
    this.seat = 0;
    this.roster = freshRoster(1);
    this.onFloor = false;
    this.warningGraphics = this.add.graphics().setDepth(10);
    this.trailGraphics = this.add.graphics();
    this.trail = [];
    this.rally = 0;
    this.hitSinceReceive = false;
    this.lastContact = 0;
    this.ball = this.add.image(0, 0, "ball");
    this.ballScale = null;
    this.ball.setDisplaySize(BALL.radius * 2.6, BALL.radius * 2.6 * this.ball.height / this.ball.width);
    this.held = false;
    this.paddleVelocity = { x: 0, y: 0 };
    this.lastPaddle = null;
    this.incoming = null;
    this.warned = null;
    this.startMatch();
    this.onRestart = () => this.startMatch();
    this.onAgain = () => this.playAgain();
    window.addEventListener("bounce:again", this.onAgain);
    this.events.once("shutdown", () => window.removeEventListener("bounce:again", this.onAgain));
    window.addEventListener("bounce:restart", this.onRestart);
    this.events.once("shutdown", () => window.removeEventListener("bounce:restart", this.onRestart));
    this.wasOnline = false;
    this.onStatus = () => {
      if (net.state === "reconnecting") return;
      const online = net.state === "connected";
      if (online === this.wasOnline) return;
      this.wasOnline = online;
      this.startMatch();
    };
    this.onNetMessage = (e) => {
      const m = e.detail.data;
      if (e.detail.channel !== "events") return;
      if (m?.t === "roster") return this.onRoster(e.detail.from, m);
      if (m?.t === "again") return this.onAgainFrom(e.detail.from);
      if (m?.t === "ball") return this.receiveBall(m);
      if (this.hasBall || this.phase !== "play") return;
      if (m?.t === "incoming" && m.cancel === true) {
        this.incoming = null;
        return;
      }
      if (m?.t === "incoming" && ["left", "right", "top"].includes(m.edge) && [m.x, m.y, m.ms].every(Number.isFinite)) {
        this.incoming = { edge: m.edge, x: Phaser.Math.Clamp(m.x, 0, 1) * court.width, y: Phaser.Math.Clamp(m.y, 0, 1) * court.height, arrival: performance.now() + Phaser.Math.Clamp(m.ms, 0, 1400) };
        return;
      }
    };
    net.events.addEventListener("status", this.onStatus);
    net.events.addEventListener("message", this.onNetMessage);
    this.events.once("shutdown", () => {
      net.events.removeEventListener("status", this.onStatus);
      net.events.removeEventListener("message", this.onNetMessage);
    });
    this.onHand = (e) => {
      const { tracked, position, timestamp, trackingWarning = null } = e.detail;
      if (trackingWarning !== this.trackingWarning) {
        this.trackingWarning = trackingWarning;
        this.trackingWarningSince = performance.now();
      }
      if (!tracked && !trackingWarning) this.trackingHintAnchor = null;
      if (tracked && this.target && timestamp > this.targetTime) {
        const dtMs = timestamp - this.targetTime;
        const k = 0.6;
        this.targetVelocity.x += k * ((position.x - this.target.x) / dtMs - this.targetVelocity.x);
        this.targetVelocity.y += k * ((position.y - this.target.y) / dtMs - this.targetVelocity.y);
      } else this.targetVelocity = { x: 0, y: 0 };
      this.target = tracked ? position : null;
      this.tracking = !!tracked;
      this.targetTime = timestamp;
      this.catching = !!e.detail.tracked && e.detail.gesture === "catch";
    };
    window.addEventListener("handinput", this.onHand);
    this.onSetBest = (e) => {
      if (e.detail.mode === this.mode) this.best = e.detail.score;
    };
    window.addEventListener("bounce:setbest", this.onSetBest);
    if (import.meta.env.DEV) {
      this.onDevKey = (e) => {
        if (e.target instanceof HTMLInputElement || e.metaKey || e.ctrlKey || e.altKey) return;
        if (e.key === "=" || e.key === "+") this.addRally(1);
        else if (e.key === "]") this.addRally(10);
        else if (e.key === "[") {
          const next = MILESTONES.find((m) => m.threshold > this.rally);
          if (next) this.addRally(next.threshold - this.rally);
        }
      };
      window.addEventListener("keydown", this.onDevKey);
      window.__bounce = { addRally: (n = 1) => this.addRally(n), scene: this };
    }
    this.events.once("shutdown", () => {
      if (this.onDevKey) window.removeEventListener("keydown", this.onDevKey);
      window.removeEventListener("handinput", this.onHand);
      window.removeEventListener("bounce:setbest", this.onSetBest);
    });
  }
  burst(x, y, color, count = 8) {
    for (let i = 0; i < count; i++) {
      const dot = this.add.circle(x, y, 2 + Math.random() * 3, color).setDepth(15);
      const angle = Math.random() * Math.PI * 2, dist = 18 + Math.random() * 30;
      this.tweens.add({ targets: dot, x: x + Math.cos(angle) * dist, y: y + Math.sin(angle) * dist, alpha: 0, scale: 0.3, duration: 260 + Math.random() * 200, onComplete: () => dot.destroy() });
    }
  }
  hitPause(ms) {
    this.freezeUntil = Math.max(this.freezeUntil, performance.now() + ms);
  }
  shake(intensity) {
    this.cameras.main.shake(90, intensity);
  }
  autoplay() {
    const b = this.ball;
    const tx = Phaser.Math.Clamp(0.5 + (b.x / court.width - 0.5) / HAND_GAIN, 0, 1);
    this.target = { x: tx, y: 0.8 };
    this.targetVelocity = { x: 0, y: 0 };
    this.targetTime = performance.now();
    this.catching = false;
  }
  me() {
    return this.roster[this.seat];
  }
  exitTo(edge) {
    return exitTarget(net.size, net.index, edge, (seat) => isAlive(this.roster, seat));
  }
  startMatch() {
    this.mode = currentMode();
    this.best = loadBest(this.mode);
    this.online = this.mode > 1;
    this.seat = this.online ? net.index : 0;
    this.roster = freshRoster(this.online ? net.size : 1);
    this.pendingHandoff = null;
    this.again = new Set();
    this.held = false;
    this.incoming = null;
    this.warned = null;
    this.endRally();
    this.setHasBall(false);
    this.broadcastRoster();
    window.dispatchEvent(new Event("bounce:matchstart"));
    if (!this.online && menuOpen) {
      this.phase = "attract";
      this.launch();
      return;
    }
    this.phase = "countdown";
    this.phaseAt = performance.now() + COUNTDOWN_MS;
  }
  playAgain() {
    if (this.phase !== "over") return;
    if (!this.online) return this.startMatch();
    if (this.again.has(this.seat)) return;
    this.again.add(this.seat);
    net.send("events", { t: "again" });
    this.maybeRestart();
  }
  onAgainFrom(from) {
    if (!this.roster[from]) return;
    this.again.add(from);
    this.maybeRestart();
  }
  maybeRestart() {
    if (this.phase !== "over") return;
    if (!this.online) return;
    if (this.again.size >= this.roster.length) return this.startMatch();
    window.dispatchEvent(new CustomEvent("bounce:again-state", { detail: { pressed: this.again.has(this.seat), waiting: this.roster.length - this.again.size } }));
  }
  receiveBall(m) {
    const early = this.phase === "countdown" && this.online && this.seat !== 0;
    if (this.hasBall || (!early && this.phase !== "play")) return;
    if (![m.x, m.y, m.vx, m.vy].every(Number.isFinite)) return;
    const limit = (n) => Phaser.Math.Clamp(n, -BALL.maxSpeed, BALL.maxSpeed);
    const unit = (n) => Phaser.Math.Clamp(n, 0, 1);
    const entry = entryState({ edge: m.edge, x: unit(m.x), y: unit(m.y), vx: limit(m.vx), vy: limit(m.vy) }, court.width, court.height, BALL.radius);
    if (!entry) return;
    if (early) {
      this.pendingHandoff ??= m;
      return;
    }
    this.incoming = null;
    this.held = false;
    this.ball.setPosition(entry.x, entry.y);
    this.velocity = { x: entry.vx, y: entry.vy };
    this.onFloor = false;
    this.hitSinceReceive = false;
    const incoming = Number.isSafeInteger(m.rally) && m.rally >= 0 ? m.rally : 0;
    if (incoming < this.rally) this.endRally();
    this.rally = incoming;
    this.trail = [];
    this.setHasBall(true);
  }
  beginPlay() {
    this.phase = "play";
    if (!this.online || this.seat === 0) this.launch();
    else if (this.pendingHandoff) {
      const handoff = this.pendingHandoff;
      this.pendingHandoff = null;
      this.receiveBall(handoff);
    }
  }
  endMatch() {
    this.phase = "over";
    this.held = false;
    this.setHasBall(false);
    this.endRally();
    this.banner.setText("");
    const solo = this.roster.length === 1, winner = winnerSeat(this.roster);
    const title = solo ? "GAME OVER" : winner === null ? "DRAW" : `P${winner + 1} WINS`;
    const lines = solo ? [`SCORE ${this.me().score}`] : this.roster.map((p, i) => `P${i + 1}${i === this.seat ? " (you)" : ""}   ${p.score} pts`);
    window.dispatchEvent(new CustomEvent("bounce:over", { detail: { title, lines } }));
    window.dispatchEvent(new CustomEvent("bounce:matchend", { detail: { mode: this.mode, scores: this.roster.map((p) => p.score) } }));
    this.maybeRestart();
  }
  checkMatchOver() {
    if (this.phase === "play" && isMatchOver(this.roster)) this.endMatch();
  }
  loseLife() {
    const me = this.me();
    if (this.phase !== "play" || me.out) return;
    me.lives = Math.max(0, me.lives - 1);
    if (me.lives === 0) me.out = true;
    this.broadcastRoster();
    this.checkMatchOver();
  }
  broadcastRoster() {
    const me = this.me();
    if (this.online && me) net.send("events", { t: "roster", score: me.score, lives: me.lives, out: me.out });
  }
  onRoster(from, m) {
    const p = this.roster[from];
    if (!p || from === this.seat || !Number.isInteger(m.score) || !Number.isInteger(m.lives) || typeof m.out !== "boolean") return;
    p.score = Math.max(0, m.score);
    p.lives = Phaser.Math.Clamp(m.lives, 0, LIVES);
    p.out = m.out;
    this.checkMatchOver();
  }
  updateBanner(now) {
    let text = "";
    if (this.phase === "countdown") text = String(Math.max(1, Math.ceil((this.phaseAt - now) / 1000)));
    else if (this.phase === "play" && this.me().out) text = "OUT";
    if (this.phase !== "over" && this.banner.text !== text) this.banner.setText(text);
  }
  setHasBall(has) {
    this.hasBall = has;
    this.ball.setVisible(has);
    if (!has) this.trail = [];
    if (!has) this.warned = null;
  }
  launch() {
    this.held = false;
    this.onFloor = false;
    this.ball.setPosition(court.width / 2, court.height * 0.25);
    this.endRally();
    if (pendingBonus && !menuOpen && claimBonus) {
      const serve = this.serve = (this.serve ?? 0) + 1, claim = claimBonus();
      pendingBonus = 0;
      claim.then((bonus) => {
        if (!(bonus > 0) || this.serve !== serve || !this.scene?.isActive()) return;
        this.addRally(bonus);
        window.dispatchEvent(new CustomEvent("bounce:bonus", { detail: { bonus } }));
      }).catch(() => {});
    }
    this.hitSinceReceive = false;
    this.trail = [];
    this.velocity = { x: Phaser.Math.Between(-250, 250), y: 0 };
    this.setHasBall(true);
  }
  passBall(edge) {
    const { ball, velocity: v } = this;
    const to = net.state === "connected" ? this.exitTo(edge) : null;
    if (to === null) return false;
    const message = { t: "ball", edge, x: ball.x / court.width, y: ball.y / court.height, vx: v.x, vy: v.y, rally: this.rally };
    if (!net.send("events", message, to)) return false;
    this.held = false;
    this.setHasBall(false);
    return true;
  }
  drawTrackingHint(now) {
    const show = !menuOpen && (this.phase === "play" || this.phase === "countdown")
      && this.trackingWarning && now - this.trackingWarningSince >= TRACKING_WARNING_MS;
    this.trackingHint.setVisible(!!show);
    if (!show) return;
    if (this.trackingHint.text !== this.trackingWarning) this.trackingHint.setText(this.trackingWarning);
    const anchor = this.trackingHintAnchor ?? { x: court.width / 2, y: court.height * 0.75 };
    const margin = this.trackingHint.width / 2 + 8;
    const x = Phaser.Math.Clamp(anchor.x, margin, court.width - margin);
    const y = Phaser.Math.Clamp(anchor.y < 80 ? anchor.y + 42 : anchor.y - 42, 22, court.height - 22);
    this.trackingHint.setPosition(x, y);
  }
  update(_time, delta) {
    if (net.state === "reconnecting") return;
    const clock = performance.now();
    const dt = clock < this.freezeUntil ? 0 : Math.min(delta, 33) / 1e3;
    if (!this.online && menuOpen && this.phase !== "attract") this.startMatch();
    else if (this.phase === "attract" && !menuOpen) this.startMatch();
    if (this.phase === "countdown" && clock >= this.phaseAt) this.beginPlay();
    this.updateBanner(clock);
    this.drawTrail(dt);
    this.updateHud();
    this.paddle.clear();
    this.drawIncoming(performance.now());
    const paddleSkin = skinById(equipped.paddle);
    const rallyMilestone = MILESTONES.findLast(({ threshold }) => this.rally >= threshold);
    const paddleArt = paddleSkin?.id ?? rallyPaddles[rallyMilestone?.rarity];
    const paddleKey = paddleArt && this.textures.exists(paddleArt) ? paddleArt : "log";
    this.logSprites.forEach((sprite, i) => {
      if (sprite.texture.key !== paddleKey) sprite.setTexture(paddleKey, `s${i}`).clearTint();
      sprite.setVisible(false);
    });
    const goal = this.catching ? 1 : 0;
    this.curl += (goal - this.curl) * (1 - Math.exp(-CATCH_SPEED * delta / 1e3));
    if (this.phase === "attract" && !this.tracking) this.autoplay();
    if (!this.target) {
      this.drawTrackingHint(clock);
      if (!menuOpen && this.trackingWarning && this.trackingHintAnchor) {
        this.logSprites.forEach((sprite) => sprite.setAlpha(0.25).setVisible(true));
      }
      this.held = false;
      this.lastPaddle = null;
      this.prevWorld = null;
      this.stepBall(dt, null);
      return;
    }
    const points = paddlePoints(this.curl);
    const half = PADDLE.thickness / 2;
    const xs = points.map((p) => p.x), ys = points.map((p) => p.y);
    const minX = Math.min(...xs) - half, maxX = Math.max(...xs) + half;
    const minY = Math.min(...ys) - half, maxY = Math.max(...ys) + half;
    const ahead = Math.min(performance.now() - this.targetTime, MAX_EXTRAPOLATE_MS) + LEAD_MS;
    const px = 0.5 + (this.target.x + this.targetVelocity.x * ahead - 0.5) * HAND_GAIN;
    const py = 0.5 + (this.target.y + this.targetVelocity.y * ahead - 0.5) * HAND_GAIN;
    const cx = Phaser.Math.Clamp(px * court.width, -minX, court.width - maxX);
    const cy = Phaser.Math.Clamp(py * court.height, -minY, court.height - maxY);
    if (!menuOpen) this.trackingHintAnchor = { x: cx, y: cy };
    this.drawTrackingHint(clock);
    const world = points.map((p) => ({ x: p.x + cx, y: p.y + cy }));
    const segLen = PADDLE.length / SEGMENTS;
    const now = performance.now();
    if (paddleSkin?.glow) {
      this.paddle.lineStyle(LOG_HEIGHT + 10, paddleSkin.glow, 0.28);
      this.paddle.strokePoints(world, false, false);
    }
    this.logSprites.forEach((spr, i) => {
      const a = world[i], b = world[i + 1];
      if (paddleSkin?.tint === undefined && !paddleSkin?.rainbow) spr.clearTint();
      else spr.setTint(paddleSkin.rainbow ? hueColor(now / 3000 + i / SEGMENTS * 0.6) : paddleSkin.tint);
      spr.setPosition((a.x + b.x) / 2, (a.y + b.y) / 2).setRotation(Math.atan2(b.y - a.y, b.x - a.x)).setDisplaySize(segLen + 1, LOG_HEIGHT).setAlpha(1).setVisible(true);
    });
    if (this.lastPaddle && dt > 0) {
      const k = 1 - Math.exp(-PADDLE_VELOCITY_SMOOTHING * dt);
      this.paddleVelocity.x += k * ((cx - this.lastPaddle.x) / dt - this.paddleVelocity.x);
      this.paddleVelocity.y += k * ((cy - this.lastPaddle.y) / dt - this.paddleVelocity.y);
    } else this.paddleVelocity = { x: 0, y: 0 };
    this.lastPaddle = { x: cx, y: cy };
    const mid = world[SEGMENTS / 2];
    const rest = (1 - this.curl) * (PADDLE.thickness / 2 + BALL.radius) + this.curl * CUP_RADIUS;
    const prev = this.prevWorld && this.prevWorld.length === world.length ? this.prevWorld : world;
    this.prevWorld = world;
    this.stepBall(dt, { world, prev, cup: { x: mid.x, y: mid.y - rest } });
  }
  updateHud() {
    this.hud.setVisible(this.phase !== "attract");
    const me = this.me();
    const lines = [`RALLY ${this.rally}`, `BEST ${this.best}`];
    if (this.roster.length === 1) lines.push(`SCORE ${me.score}  LIVES ${me.lives}`);
    else this.roster.forEach((p, i) => lines.push(`P${i + 1}${i === this.seat ? " you" : ""}  ${p.out ? "OUT" : `${p.score} pts  ${p.lives} lives`}`));
    const text = lines.join("\n");
    if (text === this.hudText) return;
    this.hudText = text;
    this.hud.setText(text);
    const total = this.roster.reduce((sum, p) => sum + p.score, 0);
    this.hud.setColor(total > 0 && total >= this.best ? "#ffd24d" : "#ffffff");
  }
  drawIncoming(now) {
    const warning = this.incoming;
    this.warningGraphics.clear();
    if (!warning) return;
    const remaining = warning.arrival - now;
    if (remaining <= 0) {
      this.incoming = null;
      return;
    }
    const ramp = Phaser.Math.Clamp(1 - remaining / 1200, 0, 1);
    const flash = remaining < 350 && Math.floor(now / (remaining < 160 ? 70 : 140)) % 2 === 0;
    const alpha = flash ? 1 : 0.28 + ramp * 0.5;
    const g = this.warningGraphics;
    g.lineStyle(5 + ramp * 5, 16758861, alpha);
    const x = warning.edge === "left" ? 36 : warning.edge === "right" ? court.width - 36 : warning.x;
    const y = warning.edge === "top" ? 36 : warning.edge === "bottom" ? court.height - 36 : warning.y;
    if (warning.edge === "left" || warning.edge === "right") {
      const inward = warning.edge === "left" ? 1 : -1;
      g.lineBetween(x, y - 38, x, y + 38);
      g.fillStyle(16758861, alpha);
      g.fillTriangle(x + inward * 4, y, x + inward * 28, y - 16, x + inward * 28, y + 16);
    } else {
      const inward = warning.edge === "top" ? 1 : -1;
      g.lineBetween(x - 38, y, x + 38, y);
      g.fillStyle(16758861, alpha);
      g.fillTriangle(x, y + inward * 4, x - 16, y + inward * 28, x + 16, y + inward * 28);
    }
  }
  stepBall(dt, paddle) {
    if (!this.hasBall) return;
    const ball = this.ball, v = this.velocity;
    if (this.held && !(paddle && this.catching)) {
      this.held = false;
      if (paddle) {
        v.x = this.paddleVelocity.x;
        v.y = this.paddleVelocity.y;
      }
      this.sfx(WOOSH_KEYS, "sfx");
    }
    if (this.held) {
      const k = 1 - Math.exp(-30 * dt);
      ball.x += (paddle.cup.x - ball.x) * k;
      ball.y += (paddle.cup.y - ball.y) * k;
      v.x = v.y = 0;
    } else {
      v.y += (net.state === "connected" ? BALL.onlineGravity : BALL.gravity) * dt;
      const travel = Math.hypot(v.x - (paddle ? this.paddleVelocity.x : 0), v.y - (paddle ? this.paddleVelocity.y : 0)) * dt;
      const steps = Math.min(20, Math.max(1, Math.ceil(travel / MAX_STEP)));
      for (let i = 1; i <= steps; i++) {
        ball.x += v.x * dt / steps;
        ball.y += v.y * dt / steps;
        if (paddle) {
          const t = i / steps;
          const at = paddle.prev === paddle.world ? paddle.world : paddle.world.map((q, j) => ({ x: paddle.prev[j].x + (q.x - paddle.prev[j].x) * t, y: paddle.prev[j].y + (q.y - paddle.prev[j].y) * t }));
          if (this.collide({ world: at, cup: paddle.cup })) {
            if (!this.held && this.phase === "play") {
              this.burst(ball.x, ball.y, 0xffb86b);
              this.hitPause(35);
            }
            this.held = true;
            break;
          }
        }
        this.bounceOffWalls();
        if (!this.hasBall) break;
      }
    }
    const speed = Math.hypot(v.x, v.y);
    this.sendIncomingWarning();
    if (speed > BALL.maxSpeed) {
      v.x *= BALL.maxSpeed / speed;
      v.y *= BALL.maxSpeed / speed;
    }
  }
  sendIncomingWarning() {
    const send = (message2) => {
      const to = this.warnTo;
      return to !== void 0 && net.send("events", message2, to);
    };
    const clear = () => {
      if (this.warned) send({ t: "incoming", cancel: true });
      this.warned = null;
    };
    if (net.state !== "connected" || !this.hasBall || this.held) {
      clear();
      return;
    }
    const exits = ["left", "right", "top"].filter((e) => this.exitTo(e) !== null);
    const gravity = BALL.onlineGravity;
    const hit = predictExit(this.ball, this.velocity, gravity, BALL.radius, court.width, court.height, exits, WARN_LEAD_MS);
    if (!hit) {
      clear();
      return;
    }
    const now = performance.now(), arrival = now + hit.ms;
    const last = this.warned;
    if (last && last.edge === hit.edge && Math.abs(last.arrival - arrival) < 120 && Math.abs(last.coord - hit.coord) < 40) return;
    this.warnTo = this.exitTo(hit.edge);
    const entryEdge = hit.edge === "left" ? "right" : hit.edge === "right" ? "left" : "top";
    const clamped = Phaser.Math.Clamp(hit.coord, 0, hit.edge === "top" ? court.width : court.height);
    const message = { t: "incoming", edge: entryEdge, x: hit.edge === "top" ? 1 - clamped / court.width : 0, y: hit.edge === "top" ? 0 : clamped / court.height, ms: hit.ms };
    if (send(message)) this.warned = { edge: hit.edge, arrival, coord: hit.coord };
  }
  collide({ world, cup }) {
    const ball = this.ball, v = this.velocity, reach = BALL.radius + PADDLE.thickness / 2 + PADDLE.hitPad;
    if (this.catching && Math.hypot(ball.x - cup.x, ball.y - cup.y) < CATCH_REACH) return true;
    for (let i = 0; i < world.length - 1; i++) {
      const c = closestOnSegment(ball, world[i], world[i + 1]);
      const dx = ball.x - c.x, dy = ball.y - c.y, dist = Math.hypot(dx, dy);
      if (dist >= reach) continue;
      if (this.catching) return true;
      const nx = dist > 1e-6 ? dx / dist : 0, ny = dist > 1e-6 ? dy / dist : -1;
      ball.x = c.x + nx * reach;
      ball.y = c.y + ny * reach;
      const rel = (v.x - this.paddleVelocity.x) * nx + (v.y - this.paddleVelocity.y) * ny;
      if (rel < -60) this.sfx(BOUNCE_KEYS, "sfx", Math.min(1, 0.4 + -rel / 800));
      if (rel < -60 && this.phase === "play") {
        this.burst(ball.x, ball.y, 0xb8d86b, rel < -300 ? 12 : 6);
        if (rel < -300) {
          this.shake(0.0007);
        }
      }
      if (rel < 0) {
        v.x -= (1 + BALL.paddleBounce) * rel * nx;
        v.y -= (1 + BALL.paddleBounce) * rel * ny;
      }
      this.dampenBallSpeed();
      const now = performance.now(), clear = now - this.lastContact > RETURN_GAP_MS;
      this.lastContact = now;
      if (rel < -60 && clear) this.registerReturn();
      return false;
    }
    return false;
  }
  bounceOffWalls() {
    const ball = this.ball, v = this.velocity, r = BALL.radius;
    if (ball.y < court.height - r - 8) this.onFloor = false;
    if (ball.x < r) {
      if (v.x < 0 && this.passBall("left")) return;
      ball.x = r;
      v.x = Math.abs(v.x) * BALL.wallBounce;
      this.dampenBallSpeed();
    }
    if (ball.x > court.width - r) {
      if (v.x > 0 && this.passBall("right")) return;
      ball.x = court.width - r;
      v.x = -Math.abs(v.x) * BALL.wallBounce;
      this.dampenBallSpeed();
    }
    if (ball.y < r) {
      if (v.y < 0 && this.passBall("top")) return;
      ball.y = r;
      v.y = Math.abs(v.y) * BALL.wallBounce;
      this.dampenBallSpeed();
    }
    if (ball.y > court.height - r) {
      ball.y = court.height - r;
      v.y = -Math.abs(v.y) * BALL.wallBounce;
      this.dampenBallSpeed();
      if (!this.onFloor) {
        this.onFloor = true;
        if (this.phase === "play") {
          this.shake(0.003);
          this.burst(ball.x, ball.y, 0xff6b6b, 14);
        }
        this.endRally();
        this.loseLife();
      }
      if (Math.abs(v.y) < 40) v.y = 0;
    }
  }
  registerReturn() {
    if (this.phase !== "play") return;
    if (net.state === "connected") {
      if (this.hitSinceReceive) return;
      this.hitSinceReceive = true;
    }
    this.addRally(1);
    this.me().score++;
    this.broadcastRoster();
    this.velocity.x *= BALL.returnBoost;
    this.velocity.y *= BALL.returnBoost;
    this.ballPulse = 1;
  }
  endRally() {
    if (this.rally > 0) window.dispatchEvent(new CustomEvent("bounce:rallyend"));
    this.rally = 0;
  }
  addRally(n) {
    for (let i = 0; i < n; i++) {
      this.rally++;
      const milestone = MILESTONES.find((m) => m.threshold === this.rally);
      if (milestone) window.dispatchEvent(new CustomEvent("bounce:milestone", { detail: { threshold: milestone.threshold } }));
    }
  }
  heat() {
    return Phaser.Math.Clamp(this.rally / BALL.heatReturns, 0, 1);
  }
  drawTrail(dt) {
    const g = this.trailGraphics, ball = this.ball;
    g.clear();
    const heat = this.heat();
    this.ballPulse = Math.max(0, (this.ballPulse || 0) - dt * 5);
    const pulse = 1 + this.ballPulse * 0.35;
    const skin = skinById(equipped.ball);
    const ballKey = skin?.artwork && this.textures.exists(skin.id) ? skin.id : "ball";
    if (ball.texture.key !== ballKey) ball.setTexture(ballKey);
    const width = BALL.radius * 2.6 * pulse;
    ball.setDisplaySize(width, width * ball.height / ball.width);
    const baseColor = skin?.rainbow ? hueColor(performance.now() / 1500) : skin?.tint ?? 0xffffff;
    const tint = Phaser.Display.Color.Interpolate.ColorWithColor(
      Phaser.Display.Color.IntegerToColor(baseColor),
      new Phaser.Display.Color(255, heat < 1 ? 150 : 70, 60),
      100,
      Math.round(heat * 100)
    );
    if (ballKey === "ball") ball.setTint(Phaser.Display.Color.GetColor(tint.r, tint.g, tint.b));
    else ball.clearTint();
    if (!this.hasBall) return;
    this.trail.push({ x: ball.x, y: ball.y });
    if (this.trail.length > BALL.trailMax) this.trail.shift();
    const speed = this.velocity ? Math.hypot(this.velocity.x, this.velocity.y) : 0;
    if (skin?.glow) {
      g.fillStyle(skin.glow, 0.16);
      g.fillCircle(ball.x, ball.y, BALL.radius * 1.5);
    }
    const intensity = Math.max(heat, Phaser.Math.Clamp((speed - 500) / (BALL.maxSpeed - 500), 0, 1));
    if (intensity <= 0.02) return;
    const len = Math.ceil(4 + intensity * (BALL.trailMax - 4));
    const pts = this.trail.slice(-len);
    const warm = Phaser.Display.Color.IntegerToColor(skin?.rainbow ? baseColor : skin?.trail ?? 0xffe6c8);
    const hot = Phaser.Display.Color.Interpolate.ColorWithColor(warm, new Phaser.Display.Color(255, 70, 50), 100, Math.round(heat * 100));
    const color = Phaser.Display.Color.GetColor(hot.r, hot.g, hot.b);
    pts.forEach((p, i) => {
      const f = (i + 1) / pts.length;
      g.fillStyle(color, f * (0.15 + 0.5 * intensity));
      g.fillCircle(p.x, p.y, BALL.radius * (0.35 + 0.75 * f));
    });
    if (heat > 0.5) {
      g.fillStyle(16738876, 0.12 + 0.18 * heat);
      g.fillCircle(ball.x, ball.y, BALL.radius * (1.6 + 0.6 * heat));
    }
  }
  dampenBallSpeed() {
    this.velocity.x *= BALL.bounceDamping;
    this.velocity.y *= BALL.bounceDamping;
  }
}
export function createGame(parent) {
  return new Phaser.Game({
    type: Phaser.AUTO,
    parent,
    width: court.width,
    height: court.height,
    backgroundColor: "#0a100d",
    scene: CourtScene,
    // The scene sizes the canvas itself (fitView), so Phaser's own scaling is off.
    scale: { mode: Phaser.Scale.NONE }
  });
}

export function courtRect(game) {
  const canvas = game.canvas, r = canvas.getBoundingClientRect();
  const zoom = Math.min(canvas.width / court.width, canvas.height / court.height);
  const sx = r.width / canvas.width, sy = r.height / canvas.height;
  const w = court.width * zoom * sx, h = court.height * zoom * sy;
  return { left: r.left + (r.width - w) / 2, top: r.top + (r.height - h) / 2, width: w, height: h };
}
