export const LIVES = 3;
export const COUNTDOWN_MS = 3000;
export function freshRoster(size) {
  return Array.from({ length: size }, () => ({ score: 0, lives: LIVES, out: false }));
}
export const isAlive = (roster, seat) => !!roster[seat] && !roster[seat].out;
export function isMatchOver(roster) {
  const alive = roster.filter((p) => !p.out).length;
  return roster.length === 1 ? alive === 0 : alive <= 1;
}
export function winnerSeat(roster) {
  if (roster.length < 2) return null;
  const ranked = roster.map((p, seat) => ({ seat, ...p })).sort((a, b) => Number(a.out) - Number(b.out) || b.score - a.score);
  const [top, next] = ranked;
  if (next.out === top.out && next.score === top.score) return null;
  return top.seat;
}
