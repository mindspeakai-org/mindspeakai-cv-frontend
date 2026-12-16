import { useEffect } from "react";

/** Stops the phone's screen turning off while `active`. Does nothing where unsupported. */
export function useWakeLock(active: boolean) {
  useEffect(() => {
    if (!active || !("wakeLock" in navigator)) return;
    let released = false;
    let lock: WakeLockSentinel | null = null;

    async function hold() {
      try {
        const held = await navigator.wakeLock.request("screen");
        if (released) void held.release();
        else lock = held;
      } catch {
        // Refused, for example on low battery. The screen may turn off; nothing else breaks.
      }
    }
    // The browser drops the lock when the app is hidden.
    const onVisible = () => {
      if (document.visibilityState === "visible") void hold();
    };
    void hold();
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      released = true;
      document.removeEventListener("visibilitychange", onVisible);
      void lock?.release();
    };
  }, [active]);
}
