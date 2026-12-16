import { useCallback, useEffect, useState } from "react";
import { useMe } from "./api";

const MESSAGES: Record<string, string> = {
  NotAllowedError:
    "Camera access is blocked. Allow it in your browser's site settings, then reload.",
  NotFoundError: "No camera found. Connect one, then reload.",
  NotReadableError: "Another app is using the camera. Close it, then reload.",
};

export type Facing = "user" | "environment"; // front or back

/** Turns the camera on while the page is open, and off when you leave. */
export function useCamera() {
  const [stream, setStream] = useState<MediaStream | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [facing, setFacing] = useState<Facing>("user");
  const [canFlip, setCanFlip] = useState(false);
  const known = Boolean(useMe().data); // don't ask anyone for their camera before they're let in

  useEffect(() => {
    if (!known) return;
    let left = false;
    let active: MediaStream | null = null;

    async function open() {
      try {
        if (!navigator.mediaDevices)
          throw new Error("The camera needs a secure page: use localhost, or phone.sh on a phone.");
        const opened = await navigator.mediaDevices.getUserMedia({
          audio: false,
          video: {
            width: { ideal: 1280 },
            height: { ideal: 720 },
            frameRate: { ideal: 30 },
            facingMode: facing,
          },
        });
        if (left) return opened.getTracks().forEach((track) => track.stop());
        active = opened;
        setError(null);
        setStream(opened);
        opened.getVideoTracks()[0].addEventListener("ended", () => {
          setStream(null);
          setError("The camera was disconnected. Reconnect it, then reload.");
        });
        // Only phones and tablets say which way a camera faces.
        const settings = opened.getVideoTracks()[0].getSettings();
        const devices = await navigator.mediaDevices.enumerateDevices();
        const cameras = devices.filter((device) => device.kind === "videoinput");
        if (!left) setCanFlip(cameras.length > 1 && Boolean(settings.facingMode));
      } catch (problem) {
        const { name, message } = problem as Error;
        if (!left) setError(MESSAGES[name] ?? message);
      }
    }

    open();
    return () => {
      left = true;
      active?.getTracks().forEach((track) => track.stop());
      setStream(null);
    };
  }, [facing, known]);

  const flip = useCallback(() => setFacing((now) => (now === "user" ? "environment" : "user")), []);
  return { stream, error, facing, flip: canFlip ? flip : null };
}
