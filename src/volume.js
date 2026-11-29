const KEY = "bounce.volume";
export const CHANNELS = [
  { key: "master", label: "Master" },
  { key: "music", label: "Music" },
  { key: "sfx", label: "Sound effects" }
];
export const volume = Object.fromEntries(CHANNELS.map((c) => [c.key, 1]));
export const volumeEvents = new EventTarget();
// While a box is opening, only the case-opening sounds play; game effects are silenced.
export const caseOpen = { active: false };
try {
  const saved = JSON.parse(localStorage.getItem(KEY) ?? "null");
  for (const k of Object.keys(volume)) if (Number.isFinite(saved?.[k])) volume[k] = Math.min(1, Math.max(0, saved[k]));
  if (!Number.isFinite(saved?.sfx)) for (const old of ["sfx", "bounce", "woosh", "case"]) if (Number.isFinite(saved?.[old])) { volume.sfx = Math.min(1, Math.max(0, saved[old])); break; }
} catch {
}
export function setVolume(kind, value) {
  if (!(kind in volume)) return;
  volume[kind] = Math.min(1, Math.max(0, Number(value) || 0));
  try {
    localStorage.setItem(KEY, JSON.stringify(volume));
  } catch {
  }
  volumeEvents.dispatchEvent(new Event("change"));
}
const MUTE_KEY = "bounce.muted";
export const master = { muted: false };
try {
  master.muted = localStorage.getItem(MUTE_KEY) === "1";
} catch {
}
export function setMuted(value) {
  master.muted = !!value;
  try {
    localStorage.setItem(MUTE_KEY, master.muted ? "1" : "0");
  } catch {
  }
  volumeEvents.dispatchEvent(new Event("change"));
}
