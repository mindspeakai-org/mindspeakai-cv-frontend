import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { KINDS } from "./actions.ts";
import {
  Trial,
  foremost,
  inOrder,
  labelOf,
  ofJudged,
  originOf,
  slotOf,
  titleOf,
  type KindInfo,
} from "./inspector.ts";
import { readObservation, type Judged, type Observation, type TrackedThing } from "./scene.ts";

const kind = (name: string, title: string, label = name, portable = true): KindInfo => ({
  name,
  label,
  title,
  limit: 0.4,
  portable,
  handheld: portable,
  actions: false,
});
const kinds = [
  kind("mouse", "Computer mouse"),
  kind("phone", "Mobile phone", "cell phone"),
  kind("remote", "Remote control"),
  kind("sofa", "Sofa", "couch", false),
];

const thing = (category: string, more: Partial<TrackedThing> = {}): TrackedThing => ({
  id: `${category}_01`,
  category,
  number: 1,
  state: "visible",
  portable: true,
  bbox: [100, 100, 150, 130],
  observed: true,
  predicted: false,
  last_seen: 0,
  age: 0,
  confidence: 0.71,
  tracking: 1,
  held_by: null,
  hand: null,
  track: 4,
  since: 0,
  sources: ["whole", "closer"],
  stability: 1,
  reason: "Seen repeatedly, and a closer look agrees",
  ...more,
});
const judged = (names: Judged["names"], more: Partial<Judged> = {}): Judged => ({
  names,
  whole: names[0][1],
  closer: null,
  bbox: [100, 100, 150, 130],
  state: "unsure",
  id: null,
  track: null,
  lately: names,
  seconds: 1.2,
  reason: "Seen 1 of 3 times",
  ...more,
});

function seen(
  at: number,
  things: TrackedThing[] = [],
  candidates: Judged[] = [],
  more: Partial<Observation> = {},
): Observation {
  return readObservation({
    type: "observation",
    camera_id: "browser",
    frame_id: at,
    timestamp_ms: at * 1000,
    source: "camera",
    frame_width: 1280,
    frame_height: 720,
    people: [],
    objects: [],
    pets: [],
    metrics: { inference_ms: 90, processing_fps: 5 },
    object_tracks: things,
    inspection: {
      way: "both",
      detector: { model: "dfine_n", input_size: 512 },
      candidates,
      crops: [],
      hands: [{ track_id: 1, hand: "right", at: [160, 115], scale: 80 }],
    },
    ...more,
  });
}

test("the kinds have the same names here as in the backend's list of them", (t) => {
  const list = new URL("../../../pipeline/src/cvpipeline/kinds.py", import.meta.url);
  if (!existsSync(list)) return t.skip("the pipeline isn't checked out beside this");
  const names = [...readFileSync(list, "utf8").matchAll(/^ {8}Kind\("(\w+)"/gm)].map((m) => m[1]);
  assert.ok(names.length >= 20);
  assert.deepEqual(names.filter((name) => !(name in KINDS)), []);
});

test("a thing is called what the backend calls it, and what the detector does", () => {
  assert.equal(titleOf(kinds, "phone"), "Mobile phone");
  assert.equal(labelOf(kinds, "phone"), "cell phone");
  assert.equal(titleOf(kinds, "vase"), "Vase"); // a detector's word that isn't followed
  assert.equal(originOf({ whole: 0.4, closer: null }), "Whole picture");
  assert.equal(originOf({ whole: null, closer: 0.4 }), "Closer look");
  assert.equal(originOf({ whole: 0.3, closer: 0.4 }), "Whole picture and closer look");
});

test("something confirmed is presented with where and for how long it was seen", () => {
  const result = foremost(seen(3.2, [thing("mouse")]), kinds, null);
  assert.equal(result.title, "Computer mouse");
  assert.equal(result.status, "Confirmed");
  assert.equal(result.source, "Whole picture and closer look, seen repeatedly");
  assert.equal(result.track, 4);
  assert.equal(result.seconds, 3.2);
});

test("something unsure is unknown, with the names the detector gave it and no others", () => {
  const found = judged([["phone", 0.4], ["remote", 0.38]], {
    reason: "Conflicting names: mobile phone or remote control",
  });
  const result = foremost(seen(1, [], [found]), kinds, null);
  assert.equal(result.title, "Unknown");
  assert.equal(result.status, "Not sure");
  assert.deepEqual(result.candidates, [["phone", 0.4], ["remote", 0.38]]);
  assert.match(result.reason, /Conflicting/);
  assert.equal(foremost(seen(1), kinds, null).status, "Nothing recognised");
});

test("what is in a hand comes before what is larger and further away", () => {
  const poster = thing("phone", { id: "phone_01", bbox: [800, 0, 1200, 600], track: 1 });
  const held = judged([["mouse", 0.35]]);
  assert.equal(foremost(seen(1, [poster], [held]), kinds, null).status, "Not sure");
  assert.equal(foremost(seen(1, [poster], [held]), kinds, 1).title, "Mobile phone"); // chosen
  const sofa = thing("sofa", { portable: false });
  assert.equal(foremost(seen(1, [sofa]), kinds, null).status, "Nothing recognised");
});

test("something out of sight says so", () => {
  const gone = thing("mouse", { observed: false, age: 1.4, state: "temporarily_lost" });
  const result = foremost(seen(3, [gone]), kinds, null);
  assert.equal(result.status, "Remembered");
  assert.match(result.reason, /Last seen 1.4 s ago/);
});

test("freshly visible objects outrank remembered held objects", () => {
  const remembered = thing("phone", {
    id: "phone_01",
    observed: false,
    age: 2.0,
    held_by: 1,
    state: "temporarily_lost",
    track: 1,
  });
  const fresh = thing("bottle", {
    id: "bottle_02",
    observed: true,
    age: 0,
    state: "visible",
    track: 2,
  });
  const result = foremost(seen(4, [remembered, fresh]), kinds, null);
  assert.equal(result.title, "Bottle");
  assert.equal(result.status, "Confirmed");
});

test("reaching does not count as held and removal fails if a false object appears", () => {
  const reaching = seen(1, [thing("cup", { held_by: null })]);
  reaching.tracks = [
    {
      track_id: 1,
      bbox: [0, 0, 100, 100],
      actions: [
        {
          id: "a1",
          kind: "reaching",
          category: "cup",
          quality: "fair",
          source: "rules",
          started_at: 0,
          hand: "right",
          signs: [],
        },
      ],
    } as unknown as Observation["tracks"][number],
  ];
  const reachRun = trial("cup", "in view, not held", [reaching]);
  assert.equal(reachRun.proposal().outcome, "shown and kept");

  const replaced = seen(2, [thing("book", { id: "book_99", track: 99 })]);
  const remRun = trial("phone", "taken away", [replaced]);
  assert.equal(remRun.proposal().outcome, "wrong name");
});

test("a crop belongs to the hand in it, or to both", () => {
  assert.equal(slotOf({ hands: ["left"] }), "left");
  assert.equal(slotOf({ hands: ["left", "right"] }), "both");
  assert.equal(slotOf({ hands: [] }), "other");
});

function trial(expected: string, situation: string, answers: Observation[], before: string[] = []) {
  const run = new Trial(expected, situation, before);
  answers.forEach((answer) => run.add(answer));
  return run;
}

test("a test tells what became of the object", () => {
  const outcome = (...of: Parameters<typeof trial>) => {
    const { verdict, outcome, predicted } = trial(...of).proposal();
    return [verdict, outcome, predicted];
  };
  const calm = "in one hand";
  assert.deepEqual(outcome("mouse", calm, [seen(0), seen(1)]), ["missed", "never detected", null]);
  assert.deepEqual(outcome("mouse", calm, [seen(0, [], [judged([["mouse", 0.3]])]), seen(1)]), [
    "missed",
    "detected but not shown",
    null,
  ]);
  assert.deepEqual(outcome("mouse", calm, [seen(0), seen(1, [thing("remote")])]), [
    "incorrect",
    "wrong name",
    "remote",
  ]);
  const mouse = thing("mouse");
  assert.deepEqual(outcome("mouse", calm, [seen(0), seen(1, [mouse]), seen(2, [mouse])]), [
    "correct",
    "shown and kept",
    "mouse",
  ]);
  assert.deepEqual(outcome("mouse", calm, [seen(1, [mouse]), seen(2)])[1], "shown, then lost");
  const another = thing("mouse", { id: "mouse_02" });
  assert.deepEqual(
    outcome("mouse", calm, [seen(1, [mouse]), seen(2, [another])])[1],
    "shown, then lost", // it came back under another number
  );
});

test("what was there before a test isn't the object by a wrong name", () => {
  const answers = [seen(0, [thing("remote")]), seen(1, [thing("remote")])];
  assert.equal(trial("mouse", "in one hand", answers, ["remote_01"]).proposal().verdict, "missed");
  assert.equal(trial("mouse", "in one hand", answers).proposal().predicted, "remote");
});

test("where there is nothing, anything shown is wrong, also if it was before", () => {
  const phone = [seen(0, [thing("phone")])];
  const wrong = trial("mouse", "window behind", phone, ["phone_01"]).proposal();
  assert.deepEqual([wrong.verdict, wrong.predicted, wrong.expected], [
    "incorrect",
    "phone",
    "nothing",
  ]);
  const right = trial("mouse", "empty hands", [seen(0)]).proposal();
  assert.deepEqual([right.verdict, right.predicted, right.expected, right.outcome], [
    "correct",
    null,
    "nothing",
    "nothing wrongly shown",
  ]);
});

test("once taken away it should go, and lying there nobody should hold it", () => {
  const mouse = thing("mouse");
  const stays = trial("mouse", "taken away", [seen(0, [mouse]), seen(5, [mouse])]).proposal();
  assert.deepEqual([stays.verdict, stays.predicted, stays.expected], [
    "incorrect",
    "mouse",
    "nothing",
  ]);
  const goes = trial("mouse", "taken away", [seen(0, [mouse]), seen(5)]).proposal();
  assert.deepEqual([goes.verdict, goes.predicted, goes.expected, goes.outcome], [
    "correct",
    "mouse", // so that it can be told which object this was tried with
    "mouse",
    "nothing wrongly shown",
  ]);
  const held = trial("mouse", "in view, not held", [seen(0, [thing("mouse", { held_by: 1 })])]);
  assert.equal(held.proposal().outcome, "said to be held by someone");
});

test("whoever held the object can put right what came of it", () => {
  const run = trial("mouse", "in one hand", [seen(0, [thing("remote")])]);
  const says = (outcome: string, of = run) => {
    const { verdict, predicted, expected, details } = of.as(outcome);
    assert.equal(details.outcome, outcome);
    return [verdict, predicted, expected];
  };
  assert.deepEqual(says("wrong name"), ["incorrect", "remote", "mouse"]);
  assert.deepEqual(says("never detected"), ["missed", null, "mouse"]);
  assert.deepEqual(says("shown and kept"), ["correct", "mouse", "mouse"]);
  const pouch = trial("other", "in one hand", [seen(0)]);
  assert.deepEqual(says("nothing wrongly shown", pouch), ["missed", null, "other"]);
  assert.deepEqual(says("wrong name", pouch), ["incorrect", null, "other"]); // they say what
  assert.deepEqual(says("never detected", trial("cup", "empty desk", [seen(0)])), [
    "correct",
    null,
    "nothing",
  ]);
});

test("a test keeps figures of what it was about", () => {
  const run = trial("mouse", "in one hand", [seen(0), seen(1, [thing("mouse")]), seen(2, [thing("mouse")])]);
  assert.deepEqual(run.names, [{ name: "mouse", share: 2 / 3, after: 1, numbers: 1 }]);
  const { details } = run.proposal();
  assert.equal(details.track, 4);
  assert.equal(details.width, 50);
  assert.equal(details.way, "both");
  assert.equal(details.detector, "dfine_n");
  assert.equal(details.situation, "in one hand");
  assert.equal(details.outcome, "shown and kept");
});

test("what is kept of a detection is words and numbers the backend takes", () => {
  const kept = ofJudged(judged([["mouse", 0.35]], { closer: 0.4 }), seen(1));
  assert.deepEqual(kept.sources, ["whole", "closer"]);
  assert.equal(kept.confidence, 0.4);
  assert.ok(!("track" in kept)); // it has none yet
});

test("what is shown is listed first, in the order it was found", () => {
  const list = [
    judged([["vase", 0.6]], { state: "ignored" }),
    judged([["remote", 0.3]]),
    judged([["mouse", 0.5]], { state: "confirmed", track: 2 }),
    judged([["phone", 0.9]]),
    judged([["phone", 0.4]], { state: "confirmed", track: 1 }),
  ];
  assert.deepEqual(inOrder(list).map((found) => found.names[0][1]), [0.4, 0.5, 0.9, 0.3, 0.6]);
});
