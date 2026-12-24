/**
 * The Object Inspector's reasoning: what to present as recognised, which crop belongs to which
 * hand, and what became of an object during a guided test. It only sums up what the backend
 * sent: no name or figure is made up here. Kept free of React so it can be tested with plain
 * Node: `pnpm test`.
 */
import { doingWords } from "./actions.ts";
import type { Crop, Detection, Inspection, Judged, Observation, TrackedThing } from "./scene.ts";

/** A kind of thing that can be recognised, from the backend's cvpipeline.kinds. */
export type KindInfo = {
  name: string;
  label: string; // what the detector calls it
  title: string;
  limit: number; // how sure the detector must be of it, 0 to 1
  portable: boolean;
  handheld: boolean;
  actions: boolean; // whether what people do with it is told
};
export type Kinds = {
  kinds: KindInfo[];
  limits: {
    people: number;
    people_going_on: number;
    things_seen: number;
    things_candidate: number;
  };
  situations: string[];
  outcomes: string[];
};

export type Verdict = "correct" | "incorrect" | "unknown" | "missed";
/** What is known of a judgement besides the verdict. Words and numbers only, never a picture. */
export type FeedbackDetails = {
  confidence?: number;
  sources?: ("whole" | "closer")[];
  names?: [string, number][];
  state?: string;
  reason?: string;
  track?: number;
  seconds?: number;
  width?: number;
  height?: number;
  picture_width?: number;
  picture_height?: number;
  way?: string;
  detector?: string;
  situation?: string;
  outcome?: string;
};
export type NewFeedback = {
  verdict: Verdict;
  predicted: string | null;
  expected: string | null; // a kind, "other" or "nothing"
  details: FeedbackDetails;
};
export type FeedbackEntry = NewFeedback & { id: number; at: number };
export type FeedbackSummary = Record<Verdict, number> & {
  tested: number;
  kinds: ({ kind: string; tested: number } & Record<Verdict, number>)[];
  confused: { expected: string | null; predicted: string; times: number }[];
};

export const titleOf = (kinds: KindInfo[], name: string): string =>
  kinds.find((kind) => kind.name === name)?.title ?? name.charAt(0).toUpperCase() + name.slice(1);
/** The detector's own word: "cell phone" for what is shown as a mobile phone. */
export const labelOf = (kinds: KindInfo[], name: string): string =>
  kinds.find((kind) => kind.name === name)?.label ?? name;

const ORIGINS = {
  both: "Whole picture and closer look",
  whole: "Whole picture",
  closer: "Closer look",
};
/** Where one detection came from. */
export const originOf = ({ whole, closer }: Pick<Judged, "whole" | "closer">): string =>
  ORIGINS[whole === null ? "closer" : closer === null ? "whole" : "both"];

/** What the page presents as recognised. */
export type Result = {
  title: string; // "Computer mouse", or "Unknown"
  status: "Confirmed" | "Remembered" | "Not sure" | "Nothing recognised";
  source: string | null;
  track: number | null;
  seconds: number | null;
  confidence: number | null;
  reason: string;
  candidates: [name: string, share: number][]; // names it was given, while it isn't sure
  bbox: Detection["bbox"] | null;
  uncertainty?: number | null;
};

const area = ([x1, y1, x2, y2]: Detection["bbox"]) => Math.max(0, x2 - x1) * Math.max(0, y2 - y1);

/** Whether a hand is on a box, or within half a forearm or so of it. */
function byHand(box: Detection["bbox"], hands: Inspection["hands"]): boolean {
  return hands.some(({ at: [x, y], scale }) => {
    const across = Math.max(box[0] - x, 0, x - box[2]);
    const down = Math.max(box[1] - y, 0, y - box[3]);
    return Math.hypot(across, down) <= scale / 2;
  });
}

export const inSight = (thing: TrackedThing) =>
  thing.state !== "temporarily_lost" && thing.state !== "no_longer_visible";

const isFresh = (thing: TrackedThing) => inSight(thing) && (thing.observed || thing.age < 0.05);

// Actions that genuinely indicate holding/using an object (excludes reaching, putting_down, etc.)
const HOLDING_ACTIONS = new Set([
  "holding",
  "carrying",
  "drinking",
  "eating",
  "using_phone",
  "phone_at_ear",
  "using_laptop",
  "reading",
]);

/**
 * The one thing to present: that `chosen` by its track, or else freshly observed visible objects
 * before remembered ones, what is in or by a hand before what isn't, confirmed before unsure, and
 * the largest. Furniture isn't held up to a camera, so it is only presented when chosen.
 */
export function foremost(seen: Observation, kinds: KindInfo[], chosen: number | null): Result {
  const { hands = [], candidates = [] } = seen.inspection ?? {};
  const portable = new Set(kinds.filter((kind) => kind.portable).map((kind) => kind.name));
  const things = seen.object_tracks.filter((thing) => thing.state !== "no_longer_visible");
  const picked = things.find((thing) => chosen !== null && thing.track === chosen);
  const ranked = [
    ...things
      .filter((thing) => thing.portable)
      .map((thing) => ({
        // Freshly observed objects always outrank remembered/stale ones so a lost object never
        // hides a currently visible object in view.
        rank: [isFresh(thing), byHand(thing.bbox, hands) || thing.held_by !== null, inSight(thing), true],
        size: area(thing.bbox),
        result: () => confirmed(thing, seen, kinds),
      })),
    ...candidates
      .filter((found) => found.state === "unsure" && portable.has(found.names[0]?.[0]))
      .map((found) => ({
        rank: [true, byHand(found.bbox, hands), true, false],
        size: area(found.bbox),
        result: () => unsure(found),
      })),
  ].sort((one, other) => {
    const first = one.rank.findIndex((value, index) => value !== other.rank[index]);
    return first < 0 ? other.size - one.size : one.rank[first] ? -1 : 1;
  });
  if (picked) return confirmed(picked, seen, kinds);
  return (
    ranked[0]?.result() ?? {
      title: "Unknown",
      status: "Nothing recognised",
      source: null,
      track: null,
      seconds: null,
      confidence: null,
      reason: "Nothing that can be picked up was detected.",
      candidates: [],
      bbox: null,
      uncertainty: null,
    }
  );
}

function confirmed(thing: TrackedThing, seen: Observation, kinds: KindInfo[]): Result {
  const sources = thing.sources ?? [];
  const where = sources.length === 2 ? "both" : (sources[0] ?? "whole");
  const fresh = isFresh(thing);
  return {
    title: titleOf(kinds, thing.category),
    status: fresh ? "Confirmed" : "Remembered",
    source: `${ORIGINS[where]}, ${fresh ? "seen repeatedly" : "not seen in this frame"}`,
    track: thing.track ?? null,
    seconds: thing.since === undefined ? null : (seen.timestamp_ms - thing.since) / 1000,
    confidence: thing.confidence,
    reason: fresh
      ? (thing.reason ?? "")
      : `Last seen ${thing.age.toFixed(1)} s ago, and thought to be there still`,
    candidates: thing.alternatives ?? [],
    bbox: thing.bbox,
    uncertainty: thing.uncertainty ?? null,
  };
}

const unsure = (found: Judged): Result => ({
  title: "Unknown",
  status: "Not sure",
  source: originOf(found),
  track: null,
  seconds: found.seconds,
  confidence: Math.max(found.whole ?? 0, found.closer ?? 0),
  reason: found.reason,
  candidates: found.lately ?? found.names,
  bbox: found.bbox,
});

/** Where a crop is shown: by the hand in it. */
export type Slot = "left" | "right" | "both" | "other";
export const slotOf = ({ hands }: Pick<Crop, "hands">): Slot =>
  hands.length > 1 ? "both" : (hands[0] ?? "other");

/** Situations in which nothing should be found, or nothing any more. */
export const NOTHING_THERE = ["empty hands", "hand near the face", "window behind", "empty desk"];
const TAKEN_AWAY = "taken away";
const NOT_HELD = "in view, not held";

export type Proposal = NewFeedback & { outcome: string };

/**
 * What became of an object while somebody held it up: counted from every answer, then put as a
 * proposal, which they confirm or correct. What was in view `before` the test isn't taken for a
 * wrong name of the object.
 */
export class Trial {
  readonly expected: string; // a kind, "other", or "nothing"
  readonly situation: string;
  private readonly before: ReadonlySet<string>;
  private frames = 0;
  private began: number | null = null;
  private latest: Observation | null = null;
  private detected = 0; // frames in which the detector gave its name to anything
  private best: Judged | null = null; // and the surest of those
  private shown = new Map<string, { frames: number; first: number; ids: Set<string> }>();
  private last = new Map<string, TrackedThing>();
  private held = false;
  private said = new Set<string>();

  constructor(expected: string, situation: string, before: Iterable<string> = []) {
    this.expected = NOTHING_THERE.includes(situation) ? "nothing" : expected;
    this.situation = situation;
    this.before = new Set(before);
  }

  add(seen: Observation): void {
    this.frames += 1;
    this.began ??= seen.timestamp_ms;
    this.latest = seen;
    const sure = (found: Judged) => found.names.find(([name]) => name === this.expected)?.[1] ?? 0;
    const named = (seen.inspection?.candidates ?? []).filter((found) => sure(found) > 0);
    if (named.length > 0) this.detected += 1;
    for (const found of named) if (!this.best || sure(found) > sure(this.best)) this.best = found;
    const kinds = new Set<string>();
    for (const thing of seen.object_tracks) {
      if (!thing.portable || !inSight(thing)) continue;
      this.last.set(thing.category, thing);
      if (thing.category === this.expected && thing.held_by !== null) this.held = true;
      if (this.old(thing)) continue;
      const known = this.shown.get(thing.category) ?? {
        frames: 0,
        first: seen.timestamp_ms - this.began,
        ids: new Set(),
      };
      if (!kinds.has(thing.category)) known.frames += 1;
      known.ids.add(thing.id);
      kinds.add(thing.category);
      this.shown.set(thing.category, known);
    }
    for (const track of seen.tracks)
      for (const action of track.actions ?? []) {
        this.said.add(doingWords(action));
        // Only actual holding/using actions count as held — never reaching or putting down.
        if (action.category === this.expected && HOLDING_ACTIONS.has(action.kind)) {
          this.held = true;
        }
      }
  }

  /** In view before the test, so not the object under a wrong name. */
  private old = (thing: TrackedThing) =>
    this.expected !== "nothing" && thing.category !== this.expected && this.before.has(thing.id);

  /** Everything shown, by the share of frames it was shown in. */
  get names(): { name: string; share: number; after: number; numbers: number }[] {
    return [...this.shown]
      .map(([name, { frames, first, ids }]) => ({
        name,
        share: frames / this.frames,
        after: first / 1000,
        numbers: ids.size,
      }))
      .sort((one, other) => other.share - one.share);
  }

  /** The share of frames in which the detector itself gave the object its name. */
  get detections(): number {
    return this.frames ? this.detected / this.frames : 0;
  }

  /** What people were said to be doing meanwhile. */
  get actions(): string[] {
    return [...this.said];
  }

  get answers(): number {
    return this.frames;
  }

  /** What came of it, as far as the counts tell. */
  proposal(): Proposal {
    return this.as(this.outcome());
  }

  private outcome(): string {
    const { expected, situation } = this;
    const right = this.names.find(({ name }) => name === expected);
    const there = this.latest?.object_tracks.some(
      (thing) => thing.category === expected && inSight(thing),
    );
    if (situation === TAKEN_AWAY) {
      if (there) return "shown and kept";
      // Removal fails if a newly-appeared false object took the removed object's place.
      if (this.wrong) return "wrong name";
      return "nothing wrongly shown";
    }
    if (right) {
      if (situation === NOT_HELD && this.held) return "said to be held by someone";
      return there && right.numbers === 1 ? "shown and kept" : "shown, then lost";
    }
    if (this.wrong) return "wrong name";
    if (expected === "nothing" || expected === "other") return "nothing wrongly shown";
    return this.detected ? "detected but not shown" : "never detected";
  }

  /** The kind most often shown that it isn't. */
  private get wrong(): string | null {
    return this.names.find(({ name }) => name !== this.expected)?.name ?? null;
  }

  /** What an outcome says of the recognition: whoever held the object may know better than the
   * counts. `predicted` is null in an "incorrect" one if they have to say what it was taken for. */
  as(outcome: string): Proposal {
    const { expected } = this;
    const away = this.situation === TAKEN_AWAY;
    const real = expected !== "nothing" && expected !== "other"; // a kind it has a name for
    const [verdict, predicted, was]: [Verdict, string | null, string] = (() => {
      switch (outcome) {
        case "wrong name":
          return ["incorrect", this.wrong, expected];
        case "never detected":
        case "detected but not shown":
        case "nothing wrongly shown":
          if (expected === "nothing") return ["correct", null, expected];
          if (away && real) return ["correct", expected, expected];
          return ["missed", null, expected]; // also what it has no name for, and gave none
        default: // it was shown
          if (!real) return ["incorrect", this.wrong, expected];
          if (away && outcome === "shown and kept") return ["incorrect", expected, "nothing"];
          return ["correct", expected, expected];
      }
    })();
    const details = this.details(predicted, outcome);
    return { verdict, predicted, expected: was, outcome, details };
  }

  private details(predicted: string | null, outcome: string): FeedbackDetails {
    const seen = this.latest;
    if (!seen) return { situation: this.situation, outcome };
    const thing = predicted === null ? undefined : this.last.get(predicted);
    const known = thing
      ? ofThing(thing, seen)
      : this.best && predicted === null
        ? ofJudged(this.best, seen)
        : ofPicture(seen);
    return { ...known, situation: this.situation, outcome };
  }
}

const ofPicture = (seen: Observation): FeedbackDetails => ({
  picture_width: seen.frame_width,
  picture_height: seen.frame_height,
  ...(seen.inspection && {
    way: seen.inspection.way,
    detector: seen.inspection.detector.model,
  }),
});
const sizes = ([x1, y1, x2, y2]: Detection["bbox"]) => ({
  width: Math.round(Math.max(0, x2 - x1)),
  height: Math.round(Math.max(0, y2 - y1)),
});

/** What is kept of something shown, when somebody judges it. */
export const ofThing = (thing: TrackedThing, seen: Observation): FeedbackDetails => ({
  ...ofPicture(seen),
  ...sizes(thing.bbox),
  confidence: thing.confidence,
  sources: thing.sources ?? [],
  state: thing.state,
  ...(thing.reason && { reason: thing.reason }),
  ...(thing.track !== undefined && { track: thing.track }),
  ...(thing.since !== undefined && {
    seconds: Math.max(0, (seen.timestamp_ms - thing.since) / 1000),
  }),
});

/** And of a detection. */
export const ofJudged = (found: Judged, seen: Observation): FeedbackDetails => ({
  ...ofPicture(seen),
  ...sizes(found.bbox),
  confidence: Math.max(found.whole ?? 0, found.closer ?? 0),
  sources: [
    ...(found.whole === null ? [] : (["whole"] as const)),
    ...(found.closer === null ? [] : (["closer"] as const)),
  ],
  names: found.names.slice(0, 10),
  state: found.state,
  reason: found.reason,
  ...(found.track !== null && { track: found.track }),
  ...(found.seconds !== null && { seconds: found.seconds }),
});

/** For the list: what is shown first, then what may be, then the rest; surest first in each. */
export function inOrder(candidates: Judged[]): Judged[] {
  const rank = { confirmed: 0, unsure: 1, ignored: 2 };
  const sure = (found: Judged) => Math.max(found.whole ?? 0, found.closer ?? 0);
  return [...candidates].sort(
    (one, other) =>
      rank[one.state] - rank[other.state] ||
      (one.state === "confirmed" && other.state === "confirmed"
        ? (one.track ?? 0) - (other.track ?? 0)
        : sure(other) - sure(one)),
  );
}
