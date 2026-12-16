import { useEffect, useState } from "react";

const MESSAGES: Record<string, string> = {
  NotAllowedError: "Camera access is blocked. Allow it in your browser's site settings, then reload.",
  NotFoundError: "No camera found. Connect one, then reload.",
  NotReadableError: "Another app is using the camera. Close it, then reload.",
};

/** Turns the camera on while the page is open, and off when you leave. */
export function useCamera() {
  const [stream, setStream] = useState<MediaStream | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let left = false;
    let active: MediaStream | null = null;

    async function open() {
      try {
        if (!navigator.mediaDevices) throw new Error("Open this page on localhost to use the camera.");
        const opened = await navigator.mediaDevices.getUserMedia({
          audio: false,
          video: { width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 30 } },
        });
        if (left) return opened.getTracks().forEach((track) => track.stop());
        active = opened;
        setError(null);
        setStream(opened);
        opened.getVideoTracks()[0].addEventListener("ended", () => {
          setStream(null);
          setError("The camera was disconnected. Reconnect it, then reload.");
        });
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
  }, []);

  return { stream, error };
}
