import { useEffect, useRef, useState, type RefObject } from "react";
import { monitorUrl } from "./api";
import {
  CLOSED,
  Recent,
  retryDelay,
  type CameraStatus,
  type MonitorMessage,
  type Observation,
} from "./scene";

const MAX_RATE = 15; // frames a second; people and objects don't need more
const LONGEST = 640; // pixels along the longer side; the detector looks at 416

/** off: not started. live: frames are being analysed. ended: stopped for a reason in `error`. */
export type Connection = "off" | "connecting" | "live" | "reconnecting" | "ended";

export type MonitorOptions = {
  video: RefObject<HTMLVideoElement | null>;
  running: boolean; // connected and sending, unless paused or the picture is missing
  paused: boolean;
  available: boolean; // the camera or video is there to send from
  cameraId: string;
  source: Observation["source"];
};

/**
 * Sends frames from a camera or video to the backend's /monitor and returns what it found.
 * Each frame waits for the answer to the one before, so a slow computer analyses fewer frames
 * instead of falling behind. Pausing stops sending; nothing is analysed until it resumes.
 */
export function useMonitor({ video, running, paused, available, cameraId, source }: MonitorOptions) {
  const [observation, setObservation] = useState<Observation | null>(null);
  const [connection, setConnection] = useState<Connection>("off");
  const [error, setError] = useState<string | null>(null);
  const [roundTrip, setRoundTrip] = useState<number | null>(null);
  // Read by the frame loop without reconnecting each time they change.
  const sending = useRef(false);
  const socketRef = useRef<WebSocket | null>(null);
  const sendFrame = useRef<() => void>(() => {});
  const status = useRef<CameraStatus>("active");

  useEffect(() => {
    if (!running) return;
    let stopped = false;
    let attempt = 0;
    let socket: WebSocket;
    let timer: ReturnType<typeof setTimeout>;
    let retryTimer: ReturnType<typeof setTimeout>;
    let waiting = false; // a frame is out and its answer hasn't come back
    let sentAt = 0;
    let lastVideoTime = -1;
    const trips = new Recent();
    const canvas = document.createElement("canvas");

    async function send() {
      clearTimeout(timer);
      const picture = video.current;
      if (stopped || waiting || !sending.current || socket.readyState !== WebSocket.OPEN) return;
      if (!picture?.videoWidth || (source === "video" && picture.currentTime === lastVideoTime)) {
        timer = setTimeout(send, 100); // no picture yet, or a video that hasn't moved on
        return;
      }
      waiting = true;
      sentAt = performance.now();
      lastVideoTime = picture.currentTime;
      const time = source === "video" ? picture.currentTime * 1000 : performance.timeOrigin + sentAt;
      const scale = Math.min(1, LONGEST / Math.max(picture.videoWidth, picture.videoHeight));
      canvas.width = Math.round(picture.videoWidth * scale);
      canvas.height = Math.round(picture.videoHeight * scale);
      canvas.getContext("2d")?.drawImage(picture, 0, 0, canvas.width, canvas.height);
      const jpeg = await new Promise<Blob | null>((done) => canvas.toBlob(done, "image/jpeg", 0.8));
      if (stopped || !jpeg || socket.readyState !== WebSocket.OPEN) {
        waiting = false;
        return;
      }
      const header = new DataView(new ArrayBuffer(8));
      header.setFloat64(0, time, true);
      socket.send(new Blob([header.buffer, jpeg]));
    }
    sendFrame.current = () => void send();

    function connect() {
      setConnection(attempt === 0 ? "connecting" : "reconnecting");
      socket = new WebSocket(monitorUrl(cameraId, source));
      socketRef.current = socket;
      waiting = false;

      socket.onopen = () => {
        attempt = 0;
        setError(null);
        setConnection("live");
        if (status.current !== "active") socket.send(JSON.stringify({ camera_status: status.current }));
        void send();
      };
      socket.onmessage = (event) => {
        if (stopped) return;
        const message: MonitorMessage = JSON.parse(event.data);
        if (message.type === "status") return;
        waiting = false;
        trips.add(performance.now() - sentAt);
        setRoundTrip(trips.median());
        setObservation(message);
        const rest = Math.max(0, 1000 / MAX_RATE - (performance.now() - sentAt));
        timer = setTimeout(send, rest);
      };
      socket.onclose = (event) => {
        if (stopped) return;
        clearTimeout(timer);
        const known = CLOSED[event.code];
        if (known && !known.retry) {
          setConnection("ended");
          setError(known.message);
          return;
        }
        setConnection("reconnecting");
        setError(known?.message ?? "Lost the connection to the backend. Trying again…");
        retryTimer = setTimeout(connect, retryDelay(attempt++));
      };
    }

    connect();
    return () => {
      stopped = true;
      clearTimeout(timer);
      clearTimeout(retryTimer);
      socket.close();
      socketRef.current = null;
      sendFrame.current = () => {};
      setConnection("off");
      setObservation(null);
      setRoundTrip(null);
      setError(null);
    };
  }, [video, running, cameraId, source]);

  // Pausing, or losing the picture, stops frames and tells the backend why.
  const now: CameraStatus = paused ? "paused" : available ? "active" : "disconnected";
  useEffect(() => {
    sending.current = now === "active";
    if (status.current === now) return;
    status.current = now;
    const socket = socketRef.current;
    if (socket?.readyState === WebSocket.OPEN) socket.send(JSON.stringify({ camera_status: now }));
    if (now === "active") sendFrame.current();
  }, [now]);

  return { observation, connection, error, roundTrip, cameraStatus: now };
}
