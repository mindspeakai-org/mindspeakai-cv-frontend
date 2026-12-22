/**
 * Words for what people do with the things around them, and for those things. An action is
 * recognised by rules from signs that were seen or not: they are listed and counted, never
 * turned into a percentage, because nobody has measured how often they are right. Anything that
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

const KINDS: Record<string, string> = {
  bottle: "bottle",
  cup: "cup",
  glass: "glass",
  phone: "phone",
  laptop: "laptop",
  book: "book",
  backpack: "backpack",
  remote: "remote control",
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
  const seems = tense === "now" ? "appears to be" : "appeared to be";
  const maybe = tense === "now" ? "may be" : "may have been";
  const thing = a(action.category);
  switch (action.kind) {
    case "reaching":
      return `reaching towards ${thing}`;
    case "holding":
      return `${weak ? `${maybe} ` : ""}holding ${thing}`;
    case "carrying":
      return `${weak ? `${maybe} ` : ""}carrying ${thing}`;
    case "drinking":
      return `${weak ? maybe : seems} drinking from ${thing}`;
    case "phone_at_ear":
      return "holding a phone near the ear";
    case "using_phone":
      return `${weak ? maybe : seems} using a phone`;
    case "reading":
      return `${weak ? maybe : seems} looking at a book`;
    case "using_laptop":
      return `${weak ? maybe : seems} using a laptop`;
    case "waving":
      return `${weak ? maybe : seems} waving`;
    case "hand_at_face":
      return "a hand at the face";
    case "hand_to_mouth":
      return "bringing a hand to the mouth again and again";
    case "hand_moving_at_head":
      return "moving a hand about the head";
  }
}

/** The same, standing alone. */
export const doingTitle = (...args: Parameters<typeof doingWords>) => upper(doingWords(...args));

const HANDS: Record<HandSide, string> = { left: "Left", right: "Right", both: "Both" };
export const handWords = (hand: HandSide | null) => (hand ? HANDS[hand] : null);

/** What it was recognised from, counted: "4 of 5 signs seen". Those nobody could tell are left out. */
export function signsSeen(signs: Sign[]): string {
  const told = signs.filter(([, seen]) => seen !== null);
  if (told.length === 0) return "No signs noted";
  const seen = told.filter(([, yes]) => yes).length;
  return `${seen} of ${told.length} ${told.length === 1 ? "sign" : "signs"} seen`;
}

export const QUALITY_WORDS: Record<Quality, string> = {
  strong: "Clear",
  fair: "Partly seen",
  weak: "Uncertain",
};

/** What someone did, in the timeline. `who` starts the sentence. Null for any other event. */
export function describeDone(event: MonitorEvent, who: string): string | null {
  const { category, quality, seconds } = event.detail;
  const weak = quality === "weak";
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
      return `${who} ${weak ? "may be" : "appears to be"} drinking`;
    case "drinking_finished":
      return `${who} stopped what looked like drinking${seconds ? ` after ${Math.max(1, Math.round(seconds))}s` : ""}`;
    case "hand_at_face":
      return `${who} touched their face`;
    case "holding":
    case "carrying":
    case "phone_at_ear":
    case "using_phone":
    case "reading":
    case "using_laptop":
    case "waving":
    case "hand_to_mouth":
    case "hand_moving_at_head": {
      const words = doingWords({
        kind: event.kind as ActionKind,
        category: category ?? null,
        quality: quality ?? "fair",
      });
      return `${who} ${/^(may|appears)/.test(words) ? "" : "is "}${words}`;
    }
    default:
      return null;
  }
}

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
