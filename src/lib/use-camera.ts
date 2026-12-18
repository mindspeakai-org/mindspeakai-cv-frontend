import { useCallback, useEffect, useState } from "react";
import { useMe } from "./api";

const MESSAGES: Record<string, string> = {
  NotAllowedError:
    "Camera access is blocked. Allow it in your browser's site settings, then reload.",
  NotFoundError: "No camera found. Connect one, then reload.",
  NotReadableError: "Another app is using the camera. Close it, then reload.",
  OverconstrainedError: "That camera isn't available any more. Choose another.",
};

export type Facing = "user" | "environment"; // front or back

/** off: not asked for. blocked: the browser refused. unavailable: no camera could be opened. */
export type CameraState = "off" | "starting" | "on" | "blocked" | "unavailable" | "disconnected";

export type CameraDevice = { id: string; label: string };

/**
 * Turns the camera on while the page is open, and off when you leave. With `enabled: false` it
 * stays off until enabled. `deviceId` picks a camera from `devices`. A camera that is unplugged
 * comes back by itself when it is plugged in again.
 */
export function useCamera({ enabled = true, deviceId }: { enabled?: boolean; deviceId?: string } = {}) {
  const [stream, setStream] = useState<MediaStream | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [state, setState] = useState<CameraState>("off");
  const [facing, setFacing] = useState<Facing>("user");
  const [canFlip, setCanFlip] = useState(false);
  const [devices, setDevices] = useState<CameraDevice[]>([]);
  const [attempt, setAttempt] = useState(0);
  const known = Boolean(useMe().data); // don't ask anyone for their camera before they're let in
  const wanted = known && enabled;

  useEffect(() => {
    if (!wanted) return;
    let left = false;
    let active: MediaStream | null = null;

    async function open() {
      setState("starting");
      try {
        if (!navigator.mediaDevices)
          throw new Error("The camera needs a secure page: use localhost, or phone.sh on a phone.");
        const opened = await navigator.mediaDevices.getUserMedia({
          audio: false,
          video: {
            width: { ideal: 1280 },
            height: { ideal: 720 },
            frameRate: { ideal: 30 },
            ...(deviceId ? { deviceId: { exact: deviceId } } : { facingMode: facing }),
          },
        });
        if (left) return opened.getTracks().forEach((track) => track.stop());
        active = opened;
        setError(null);
        setStream(opened);
        setState("on");
        opened.getVideoTracks()[0].addEventListener("ended", () => {
          if (left) return;
          setStream(null);
          setState("disconnected");
          setError("The camera was disconnected. Reconnect it to carry on.");
        });
        // Only phones and tablets say which way a camera faces. Names show once allowed.
        const settings = opened.getVideoTracks()[0].getSettings();
        const cameras = await videoInputs();
        if (left) return;
        setCanFlip(cameras.length > 1 && Boolean(settings.facingMode));
        setDevices(cameras);
      } catch (problem) {
        const { name, message } = problem as Error;
        if (left) return;
        setState(name === "NotAllowedError" ? "blocked" : "unavailable");
        setError(MESSAGES[name] ?? message);
      }
    }

    open();
    return () => {
      left = true;
      active?.getTracks().forEach((track) => track.stop());
      setStream(null);
      setState("off");
    };
  }, [facing, deviceId, wanted, attempt]);

  // Try again when a camera is plugged in, after one was lost or none was found.
  useEffect(() => {
    if (!wanted || (state !== "disconnected" && state !== "unavailable")) return;
    const media = navigator.mediaDevices;
    if (!media) return;
    const retry = () => setAttempt((count) => count + 1);
    media.addEventListener("devicechange", retry);
    return () => media.removeEventListener("devicechange", retry);
  }, [wanted, state]);

  const flip = useCallback(() => setFacing((now) => (now === "user" ? "environment" : "user")), []);
  const retry = useCallback(() => setAttempt((count) => count + 1), []);
  return {
    stream,
    error: wanted ? error : null,
    state: wanted ? state : "off",
    facing,
    flip: canFlip ? flip : null,
    devices,
    retry,
  };
}

async function videoInputs(): Promise<CameraDevice[]> {
  const all = await navigator.mediaDevices.enumerateDevices();
  return all
    .filter((device) => device.kind === "videoinput" && device.deviceId)
    .map((device, index) => ({ id: device.deviceId, label: device.label || `Camera ${index + 1}` }));
}
