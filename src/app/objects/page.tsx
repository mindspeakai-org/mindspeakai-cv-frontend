"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { CameraView } from "@/components/camera-view";
import { FileView } from "@/components/file-view";
import { Button, ErrorNote, Field, PageTitle, Toggle, inputStyle } from "@/components/ui";
import { Controls, StatusLine } from "@/components/watch-controls";
import { useKinds } from "@/lib/api";
import {
  foremost,
  ofJudged,
  ofThing,
  slotOf,
  type FeedbackDetails,
  type Slot,
  type Trial,
} from "@/lib/inspector";
import {
  ALL_PATHS,
  MONITORING_ELSEWHERE,
  type Judged,
  type Observation,
  type TrackedThing,
  type Way,
} from "@/lib/scene";
import { CAMERA_QUALITIES, useCamera, type CameraQuality } from "@/lib/use-camera";
import { longestFor, useCaptureRate, useMonitor } from "@/lib/use-monitor";
import { useWakeLock } from "@/lib/use-wake-lock";
import { Candidates } from "./candidates";
import { Crops, cutOut, type Shot } from "./crops";
import { Feedback, type Judging } from "./feedback";
import { InspectorOverlay, type Showing } from "./overlay";
import { Performance } from "./performance";
import { Recognised } from "./recognised";
import { GuidedTest } from "./guided-test";

const FILE = "file"; // the choice of a video or photo instead of a camera
const STILL_RATE = 4; // times a second that a photo is looked at
const WAYS: [Way, string, string][] = [
  ["both", "Both, as Monitor does", "All of the picture, and closer looks where they are due."],
  ["whole", "Whole picture only", "The whole picture at once, with no closer looks."],
  ["hands", "Closer looks only", "Things count only where a closer look found them."],
];
const SHOWING: [Showing, string, string][] = [
  ["confirmed", "Confirmed objects", "Only what the system believes is there."],
  ["raw", "Everything detected", "Every detection, also those it left out, with the detector's own names."],
];

export default function ObjectInspector() {
  return (
    <>
      <PageTitle hint="Hold objects up to the camera and see what each part of the recognition makes of them: what was detected, where, how surely, and why it was shown or left out. It works just as Monitor does, but tells more and keeps nothing. Pictures are analysed in memory on the computer running the demo and never saved.">
        Object Inspector
      </PageTitle>
      <Inspector />
    </>
  );
}

function Inspector() {
  const [running, setRunning] = useState(false);
  const [paused, setPaused] = useState(false);
  const [choice, setChoice] = useState(""); // a camera's id, "" for the usual one, or FILE
  const [file, setFile] = useState<{ url: string; still: boolean } | null>(null);
  const [finished, setFinished] = useState(false);
  const [quality, setQuality] = useState<CameraQuality>("auto");
  const [way, setWay] = useState<Way>("both");
  const [showing, setShowing] = useState<Showing>("confirmed");
  const [people, setPeople] = useState(false);
  const [boundaries, setBoundaries] = useState(true);
  const [analysed, setAnalysed] = useState(false); // show the picture that the boxes are about
  const [takeOver, setTakeOver] = useState(false);
  const [chosen, setChosen] = useState<number | null>(null); // a track to present
  const [judging, setJudging] = useState<Judging | null>(null);
  // From the latest answer. Kept while paused, so there is time to look at it
  const [latest, setLatest] = useState<Observation | null>(null);
  const [shots, setShots] = useState<Partial<Record<Slot, Shot>>>({});
  const [looks, setLooks] = useState(0);
  const cameraPicture = useRef<HTMLVideoElement>(null);
  const filePicture = useRef<HTMLVideoElement | HTMLImageElement>(null);
  const frozenRef = useRef<HTMLCanvasElement>(null); // the picture last analysed
  const trialRef = useRef<Trial | null>(null);
  const { data: known } = useKinds();
  const kinds = known?.kinds ?? [];

  const fromFile = choice === FILE;
  const still = fromFile && (file?.still ?? false);
  const picture = fromFile ? filePicture : cameraPicture;
  const camera = useCamera({
    enabled: running && !fromFile,
    deviceId: choice && !fromFile ? choice : undefined,
    quality,
  });
  const cameraLost = ["disconnected", "blocked", "unavailable"].includes(camera.state);

  /** The canvas still holds the very frame this answer is about, so crops are cut out of it. */
  const onAnswer = useCallback((seen: Observation, frame: HTMLCanvasElement) => {
    setLatest(seen);
    const shown = frozenRef.current;
    if (shown) {
      shown.width = frame.width;
      shown.height = frame.height;
      shown.getContext("2d")?.drawImage(frame, 0, 0);
    }
    const crops = seen.inspection?.crops ?? [];
    if (crops.length > 0) {
      const taken = crops.map((crop) => [
        slotOf(crop),
        { crop, picture: cutOut(frame, crop.bbox), at: seen.timestamp_ms, frame: seen.frame_id },
      ]);
      setShots((now) => ({ ...now, ...Object.fromEntries(taken) }));
      setLooks((now) => now + crops.length);
    }
    trialRef.current?.add(seen);
  }, []);

  const monitor = useMonitor({
    video: picture,
    running: running && (!fromFile || file !== null),
    paused,
    available: fromFile ? file !== null : !cameraLost,
    cameraId: fromFile ? "video" : "browser",
    source: fromFile ? "video" : "camera",
    skeleton: people,
    diagnosis: false,
    paths: ALL_PATHS,
    longest: fromFile ? undefined : longestFor(quality),
    maxRate: still ? STILL_RATE : undefined,
    inspect: { way, takeOver, onAnswer },
  });
  const captured = useCaptureRate(
    fromFile ? null : cameraPicture,
    running && camera.stream !== null,
  );
  useWakeLock(running && !paused);

  // Forget the file when another is chosen or the page is left.
  useEffect(
    () => () => {
      if (file) URL.revokeObjectURL(file.url);
    },
    [file],
  );
  // A video plays while it is inspected, from the start each time.
  useEffect(() => {
    const element = filePicture.current;
    if (!fromFile || !(element instanceof HTMLVideoElement) || !file) return;
    if (running && !paused) void element.play().catch(() => {});
    else element.pause();
    if (!running) element.currentTime = 0;
  }, [fromFile, file, running, paused]);

  function clear() {
    setLatest(null);
    setShots({});
    setLooks(0);
    setChosen(null);
  }
  function start() {
    clear();
    setPaused(false);
    setFinished(false);
    setTakeOver(false);
    setRunning(true);
  }
  function stop() {
    clear();
    setRunning(false);
    setPaused(false);
  }

  const live = running && monitor.connection === "live" && monitor.cameraStatus === "active";
  const view = !running ? null : paused ? latest : live ? monitor.observation : null;
  const mirrored = !fromFile && camera.facing === "user";
  const result = view && foremost(view, kinds, chosen);

  const judgeThing = (thing: TrackedThing) =>
    view && judge(thing.category, ofThing(thing, view));
  const judgeFound = (found: Judged) =>
    view && judge(found.names[0][0], ofJudged(found, view));
  function judge(predicted: string, details: FeedbackDetails) {
    setJudging({ predicted, details });
    document.getElementById("feedback")?.scrollIntoView({ block: "nearest" });
  }

  const layers = view && (
    <InspectorOverlay
      seen={view}
      kinds={kinds}
      showing={showing}
      people={people}
      shots={boundaries ? shots : {}}
      mirrored={mirrored}
      result={result}
    />
  );
  const frozen = (
    <canvas
      ref={frozenRef}
      hidden={!view || !(paused || analysed)}
      aria-label="The picture last analysed"
      data-testid="analysed-picture"
      className={`absolute inset-0 size-full ${mirrored ? "-scale-x-100" : ""}`}
    />
  );

  return (
    <div className="grid gap-6 lg:grid-cols-[1fr_22rem]">
      <div className="min-w-0">
        <Controls
          start="Start inspecting"
          running={running}
          paused={paused}
          canStart={!fromFile || file !== null}
          onStart={start}
          onPause={() => setPaused((now) => !now)}
          onStop={stop}
        >
          <Field label="Look at">
            <select
              className={inputStyle}
              value={choice}
              onChange={(event) => {
                stop();
                setChoice(event.target.value);
              }}
            >
              <option value="">{camera.devices.length > 1 ? "Usual camera" : "Camera"}</option>
              {camera.devices.length > 1 &&
                camera.devices.map((device) => (
                  <option key={device.id} value={device.id}>
                    {device.label}
                  </option>
                ))}
              <option value={FILE}>A video or photo</option>
            </select>
          </Field>
          {fromFile ? (
            <Field label="File">
              <input
                type="file"
                accept="video/*,image/*"
                className="block w-full text-sm file:mr-3 file:h-10 file:rounded-md file:border file:border-line file:bg-panel file:px-3 file:text-ink"
                onChange={(event) => {
                  const file = event.target.files?.[0];
                  stop();
                  setFinished(false);
                  setFile(
                    file
                      ? { url: URL.createObjectURL(file), still: file.type.startsWith("image/") }
                      : null,
                  );
                }}
              />
            </Field>
          ) : (
            <Field label="Picture">
              <select
                className={inputStyle}
                value={quality}
                onChange={(event) => setQuality(event.target.value as CameraQuality)}
              >
                {CAMERA_QUALITIES.map(([value, name]) => (
                  <option key={value} value={value}>
                    {name}
                  </option>
                ))}
              </select>
            </Field>
          )}
        </Controls>

        <StatusLine
          idle="Not inspecting. The camera is off."
          active="Inspecting. Pictures are being analysed, and not kept."
          running={running}
          paused={paused}
          connection={monitor.connection}
          camera={fromFile ? (file ? "on" : "off") : camera.state}
          finished={fromFile && !still && finished}
        />
        {monitor.closed === MONITORING_ELSEWHERE ? (
          <div role="alert" className="mt-3 rounded-md border border-warn bg-panel p-4 text-sm">
            <p>
              A camera is being monitored in another window. Only one can be watched at a time, so
              inspecting here would end that.
            </p>
            <div className="mt-3 flex gap-2">
              <Button look="primary" onClick={() => setTakeOver(true)}>
                End monitoring and inspect here
              </Button>
              <Button onClick={stop}>Leave it</Button>
            </div>
          </div>
        ) : (
          <ErrorNote error={monitor.error} />
        )}

        <div className="mt-3">
          {fromFile ? (
            <FileView
              pictureRef={filePicture}
              url={file?.url ?? null}
              still={still}
              label={still ? "Photo being inspected" : "Video being inspected"}
              idle="Choose a video or a photo. It stays on this computer."
              onEnded={() => setFinished(true)}
            >
              {frozen}
              {layers}
            </FileView>
          ) : (
            <CameraView
              camera={camera}
              video={cameraPicture}
              idle="Press Start to turn the camera on. Nothing is analysed until you do."
            >
              {() => (
                <>
                  {frozen}
                  {layers}
                </>
              )}
            </CameraView>
          )}
        </div>
        {paused && latest && (
          <p className="mt-2 text-sm text-muted">
            Paused at the picture last analysed. Everything below is about that one.
          </p>
        )}

        <div className="mt-4 grid gap-4 sm:grid-cols-2">
          <Choice name="way" legend="Find objects with" options={WAYS} value={way} onChange={setWay} />
          <Choice
            name="showing"
            legend="Show"
            options={SHOWING}
            value={showing}
            onChange={setShowing}
          />
        </div>
        <div className="mt-2 flex flex-wrap items-center gap-x-5 gap-y-2 text-sm">
          <Toggle checked={people} onChange={setPeople}>
            People and skeletons
          </Toggle>
          <Toggle checked={boundaries} onChange={setBoundaries}>
            Where it looked closer
          </Toggle>
          <Toggle checked={analysed} onChange={setAnalysed}>
            Show the picture as analysed
          </Toggle>
          <Button onClick={monitor.look} disabled={!live || way === "whole"}>
            Look closer now
          </Button>
        </div>

        <Candidates
          seen={view}
          kinds={kinds}
          chosen={chosen}
          onChoose={setChosen}
          onJudgeThing={judgeThing}
          onJudgeFound={judgeFound}
        />
        <Crops shots={shots} seen={view} kinds={kinds} />
      </div>

      <aside className="space-y-8">
        <Recognised result={result} kinds={kinds} seen={view} />
        <GuidedTest
          known={known}
          ready={live && view !== null}
          seen={view}
          trialRef={trialRef}
        />
        <Performance
          seen={view}
          captured={captured}
          format={fromFile ? null : camera.format}
          sending={running ? monitor.sending : null}
          pace={monitor.pace}
          costs={monitor.costs}
          looks={looks}
        />
      </aside>
      <div className="min-w-0 lg:col-span-2">
        <Feedback judging={judging} onDone={() => setJudging(null)} kinds={kinds} />
      </div>
    </div>
  );
}

function Choice<Value extends string>({
  name,
  legend,
  options,
  value,
  onChange,
}: {
  name: string;
  legend: string;
  options: [Value, string, string][];
  value: Value;
  onChange: (value: Value) => void;
}) {
  return (
    <fieldset className="text-sm">
      <legend className="font-semibold">{legend}</legend>
      {options.map(([option, title, hint]) => (
        <label key={option} className="flex min-h-11 items-start gap-2 py-1.5">
          <input
            type="radio"
            name={name}
            className="mt-0.5 size-4 shrink-0 accent-accent"
            checked={option === value}
            onChange={() => onChange(option)}
          />
          <span>
            {title}
            <span className="block text-xs text-muted">{hint}</span>
          </span>
        </label>
      ))}
    </fieldset>
  );
}
