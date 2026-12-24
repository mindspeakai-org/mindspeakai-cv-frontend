import { useCallback, useEffect, useRef, useState, type RefObject } from "react";
import { monitorUrl } from "./api";
import type { CameraQuality } from "./use-camera";
import {
  CLOSED,
  Costs,
  NO_COSTS,
  Recent,
  readObservation,
  retryDelay,
  type CameraStatus,
  type MonitorEvent,
  type MonitorMessage,
  type Observation,
  type Options,
  type PartCosts,
  type Paths,
  type Way,
} from "./scene";
import { AnswerRate, KEPT_NOTES, trackingNotes, type TrackingNote } from "./validation";

const MAX_RATE = 15; // frames a second; people and objects don't need more
// Pixels along the longer side: at 640 a face across a room is too small. The backend takes up to
// 1920, which costs time in every frame and helps only what is small (OBJECT_RECOGNITION.md)
const LONGEST = 1280;
const JPEG_QUALITY = 0.8;
/** More than usual only when a 1080p picture is asked for: every frame then takes longer. */
export const longestFor = (quality: CameraQuality) => (quality === "1080p" ? 1920 : LONGEST);
const KEPT_EVENTS = 500; // as many as the backend keeps of a session's history

/** How quickly answers come back, as measured in the browser. */
export type Pace = {
  rate: number | null; // answers a second, over the last few seconds
  roundTrip: { median: number | null; p95: number | null }; // ms, over the last 100 answers
  answers: number; // since starting
};

const NO_PACE: Pace = { rate: null, roundTrip: { median: null, p95: null }, answers: 0 };

/** What becomes of a picture on its way to the backend. Times are medians over the last answers. */
export type Sending = {
  source: [width: number, height: number]; // as the camera or video gives it
  sent: [width: number, height: number]; // and as sent, never enlarged
  quality: number; // of the JPEG, 0 to 1
  bytes: number;
  encoding: number; // ms to shrink and compress it
  wire: number; // ms from sending it to its answer: there, analysing, and back
  latency: number; // ms from taking the picture to its answer
  sentRate: number | null; // frames sent a second
  takenAt: number; // when the latest answered one was taken, by performance.now()
};

/** off: not started. live: frames are being analysed. ended: stopped for a reason in `error`. */
export type Connection = "off" | "connecting" | "live" | "reconnecting" | "ended";

/** For the Object Inspector. */
export type Inspecting = {
  way: Way;
  takeOver: boolean; // end monitoring that is going on elsewhere
  /** Called with each answer while `frame` still holds the very picture it is about. */
  onAnswer: (seen: Observation, frame: HTMLCanvasElement) => void;
};

export type MonitorOptions = {
  video: RefObject<HTMLVideoElement | HTMLImageElement | null>;
  running: boolean; // connected and sending, unless paused or the picture is missing
  paused: boolean;
  available: boolean; // the camera or video is there to send from
  cameraId: string;
  source: Observation["source"];
  skeleton: boolean; // ask for body points, which make each answer larger
  diagnosis: boolean; // and for what each way of recognising makes of people
  paths: Paths; // the ways to use; keep the same object until one is switched
  longest?: number; // pixels along the longer side of what is sent
  maxRate?: number; // frames a second at most
  inspect?: Inspecting;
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
  diagnosis,
  paths,
  longest = LONGEST,
  maxRate = MAX_RATE,
  inspect,
}: MonitorOptions) {
  const [observation, setObservation] = useState<Observation | null>(null);
  const [connection, setConnection] = useState<Connection>("off");
  const [error, setError] = useState<string | null>(null);
  const [closed, setClosed] = useState<number | null>(null); // the code it ended with
  const [measured, setMeasured] = useState<Sending | null>(null);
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
  const way = inspect?.way;
  const inspecting = inspect ? (inspect.takeOver ? "takeover" : "inspect") : false;
  const wanted = useRef<object>(asked({ skeleton, diagnosis, paths }, way));
  const onAnswer = useRef(inspect?.onAnswer);
  useEffect(() => {
    onAnswer.current = inspect?.onAnswer;
  });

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
    const spent = new Costs();
    const encodings = new Recent();
    const wires = new Recent();
    const sends = new AnswerRate();
    let sent = { source: [0, 0], sent: [0, 0], bytes: 0 } as Pick<
      Sending,
      "source" | "sent" | "bytes"
    >;
    let wiredAt = 0;
    const canvas = document.createElement("canvas");

    async function send() {
      clearTimeout(timer);
      const picture = video.current;
      if (stopped || waiting || !sending.current || socket.readyState !== WebSocket.OPEN) return;
      const [width, height] = sizeOf(picture);
      // A photo is sent again and again, as a camera that doesn't move would see it
      const videoTime =
        picture instanceof HTMLVideoElement ? picture.currentTime : performance.now() / 1000;
      if (!picture || !width || (source === "video" && videoTime === lastVideoTime)) {
        timer = setTimeout(send, 100); // no picture yet, or a video that hasn't moved on
        return;
      }
      waiting = true;
      sentAt = performance.now();
      lastVideoTime = videoTime;
      const time = source === "video" ? videoTime * 1000 : performance.timeOrigin + sentAt;
      const scale = Math.min(1, longest / Math.max(width, height));
      canvas.width = Math.round(width * scale);
      canvas.height = Math.round(height * scale);
      canvas.getContext("2d")?.drawImage(picture, 0, 0, canvas.width, canvas.height);
      const jpeg = await new Promise<Blob | null>((done) =>
        canvas.toBlob(done, "image/jpeg", JPEG_QUALITY),
      );
      if (stopped || !jpeg || socket.readyState !== WebSocket.OPEN) {
        waiting = false;
        return;
      }
      const header = new DataView(new ArrayBuffer(8));
      header.setFloat64(0, time, true);
      wiredAt = performance.now();
      encodings.add(wiredAt - sentAt);
      sends.add(wiredAt);
      sent = { source: [width, height], sent: [canvas.width, canvas.height], bytes: jpeg.size };
      socket.send(new Blob([header.buffer, jpeg]));
    }
    sendFrame.current = () => void send();

    function connect() {
      setConnection(attempt === 0 ? "connecting" : "reconnecting");
      socket = new WebSocket(monitorUrl(cameraId, source, inspecting));
      socketRef.current = socket;
      waiting = false;

      socket.onopen = () => {
        attempt = 0;
        setError(null);
        setClosed(null);
        setConnection("live");
        if (status.current !== "active") socket.send(JSON.stringify({ camera_status: status.current }));
        socket.send(JSON.stringify({ options: wanted.current }));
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
        wires.add(arrived - wiredAt);
        longTrips.add(arrived - sentAt);
        answers.add(arrived);
        answered += 1;
        setRoundTrip(trips.median());
        setPace({
          rate: answers.rate(),
          roundTrip: { median: longTrips.median(), p95: longTrips.percentile(0.95) },
          answers: answered,
        });
        setMeasured({
          ...sent,
          quality: JPEG_QUALITY,
          encoding: encodings.median() ?? 0,
          wire: wires.median() ?? 0,
          latency: trips.median() ?? 0,
          sentRate: sends.rate(),
          takenAt: sentAt,
        });
        const seen = readObservation(message);
        onAnswer.current?.(seen, canvas); // before the next picture is drawn over this one
        const changes = trackingNotes(previous, seen);
        if (previous?.session_id !== seen.session_id) setNotes(changes);
        else if (changes.length > 0) setNotes((now) => [...now, ...changes].slice(-KEPT_NOTES));
        previous = seen;
        setCosts(spent.add(seen.metrics));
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
        const rest = Math.max(0, 1000 / maxRate - (performance.now() - sentAt));
        timer = setTimeout(send, rest);
      };
      socket.onclose = (event) => {
        if (stopped) return;
        clearTimeout(timer);
        answers.clear(); // the pace after reconnecting is measured afresh
        setObservation(null); // nothing is in view until the backend answers again
        const known = CLOSED[event.code];
        if (known && !known.retry) {
          setClosed(event.code);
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
      setMeasured(null);
      setClosed(null);
      setError(null);
    };
  }, [video, running, cameraId, source, inspecting, longest, maxRate]);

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

  // Asking for more, or less, takes effect from the next answer.
  useEffect(() => {
    const now = asked({ skeleton, diagnosis, paths }, way);
    if (JSON.stringify(now) === JSON.stringify(wanted.current)) return;
    wanted.current = now;
    const socket = socketRef.current;
    if (socket?.readyState === WebSocket.OPEN) socket.send(JSON.stringify({ options: now }));
  }, [skeleton, diagnosis, paths, way]);

  /** For the Object Inspector: have everything looked at closer now. */
  const look = useCallback(() => {
    const socket = socketRef.current;
    if (socket?.readyState === WebSocket.OPEN) socket.send(JSON.stringify({ look: true }));
  }, []);

  return {
    observation,
    connection,
    error,
    closed,
    look,
    sending: measured,
    roundTrip,
    pace,
    costs,
    cameraStatus: now,
    events,
    notes,
    session,
  };
}

/** What to ask for: monitoring and the Object Inspector have different switches. */
const asked = ({ skeleton, diagnosis, paths }: Options, way: Way | undefined) =>
  way ? { skeleton, way } : { skeleton, diagnosis, paths };

/** Of the picture itself, whatever size it is shown at. 0 by 0 while there is none. */
function sizeOf(picture: HTMLVideoElement | HTMLImageElement | null): [number, number] {
  if (picture instanceof HTMLVideoElement) return [picture.videoWidth, picture.videoHeight];
  return [picture?.naturalWidth ?? 0, picture?.naturalHeight ?? 0];
}

/** How many pictures a second a camera really gives, which is fewer in the dark. */
export function useCaptureRate(
  video: RefObject<HTMLVideoElement | null> | null,
  running: boolean,
): number | null {
  const [rate, setRate] = useState<number | null>(null);
  useEffect(() => {
    const element = video?.current;
    if (!running || !element?.requestVideoFrameCallback) return;
    let first: { at: number; frames: number } | null = null;
    let callback = 0;
    const count = (at: number, { presentedFrames: frames }: VideoFrameCallbackMetadata) => {
      first ??= { at, frames };
      if (at - first.at >= 1000) {
        setRate(((frames - first.frames) * 1000) / (at - first.at));
        first = { at, frames };
      }
      callback = element.requestVideoFrameCallback(count);
    };
    callback = element.requestVideoFrameCallback(count);
    return () => {
      element.cancelVideoFrameCallback(callback);
      setRate(null);
    };
  }, [video, running]);
  return rate;
}
