import { useEffect, useState, type RefObject } from "react";
import { liveUrl, type LiveReply } from "./api";

const FRAME_MS = 1000 / 15; // the rate the model works at
const LONGEST = 960; // pixels along the longer side

/**
 * Sends camera frames to the backend and returns its latest answer.
 * Each frame waits for the reply to the one before, so it can't fall behind.
 */
export function useLive(video: RefObject<HTMLVideoElement | null>, active: boolean) {
  const [reply, setReply] = useState<LiveReply | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!active) return;
    let stopped = false;
    let timer: ReturnType<typeof setTimeout>;
    let sentAt = 0;
    const socket = new WebSocket(liveUrl());
    const canvas = document.createElement("canvas");

    async function send() {
      const source = video.current;
      if (stopped || socket.readyState !== WebSocket.OPEN) return;
      if (!source?.videoWidth) {
        timer = setTimeout(send, 100);
        return;
      }
      sentAt = performance.now();
      const scale = Math.min(1, LONGEST / Math.max(source.videoWidth, source.videoHeight));
      canvas.width = Math.round(source.videoWidth * scale);
      canvas.height = Math.round(source.videoHeight * scale);
      canvas.getContext("2d")?.drawImage(source, 0, 0, canvas.width, canvas.height);
      const jpeg = await new Promise<Blob | null>((done) => canvas.toBlob(done, "image/jpeg", 0.8));
      if (stopped || !jpeg || socket.readyState !== WebSocket.OPEN) return;
      const time = new DataView(new ArrayBuffer(8));
      time.setFloat64(0, sentAt, true);
      socket.send(new Blob([time.buffer, jpeg]));
    }

    socket.onopen = () => {
      setError(null);
      void send();
    };
    socket.onmessage = (event) => {
      if (stopped) return;
      setReply(JSON.parse(event.data));
      timer = setTimeout(send, Math.max(0, FRAME_MS - (performance.now() - sentAt)));
    };
    socket.onclose = (event) => {
      if (stopped) return;
      setReply(null);
      setError(event.reason || "Lost the connection to the backend. Reload to try again.");
    };

    return () => {
      stopped = true;
      clearTimeout(timer);
      socket.close();
      setReply(null);
    };
  }, [video, active]);

  return { reply, error };
}
