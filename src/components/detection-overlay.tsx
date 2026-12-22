import type { ReactNode } from "react";
import { placeSkeleton, trackColour, trackLabel, untracked } from "@/lib/human";
import {
  CATEGORIES,
  placeBox,
  type Candidate,
  type Category,
  type Detection,
  type Observation,
  type TrackedPerson,
} from "@/lib/scene";

/** Bright enough to see on any picture, with dark text on top. */
export const COLOURS: Record<Category, string> = {
  people: "#4ade80",
  objects: "#fbbf24",
  pets: "#c084fc",
};

/** What to draw for people being followed. */
export type TrackDrawing = {
  labels: boolean; // the track number, and the parts below
  names: boolean;
  posture: boolean;
  skeletons: boolean;
  candidates: boolean; // boxes followed but not yet shown to be people
};

const NO_TRACK_DRAWING: TrackDrawing = {
  labels: true,
  names: true,
  posture: true,
  skeletons: false,
  candidates: true,
};

/** Grey: a box that isn't counted as anyone, whatever it looks like. */
export const CANDIDATE_COLOUR = "#cbd5d1";

/**
 * Draws what was found over the picture. Put it inside the box that holds the video, which must
 * have the video's shape, as CameraView does.
 *
 * People being followed keep their colour from frame to frame. A box where someone is expected
 * but wasn't seen is dashed and faded. People found but not yet followed get a plain box.
 * Candidates, followed but not yet shown to be people (a coat on a door, often), are grey and
 * dotted, and say they aren't counted.
 */
export function DetectionOverlay({
  observation,
  shown,
  confidence,
  mirrored,
  tracks: drawing = NO_TRACK_DRAWING,
}: {
  observation: Observation;
  shown: Record<Category, boolean>;
  confidence: boolean;
  mirrored: boolean;
  tracks?: TrackDrawing;
}) {
  const { frame_width: width, frame_height: height, tracks, candidates } = observation;
  const found = (category: Category) =>
    category === "people"
      ? untracked(observation.people, [...tracks, ...candidates])
      : observation[category];
  return (
    <div className="pointer-events-none absolute inset-0" aria-hidden data-testid="overlay">
      {shown.people && drawing.skeletons && (
        <Skeletons tracks={tracks} width={width} height={height} mirrored={mirrored} />
      )}
      {CATEGORIES.filter((category) => shown[category]).flatMap((category) =>
        found(category).map((thing, index) => (
          <Found
            key={`${category} ${index}`}
            category={category}
            thing={thing}
            width={width}
            height={height}
            mirrored={mirrored}
            confidence={confidence}
          />
        )),
      )}
      {shown.people &&
        drawing.candidates &&
        candidates.map((candidate) => (
          <Unverified
            key={candidate.track_id}
            candidate={candidate}
            width={width}
            height={height}
            mirrored={mirrored}
            label={drawing.labels ? `#${candidate.track_id} not counted yet` : ""}
          />
        ))}
      {shown.people &&
        tracks.map((track) => (
          <Followed
            key={track.track_id}
            track={track}
            width={width}
            height={height}
            mirrored={mirrored}
            label={trackLabel(track, {
              number: drawing.labels,
              name: drawing.labels && drawing.names,
              posture: drawing.labels && drawing.posture,
              confidence: drawing.labels && confidence,
            })}
          />
        ))}
    </div>
  );
}

function Found({
  category,
  thing,
  width,
  height,
  mirrored,
  confidence,
}: {
  category: Category;
  thing: Detection;
  width: number;
  height: number;
  mirrored: boolean;
  confidence: boolean;
}) {
  const place = placeBox(thing.bbox, width, height, mirrored);
  return (
    <div
      data-category={category}
      className="absolute rounded-sm border-2"
      style={{
        left: `${place.left}%`,
        top: `${place.top}%`,
        width: `${place.width}%`,
        height: `${place.height}%`,
        borderColor: COLOURS[category],
      }}
    >
      <Label top={place.top} colour={COLOURS[category]}>
        {thing.label}
        {confidence && ` ${Math.round(thing.confidence * 100)}%`}
      </Label>
    </div>
  );
}

function Followed({
  track,
  width,
  height,
  mirrored,
  label,
}: {
  track: TrackedPerson;
  width: number;
  height: number;
  mirrored: boolean;
  label: string;
}) {
  const place = placeBox(track.bbox, width, height, mirrored);
  const colour = trackColour(track.track_id);
  return (
    <div
      data-category="people"
      data-track={track.track_id}
      data-observed={track.observed}
      className="absolute rounded-sm border-2"
      style={{
        left: `${place.left}%`,
        top: `${place.top}%`,
        width: `${place.width}%`,
        height: `${place.height}%`,
        borderColor: colour,
        borderStyle: track.observed ? "solid" : "dashed",
        opacity: track.observed ? 1 : 0.6,
      }}
    >
      {label && (
        <Label top={place.top} colour={colour}>
          {label}
        </Label>
      )}
    </div>
  );
}

function Unverified({
  candidate,
  width,
  height,
  mirrored,
  label,
}: {
  candidate: Candidate;
  width: number;
  height: number;
  mirrored: boolean;
  label: string;
}) {
  const place = placeBox(candidate.bbox, width, height, mirrored);
  return (
    <div
      data-category="candidate"
      data-track={candidate.track_id}
      className="absolute rounded-sm border-2 border-dotted"
      style={{
        left: `${place.left}%`,
        top: `${place.top}%`,
        width: `${place.width}%`,
        height: `${place.height}%`,
        borderColor: CANDIDATE_COLOUR,
        opacity: candidate.observed ? 0.9 : 0.5,
      }}
    >
      {label && (
        <Label top={place.top} colour={CANDIDATE_COLOUR}>
          {label}
        </Label>
      )}
    </div>
  );
}

/** Above the box, or just inside it at the top of the picture. */
function Label({ top, colour, children }: { top: number; colour: string; children: ReactNode }) {
  return (
    <span
      className={`absolute left-[-2px] whitespace-nowrap px-1.5 text-xs font-medium leading-5 text-[#0b0f0e] ${
        top < 6 ? "top-0 rounded-br-sm" : "-top-5 rounded-t-sm"
      }`}
      style={{ background: colour }}
    >
      {children}
    </span>
  );
}

/** Drawn in frame pixels: the overlay has the frame's shape, so circles stay round. */
function Skeletons({
  tracks,
  width,
  height,
  mirrored,
}: {
  tracks: TrackedPerson[];
  width: number;
  height: number;
  mirrored: boolean;
}) {
  const x = (percent: number) => (percent * width) / 100;
  const y = (percent: number) => (percent * height) / 100;
  const radius = Math.max(width, height) / 220;
  return (
    <svg
      className="absolute inset-0 size-full"
      viewBox={`0 0 ${width} ${height}`}
      data-testid="skeletons"
    >
      {tracks.map((track) => {
        if (!track.pose.points) return null;
        const { bones, joints } = placeSkeleton(track.pose.points, width, height, mirrored);
        const colour = trackColour(track.track_id);
        return (
          <g
            key={track.track_id}
            data-skeleton={track.track_id}
            stroke={colour}
            fill={colour}
            opacity={track.observed ? 1 : 0.5}
          >
            {bones.map(([from, to], index) => (
              <line
                key={index}
                x1={x(from.x)}
                y1={y(from.y)}
                x2={x(to.x)}
                y2={y(to.y)}
                strokeWidth={2.5}
                strokeLinecap="round"
                vectorEffect="non-scaling-stroke"
              />
            ))}
            {joints.map((joint, index) => (
              <circle
                key={index}
                data-joint
                cx={x(joint.x)}
                cy={y(joint.y)}
                r={radius}
                stroke="none"
              />
            ))}
          </g>
        );
      })}
    </svg>
  );
}
