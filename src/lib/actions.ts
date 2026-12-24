/**
 * Words for what people do, and for the things around them. An action is recognised from signs
 * that were seen or not: they are listed and counted, never turned into a percentage, because
 * nobody has measured how often they are right. How well it is supported decides how it is put:
 * they "appear to be" drinking, are "possibly" drinking, or "may be". Anything that
 * can't be known from looking (whether someone swallowed, or follows what they read) is said to
 * appear so. Kept free of React so its logic can be tested with plain Node: `pnpm test`.
 */
import type {
  Action,
  ActionKind,
  HandSide,
  MonitorEvent,
  Quality,
  Relation,
  Relationship,
  Sign,
  ThingState,
  TrackedThing,
} from "./scene.ts";

/** What the backend's kinds of things are called here. The list of them is cvpipeline.kinds. */
export const KINDS: Record<string, string> = {
  bottle: "bottle",
  cup: "cup",
  glass: "glass",
  phone: "phone",
  laptop: "laptop",
  book: "book",
  backpack: "backpack",
  remote: "remote control",
  bowl: "bowl",
  mouse: "computer mouse",
  keyboard: "keyboard",
  clock: "clock",
  handbag: "handbag",
  suitcase: "suitcase",
  scissors: "pair of scissors",
  toothbrush: "toothbrush",
  spoon: "spoon",
  fork: "fork",
  chair: "chair",
  sofa: "sofa",
  table: "table",
  bed: "bed",
};

/** "bottle", or "something" when what it was isn't known. */
function kindOf(category: string | null | undefined): string {
  return category ? (KINDS[category] ?? category) : "something";
}
const a = (category: string | null | undefined) =>
  category ? `a ${kindOf(category)}` : "something";
const the = (category: string | null | undefined) => (category ? `the ${kindOf(category)}` : "it");

const upper = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

/** "bottle_01" → "Bottle #01", the number it has in this session. */
export function thingName(id: string): string {
  const cut = id.lastIndexOf("_");
  if (cut <= 0) return upper(kindOf(id));
  return `${upper(kindOf(id.slice(0, cut)))} #${id.slice(cut + 1)}`;
}

/** What someone is doing, to follow their name: "appears to be drinking from a bottle". */
export function doingWords(
  action: Pick<Action, "kind" | "category" | "quality">,
  tense: "now" | "past" = "now",
): string {
  const weak = action.quality === "weak";
  const maybe = tense === "now" ? "may be" : "may have been";
  const seems = {
    strong: tense === "now" ? "appears to be" : "appeared to be",
    fair: "possibly",
    weak: maybe,
  }[action.quality];
  const thing = a(action.category);
  switch (action.kind) {
    case "reaching":
      return `reaching towards ${thing}`;
    case "holding":
      return `${weak ? `${maybe} ` : ""}holding ${thing}`;
    case "carrying":
      return `${weak ? `${maybe} ` : ""}carrying ${thing}`;
    case "drinking":
      // Without something seen at the mouth it isn't said what it is drunk from
      return `${seems} drinking${action.category ? ` from ${thing}` : ""}`;
    case "eating":
      return `${seems} eating`;
    case "combing_hair":
      return `${seems} combing or brushing their hair`;
    case "custom":
      return `${seems} doing “${action.category}”`;
    case "phone_at_ear":
      return "holding a phone near the ear";
    case "using_phone":
      return `${seems} using a phone`;
    case "reading":
      return `${seems} looking at a book`;
    case "using_laptop":
      return `${seems} using a laptop`;
    case "waving":
      return `${seems} waving`;
    case "hand_at_face":
      return "a hand at the face";
    case "hand_at_mouth":
      return "a hand at the mouth";
    case "hand_at_ear":
      return "a hand at the ear";
    case "hand_on_head":
      return "a hand on the head";
    case "hand_to_mouth":
      return "bringing a hand to the mouth again and again";
    case "hand_moving_at_head":
      return "moving a hand about the head";
  }
}

/** The same, standing alone. */
export const doingTitle = (...args: Parameters<typeof doingWords>) => upper(doingWords(...args));

const KIND_NAMES: Record<string, string> = {
  hand_to_mouth: "Hand to the mouth",
  hand_moving_at_head: "Hand moving at the head",
  combing_hair: "Combing hair",
  using_phone: "Using a phone",
  using_laptop: "Using a laptop",
  phone_at_ear: "Phone at the ear",
};

/** What one way of recognising says by itself, in a word or two: "Combing hair". */
export const kindName = (kind: string) => KIND_NAMES[kind] ?? upper(kind.replaceAll("_", " "));

/** What was done, as a heading in somebody's memory: "Drinking from a bottle", "Holding a cup". */
export function doneTitle(kind: string, category: string | null): string {
  if (kind === "custom") return category ?? "Something taught";
  if (kind === "drinking" && category) return `Drinking from ${a(category)}`;
  if (kind === "holding" || kind === "carrying") return `${kindName(kind)} ${a(category)}`;
  return kindName(kind);
}

/** What a broad description leaves open. Null for the others. */
export function leftOpen(kind: ActionKind): string | null {
  if (kind === "hand_at_mouth") return "As when eating, drinking or smoking: it can't tell which.";
  if (kind === "hand_at_ear") return "As when listening to a phone, but no phone is seen.";
  return null;
}

/** Where a thing would tell more, that none was seen is worth saying. */
export const NEEDS_THING: ActionKind[] = ["drinking", "eating", "hand_at_mouth"];

const HANDS: Record<HandSide, string> = { left: "Left", right: "Right", both: "Both" };
export const handWords = (hand: HandSide | null) => (hand ? HANDS[hand] : null);

/** What it was recognised from, counted: "4 of 5 signs seen". Those nobody could tell are left out. */
export function signsSeen(signs: Sign[]): string {
  const told = signs.filter(([, seen]) => seen !== null);
  if (told.length === 0) return "No signs noted";
  const seen = told.filter(([, yes]) => yes).length;
  return `${seen} of ${told.length} ${told.length === 1 ? "sign" : "signs"} seen`;
}

/** How well something is supported by what was seen. With nothing to go by it is unknown. */
export const QUALITY_WORDS: Record<Quality, string> = {
  strong: "Strongly supported",
  fair: "Possible",
  weak: "Uncertain",
};

const SOURCES: Record<string, string> = {
  rules: "the things and hands seen",
  movement: "how they move",
  video: "what the pictures look like",
};

/** Which kinds of evidence it was recognised from: "Recognised from how they move." */
export function sourceWords(source: string): string {
  const found = source.split("+").map((name) => SOURCES[name] ?? name);
  const last = found.pop();
  return `Recognised from ${found.length ? `${found.join(", ")} and ` : ""}${last}.`;
}

/** What someone did, in the timeline. `who` starts the sentence. Null for any other event. */
export function describeDone(event: MonitorEvent, who: string): string | null {
  const { category, quality, seconds } = event.detail;
  const weak = quality === "weak";
  const said = quality ?? "fair";
  const thing = event.detail.object ? thingName(event.detail.object) : "Something";
  switch (event.kind) {
    case "object_observed":
      return `${thing} first seen`;
    case "object_moved":
      return `${thing} was moved`;
    case "object_gone":
      return `${thing} is no longer visible`;
    case "reached":
      return `${who} reached towards ${a(category)}`;
    case "picked_up":
      return `${who} ${weak ? "may have " : ""}picked up ${the(category)}`;
    case "placed_down":
      return `${who} ${weak ? "may have put" : "placed"} ${the(category)} down`;
    case "released":
      return `${who} let go of ${the(category)}`;
    case "drinking_started":
      return sentence(who, doingWords({ kind: "drinking", category: null, quality: said }));
    case "drinking_finished":
      return `${who} stopped what looked like drinking${seconds ? ` after ${Math.max(1, Math.round(seconds))}s` : ""}`;
    case "hand_at_face":
      return `${who} touched their face`;
    case "hand_at_mouth":
      return `${who} brought a hand to the mouth`;
    case "hand_at_ear":
      return `${who} held a hand at the ear`;
    case "hand_on_head":
      return `${who} held a hand on the head`;
    case "holding":
    case "carrying":
    case "phone_at_ear":
    case "using_phone":
    case "reading":
    case "using_laptop":
    case "waving":
    case "hand_to_mouth":
    case "hand_moving_at_head":
    case "eating":
    case "combing_hair":
    case "custom":
      return sentence(
        who,
        doingWords({ kind: event.kind, category: category ?? null, quality: said }),
      );
    default:
      return null;
  }
}

const sentence = (who: string, words: string) =>
  `${who} ${/^(may|appears)/.test(words) ? "" : "is "}${words}`;

const STATES: Record<ThingState, string> = {
  visible: "In view",
  stationary: "Not moving",
  moving: "Moving",
  temporarily_lost: "Out of sight",
  no_longer_visible: "No longer visible",
};

/** "Held", or how it is. Held things may be hidden by the hand, and then it says so. */
export function thingState(thing: TrackedThing): string {
  if (thing.held_by !== null) return thing.observed ? "Held" : "Held, hidden from view";
  return STATES[thing.state];
}

/** When it was last really seen: a box remembered or worked out from a hand doesn't count. */
export function lastSeen(thing: Pick<TrackedThing, "observed" | "age">): string {
  if (thing.observed || thing.age < 0.5) return "Now";
  return thing.age < 60
    ? `${Math.max(1, Math.round(thing.age))}s ago`
    : `${Math.floor(thing.age / 60)}m ago`;
}

export const RELATIONS: Record<Relation, string> = {
  near: "Near",
  approaching: "Hand coming closer",
  reaching: "Reaching towards",
  possible_contact: "Perhaps touching",
  moving_together: "Moving with the hand",
  holding: "Holding",
  carrying: "Carrying",
  near_mouth: "At the mouth",
  near_ear: "Near the ear",
  releasing: "Letting go",
  placing_down: "Placing down",
  uncertain: "Not clear whose",
};

/** Being merely near something says little, so those lines are drawn with the diagnostics only. */
const FAINT: Relation[] = ["near", "approaching", "possible_contact", "uncertain"];
export const isFaint = ({ relation }: Pick<Relationship, "relation">) => FAINT.includes(relation);

/** What can be held first, held things before others, then by kind and number. */
export function sortThings(things: TrackedThing[]): TrackedThing[] {
  return [...things].sort(
    (one, two) =>
      Number(two.portable) - Number(one.portable) ||
      Number(two.held_by !== null) - Number(one.held_by !== null) ||
      one.id.localeCompare(two.id),
  );
}
