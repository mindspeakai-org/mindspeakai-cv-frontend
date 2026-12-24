/**
 * What the backend's /monitor sends: the same shapes as cvpipeline.scene, whose docstring says
 * exactly what each field means. In short: boxes are [x_min, y_min, x_max, y_max] in pixels of
 * the analysed frame, from its top-left corner; confidence runs from 0 to 1; timestamp_ms is
 * epoch milliseconds from a camera, or the place in a video. Empty lists mean an empty room;
 * a paused or disconnected camera sends a status instead, never an empty observation.
 *
 * Kept free of imports so its logic can be tested with plain Node: `pnpm test`.
 */

export type Detection = {
  class_id: number; // COCO's class number
  label: string;
  bbox: [number, number, number, number];
  confidence: number;
};

export type Posture = "sitting" | "standing" | "walking" | "bending" | "lying" | "unknown";
export type Occupancy = "occupied" | "empty" | "uncertain" | "unavailable" | "paused";

/** Why a posture is unknown, or why the latest pose disagrees with the posture shown. */
export type PostureReason =
  | "no_pose" // no body points could be read, or none lately
  | "torso_hidden"
  | "torso_short" // the torso points at the camera
  | "torso_tilted"
  | "legs_hidden"
  | "legs_unclear"
  | "legs"
  | "seat"
  | "lowered" // legs hidden, head well below where they last stood
  | "flat"
  | "tilted"
  | "learned"; // the rules couldn't tell; the learned classifier could

/** How a track was shown to be a person: its box moved or held a new shape, the picture in it
 * changed, it was detected confidently for a moment, or a face was seen in it. None needs the
 * person to move. Until then it is a candidate, not counted. */
export type Verification = "moved" | "changed" | "detected" | "face";

/** A box followed but not yet shown to be a person: not counted, nothing kept about it. */
export type Candidate = {
  track_id: number;
  observed: boolean;
  bbox: Detection["bbox"];
  confidence: number | null;
  seconds: number; // since first seen
  mean_confidence?: number | null; // detection's average so far; steady and high counts it
  face_looked?: boolean; // whether a face was looked for in it (none found, or it'd count)
};

/**
 * How sure the backend is of who someone is. unknown: a face seen often that matches nobody
 * enrolled, so a visitor. ambiguous: faces of two people, or someone already in view.
 * suspended: overlapping another person, so on hold.
 */
export type IdentityStatus =
  "unidentified" | "recognised" | "assigned" | "cleared" | "unknown" | "ambiguous" | "suspended";

export type Identity = {
  person_id: number | null;
  name: string | null;
  source: "face" | "manual" | null;
  status: IdentityStatus;
  // How sure a face is of the name, 0.5 (just enough) to 1: a guide, not a probability. Null
  // unless a face named them. These are absent from an older backend.
  confidence?: number | null;
  alike?: number | null; // how alike the face is to the one enrolled, -1 to 1
  face_seen?: number | null; // ms, when the face was last seen clearly
  // Who they probably are after people crossed, by what they wear. Never kept in the history.
  likely?: { person_id: number; name: string | null; alike: number } | null;
};

/** Something someone is doing, beside their posture and not instead of it. */
export type ActionKind =
  | "reaching"
  | "holding"
  | "carrying"
  | "drinking"
  | "phone_at_ear"
  | "using_phone"
  | "reading"
  | "using_laptop"
  | "waving"
  | "hand_at_face"
  | "hand_to_mouth"
  | "hand_moving_at_head"
  | "eating"
  | "combing_hair"
  | "hand_at_ear"
  | "hand_on_head"
  | "hand_at_mouth"
  | "custom"; // an activity taught at home: its name is the category
/** How much of what an action is recognised by was seen. Not a probability of being right. */
export type Quality = "strong" | "fair" | "weak";
/** Something looked for, in words: seen, seen not to be so, or (null) not possible to tell. */
export type Sign = [text: string, seen: boolean | null];
export type HandSide = "left" | "right" | "both";

export type Action = {
  id: string;
  kind: ActionKind;
  object: string | null; // a thing's id, such as "bottle_01"
  category: string | null; // "bottle"
  hand: HandSide | null;
  since: number;
  seconds: number;
  quality: Quality;
  signs: Sign[];
  // The ways it was recognised, joined by "+": "rules" (over things and hands), "movement",
  // "video". Absent from an older backend, which has the rules only.
  source?: string;
};

/** What someone did last, once it is over. Nothing that was uncertain. */
export type LastAction = Pick<Action, "kind" | "category" | "quality" | "seconds"> & {
  ended_at: number;
};

/** The ways of recognising what people do that can be switched on and off. */
export type Paths = {
  objects: boolean; // what is in a hand, and where it goes
  closer: boolean; // a closer look for small things where a hand is
  movement: boolean; // how somebody moves, from their body points
  video: boolean; // the video model, over short pictures of them
};
export const ALL_PATHS: Paths = { objects: true, closer: true, movement: true, video: true };

/** What each way makes of somebody by itself, only while asked for. Shares and scores are each
 * model's own: they aren't chances of being right, and can't be compared with each other. */
export type Diagnosis = {
  rules: { kind: ActionKind; category: string | null; quality: Quality } | null;
  movement: { kind: string; share: number; hand: HandSide | null; seen: number } | null;
  video: {
    kind: string;
    share: number;
    sure: boolean; // enough, twice running, to count as evidence
    top: [label: string, share: number][]; // of the model's own 600 classes
    age: number; // seconds since the latest picture it is about
    seconds: number; // from the first of the pictures to the last
  } | null;
  watching: boolean; // whether the video model is being shown them
  missing: string[];
};

/** A hand whose fingers were just read: only near something, not in every frame. */
export type TrackedHand = {
  points: [number, number][]; // MediaPipe's 21, in pixels
  grasp: "open" | "curled" | "closed" | null;
  openness: number;
  direction: number;
  age: number;
};

export type ThingState =
  "visible" | "stationary" | "moving" | "temporarily_lost" | "no_longer_visible";

/** A thing followed from frame to frame. Its number lasts for this session only. */
export type TrackedThing = {
  id: string;
  category: string;
  number: number;
  state: ThingState;
  portable: boolean; // false: furniture
  bbox: Detection["bbox"];
  observed: boolean; // seen in this very frame, not remembered from an earlier one
  predicted: boolean; // the box is where the hand holding it would have it
  last_seen: number;
  age: number; // seconds since it was last really seen
  confidence: number; // of that detection
  tracking: number; // 0 to 1, falling while it isn't seen: a guide, not a probability
  held_by: number | null; // a track_id
  hand: HandSide | null;
  // Absent from an older backend
  track?: number; // across all kinds, and kept if it turns out to be another kind
  since?: number; // ms, a frame time: when it was first seen
  sources?: ("whole" | "closer")[]; // seen in the whole picture, in a closer look, or both
  stability?: number; // the share of the latest evidence that is for this name, 0 to 1
  uncertainty?: number; // normalised Shannon entropy of class evidence, 0 to 1
  alternatives?: [name: string, share: number][]; // top alternative labels and shares
  reason?: string; // why it is believed to be there
};

/** A name the detector gave something, and how sure it was. Only its own: none is made up. */
export type Named = [kind: string, confidence: number];

/** One thing detected in a frame, and what became of it. */
export type Judged = {
  names: Named[]; // surest first
  whole: number | null; // how sure, in the whole picture
  closer: number | null; // and in a closer look, if there was one
  bbox: Detection["bbox"];
  state: "confirmed" | "unsure" | "ignored"; // shown, followed but not shown, or neither
  id: string | null; // of the thing it is, if that is shown
  track: number | null;
  lately: Named[] | null; // the evidence of the last seconds, by name
  seconds: number | null; // since it was first seen
  reason: string;
};

type SeenThere = { name: string; confidence: number; bbox: Detection["bbox"] };

/** A part of the frame that was looked at by itself, at full size. */
export type Crop = {
  bbox: Detection["bbox"];
  why: "hand" | "candidate" | "asked";
  hands: ("left" | "right")[]; // that are in it
  track_id: number | null; // whose
  ms: number;
  found: SeenThere[];
  left_out: (SeenThere & { reason: string })[];
};

/** Which parts of a picture to go by: all of it, only looks at hands, or both as monitoring does. */
export type Way = "whole" | "hands" | "both";

/** What the Object Inspector is told of a frame, besides what monitoring is. */
export type Inspection = {
  way: Way;
  detector: { model: string; input_size: number };
  candidates: Judged[];
  crops: Crop[];
  hands: { track_id: number; hand: "left" | "right"; at: [number, number]; scale: number }[];
};

export type Relation =
  | "near"
  | "approaching"
  | "reaching"
  | "possible_contact"
  | "moving_together"
  | "holding"
  | "carrying"
  | "near_mouth"
  | "near_ear"
  | "releasing"
  | "placing_down"
  | "uncertain";

/** What is between a person and a thing now. No entry means nothing is. */
export type Relationship = {
  track_id: number;
  object: string;
  relation: Relation;
  hand: HandSide | null;
  hand_at: [number, number] | null; // pixels
  since: number | null;
  distance: number | null; // from the hand to the thing's box, in shoulder widths or so
};

/** Times in ms are frame times, like timestamp_ms. Seconds are lengths of time. */
export type TrackedPerson = {
  track_id: number; // for this camera and session only, never reused
  segment_id: string; // the stretch of the track an identity belongs to
  state: "confirmed" | "lost"; // lost: not seen in this frame
  observed: boolean; // false: the box is where they are expected to be
  bbox: Detection["bbox"];
  confidence: number | null;
  crowded: boolean; // overlapping someone, so identity is on hold
  identity: Identity;
  posture: {
    state: Posture;
    since: number | null;
    seconds: number;
    // Share of recent poses that agree, 0 to 1, weighted by how well each was seen. Not a
    // calibrated probability. Null while unknown. Absent from an older backend.
    confidence?: number | null;
    reason?: PostureReason | null; // why unknown, or why the latest pose disagrees
  };
  speed?: number | null; // body heights a second, over the last second
  verified_by?: Verification | null;
  observed_seconds: number;
  first_seen: number;
  // 33 MediaPipe points [x px, y px, visibility], only while skeletons are asked for.
  pose: { available: boolean; age?: number; points?: [number, number, number][] };
  // The most telling first. Absent from a backend that doesn't recognise actions.
  actions?: Action[];
  last_action?: LastAction | null;
  paths?: Diagnosis | Record<string, never>; // empty until they have been looked at
  hands?: { left?: TrackedHand; right?: TrackedHand };
};

export type RoomState = {
  occupancy: Occupancy;
  since: number;
  visible: number; // person detections in this frame
  followed: number; // confirmed people seen in this frame
  missing: number; // confirmed people briefly out of sight
  tentative: number; // boxes not yet confirmed as people
  unverified?: number; // confirmed boxes not yet shown to be people (candidates)
  left: number; // people followed and gone this session
  occupied_seconds: number | null;
  last_person_at: number | null;
  covered_seconds: number; // time actually watched this session
  gaps: number; // pauses, lost camera
  recognition: "on" | "off" | "nobody_enrolled";
};

export type EventKind =
  | "monitoring_started"
  | "monitoring_stopped"
  | "coverage_started"
  | "coverage_ended"
  | "person_observed"
  | "person_left"
  | "person_entered"
  | "person_exited"
  | "room_occupied"
  | "room_empty"
  | "posture_changed"
  | "identity_recognised"
  | "identity_assigned"
  | "identity_corrected"
  | "identity_cleared"
  | "identity_suspended"
  | "object_observed"
  | "object_moved"
  | "object_gone"
  | "reached"
  | "picked_up"
  | "holding"
  | "carrying"
  | "drinking_started"
  | "drinking_finished"
  | "placed_down"
  | "released"
  | "phone_at_ear"
  | "using_phone"
  | "reading"
  | "using_laptop"
  | "waving"
  | "hand_at_face"
  | "hand_to_mouth"
  | "hand_moving_at_head"
  | "eating"
  | "combing_hair"
  | "hand_at_ear"
  | "hand_on_head"
  | "hand_at_mouth"
  | "custom";

/** Something that happened. `at` is a frame time: epoch ms from a camera, the place in a video. */
export type MonitorEvent = {
  id: string;
  session_id: string;
  kind: EventKind;
  at: number;
  track_id: number | null;
  segment_id: string | null;
  person_id: number | null;
  previous_person_id: number | null;
  name: string | null;
  previous_name: string | null;
  detail: {
    reason?: string;
    from?: Posture;
    to?: Posture;
    experimental?: boolean; // doorway events
    segment?: string;
    later?: boolean; // a correction made afterwards: `at` is when it was made, by the clock
    // What was done with a thing, or with a hand
    object?: string;
    category?: string;
    hand?: HandSide;
    began?: number;
    seconds?: number;
    quality?: Quality;
    signs?: Sign[];
    action?: string; // the id of the action it began or ended
  };
};

export type Observation = {
  type: "observation";
  camera_id: string;
  frame_id: number;
  timestamp_ms: number;
  source: "camera" | "video";
  frame_width: number;
  frame_height: number;
  people: Detection[];
  objects: Detection[];
  pets: Detection[];
  metrics: {
    inference_ms: number;
    processing_fps: number | null;
    // Only from a backend that follows people.
    tracking_ms?: number;
    pose_ms?: number;
    face_ms?: number;
    interaction_ms?: number;
    closer_ms?: number; // of that: looking closer for small things
    movement_ms?: number; // of that: how people move
    video_ms?: number; // of that: cutting out pictures for the video model
    video_model_ms?: number; // what the model takes for one, beside the frames and not in them
    poses?: number;
    faces?: number;
    hands?: number;
    closer_looks?: number;
  };
  // Null or empty from a backend that only finds things, without following people.
  session_id: string | null;
  room: RoomState | null;
  tracks: TrackedPerson[];
  candidates: Candidate[];
  object_tracks: TrackedThing[];
  // Which of `objects` are of kinds that aren't followed. The rest are to be shown only once
  // they are in object_tracks. Absent if nothing is followed, and from an older backend.
  others?: number[];
  relationships: Relationship[];
  events: MonitorEvent[]; // new in this frame, though possibly dated earlier
  inspection?: Inspection; // only for the Object Inspector
};

export type CameraStatus = "active" | "paused" | "disconnected";

export type StatusMessage = {
  type: "status";
  camera_id: string;
  camera_status: CameraStatus;
  timestamp_ms: number; // when it changed, epoch milliseconds
};

/** What to send with observations, and how to recognise what people do. */
export type Options = { skeleton: boolean; diagnosis: boolean; paths: Paths };
/** The answer to asking for any of them. */
export type OptionsMessage = { type: "options" } & Partial<Options>;

export type MonitorMessage = Observation | StatusMessage | OptionsMessage | { type: "look" };

type Following =
  "session_id" | "room" | "tracks" | "candidates" | "object_tracks" | "relationships" | "events";

/** Fills in what a backend that doesn't follow people leaves out. */
export function readObservation(
  message: Omit<Observation, Following> & Partial<Pick<Observation, Following>>,
): Observation {
  return {
    ...message,
    session_id: message.session_id ?? null,
    room: message.room ?? null,
    tracks: message.tracks ?? [],
    candidates: message.candidates ?? [],
    object_tracks: message.object_tracks ?? [],
    relationships: message.relationships ?? [],
    events: message.events ?? [],
  };
}

export const CATEGORIES = ["people", "objects", "pets"] as const;
export type Category = (typeof CATEGORIES)[number];

/** Where a box sits over the picture, in percent of its width and height. */
export type Placement = { left: number; top: number; width: number; height: number };

/**
 * Places a box over the video. Percentages keep it lined up at any size, as long as the overlay
 * covers exactly the picture, which has the analysed frame's shape. `mirrored` matches a
 * preview shown like a mirror: the box moves, its text doesn't flip.
 */
export function placeBox(
  [xMin, yMin, xMax, yMax]: Detection["bbox"],
  frameWidth: number,
  frameHeight: number,
  mirrored: boolean,
): Placement {
  const left = mirrored ? frameWidth - xMax : xMin;
  return {
    left: (100 * left) / frameWidth,
    top: (100 * yMin) / frameHeight,
    width: (100 * (xMax - xMin)) / frameWidth,
    height: (100 * (yMax - yMin)) / frameHeight,
  };
}

/** How many of each name, most first, then by name. */
export function countNames(names: string[]): [string, number][] {
  const counts = new Map<string, number>();
  for (const name of names) counts.set(name, (counts.get(name) ?? 0) + 1);
  return [...counts].sort(([a, m], [b, n]) => n - m || a.localeCompare(b));
}

/** The last few values, to show a steady number. Null until there is one. */
export class Recent {
  private values: number[] = [];
  private readonly size: number;

  constructor(size = 30) {
    this.size = size;
  }

  add(value: number): void {
    this.values.push(value);
    if (this.values.length > this.size) this.values.shift();
  }

  median(): number | null {
    if (this.values.length === 0) return null;
    const sorted = [...this.values].sort((a, b) => a - b);
    const middle = sorted.length >> 1;
    return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
  }

  /** The value `share` of the way up, 0 to 1, by the nearest rank. */
  percentile(share: number): number | null {
    if (this.values.length === 0) return null;
    const sorted = [...this.values].sort((a, b) => a - b);
    return sorted[Math.min(sorted.length - 1, Math.ceil(share * sorted.length) - 1)] ?? sorted[0];
  }

  mean(): number | null {
    if (this.values.length === 0) return null;
    return this.values.reduce((sum, value) => sum + value, 0) / this.values.length;
  }

  clear(): void {
    this.values = [];
  }
}

const PARTS = [
  "tracking_ms",
  "pose_ms",
  "face_ms",
  "interaction_ms",
  "closer_ms",
  "movement_ms",
  "video_ms",
  "video_model_ms",
] as const;

/** What following people costs a frame, on average lately: pose and faces skip most frames. */
export type PartCosts = Record<(typeof PARTS)[number], number | null>;

const each = (value: (part: (typeof PARTS)[number]) => number | null) =>
  Object.fromEntries(PARTS.map((part) => [part, value(part)])) as PartCosts;

export const NO_COSTS = each(() => null);

/** Works those averages out, from the metrics of each observation. */
export class Costs {
  private recent = PARTS.map((part) => [part, new Recent()] as const);

  add(metrics: Observation["metrics"]): PartCosts {
    for (const [part, values] of this.recent) {
      const ms = metrics[part];
      if (ms !== undefined) values.add(ms);
    }
    const found = new Map(this.recent);
    return each((part) => found.get(part)?.mean() ?? null);
  }
}

const DETECTOR_FAMILIES: [string, string][] = [
  ["yolox_", "YOLOX-"],
  ["dfine_", "D-FINE-"],
  ["rtdetr_v2_", "RT-DETRv2-"],
];

/** "yolox_tiny" → "YOLOX-tiny", "dfine_n" → "D-FINE-n". */
export function detectorName(model: string): string {
  const [prefix, name] = DETECTOR_FAMILIES.find(([p]) => model.startsWith(p)) ?? ["", ""];
  return prefix ? name + model.slice(prefix.length) : model;
}

/** Waits between attempts to reconnect: 1, 2, 4 and 8 seconds, then every 10. */
export function retryDelay(attempt: number): number {
  return Math.min(1000 * 2 ** attempt, 10_000);
}

/**
 * Close codes the backend sends on purpose. Trying again won't help with these, except a
 * detector that couldn't be loaded (1011), which may load next time.
 */
export const CLOSED: Record<number, { message: string; retry: boolean }> = {
  1008: { message: "Only the organiser can use monitoring.", retry: false },
  1011: { message: "The backend couldn't load the detector. Trying again…", retry: true },
  4400: { message: "The backend couldn't read a frame, so monitoring stopped.", retry: false },
  4409: { message: "The camera is now used by another window.", retry: false },
  4423: { message: "A camera is being monitored in another window.", retry: false },
};
export const MONITORING_ELSEWHERE = 4423;
