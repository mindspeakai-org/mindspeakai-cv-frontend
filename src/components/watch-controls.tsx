"use client";

import type { ReactNode } from "react";
import { Button } from "@/components/ui";
import type { CameraState } from "@/lib/use-camera";
import type { Connection } from "@/lib/use-monitor";

export function Controls({
  start,
  running,
  paused,
  canStart,
  onStart,
  onPause,
  onStop,
  children,
}: {
  start: string; // what the button that starts it says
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
            {start}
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
export function StatusLine({
  running,
  paused,
  connection,
  camera,
  finished,
  idle = "Not monitoring. The camera is off.",
  active = "Monitoring. Frames are being analysed.",
}: {
  idle?: string;
  active?: string;
  running: boolean;
  paused: boolean;
  connection: Connection;
  camera: CameraState;
  finished: boolean; // the video has played to its end
}) {
  let text = idle;
  let live = false;
  if (running && paused) text = "Paused. Nothing is being analysed.";
  else if (running && finished) text = "Video finished. What is shown is its last frame.";
  else if (running && camera === "disconnected")
    text = "The camera was disconnected. Waiting for it…";
  else if (running && (camera === "blocked" || camera === "unavailable"))
    text = "No camera to watch.";
  else if (running && connection === "reconnecting") text = "Reconnecting to the backend…";
  else if (running && connection === "ended") text = "Stopped.";
  else if (running && connection === "live") {
    text = active;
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
