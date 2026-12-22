import assert from "node:assert/strict";
import { test } from "node:test";
import {
  describeDone,
  doingTitle,
  doingWords,
  isFaint,
  lastSeen,
  signsSeen,
  sortThings,
  thingName,
  thingState,
} from "./actions.ts";
import { describeEvent, placeHand, timeline, unfollowed } from "./human.ts";
import type { ActionKind, MonitorEvent, TrackedThing } from "./scene.ts";

const event = (
  kind: MonitorEvent["kind"],
  detail: MonitorEvent["detail"] = {},
  at = 0,
): MonitorEvent => ({
  id: `${kind}-${at}`,
  session_id: "a",
  kind,
  at,
  track_id: 1,
  segment_id: null,
  person_id: null,
  previous_person_id: null,
  name: "Rahul",
  previous_name: null,
  detail,
});

const thing = (id: string, changes: Partial<TrackedThing> = {}): TrackedThing => ({
  id,
  category: id.split("_")[0],
  number: 1,
  state: "stationary",
  portable: true,
  bbox: [100, 100, 120, 160],
  observed: true,
  predicted: false,
  last_seen: 0,
  age: 0,
  confidence: 0.8,
  tracking: 1,
  held_by: null,
  hand: null,
  ...changes,
});

test("things are numbered for the session", () => {
  assert.equal(thingName("bottle_01"), "Bottle #01");
  assert.equal(thingName("remote_12"), "Remote control #12");
});

test("what can't be known from looking is said to appear so", () => {
  const drinking = { kind: "drinking", category: "bottle", quality: "strong" } as const;
  assert.equal(doingWords(drinking), "appears to be drinking from a bottle");
  assert.equal(doingWords({ ...drinking, quality: "weak" }), "may be drinking from a bottle");
  assert.equal(doingTitle(drinking, "past"), "Appeared to be drinking from a bottle");
  for (const kind of ["using_phone", "reading", "using_laptop"] as ActionKind[])
    assert.match(doingWords({ kind, category: null, quality: "strong" }), /^appears to be /);
  assert.equal(
    doingWords({ kind: "phone_at_ear", category: "phone", quality: "strong" }),
    "holding a phone near the ear", // not "talking on the phone"
  );
});

test("the timeline tells a drink from start to finish, in the order it happened", () => {
  const bottle = { object: "bottle_01", category: "bottle", quality: "strong" } as const;
  const posture = (from: "standing" | "sitting", to: "standing" | "sitting", at: number) =>
    event("posture_changed", { from, to }, at);
  // Recognising that something was put down takes a moment, so its line arrives late.
  const arrived = [
    posture("standing", "sitting", 1000),
    event("object_observed", bottle, 500),
    event("reached", bottle, 2000),
    event("picked_up", bottle, 3000),
    event("drinking_started", bottle, 4000),
    event("drinking_finished", { ...bottle, seconds: 5.4 }, 9400),
    posture("sitting", "standing", 11_000),
    event("placed_down", bottle, 10_000),
  ];
  assert.deepEqual(timeline("a", arrived).reverse().map(describeEvent), [
    "Bottle #01 first seen",
    "Rahul sat down",
    "Rahul reached towards a bottle",
    "Rahul picked up the bottle",
    "Rahul appears to be drinking",
    "Rahul stopped what looked like drinking after 5s",
    "Rahul placed the bottle down",
    "Rahul stood up",
  ]);
});

test("few signs make a careful sentence", () => {
  const weak = { object: "cup_01", category: "cup", quality: "weak" } as const;
  assert.equal(describeEvent(event("picked_up", weak)), "Rahul may have picked up the cup");
  assert.equal(describeEvent(event("drinking_started", weak)), "Rahul may be drinking");
  assert.equal(describeEvent(event("placed_down", weak)), "Rahul may have put the cup down");
  assert.equal(describeEvent(event("holding", weak)), "Rahul may be holding a cup");
  assert.equal(
    describeEvent(event("holding", { ...weak, quality: "strong" })),
    "Rahul is holding a cup",
  );
  assert.equal(
    describeEvent(event("using_phone", { category: "phone", quality: "fair" })),
    "Rahul appears to be using a phone",
  );
  assert.equal(describeDone(event("room_empty"), "Rahul"), null);
});

test("signs are counted, never made into a percentage", () => {
  assert.equal(
    signsSeen([
      ["The bottle was raised to the mouth", true],
      ["The elbow bent", true],
      ["The bottle tilted", null],
      ["The bottle was lowered again", false],
    ]),
    "2 of 3 signs seen",
  );
  assert.equal(signsSeen([]), "No signs noted");
});

test("a thing remembered is not a thing seen", () => {
  assert.equal(lastSeen(thing("cup_01")), "Now");
  assert.equal(lastSeen(thing("cup_01", { observed: false, age: 3.2 })), "3s ago");
  assert.equal(lastSeen(thing("cup_01", { observed: false, age: 75 })), "1m ago");
  assert.equal(thingState(thing("cup_01")), "Not moving");
  assert.equal(thingState(thing("cup_01", { held_by: 1, state: "moving" })), "Held");
  assert.equal(
    thingState(thing("cup_01", { held_by: 1, observed: false })),
    "Held, hidden from view",
  );
});

test("things held come first, furniture last", () => {
  const order = sortThings([
    thing("chair_01", { portable: false }),
    thing("cup_01"),
    thing("bottle_02", { held_by: 1 }),
    thing("bottle_01"),
  ]).map(({ id }) => id);
  assert.deepEqual(order, ["bottle_02", "bottle_01", "cup_01", "chair_01"]);
});

test("a thing followed isn't drawn twice", () => {
  const found = { class_id: 39, label: "bottle", confidence: 0.8 };
  const boxes = [
    { ...found, bbox: [101, 100, 121, 160] as [number, number, number, number] },
    { ...found, bbox: [300, 100, 320, 160] as [number, number, number, number] },
  ];
  assert.deepEqual(unfollowed(boxes, [thing("bottle_01")]), [boxes[1]]);
});

test("being near something is a faint link, holding it is not", () => {
  assert.equal(isFaint({ relation: "near" }), true);
  assert.equal(isFaint({ relation: "uncertain" }), true);
  assert.equal(isFaint({ relation: "holding" }), false);
});

test("a hand is placed over the picture, mirrored with it", () => {
  const points = Array.from({ length: 21 }, (_, i): [number, number] => [100 + i, 50]);
  const { bones, joints } = placeHand(points, 400, 200, true);
  assert.equal(joints.length, 21);
  assert.equal(bones.length, 21);
  assert.deepEqual(joints[0], { x: 75, y: 25 });
});
