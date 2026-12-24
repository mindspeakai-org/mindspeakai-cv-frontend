/**
 * Words, colours and places for people followed on the Monitor page. Kept free of React so its
 * logic can be tested with plain Node: `pnpm test`.
 */
import { describeDone, KINDS } from "./actions.ts";
import type { Done, FaceSamples, PresentPerson } from "./api.ts";
import {
  placeBox,
  type Detection,
  type IdentityStatus,
  type MonitorEvent,
  type Observation,
  type Occupancy,
  type Posture,
  type PostureReason,
  type TrackedPerson,
} from "./scene.ts";
import { BODY, HAND } from "./skeleton.ts";

/**
 * Bright enough to see on any picture, with dark text on top, and told apart with common colour
 * blindness. Labels also carry the track number, so colour is never the only clue.
 */
export const TRACK_COLOURS = [
  "#56b4e9", // sky blue
  "#e69f00", // orange
  "#f0e442", // yellow
  "#cc79a7", // pink
  "#4fd1a5", // green
  "#ff8a65", // coral
  "#9db4ff", // periwinkle
  "#b5e550", // lime
];

/** The same colour for a track in every frame. Numbers are never reused, so neighbours differ. */
export function trackColour(trackId: number): string {
  const n = TRACK_COLOURS.length;
  return TRACK_COLOURS[((Math.trunc(trackId) % n) + n) % n];
}

/** "18s", "12m 34s", "1h 14m": as precise as is useful at that length. */
export function formatDuration(seconds: number | null | undefined): string {
  const total = Number.isFinite(seconds) && seconds! > 0 ? Math.floor(seconds!) : 0;
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const rest = total % 60;
  if (hours > 0) return minutes ? `${hours}h ${minutes}m` : `${hours}h`;
  if (minutes > 0) return rest ? `${minutes}m ${rest}s` : `${minutes}m`;
  return `${rest}s`;
}

/**
 * How somebody goes about something they were seen doing: "4 times, usually for about 6s, mostly
 * with the right hand (3 of 4)". Counted from what is kept, so few times say little, and it says
 * how many.
 */
export function doneWords(done: Done): string {
  const long = done.usual_seconds < 1 ? "under a second" : formatDuration(done.usual_seconds);
  const parts = [
    done.times === 1 ? "Once" : `${done.times} times`,
    done.times === 1 ? `for ${long}` : `usually for about ${long}`,
  ];
  if (done.hand && done.hand_known > 0) {
    const hand = done.hand === "both" ? "both hands" : `the ${done.hand} hand`;
    const always = done.hand_times === done.hand_known;
    parts.push(
      done.hand_known === 1
        ? `with ${hand}`
        : `${always ? "always" : "mostly"} with ${hand} (${done.hand_times} of ${done.hand_known})`,
    );
  }
  return parts.join(", ");
}

export const POSTURES: Posture[] = [
  "sitting",
  "standing",
  "walking",
  "bending",
  "lying",
  "unknown",
];
export const POSTURE_NAMES: Record<Posture, string> = {
  sitting: "Sitting",
  standing: "Standing",
  walking: "Walking",
  bending: "Bending",
  lying: "Lying down",
  unknown: "Posture unclear",
};

/** What is missing when a posture is unknown, or what the latest pose saw instead. */
export const REASON_WORDS: Record<PostureReason, string> = {
  no_pose: "no body seen lately",
  torso_hidden: "body hidden",
  torso_short: "facing the camera too squarely to measure",
  torso_tilted: "leaning, legs unclear",
  legs_hidden: "legs hidden",
  legs_unclear: "legs unclear",
  legs: "legs say otherwise",
  seat: "on a seat, legs hidden",
  lowered: "sat down, legs hidden",
  flat: "lying flat",
  tilted: "leaning over",
  learned: "read by the learned model",
};

/**
 * How sure the posture is: "sure 80%", or why it isn't known. The share is of recent poses that
 * agree, weighted by how well each was seen: a guide, not a probability.
 */
export function postureCertainty(posture: TrackedPerson["posture"]): string {
  const why = posture.reason ? REASON_WORDS[posture.reason] : null;
  if (posture.state === "unknown") return why ? `unclear: ${why}` : "unclear";
  if (posture.confidence == null) return why ?? "";
  const sure = `sure ${Math.round(posture.confidence * 100)}%`;
  return why ? `${sure}, ${why}` : sure;
}

/** "Sitting for 12m 34s". A posture that isn't clear has no length worth giving. */
export function postureFor(posture: TrackedPerson["posture"]): string {
  if (posture.state === "unknown") return POSTURE_NAMES.unknown;
  return `${POSTURE_NAMES[posture.state]} for ${formatDuration(posture.seconds)}`;
}

/** Postures in a fixed order, leaving out those with no time. */
export function postureTimes(seconds: Partial<Record<Posture, number>>): [Posture, number][] {
  return POSTURES.flatMap((posture) => {
    const time = seconds[posture] ?? 0;
    return time > 0 ? [[posture, time] as [Posture, number]] : [];
  });
}

/** "Sitting 12m · Standing 18s", or "None" when there was no time at all. */
export function describePostureTimes(seconds: Partial<Record<Posture, number>>): string {
  const times = postureTimes(seconds);
  if (times.length === 0) return "None";
  return times
    .map(([posture, time]) => `${POSTURE_NAMES[posture]} ${formatDuration(time)}`)
    .join(" · ");
}

/** A name when known, otherwise the temporary number. */
export function personName(name: string | null, trackId: number | null): string {
  if (name) return name;
  return trackId === null ? "Someone" : `Person #${trackId}`;
}

/** Household members the backend is sure of: by face several times over, or by the owner. */
export function isKnown(identity: TrackedPerson["identity"]): boolean {
  return identity.person_id !== null && ["recognised", "assigned"].includes(identity.status);
}

export const IDENTITY_WORDS: Record<IdentityStatus, string> = {
  unidentified: "Not enough evidence yet",
  recognised: "Recognised by face",
  assigned: "Assigned by you",
  cleared: "Nobody in particular, as you said",
  unknown: "Visitor, not enrolled",
  ambiguous: "Unclear: could be two people, or someone already here",
  suspended: "Identity on hold while people overlap",
};

export function identityWords(track: Pick<TrackedPerson, "crowded" | "identity">): string {
  const { identity } = track;
  if (!track.crowded && identity.likely?.name)
    return `Probably ${identity.likely.name}, by their clothes. Waiting to see their face`;
  const words = IDENTITY_WORDS[track.crowded ? "suspended" : identity.status];
  return !track.crowded && identity.confidence != null
    ? `${words}, ${Math.round(identity.confidence * 100)}% sure`
    : words;
}

/** How present someone is, in words. `words` says it, `detail` adds to it. */
export function presenceWords(
  person: PresentPerson,
  source: "camera" | "video",
): { state: "here" | "unsure" | "away"; words: string; detail: string } {
  const last = formatEventTime(person.last_seen, source);
  const visits = person.visits > 1 ? `, visit ${person.visits}` : "";
  if (person.ended === null)
    return {
      state: "here",
      words: person.posture ? postureFor(person.posture) : "Here",
      detail: `In the room for ${formatDuration(person.seconds)}${visits}`,
    };
  if (person.likely)
    return { state: "unsure", words: "Probably here", detail: `Last identified at ${last}` };
  if (person.ended === "left")
    return {
      state: "away",
      words: `Left at ${last}`,
      detail: `Was in the room for ${formatDuration(person.seconds)}${visits}`,
    };
  return { state: "unsure", words: "Not sure", detail: `Last identified at ${last}` };
}

/** Those here first, then those who may be, then those who left, the latest first. */
export function sortPresence(people: PresentPerson[]): PresentPerson[] {
  const order = { here: 0, unsure: 1, away: 2 };
  const rank = (person: PresentPerson) => order[presenceWords(person, "camera").state];
  return [...people].sort((a, b) => rank(a) - rank(b) || b.arrived - a.arrived);
}

/** What was learnt of a face, and which side to show again if it was missed. */
export function describeSamples({ samples, views }: FaceSamples): string {
  const missed = (["left", "right"] as const).filter((view) => views[view] === 0);
  const now = `Saved. ${samples} ${samples === 1 ? "sample" : "samples"} of this face are kept.`;
  if (missed.length === 0) return `${now} The front and both sides were seen.`;
  const sides = missed.length === 2 ? "either side" : `the ${missed[0]}`;
  return `${now} It wasn't seen turned to ${sides}: scan again to add that.`;
}

/** "Sam 93%" when their face was recognised, "probably Sam" by their clothes, or "". */
function nameWithCertainty({ identity }: TrackedPerson): string {
  if (identity.name)
    return identity.confidence != null
      ? `${identity.name} ${Math.round(identity.confidence * 100)}%`
      : identity.name;
  return identity.likely?.name ? `probably ${identity.likely.name}` : "";
}

/** The label on a box over the picture, from the parts chosen. Empty means no label. */
export function trackLabel(
  track: TrackedPerson,
  show: { number: boolean; name: boolean; posture: boolean; confidence: boolean },
): string {
  const parts: string[] = [];
  if (show.number) parts.push(`#${track.track_id}`);
  if (show.name && nameWithCertainty(track)) parts.push(nameWithCertainty(track));
  if (show.posture && track.posture.state !== "unknown")
    parts.push(`${POSTURE_NAMES[track.posture.state]} ${formatDuration(track.posture.seconds)}`);
  if (show.posture && show.confidence && track.posture.confidence != null)
    parts.push(`sure ${Math.round(track.posture.confidence * 100)}%`);
  if (show.confidence && track.confidence !== null)
    parts.push(`${Math.round(track.confidence * 100)}%`);
  if (parts.length > 0 && !track.observed) parts.push("out of sight");
  return parts.join(" · ");
}

/** Who is here: household members by name, then how many visitors and others. */
export function whoIsHere(tracks: TrackedPerson[]): {
  household: string[];
  visitors: number;
  unidentified: number;
} {
  const household: string[] = [];
  let visitors = 0;
  let unidentified = 0;
  for (const track of tracks) {
    if (isKnown(track.identity) && !track.crowded)
      household.push(track.identity.name ?? `Person #${track.track_id}`);
    else if (track.identity.status === "unknown") visitors += 1;
    else unidentified += 1;
  }
  return { household, visitors, unidentified };
}

/** How much two boxes overlap, from 0 (not at all) to 1 (the same box). */
export function overlap(a: Detection["bbox"], b: Detection["bbox"]): number {
  const width = Math.min(a[2], b[2]) - Math.max(a[0], b[0]);
  const height = Math.min(a[3], b[3]) - Math.max(a[1], b[1]);
  if (width <= 0 || height <= 0) return 0;
  const shared = width * height;
  const area = (box: Detection["bbox"]) => (box[2] - box[0]) * (box[3] - box[1]);
  return shared / (area(a) + area(b) - shared);
}

/** People found in a frame who aren't followed yet: no box of someone seen there matches them. */
export function untracked(
  people: Detection[],
  tracks: Pick<TrackedPerson, "observed" | "bbox">[],
): Detection[] {
  const seen = tracks.filter((track) => track.observed);
  return people.filter((person) => !seen.some((track) => overlap(person.bbox, track.bbox) >= 0.5));
}

/** A point over the picture, in percent of its width and height. */
export type Spot = { x: number; y: number };

/**
 * Where a skeleton goes over the picture, lined up with the boxes: the same placing, mirrored
 * the same way. Points the backend can hardly see are left out, with their bones. `joins` says
 * which points a line goes between: a body's, unless told otherwise.
 */
export function placeSkeleton(
  points: [number, number, number][],
  frameWidth: number,
  frameHeight: number,
  mirrored: boolean,
  least = 0.5,
  joins: number[][] = BODY,
): { bones: [Spot, Spot][]; joints: Spot[] } {
  const spots = points.map(([x, y, visibility]): Spot | null => {
    if (visibility < least) return null;
    const place = placeBox([x, y, x, y], frameWidth, frameHeight, mirrored);
    return { x: place.left, y: place.top };
  });
  const bones: [Spot, Spot][] = [];
  for (const [a, b] of joins) {
    const [from, to] = [spots[a], spots[b]];
    if (from && to) bones.push([from, to]);
  }
  const joints = [...new Set(joins.flat())]
    .map((index) => spots[index])
    .filter((spot): spot is Spot => Boolean(spot));
  return { bones, joints };
}

/** A hand's 21 points, placed like a skeleton. All of them were seen, or it isn't sent. */
export function placeHand(
  points: [number, number][],
  frameWidth: number,
  frameHeight: number,
  mirrored: boolean,
): { bones: [Spot, Spot][]; joints: Spot[] } {
  const seen = points.map(([x, y]): [number, number, number] => [x, y, 1]);
  return placeSkeleton(seen, frameWidth, frameHeight, mirrored, 0.5, HAND);
}

/**
 * Things found in a frame that aren't followed, so are only named by their kind. One of a kind that
 * is followed isn't among them: until it is followed, it isn't believed to be there.
 */
export function unfollowed({
  objects,
  others,
  object_tracks,
}: Pick<Observation, "objects" | "others" | "object_tracks">): Detection[] {
  if (others) return others.map((index) => objects[index]).filter(Boolean);
  const things = object_tracks.filter((thing) => thing.state !== "no_longer_visible");
  return objects.filter((found) => !things.some((t) => overlap(found.bbox, t.bbox) >= 0.5));
}

/** What there is in view, by name: the things followed, unless out of sight, and the others. */
export function namesInView(
  observation: Pick<Observation, "objects" | "others" | "object_tracks">,
): string[] {
  const seen = observation.object_tracks.filter(
    ({ state }) => state !== "temporarily_lost" && state !== "no_longer_visible",
  );
  return [
    ...seen.map(({ category }) => KINDS[category] ?? category),
    ...unfollowed(observation).map(({ label }) => label),
  ];
}

const DOING: Record<Posture, string> = {
  sitting: "started sitting",
  standing: "started standing",
  walking: "started walking",
  bending: "bent down",
  lying: "lay down",
  unknown: "is in a posture that isn't clear",
};

/** "sat down" and "stood up" when that was seen; otherwise only the posture it began. */
function changeWords(from: Posture | undefined, to: Posture = "unknown"): string {
  if (to === "sitting" && (from === "standing" || from === "walking" || from === "bending"))
    return "sat down";
  if (to === "standing" && from === "sitting") return "stood up";
  return DOING[to];
}

const COVERAGE_ENDED: Record<string, string> = {
  paused: "Monitoring paused",
  disconnected: "Camera disconnected",
  no_frames: "Pictures stopped arriving",
  stopped: "Monitoring stopped",
};

const LEFT: Record<string, (who: string) => string> = {
  left_view: (who) => `${who} left the view`,
  coverage: (who) => `Lost sight of ${who} while not watching`,
  stopped: (who) => `Stopped following ${who}`,
};

/** Why someone's identity was put on hold: something made it unclear who is who. */
const HOLD_REASONS: Record<string, string> = {
  crowded: "people overlapping",
  separated: "people overlapping",
  appeared_beside: "someone appeared beside them",
  was_hidden: "they were out of sight beside someone",
  was_away: "they were out of sight for a while",
  not_recognised: "the face that came back isn't theirs",
  beside_hidden: "someone beside them went out of sight",
  moved_during_gap: "they moved while nothing was watched",
  identity_conflict: "their face now looks like someone else's",
  identity_overlap: "their face matched someone seen elsewhere at the time",
};

/** One line for the timeline, in plain words. */
export function describeEvent(event: MonitorEvent): string {
  const who = personName(event.name, event.track_id);
  const track = event.track_id === null ? "Someone" : `Track #${event.track_id}`;
  const named = event.name ?? "someone";
  switch (event.kind) {
    case "monitoring_started":
      return "Monitoring started";
    case "monitoring_stopped":
      return "Monitoring stopped";
    case "coverage_started":
      return "Monitoring resumed";
    case "coverage_ended":
      return COVERAGE_ENDED[event.detail.reason ?? ""] ?? "Monitoring interrupted";
    case "person_observed":
      return `${who} came into view`;
    case "person_left":
      return (LEFT[event.detail.reason ?? ""] ?? LEFT.left_view)(who);
    case "person_entered":
      return `${who} came in through the doorway`;
    case "person_exited":
      return `${who} went out through the doorway`;
    case "room_occupied":
      return "Room became occupied";
    case "room_empty":
      return "Room became empty";
    case "posture_changed":
      return `${who} ${changeWords(event.detail.from, event.detail.to)}`;
    case "identity_recognised":
      return `${who} recognised`;
    case "identity_assigned":
      return `${track} assigned to ${named}`;
    case "identity_corrected":
      return event.previous_name
        ? `${track} changed from ${event.previous_name} to ${named}`
        : `${track} corrected to ${named}`;
    case "identity_cleared":
      return event.previous_name
        ? `${track} is no longer ${event.previous_name}`
        : `${track} marked as nobody in particular`;
    case "identity_suspended":
      return `Identity of ${event.previous_name ?? track} on hold: ${HOLD_REASONS[event.detail.reason ?? ""] ?? "not sure who is who"}`;
    default:
      return describeDone(event, who) ?? "Something happened";
  }
}

/** Doorway events are a first try, and say so. */
export function isExperimental(event: MonitorEvent): boolean {
  return (
    Boolean(event.detail.experimental) || ["person_entered", "person_exited"].includes(event.kind)
  );
}

/**
 * When something happened: the time of day from a camera, in the browser's zone unless told
 * otherwise, or the place in a video, which has no time of day.
 */
export function formatEventTime(at: number, source: "camera" | "video", timeZone?: string): string {
  if (source === "video") {
    const total = Math.max(0, Math.floor(at / 1000));
    const pad = (value: number) => String(value).padStart(2, "0");
    const hours = Math.floor(total / 3600);
    const clock = `${pad(Math.floor((total % 3600) / 60))}:${pad(total % 60)}`;
    return hours ? `${hours}:${clock}` : clock;
  }
  return new Intl.DateTimeFormat("en-GB", {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
    timeZone,
  }).format(at);
}

const SAME_MOMENT = 2000; // ms

/**
 * One session's events, newest first, each once however many times it arrived. Starting or
 * stopping monitoring also starts or ends watching; that is said once, not twice.
 */
export function timeline(sessionId: string, ...lists: MonitorEvent[][]): MonitorEvent[] {
  const byId = new Map<string, MonitorEvent>();
  for (const list of lists)
    for (const event of list)
      if (event.session_id === sessionId && !byId.has(event.id)) byId.set(event.id, event);
  const all = [...byId.values()];
  const near = (kind: MonitorEvent["kind"], at: number) =>
    all.some((other) => other.kind === kind && Math.abs(other.at - at) <= SAME_MOMENT);
  return all
    .map((event, order) => ({ event, order }))
    .filter(
      ({ event }) =>
        !(event.kind === "coverage_started" && near("monitoring_started", event.at)) &&
        !(event.kind === "coverage_ended" && near("monitoring_stopped", event.at)),
    )
    .sort((a, b) => b.event.at - a.event.at || b.order - a.order)
    .map(({ event }) => event);
}

export const OCCUPANCY: Record<Occupancy, { title: string; detail: string }> = {
  occupied: { title: "Occupied", detail: "Someone is here." },
  empty: { title: "Empty", detail: "Nobody is here." },
  uncertain: {
    title: "Not sure",
    detail: "Watching has just begun: checking whether anyone is here.",
  },
  unavailable: {
    title: "Can't tell",
    detail: "The camera isn't available, so nobody can be seen.",
  },
  paused: { title: "Paused", detail: "Monitoring is paused, so the room isn't being watched." },
};

/** A day as YYYY-MM-DD where the browser is, or in the zone given. */
export function localDate(when: Date | number, timeZone?: string): string {
  const parts = new Intl.DateTimeFormat("en-GB", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    timeZone,
  }).formatToParts(when);
  const part = (type: string) => parts.find((p) => p.type === type)?.value ?? "";
  return `${part("year")}-${part("month")}-${part("day")}`;
}

/** Each value as a percentage of the whole, for bars drawn side by side. */
export function shares(values: number[], whole = values.reduce((sum, v) => sum + v, 0)): number[] {
  if (whole <= 0) return values.map(() => 0);
  return values.map((value) => (100 * Math.max(0, value)) / whole);
}

/** A doorway box: x_min, y_min, x_max, y_max as fractions of the frame, from 0 to 1. */
export type Doorway = [number, number, number, number];

/**
 * The doorway someone drew between two points on the picture, given as fractions of its width
 * and height. On a mirrored preview the frame's left is on screen's right. Null if too small.
 */
export function drawnDoorway(from: Spot, to: Spot, mirrored: boolean): Doorway | null {
  const clamp = (value: number) => Math.min(1, Math.max(0, value));
  const round = (value: number) => Math.round(value * 1000) / 1000;
  let [left, right] = [clamp(from.x), clamp(to.x)].sort((a, b) => a - b);
  const [top, bottom] = [clamp(from.y), clamp(to.y)].sort((a, b) => a - b);
  if (mirrored) [left, right] = [1 - right, 1 - left];
  if (right - left < 0.02 || bottom - top < 0.02) return null;
  return [round(left), round(top), round(right), round(bottom)];
}
