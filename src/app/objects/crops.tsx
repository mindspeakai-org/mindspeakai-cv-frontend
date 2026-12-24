import { useEffect, useRef } from "react";
import { COLOURS } from "@/components/detection-overlay";
import { labelOf, type KindInfo, type Slot } from "@/lib/inspector";
import type { Crop, Detection, Observation } from "@/lib/scene";

/** One closer look, with the picture it was of: cut out here, of the very frame analysed. */
export type Shot = { crop: Crop; picture: HTMLCanvasElement; at: number; frame: number };

const NAMES: Record<Slot, string> = {
  left: "Left hand",
  right: "Right hand",
  both: "Both hands",
  other: "Elsewhere",
};
const WHY: Record<Crop["why"], string> = {
  hand: "a hand may be holding something",
  candidate: "it wasn't sure of something there",
  asked: "you asked",
};

/** Cuts a crop out of a frame, pixel for pixel. */
export function cutOut(frame: HTMLCanvasElement, [x1, y1, x2, y2]: Detection["bbox"]) {
  const picture = document.createElement("canvas");
  picture.width = Math.max(1, Math.round(x2 - x1));
  picture.height = Math.max(1, Math.round(y2 - y1));
  picture.getContext("2d")?.drawImage(frame, -Math.round(x1), -Math.round(y1));
  return picture;
}

/** The parts of the picture last looked at closer, and what was found in each. */
export function Crops({
  shots,
  seen,
  kinds,
}: {
  shots: Partial<Record<Slot, Shot>>;
  seen: Observation | null;
  kinds: KindInfo[];
}) {
  const slots: Slot[] = ["left", "right", "both", ...(shots.other ? (["other"] as const) : [])];
  return (
    <section className="mt-8">
      <h2 className="font-semibold">Closer looks</h2>
      <p className="mt-1 max-w-prose text-sm text-muted">
        The part of the picture round a hand, given to the detector by itself so that small things
        aren&apos;t shrunk. Cut from the picture analysed, and not mirrored. Left and right are the
        person&apos;s own.
      </p>
      <ul className="mt-3 grid items-start gap-4 sm:grid-cols-2 xl:grid-cols-3">
        {slots.map((slot) => (
          <li
            key={slot}
            className="rounded-md border border-line bg-panel p-3 text-sm"
            data-testid={`crop-${slot}`}
          >
            <h3 className="font-medium">{NAMES[slot]}</h3>
            {shots[slot] && seen ? (
              <Look shot={shots[slot]} seen={seen} kinds={kinds} />
            ) : (
              <p className="mt-1 text-muted">No closer look yet.</p>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}

function Look({ shot, seen, kinds }: { shot: Shot; seen: Observation; kinds: KindInfo[] }) {
  const { crop, picture } = shot;
  const age = Math.max(0, seen.timestamp_ms - shot.at) / 1000;
  const say = ({ name, confidence }: { name: string; confidence: number }) =>
    `${labelOf(kinds, name)} ${Math.round(confidence * 100)}%`;
  return (
    <>
      <Picture shot={shot} />
      <p className="mt-2 text-xs text-muted">
        {picture.width} × {picture.height} px, {Math.round(crop.ms)} ms, because {WHY[crop.why]}.{" "}
        {age < 0.05 ? "In this picture." : `${age.toFixed(1)} s ago.`}
      </p>
      {crop.found.length === 0 && crop.left_out.length === 0 && (
        <p className="mt-1">Nothing found.</p>
      )}
      <ul className="mt-1 space-y-0.5">
        {crop.found.map((thing, index) => (
          <li key={index} className="font-medium">
            {say(thing)}
          </li>
        ))}
        {crop.left_out.slice(0, 4).map((thing, index) => (
          <li key={`out ${index}`} className="text-muted">
            {say(thing)}: {thing.reason.charAt(0).toLowerCase() + thing.reason.slice(1)}
          </li>
        ))}
      </ul>
    </>
  );
}

function Picture({ shot: { crop, picture } }: { shot: Shot }) {
  const shown = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = shown.current;
    if (!canvas) return;
    canvas.width = picture.width;
    canvas.height = picture.height;
    const draw = canvas.getContext("2d");
    if (!draw) return;
    draw.drawImage(picture, 0, 0);
    draw.strokeStyle = COLOURS.objects;
    draw.lineWidth = Math.max(2, picture.width / 150);
    for (const { bbox } of crop.found)
      draw.strokeRect(
        bbox[0] - crop.bbox[0],
        bbox[1] - crop.bbox[1],
        bbox[2] - bbox[0],
        bbox[3] - bbox[1],
      );
  }, [crop, picture]);
  return (
    <canvas
      ref={shown}
      role="img"
      aria-label="The part looked at closer"
      className="mt-2 max-h-56 w-full rounded-sm bg-black object-contain"
    />
  );
}
