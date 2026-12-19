"use client";

import { useState, type PointerEvent } from "react";
import { Button, ErrorNote } from "@/components/ui";
import { clearDoorway, saveDoorway, useDoorway } from "@/lib/api";
import { drawnDoorway, type Doorway, type Spot } from "@/lib/human";
import { placeBox } from "@/lib/scene";

/** Where a doorway box goes over the picture, in percent, mirrored like the preview. */
function place(box: Doorway, mirrored: boolean) {
  const at = placeBox(box, 1, 1, mirrored);
  return { left: `${at.left}%`, top: `${at.top}%`, width: `${at.width}%`, height: `${at.height}%` };
}

/**
 * Over the picture: the saved doorway, faintly, and while drawing, a layer that takes a drag.
 * Put it inside the box that holds the video, as CameraView does.
 */
export function DoorwayLayer({
  cameraId,
  mirrored,
  drawing,
  draft,
  onDraw,
}: {
  cameraId: string;
  mirrored: boolean;
  drawing: boolean;
  draft: Doorway | null;
  onDraw: (box: Doorway | null) => void;
}) {
  const { data } = useDoorway(cameraId);
  const [from, setFrom] = useState<Spot | null>(null);
  const [to, setTo] = useState<Spot | null>(null);
  const saved = data?.box ?? null;
  const shown = drawing ? draft : saved;

  // Fractions of the picture on screen, which mirroring has flipped.
  const at = (event: PointerEvent<HTMLDivElement>): Spot => {
    const area = event.currentTarget.getBoundingClientRect();
    return {
      x: (event.clientX - area.left) / area.width,
      y: (event.clientY - area.top) / area.height,
    };
  };

  return (
    <>
      {shown && (
        <div
          aria-hidden
          data-testid="doorway"
          className="pointer-events-none absolute border-2 border-dashed border-white/70 bg-white/10"
          style={place(shown, mirrored)}
        >
          <span className="absolute left-0 top-0 bg-black/60 px-1 text-[10px] leading-4 text-white">
            Doorway (experimental)
          </span>
        </div>
      )}
      {drawing && (
        <div
          data-testid="doorway-drawing"
          className="absolute inset-0 cursor-crosshair touch-none"
          onPointerDown={(event) => {
            event.currentTarget.setPointerCapture(event.pointerId);
            setFrom(at(event));
            setTo(at(event));
          }}
          onPointerMove={(event) => {
            if (from) setTo(at(event));
          }}
          onPointerUp={(event) => {
            if (from) onDraw(drawnDoorway(from, at(event), mirrored));
            setFrom(null);
            setTo(null);
          }}
          onPointerCancel={() => {
            setFrom(null);
            setTo(null);
          }}
        >
          {from && to && (
            <div
              className="pointer-events-none absolute border-2 border-white"
              style={{
                left: `${100 * Math.min(from.x, to.x)}%`,
                top: `${100 * Math.min(from.y, to.y)}%`,
                width: `${100 * Math.abs(to.x - from.x)}%`,
                height: `${100 * Math.abs(to.y - from.y)}%`,
              }}
            />
          )}
        </div>
      )}
    </>
  );
}

/** Drawing, saving and clearing the doorway. Small, because it is only a first try. */
export function DoorwayControls({
  cameraId,
  canDraw,
  drawing,
  draft,
  onDrawing,
}: {
  cameraId: string;
  canDraw: boolean; // the picture is showing
  drawing: boolean;
  draft: Doorway | null;
  onDrawing: (on: boolean) => void;
}) {
  const { data } = useDoorway(cameraId);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const saved = data?.box ?? null;

  async function run(action: () => Promise<unknown>) {
    setBusy(true);
    setError(null);
    try {
      await action();
      onDrawing(false);
    } catch (problem) {
      setError(problem);
    } finally {
      setBusy(false);
    }
  }

  return (
    <details className="mt-4 rounded-md border border-line bg-panel px-3 py-2 text-sm">
      <summary className="cursor-pointer font-medium">
        Doorway <span className="font-normal text-muted">(experimental)</span>
      </summary>
      <p className="mt-2 max-w-prose text-muted">
        Mark the doorway on the picture to note people coming in and going out. This is a first try:
        it can miss people or mix them up.
      </p>
      {drawing ? (
        <p className="mt-2">Drag over the picture to draw the doorway.</p>
      ) : (
        <p className="mt-2 text-muted">
          {saved ? "A doorway is marked." : "No doorway is marked."}
        </p>
      )}
      <div className="mt-2 flex flex-wrap gap-2">
        {!drawing ? (
          <Button className="h-9 px-3" disabled={!canDraw} onClick={() => onDrawing(true)}>
            Draw doorway
          </Button>
        ) : (
          <>
            <Button
              look="primary"
              className="h-9 px-3"
              disabled={busy || !draft}
              onClick={() => draft && void run(() => saveDoorway(cameraId, draft))}
            >
              Save doorway
            </Button>
            <Button className="h-9 px-3" disabled={busy} onClick={() => onDrawing(false)}>
              Cancel
            </Button>
          </>
        )}
        {saved && !drawing && (
          <Button
            look="danger"
            className="h-9 px-3"
            disabled={busy}
            onClick={() => void run(() => clearDoorway(cameraId))}
          >
            Clear doorway
          </Button>
        )}
      </div>
      {!canDraw && !drawing && (
        <p className="mt-1 text-xs text-muted">Start monitoring to see the picture first.</p>
      )}
      <ErrorNote error={error} />
    </details>
  );
}
