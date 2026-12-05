export function createIdleTimer({ timeoutMs, onIdle, setTimer = setTimeout, clearTimer = clearTimeout }) {
  let handle = null;
  const poke = () => {
    clearTimer(handle);
    handle = setTimer(onIdle, timeoutMs);
  };
  return {
    poke,
    stop: () => {
      clearTimer(handle);
      handle = null;
    }
  };
}
