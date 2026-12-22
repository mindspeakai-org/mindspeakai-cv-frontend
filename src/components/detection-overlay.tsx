import { RELATIONS, doingWords, isFaint, lastSeen, thingName, thingState } from "@/lib/actions";
import {
  formatDuration,
  personName,
  placeHand,
  placeSkeleton,
  trackColour,
  trackLabel,
  unfollowed,
  untracked,
  type Spot,
} from "@/lib/human";
import {
  CATEGORIES,
  placeBox,
  type Candidate,
  type Category,
  type Detection,
  type Observation,
  type TrackedPerson,
  type TrackedThing,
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
  actions: boolean; // what they are doing, under the rest
  skeletons: boolean;
  hands: boolean; // fingers, in the frames where they were read
  relationships: boolean; // lines from a hand to what it holds or reaches for
  candidates: boolean; // boxes followed but not yet shown to be people
};

const NO_TRACK_DRAWING: TrackDrawing = {
  labels: true,
  names: true,
  posture: true,
  actions: true,
  skeletons: false,
  hands: false,
  relationships: true,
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
 *
 * Things being followed have a number, and say who holds them. A thing not seen in this frame is
 * dashed, like a person. With `confidence` on, the figures behind it all are written out too.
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
  const things = observation.object_tracks.filter((thing) => thing.state !== "no_longer_visible");
  const found = (category: Category) =>
    category === "people"
      ? untracked(observation.people, [...tracks, ...candidates])
      : category === "objects"
        ? unfollowed(observation.objects, things)
        : observation[category];
  const holder = (thing: TrackedThing) => {
    const track = tracks.find(({ track_id }) => track_id === thing.held_by);
    return thing.held_by === null ? null : personName(track?.identity.name ?? null, thing.held_by);
  };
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
      {shown.objects &&
        things.map((thing) => (
          <Thing
            key={thing.id}
            thing={thing}
            holder={holder(thing)}
            width={width}
            height={height}
            mirrored={mirrored}
            diagnostics={confidence}
          />
        ))}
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
            doing={drawing.actions ? doingLabel(track, confidence) : ""}
          />
        ))}
      {shown.people && drawing.hands && (
        <Hands tracks={tracks} width={width} height={height} mirrored={mirrored} />
      )}
      {shown.people && shown.objects && drawing.relationships && (
        <Links
          observation={observation}
          things={things}
          mirrored={mirrored}
          diagnostics={confidence}
        />
      )}
    </div>
  );
}

/** What someone is doing foremost, and for how long: the rest is on their card. */
function doingLabel(track: TrackedPerson, diagnostics: boolean): string {
  const doing = track.actions?.[0];
  if (!doing) return "";
  const lasted = doing.seconds >= 1 ? ` ${formatDuration(doing.seconds)}` : "";
  return `${doingWords(doing)}${lasted}${diagnostics ? ` · signs: ${doing.quality}` : ""}`;
}

function Thing({
  thing,
  holder,
  width,
  height,
  mirrored,
  diagnostics,
}: {
  thing: TrackedThing;
  holder: string | null;
  width: number;
  height: number;
  mirrored: boolean;
  diagnostics: boolean;
}) {
  const place = placeBox(thing.bbox, width, height, mirrored);
  const lines = [thingName(thing.id)];
  if (holder) lines.push(`held by ${holder}`);
  if (diagnostics) {
    lines.push(`${thingState(thing).toLowerCase()} · seen ${lastSeen(thing).toLowerCase()}`);
    lines.push(`${Math.round(thing.confidence * 100)}% · track ${thing.tracking.toFixed(2)}`);
  }
  return (
    <div
      data-category="objects"
      data-thing={thing.id}
      data-observed={thing.observed}
      className="absolute rounded-sm border-2"
      style={{
        left: `${place.left}%`,
        top: `${place.top}%`,
        width: `${place.width}%`,
        height: `${place.height}%`,
        borderColor: COLOURS.objects,
        borderStyle: thing.observed ? "solid" : "dashed",
        opacity: thing.observed ? 1 : 0.6,
      }}
    >
      <Label top={place.top} colour={COLOURS.objects} lines={lines} />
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
      <Label
        top={place.top}
        colour={COLOURS[category]}
        lines={[`${thing.label}${confidence ? ` ${Math.round(thing.confidence * 100)}%` : ""}`]}
      />
    </div>
  );
}

function Followed({
  track,
  width,
  height,
  mirrored,
  label,
  doing,
}: {
  track: TrackedPerson;
  width: number;
  height: number;
  mirrored: boolean;
  label: string;
  doing: string;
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
      <Label top={place.top} colour={colour} lines={[label, doing].filter(Boolean)} />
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
      <Label top={place.top} colour={CANDIDATE_COLOUR} lines={label ? [label] : []} />
    </div>
  );
}

/** Above the box, or just inside it at the top of the picture. */
function Label({ top, colour, lines }: { top: number; colour: string; lines: string[] }) {
  if (lines.length === 0) return null;
  return (
    <span
      className={`absolute left-[-2px] flex w-max flex-col items-start text-xs font-medium leading-5 text-[#0b0f0e] ${
        top < 6 * lines.length ? "top-0" : "bottom-full"
      }`}
    >
      {lines.map((line) => (
        <span key={line} className="whitespace-nowrap px-1.5" style={{ background: colour }}>
          {line}
        </span>
      ))}
    </span>
  );
}

/** Lines and dots over the picture, in frame pixels: it has the frame's shape, so dots are round. */
function Drawn({
  bones,
  joints,
  width,
  height,
  radius,
  thickness,
}: {
  bones: [Spot, Spot][];
  joints: Spot[];
  width: number;
  height: number;
  radius: number;
  thickness: number;
}) {
  const x = (percent: number) => (percent * width) / 100;
  const y = (percent: number) => (percent * height) / 100;
  return (
    <>
      {bones.map(([from, to], index) => (
        <line
          key={index}
          x1={x(from.x)}
          y1={y(from.y)}
          x2={x(to.x)}
          y2={y(to.y)}
          strokeWidth={thickness}
          strokeLinecap="round"
          vectorEffect="non-scaling-stroke"
        />
      ))}
      {joints.map((joint, index) => (
        <circle key={index} data-joint cx={x(joint.x)} cy={y(joint.y)} r={radius} stroke="none" />
      ))}
    </>
  );
}

type Placed = { tracks: TrackedPerson[]; width: number; height: number; mirrored: boolean };

function Skeletons({ tracks, width, height, mirrored }: Placed) {
  return (
    <svg
      className="absolute inset-0 size-full"
      viewBox={`0 0 ${width} ${height}`}
      data-testid="skeletons"
    >
      {tracks.map((track) => {
        if (!track.pose.points) return null;
        const colour = trackColour(track.track_id);
        return (
          <g
            key={track.track_id}
            data-skeleton={track.track_id}
            stroke={colour}
            fill={colour}
            opacity={track.observed ? 1 : 0.5}
          >
            <Drawn
              {...placeSkeleton(track.pose.points, width, height, mirrored)}
              width={width}
              height={height}
              radius={Math.max(width, height) / 220}
              thickness={2.5}
            />
          </g>
        );
      })}
    </svg>
  );
}

function Hands({ tracks, width, height, mirrored }: Placed) {
  return (
    <svg
      className="absolute inset-0 size-full"
      viewBox={`0 0 ${width} ${height}`}
      data-testid="hands"
    >
      {tracks.flatMap((track) =>
        Object.entries(track.hands ?? {}).map(([side, hand]) => (
          <g
            key={`${track.track_id} ${side}`}
            data-hand={`${track.track_id} ${side}`}
            stroke="#ffffff"
            fill={trackColour(track.track_id)}
          >
            <Drawn
              {...placeHand(hand.points, width, height, mirrored)}
              width={width}
              height={height}
              radius={Math.max(width, height) / 400}
              thickness={1.5}
            />
          </g>
        )),
      )}
    </svg>
  );
}

/** From a hand to what it holds or reaches for. Dashed when it is only near, or not clear whose. */
function Links({
  observation,
  things,
  mirrored,
  diagnostics,
}: {
  observation: Observation;
  things: TrackedThing[];
  mirrored: boolean;
  diagnostics: boolean;
}) {
  const { frame_width: width, frame_height: height } = observation;
  const across = (x: number) => (mirrored ? width - x : x);
  return (
    <svg
      className="absolute inset-0 size-full"
      viewBox={`0 0 ${width} ${height}`}
      data-testid="relationships"
    >
      {observation.relationships.map((link) => {
        const thing = things.find(({ id }) => id === link.object);
        const faint = isFaint(link);
        if (!thing || !link.hand_at || (faint && !diagnostics)) return null;
        const [x1, y1] = [across(link.hand_at[0]), link.hand_at[1]];
        const [left, top, right, bottom] = thing.bbox;
        const [x2, y2] = [across((left + right) / 2), (top + bottom) / 2];
        const colour = trackColour(link.track_id);
        return (
          <g
            key={`${link.track_id} ${link.object}`}
            data-link={`${link.track_id} ${link.object}`}
            data-relation={link.relation}
            stroke={colour}
            fill={colour}
            opacity={faint ? 0.6 : 1}
          >
            <line
              x1={x1}
              y1={y1}
              x2={x2}
              y2={y2}
              strokeWidth={faint ? 1.5 : 3}
              strokeDasharray={faint ? "4 4" : undefined}
              vectorEffect="non-scaling-stroke"
            />
            <circle cx={x1} cy={y1} r={Math.max(width, height) / 200} stroke="none" />
            {diagnostics && (
              <text
                x={(x1 + x2) / 2}
                y={(y1 + y2) / 2}
                fontSize={Math.max(width, height) / 65}
                stroke="#0b0f0e"
                strokeWidth={3}
                paintOrder="stroke"
              >
                {RELATIONS[link.relation]}
                {link.distance !== null && ` ${link.distance.toFixed(1)}`}
              </text>
            )}
          </g>
        );
      })}
    </svg>
  );
}
