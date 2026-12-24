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

/** auto: near 720p, whatever the camera makes of that. The others are asked for by name first. */
export type CameraQuality = "auto" | "720p" | "1080p";
export const CAMERA_QUALITIES: [CameraQuality, string][] = [
  ["auto", "Automatic"],
  ["720p", "720p"],
  ["1080p", "1080p, where the camera has it"],
];
const SIZES: Record<CameraQuality, [width: number, height: number]> = {
  auto: [1280, 720],
  "720p": [1280, 720],
  "1080p": [1920, 1080],
};

/** What was asked of the camera, and what it gives. */
export type CameraFormat = {
  asked: [width: number, height: number];
  width: number | null;
  height: number | null;
  frameRate: number | null;
  label: string;
};

/**
 * Turns the camera on while the page is open, and off when you leave. With `enabled: false` it
 * stays off until enabled. `deviceId` picks a camera from `devices`. A camera that is unplugged
 * comes back by itself when it is plugged in again. A camera without the `quality` asked for
 * gives what it has that is nearest: `format` says what that is.
 */
export function useCamera({
  enabled = true,
  deviceId,
  quality = "auto",
}: { enabled?: boolean; deviceId?: string; quality?: CameraQuality } = {}) {
  const [stream, setStream] = useState<MediaStream | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [state, setState] = useState<CameraState>("off");
  const [facing, setFacing] = useState<Facing>("user");
  const [canFlip, setCanFlip] = useState(false);
  const [devices, setDevices] = useState<CameraDevice[]>([]);
  const [format, setFormat] = useState<CameraFormat | null>(null);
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
        const [width, height] = SIZES[quality];
        const opened = await openCamera(
          { width, height },
          quality !== "auto",
          deviceId ? { deviceId: { exact: deviceId } } : { facingMode: facing },
        );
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
        setFormat({
          asked: [width, height],
          width: settings.width ?? null,
          height: settings.height ?? null,
          frameRate: settings.frameRate ?? null,
          label: opened.getVideoTracks()[0].label,
        });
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
      setFormat(null);
      setState("off");
    };
  }, [facing, deviceId, wanted, attempt, quality]);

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
    format,
    retry,
  };
}

/** Opens a camera at just this size if `exactly` and it can, or else at the nearest it has. */
async function openCamera(
  { width, height }: { width: number; height: number },
  exactly: boolean,
  which: MediaTrackConstraints,
): Promise<MediaStream> {
  const open = (size: MediaTrackConstraints) =>
    navigator.mediaDevices.getUserMedia({
      audio: false,
      video: { ...size, frameRate: { ideal: 30 }, ...which },
    });
  if (exactly)
    try {
      return await open({ width: { exact: width }, height: { exact: height } });
    } catch (problem) {
      if ((problem as Error).name !== "OverconstrainedError") throw problem;
    }
  return open({ width: { ideal: width }, height: { ideal: height } });
}

async function videoInputs(): Promise<CameraDevice[]> {
  const all = await navigator.mediaDevices.enumerateDevices();
  return all
    .filter((device) => device.kind === "videoinput" && device.deviceId)
    .map((device, index) => ({ id: device.deviceId, label: device.label || `Camera ${index + 1}` }));
}
