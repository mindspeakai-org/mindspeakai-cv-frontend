import { CANDIDATE_COLOUR, COLOURS, DetectionOverlay, Label } from "@/components/detection-overlay";
import { labelOf, titleOf, type KindInfo, type Result, type Slot } from "@/lib/inspector";
import { placeBox, type Detection, type Observation } from "@/lib/scene";
import type { Shot } from "./crops";

/** confirmed: what is believed to be there. raw: every detection, with what became of it. */
export type Showing = "confirmed" | "raw";

const LEFT_OUT = "#fca5a5";
const LOOKED = "#67e8f9";
const LOOKED_FOR = 1000; // ms that the edges of a closer look stay drawn: it is one frame in many

const DRAWN = {
  confirmed: { colour: COLOURS.objects, style: "solid" },
  unsure: { colour: CANDIDATE_COLOUR, style: "dotted" },
  ignored: { colour: LEFT_OUT, style: "dashed" },
} as const;

const percent = (share: number) => `${Math.round(share * 100)}%`;

/**
 * Draws over the picture what the Object Inspector is told: things shown in yellow, those it
 * isn't sure of in grey and dotted, those left out in red, hands, and where it looked closer.
 */
export function InspectorOverlay({
  seen,
  kinds,
  showing,
  people,
  shots,
  mirrored,
  result,
}: {
  seen: Observation;
  kinds: KindInfo[];
  showing: Showing;
  people: boolean;
  shots: Partial<Record<Slot, Shot>>;
  mirrored: boolean;
  result: Result | null;
}) {
  const { frame_width: width, frame_height: height, inspection } = seen;
  const across = (x: number) => (100 * (mirrored ? width - x : x)) / width;
  const box = (key: string, bbox: Detection["bbox"], look: Omit<BoxLook, "place">) => (
    <Box key={key} place={placeBox(bbox, width, height, mirrored)} {...look} />
  );
  return (
    <>
      {people && (
        <DetectionOverlay
          observation={seen}
          shown={{ people: true, objects: false, pets: false }}
          confidence={false}
          mirrored={mirrored}
          tracks={{
            labels: true,
            names: false,
            posture: false,
            actions: false,
            skeletons: true,
            hands: true,
            relationships: false,
            candidates: false,
          }}
        />
      )}
      <div
        className="pointer-events-none absolute inset-0"
        aria-hidden
        data-testid="inspector-overlay"
      >
        {Object.entries(shots)
          .filter(([, shot]) => Math.abs(seen.timestamp_ms - shot.at) <= LOOKED_FOR)
          .map(([slot, shot]) =>
            box(`look ${slot}`, shot.crop.bbox, {
              kind: "look",
              colour: LOOKED,
              style: "dashed",
              lines: ["Looked closer"],
            }),
          )}
        {showing === "confirmed"
          ? seen.object_tracks
              .filter((thing) => thing.state !== "no_longer_visible")
              .map((thing) =>
                box(thing.id, thing.bbox, {
                  kind: "thing",
                  colour: COLOURS.objects,
                  style: thing.observed ? "solid" : "dashed",
                  lines: [
                    `${titleOf(kinds, thing.category)} ${percent(thing.confidence)}`,
                    [
                      thing.track === undefined ? "" : trackName(thing.track),
                      thing.observed ? "" : "not seen now",
                      thing.held_by === null ? "" : "held",
                    ]
                      .filter(Boolean)
                      .join(" · "),
                  ],
                }),
              )
          : inspection?.candidates.map((found, index) =>
              box(`${index}`, found.bbox, {
                kind: found.state,
                ...DRAWN[found.state],
                lines: [
                  `${labelOf(kinds, found.names[0][0])} ${percent(found.names[0][1])}`,
                  found.state === "confirmed" && found.track !== null ? trackName(found.track) : "",
                ],
              }),
            )}
        {/* What isn't confirmed isn't drawn otherwise, though it is what is being presented */}
        {showing === "confirmed" &&
          result?.status === "Not sure" &&
          result.bbox &&
          box("unsure", result.bbox, {
            kind: "unsure",
            colour: CANDIDATE_COLOUR,
            style: "dotted",
            lines: ["Not sure what this is"],
          })}
        {inspection?.hands.map(({ track_id, hand, at }) => (
          <span
            key={`${track_id} ${hand}`}
            data-hand={hand}
            className="absolute grid size-5 -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full border-2 border-white bg-black/60 text-[10px] font-semibold text-white"
            style={{ left: `${across(at[0])}%`, top: `${(100 * at[1]) / height}%` }}
          >
            {hand === "left" ? "L" : "R"}
          </span>
        ))}
      </div>
    </>
  );
}

export const trackName = (track: number) => `#${String(track).padStart(2, "0")}`;

type BoxLook = {
  place: ReturnType<typeof placeBox>;
  kind: string;
  colour: string;
  style: "solid" | "dashed" | "dotted";
  lines: string[];
};

function Box({ place, kind, colour, style, lines }: BoxLook) {
  return (
    <div
      data-box={kind}
      className="absolute rounded-sm border-2"
      style={{
        left: `${place.left}%`,
        top: `${place.top}%`,
        width: `${place.width}%`,
        height: `${place.height}%`,
        borderColor: colour,
        borderStyle: style,
      }}
    >
      <Label top={place.top} colour={colour} lines={lines.filter(Boolean)} />
    </div>
  );
}
