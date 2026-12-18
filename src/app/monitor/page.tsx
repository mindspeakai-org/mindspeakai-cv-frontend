"use client";

import { useEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import { CameraView } from "@/components/camera-view";
import { COLOURS, DetectionOverlay } from "@/components/detection-overlay";
import { Button, ErrorNote, Field, PageTitle, inputStyle } from "@/components/ui";
import { useMonitorStatus } from "@/lib/api";
import { CATEGORIES, countLabels, type Category, type Observation } from "@/lib/scene";
import { useCamera, type CameraState } from "@/lib/use-camera";
import { useMonitor, type Connection } from "@/lib/use-monitor";
import { useWakeLock } from "@/lib/use-wake-lock";

const FILE = "file"; // the choice of a video file instead of a camera
const NAMES: Record<Category, string> = { people: "People", objects: "Objects", pets: "Pets" };
const CONNECTIONS: Record<Connection, string> = {
  off: "Not connected",
  connecting: "Connecting",
  live: "Connected",
  reconnecting: "Reconnecting",
  ended: "Disconnected",
};
const CAMERA_STATES: Record<CameraState, string> = {
  off: "Off",
  starting: "Starting",
  on: "On",
  blocked: "Blocked",
  unavailable: "Not found",
  disconnected: "Disconnected",
};

export default function Monitor() {
  return (
    <>
      <PageTitle hint="Finds people, household objects and pets in view. It needs no training or enrolled faces. Frames are analysed in memory on the computer running the demo, and never saved.">
        Monitor
      </PageTitle>
      <Watcher />
    </>
  );
}

function Watcher() {
  const [running, setRunning] = useState(false);
  const [paused, setPaused] = useState(false);
  const [choice, setChoice] = useState(""); // a camera's id, "" for the usual one, or FILE
  const [file, setFile] = useState<{ url: string; name: string } | null>(null);
  const [finished, setFinished] = useState(false);
  const [boxes, setBoxes] = useState(true);
  const [confidence, setConfidence] = useState(false);
  const [shown, setShown] = useState<Record<Category, boolean>>({
    people: true,
    objects: true,
    pets: true,
  });
  const video = useRef<HTMLVideoElement>(null);

  const fromFile = choice === FILE;
  const camera = useCamera({
    enabled: running && !fromFile,
    deviceId: choice && !fromFile ? choice : undefined,
  });
  // Lost, refused or missing. A camera that is off or starting hasn't failed.
  const cameraLost = ["disconnected", "blocked", "unavailable"].includes(camera.state);
  const available = fromFile ? file !== null : !cameraLost;
  const monitor = useMonitor({
    video,
    running: running && (!fromFile || file !== null),
    paused,
    available,
    cameraId: fromFile ? "video" : "browser",
    source: fromFile ? "video" : "camera",
  });
  const { data: status, mutate: refreshStatus } = useMonitorStatus();
  const loaded = monitor.observation !== null;
  useEffect(() => {
    if (loaded) void refreshStatus();
  }, [loaded, refreshStatus]);
  useWakeLock(running && !paused);

  // Forget the video file when another is chosen or the page is left.
  useEffect(
    () => () => {
      if (file) URL.revokeObjectURL(file.url);
    },
    [file],
  );

  // A video plays while monitoring, from the start each time.
  useEffect(() => {
    const element = video.current;
    if (!fromFile || !element || !file) return;
    if (running && !paused) void element.play().catch(() => {});
    else element.pause();
    if (!running) element.currentTime = 0;
  }, [fromFile, file, running, paused]);

  function start() {
    setPaused(false);
    setFinished(false);
    setRunning(true);
  }

  function stop() {
    setRunning(false);
    setPaused(false);
  }

  const seen = running && !paused ? monitor.observation : null;
  const mirrored = !fromFile && camera.facing === "user";

  return (
    <div className="grid gap-6 lg:grid-cols-[1fr_20rem]">
      <div className="min-w-0">
        <Controls
          running={running}
          paused={paused}
          canStart={!fromFile || file !== null}
          onStart={start}
          onPause={() => setPaused((now) => !now)}
          onStop={stop}
        >
          <Field label="Watch">
            <select
              className={inputStyle}
              value={choice}
              onChange={(event) => setChoice(event.target.value)}
            >
              <option value="">{camera.devices.length > 1 ? "Usual camera" : "Camera"}</option>
              {camera.devices.length > 1 &&
                camera.devices.map((device) => (
                  <option key={device.id} value={device.id}>
                    {device.label}
                  </option>
                ))}
              <option value={FILE}>A video file</option>
            </select>
          </Field>
          {fromFile && (
            <Field label="Video">
              <input
                type="file"
                accept="video/*"
                className="block w-full text-sm file:mr-3 file:h-10 file:rounded-md file:border file:border-line file:bg-panel file:px-3 file:text-ink"
                onChange={(event) => {
                  const chosen = event.target.files?.[0];
                  stop();
                  setFinished(false);
                  setFile(chosen ? { url: URL.createObjectURL(chosen), name: chosen.name } : null);
                }}
              />
            </Field>
          )}
        </Controls>

        <StatusLine
          running={running}
          paused={paused}
          connection={monitor.connection}
          camera={fromFile ? (file ? "on" : "off") : camera.state}
        />

        <div className="mt-3">
          {fromFile ? (
            <FileView video={video} url={file?.url ?? null} onEnded={() => setFinished(true)}>
              {seen && boxes && (
                <DetectionOverlay
                  observation={seen}
                  shown={shown}
                  confidence={confidence}
                  mirrored={false}
                />
              )}
            </FileView>
          ) : (
            <CameraView
              camera={camera}
              video={video}
              idle="Press Start to turn the camera on. Nothing is analysed until you do."
            >
              {() =>
                seen &&
                boxes && (
                  <DetectionOverlay
                    observation={seen}
                    shown={shown}
                    confidence={confidence}
                    mirrored={mirrored}
                  />
                )
              }
            </CameraView>
          )}
        </div>
        {finished && running && (
          <p className="mt-3 text-sm text-muted">
            The video has finished. Stop, then start again to replay it.
          </p>
        )}
        <ErrorNote error={monitor.error} />

        <fieldset className="mt-4 flex flex-wrap items-center gap-x-5 gap-y-2 text-sm">
          <legend className="sr-only">What to draw</legend>
          <Toggle checked={boxes} onChange={setBoxes}>
            Show boxes
          </Toggle>
          <Toggle checked={confidence} onChange={setConfidence} disabled={!boxes}>
            Show confidence
          </Toggle>
          {CATEGORIES.map((category) => (
            <Toggle
              key={category}
              checked={shown[category]}
              disabled={!boxes}
              onChange={(on) => setShown((now) => ({ ...now, [category]: on }))}
            >
              <Swatch category={category} />
              {NAMES[category]}
            </Toggle>
          ))}
        </fieldset>
      </div>

      <aside className="space-y-8">
        <InView observation={seen} />
        <Health
          observation={seen}
          roundTrip={running ? monitor.roundTrip : null}
          camera={
            fromFile
              ? file
                ? file.name
                : "No video chosen"
              : paused && camera.state === "on"
                ? "On, paused"
                : CAMERA_STATES[camera.state]
          }
          connection={monitor.connection}
          detector={status?.detector ?? null}
        />
      </aside>
    </div>
  );
}

function Controls({
  running,
  paused,
  canStart,
  onStart,
  onPause,
  onStop,
  children,
}: {
  running: boolean;
  paused: boolean;
  canStart: boolean;
  onStart: () => void;
  onPause: () => void;
  onStop: () => void;
  children: ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-end gap-3">
      <div className="grid min-w-48 flex-1 gap-3 sm:max-w-md sm:grid-cols-2">{children}</div>
      <div className="flex gap-2">
        {!running ? (
          <Button look="primary" onClick={onStart} disabled={!canStart}>
            Start monitoring
          </Button>
        ) : (
          <>
            <Button onClick={onPause} aria-pressed={paused}>
              {paused ? "Resume" : "Pause"}
            </Button>
            <Button look="danger" onClick={onStop}>
              Stop
            </Button>
          </>
        )}
      </div>
    </div>
  );
}

/** Always says whether anything is being analysed, so nobody is watched without knowing. */
function StatusLine({
  running,
  paused,
  connection,
  camera,
}: {
  running: boolean;
  paused: boolean;
  connection: Connection;
  camera: CameraState;
}) {
  let text = "Not monitoring. The camera is off.";
  let live = false;
  if (running && paused) text = "Paused. Nothing is being analysed.";
  else if (running && camera === "disconnected")
    text = "The camera was disconnected. Waiting for it…";
  else if (running && (camera === "blocked" || camera === "unavailable"))
    text = "No camera to watch.";
  else if (running && connection === "reconnecting") text = "Reconnecting to the backend…";
  else if (running && connection === "ended") text = "Stopped.";
  else if (running && connection === "live") {
    text = "Monitoring. Frames are being analysed.";
    live = true;
  } else if (running) text = "Starting…";

  return (
    <p role="status" className="mt-4 flex items-center gap-2 text-sm font-medium">
      <span
        aria-hidden
        className={`size-2.5 shrink-0 rounded-full ${live ? "animate-pulse bg-bad" : "bg-muted"}`}
      />
      {text}
    </p>
  );
}

function FileView({
  video,
  url,
  onEnded,
  children,
}: {
  video: RefObject<HTMLVideoElement | null>;
  url: string | null;
  onEnded: () => void;
  children?: ReactNode;
}) {
  const [shape, setShape] = useState(16 / 9);
  return (
    <div
      className="relative mx-auto overflow-hidden rounded-md bg-black"
      style={{ aspectRatio: shape, width: `min(100%, calc(70svh * ${shape}))` }}
    >
      {url ? (
        <video
          ref={video}
          src={url}
          muted
          playsInline
          aria-label="Video being monitored"
          onEnded={onEnded}
          onResize={(e) => {
            const { videoWidth, videoHeight } = e.currentTarget;
            if (videoWidth && videoHeight) setShape(videoWidth / videoHeight);
          }}
          className="size-full object-contain"
        />
      ) : (
        <p className="absolute inset-0 grid place-items-center p-6 text-center text-white">
          Choose a video. It stays on this computer and is analysed like a camera.
        </p>
      )}
      {children}
    </div>
  );
}

function InView({ observation }: { observation: Observation | null }) {
  const kinds = observation ? countLabels(observation.objects) : [];
  return (
    <section>
      <h2 className="font-semibold">In view</h2>
      <dl className="mt-3 grid grid-cols-3 gap-2">
        {CATEGORIES.map((category) => (
          <div key={category} className="rounded-md border border-line bg-panel px-3 py-2">
            <dt className="flex items-center gap-1.5 text-sm text-muted">
              <Swatch category={category} />
              {NAMES[category]}
            </dt>
            <dd className="text-3xl font-semibold tabular-nums" data-testid={`count-${category}`}>
              {observation ? observation[category].length : "–"}
            </dd>
          </div>
        ))}
      </dl>
      {observation && observation.people.length === 0 && (
        <p className="mt-2 text-sm text-muted">Nobody in view.</p>
      )}
      <h3 className="mt-5 text-sm font-semibold">Objects</h3>
      {kinds.length === 0 ? (
        <p className="mt-1 text-sm text-muted">{observation ? "None found." : "Nothing yet."}</p>
      ) : (
        <ul className="mt-2 space-y-1 text-sm" data-testid="object-kinds">
          {kinds.map(([label, count]) => (
            <li key={label} className="flex justify-between gap-3">
              <span className="truncate">{label}</span>
              <span className="tabular-nums text-muted">{count}</span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function Health({
  observation,
  roundTrip,
  camera,
  connection,
  detector,
}: {
  observation: Observation | null;
  roundTrip: number | null;
  camera: string;
  connection: Connection;
  detector: { model: string; input_size: number } | null;
}) {
  const fps = observation?.metrics.processing_fps;
  const rows: [string, string][] = [
    ["Camera", camera],
    ["Backend", CONNECTIONS[connection]],
    ["Analysed", fps ? `${fps.toFixed(1)} frames a second` : "–"],
    ["Detection", observation ? `${Math.round(observation.metrics.inference_ms)} ms a frame` : "–"],
    ["Round trip", roundTrip !== null ? `${Math.round(roundTrip)} ms` : "–"],
    [
      "Detector",
      detector ? `${detector.model.replace("yolox_", "YOLOX-")}, ${detector.input_size} px` : "–",
    ],
  ];
  return (
    <section>
      <h2 className="font-semibold">Health</h2>
      <dl className="mt-2 space-y-1.5 text-sm">
        {rows.map(([name, value]) => (
          <div key={name} className="flex justify-between gap-3">
            <dt className="text-muted">{name}</dt>
            <dd
              className="truncate text-right tabular-nums"
              data-testid={`health-${name.toLowerCase().replace(" ", "-")}`}
            >
              {value}
            </dd>
          </div>
        ))}
      </dl>
      <p className="mt-3 text-xs text-muted">
        Round trip is from taking a frame to seeing its answer. Boxes are not kept from one frame
        to the next, so nobody is followed or identified.
      </p>
    </section>
  );
}

function Toggle({
  checked,
  onChange,
  disabled = false,
  children,
}: {
  checked: boolean;
  onChange: (on: boolean) => void;
  disabled?: boolean;
  children: ReactNode;
}) {
  return (
    <label className={`flex min-h-11 items-center gap-2 ${disabled ? "opacity-50" : ""}`}>
      <input
        type="checkbox"
        className="size-4 accent-accent"
        checked={checked}
        disabled={disabled}
        onChange={(event) => onChange(event.target.checked)}
      />
      {children}
    </label>
  );
}

function Swatch({ category }: { category: Category }) {
  return (
    <span
      aria-hidden
      className="inline-block size-2.5 rounded-sm"
      style={{ background: COLOURS[category] }}
    />
  );
}
