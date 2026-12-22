import { useEffect, useRef, useState, type RefObject } from "react";
import { monitorUrl } from "./api";
import {
  CLOSED,
  NO_COSTS,
  Recent,
  readObservation,
  retryDelay,
  type CameraStatus,
  type MonitorEvent,
  type MonitorMessage,
  type Observation,
  type PartCosts,
} from "./scene";
import { AnswerRate, KEPT_NOTES, trackingNotes, type TrackingNote } from "./validation";

const MAX_RATE = 15; // frames a second; people and objects don't need more
const LONGEST = 1280; // pixels along the longer side: at 640 a face across a room is too small
const KEPT_EVENTS = 500; // as many as the backend keeps of a session's history

/** How quickly answers come back, as measured in the browser. */
export type Pace = {
  rate: number | null; // answers a second, over the last few seconds
  roundTrip: { median: number | null; p95: number | null }; // ms, over the last 100 answers
  answers: number; // since starting
};

const NO_PACE: Pace = { rate: null, roundTrip: { median: null, p95: null }, answers: 0 };

/** off: not started. live: frames are being analysed. ended: stopped for a reason in `error`. */
export type Connection = "off" | "connecting" | "live" | "reconnecting" | "ended";

export type MonitorOptions = {
  video: RefObject<HTMLVideoElement | null>;
  running: boolean; // connected and sending, unless paused or the picture is missing
  paused: boolean;
  available: boolean; // the camera or video is there to send from
  cameraId: string;
  source: Observation["source"];
  skeleton: boolean; // ask for body points, which make each answer larger
};

/**
 * Sends frames from a camera or video to the backend's /monitor and returns what it found.
 * Each frame waits for the answer to the one before, so a slow computer analyses fewer frames
 * instead of falling behind. Pausing stops sending; nothing is analysed until it resumes.
 *
 * What happened (events) is gathered from every answer, so none is missed between renders, and
 * kept after stopping, with the session it belongs to, until the next session replaces them.
 * So are tracking notes, for validation: made here by comparing answers, never stored.
 */
export function useMonitor({
  video,
  running,
  paused,
  available,
  cameraId,
  source,
  skeleton,
}: MonitorOptions) {
  const [observation, setObservation] = useState<Observation | null>(null);
  const [connection, setConnection] = useState<Connection>("off");
  const [error, setError] = useState<string | null>(null);
  const [roundTrip, setRoundTrip] = useState<number | null>(null);
  const [pace, setPace] = useState<Pace>(NO_PACE);
  const [notes, setNotes] = useState<TrackingNote[]>([]);
  const [costs, setCosts] = useState<PartCosts>(NO_COSTS);
  const [events, setEvents] = useState<MonitorEvent[]>([]);
  const [session, setSession] = useState<{ id: string; source: Observation["source"] } | null>(
    null,
  );
  // Read by the frame loop without reconnecting each time they change.
  const sending = useRef(false);
  const socketRef = useRef<WebSocket | null>(null);
  const sendFrame = useRef<() => void>(() => {});
  const status = useRef<CameraStatus>("active");
  const wantSkeleton = useRef(skeleton);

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
    const longTrips = new Recent(100);
    const answers = new AnswerRate();
    let answered = 0;
    let previous: Observation | null = null;
    const parts = {
      tracking_ms: new Recent(),
      pose_ms: new Recent(),
      face_ms: new Recent(),
      interaction_ms: new Recent(),
    };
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
        socket.send(JSON.stringify({ options: { skeleton: wantSkeleton.current } }));
        void send();
      };
      socket.onmessage = (event) => {
        if (stopped) return;
        const message: MonitorMessage = JSON.parse(event.data);
        // Only an observation answers a frame. Anything else, such as a status, is just noted.
        if (message.type !== "observation") return;
        waiting = false;
        const arrived = performance.now();
        trips.add(arrived - sentAt);
        longTrips.add(arrived - sentAt);
        answers.add(arrived);
        answered += 1;
        setRoundTrip(trips.median());
        setPace({
          rate: answers.rate(),
          roundTrip: { median: longTrips.median(), p95: longTrips.percentile(0.95) },
          answers: answered,
        });
        const seen = readObservation(message);
        const changes = trackingNotes(previous, seen);
        if (previous?.session_id !== seen.session_id) setNotes(changes);
        else if (changes.length > 0) setNotes((now) => [...now, ...changes].slice(-KEPT_NOTES));
        previous = seen;
        for (const [name, recent] of Object.entries(parts)) {
          const ms = seen.metrics[name as keyof PartCosts];
          if (ms !== undefined) recent.add(ms);
        }
        setCosts({
          tracking_ms: parts.tracking_ms.mean(),
          pose_ms: parts.pose_ms.mean(),
          face_ms: parts.face_ms.mean(),
          interaction_ms: parts.interaction_ms.mean(),
        });
        if (seen.session_id) {
          const id = seen.session_id;
          setSession((now) => (now?.id === id ? now : { id, source: seen.source }));
        }
        // Kept for one session at a time: a new session starts afresh.
        if (seen.events.length > 0)
          setEvents((now) =>
            [...now.filter((e) => e.session_id === seen.session_id), ...seen.events].slice(
              -KEPT_EVENTS,
            ),
          );
        // An answer to a frame sent before pausing is no longer what is in view.
        if (status.current === "active") setObservation(seen);
        const rest = Math.max(0, 1000 / MAX_RATE - (performance.now() - sentAt));
        timer = setTimeout(send, rest);
      };
      socket.onclose = (event) => {
        if (stopped) return;
        clearTimeout(timer);
        answers.clear(); // the pace after reconnecting is measured afresh
        setObservation(null); // nothing is in view until the backend answers again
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
      setPace(NO_PACE);
      setError(null);
    };
  }, [video, running, cameraId, source]);

  // Pausing, or losing the picture, stops frames and tells the backend why.
  const now: CameraStatus = paused ? "paused" : available ? "active" : "disconnected";
  // What was in view before is out of date once that changes, either way.
  const [shownWhile, setShownWhile] = useState(now);
  if (shownWhile !== now) {
    setShownWhile(now);
    setObservation(null);
  }
  useEffect(() => {
    sending.current = now === "active";
    if (status.current === now) return;
    status.current = now;
    const socket = socketRef.current;
    if (socket?.readyState === WebSocket.OPEN) socket.send(JSON.stringify({ camera_status: now }));
    if (now === "active") sendFrame.current();
  }, [now]);

  // Asking for skeletons, or no longer, takes effect from the next answer.
  useEffect(() => {
    if (wantSkeleton.current === skeleton) return;
    wantSkeleton.current = skeleton;
    const socket = socketRef.current;
    if (socket?.readyState === WebSocket.OPEN)
      socket.send(JSON.stringify({ options: { skeleton } }));
  }, [skeleton]);

  return {
    observation,
    connection,
    error,
    roundTrip,
    pace,
    costs,
    cameraStatus: now,
    events,
    notes,
    session,
  };
}
