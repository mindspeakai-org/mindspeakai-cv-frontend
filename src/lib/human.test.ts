import assert from "node:assert/strict";
import { test } from "node:test";
import {
  TRACK_COLOURS,
  describeEvent,
  describeSamples,
  describePostureTimes,
  doneWords,
  drawnDoorway,
  formatDuration,
  formatEventTime,
  identityWords,
  isExperimental,
  localDate,
  placeSkeleton,
  postureFor,
  presenceWords,
  shares,
  sortPresence,
  timeline,
  trackColour,
  POSTURE_NAMES,
  postureCertainty,
  trackLabel,
  untracked,
  whoIsHere,
} from "./human.ts";
import { placeBox, type MonitorEvent, type TrackedPerson } from "./scene.ts";

const track = (id: number, changes: Partial<TrackedPerson> = {}): TrackedPerson => ({
  track_id: id,
  segment_id: `s${id}`,
  state: "confirmed",
  observed: true,
  bbox: [100, 100, 200, 300],
  confidence: 0.87,
  crowded: false,
  identity: { person_id: null, name: null, source: null, status: "unidentified" },
  posture: { state: "standing", since: 0, seconds: 18 },
  observed_seconds: 30,
  first_seen: 0,
  pose: { available: false },
  ...changes,
});

const event = (kind: MonitorEvent["kind"], changes: Partial<MonitorEvent> = {}): MonitorEvent => ({
  id: `${kind}-${changes.at ?? 0}`,
  session_id: "a",
  kind,
  at: 0,
  track_id: null,
  segment_id: null,
  person_id: null,
  previous_person_id: null,
  name: null,
  previous_name: null,
  detail: {},
  ...changes,
});

const sam = { person_id: 1, name: "Sam", source: "face", status: "recognised" } as const;

test("a track keeps its colour, and neighbours differ", () => {
  assert.equal(trackColour(4), trackColour(4));
  assert.equal(trackColour(4), trackColour(4 + TRACK_COLOURS.length));
  const first = Array.from({ length: TRACK_COLOURS.length }, (_, id) => trackColour(id + 1));
  assert.equal(new Set(first).size, TRACK_COLOURS.length);
  assert.ok(TRACK_COLOURS.includes(trackColour(-3)));
});

test("track colours are readable under dark label text", () => {
  const light = (hex: string) => {
    const [r, g, b] = [1, 3, 5].map((at) => {
      const value = parseInt(hex.slice(at, at + 2), 16) / 255;
      return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  for (const colour of TRACK_COLOURS) {
    const contrast = (light(colour) + 0.05) / (light("#0b0f0e") + 0.05);
    assert.ok(contrast >= 4.5, `${colour} gives ${contrast.toFixed(1)}`);
  }
});

test("durations are as precise as is useful", () => {
  assert.equal(formatDuration(18), "18s");
  assert.equal(formatDuration(18.9), "18s");
  assert.equal(formatDuration(754), "12m 34s");
  assert.equal(formatDuration(1320), "22m");
  assert.equal(formatDuration(4440), "1h 14m");
  assert.equal(formatDuration(7200), "2h");
  assert.equal(formatDuration(0), "0s");
  assert.equal(formatDuration(-5), "0s");
  assert.equal(formatDuration(null), "0s");
  assert.equal(formatDuration(Number.NaN), "0s");
});

test("how somebody goes about something is counted, and says of how many times", () => {
  const done = {
    kind: "drinking",
    category: "cup",
    times: 4,
    seconds: 25,
    usual_seconds: 6.4,
    hand: "right",
    hand_times: 3,
    hand_known: 4,
    sessions: 2,
    last: 0,
  } as const;
  assert.equal(doneWords(done), "4 times, usually for about 6s, mostly with the right hand (3 of 4)");
  assert.equal(
    doneWords({ ...done, hand_times: 4 }),
    "4 times, usually for about 6s, always with the right hand (4 of 4)",
  );
  assert.equal(
    doneWords({ ...done, times: 1, usual_seconds: 0.4, hand: "both", hand_times: 1, hand_known: 1 }),
    "Once, for under a second, with both hands",
  );
  assert.equal(doneWords({ ...done, hand: null, hand_times: 0, hand_known: 0 }), "4 times, usually for about 6s");
});

test("postures are told in words", () => {
  assert.equal(postureFor({ state: "sitting", since: 0, seconds: 754 }), "Sitting for 12m 34s");
  assert.equal(postureFor({ state: "unknown", since: null, seconds: 40 }), "Posture unclear");
  assert.equal(
    describePostureTimes({ walking: 1320, sitting: 4440, lying: 0 }),
    "Sitting 1h 14m · Walking 22m",
  );
  assert.equal(describePostureTimes({}), "None");
});

test("timeline lines use a name when known, else the temporary number", () => {
  const cases: [MonitorEvent, string][] = [
    [
      event("posture_changed", { name: "Sam", track_id: 4, detail: { to: "sitting" } }),
      "Sam started sitting",
    ],
    [
      event("posture_changed", { track_id: 4, detail: { from: "sitting", to: "walking" } }),
      "Person #4 started walking",
    ],
    [
      event("posture_changed", { name: "Sam", detail: { from: "walking", to: "sitting" } }),
      "Sam sat down",
    ],
    [
      event("posture_changed", { name: "Sam", detail: { from: "sitting", to: "standing" } }),
      "Sam stood up",
    ],
    [
      event("person_left", { track_id: 4, detail: { reason: "left_view" } }),
      "Person #4 left the view",
    ],
    [
      event("person_left", { track_id: 4, detail: { reason: "stopped" } }),
      "Stopped following Person #4",
    ],
    [event("person_observed", { track_id: 2, name: "Alex" }), "Alex came into view"],
    [event("room_empty"), "Room became empty"],
    [event("room_occupied"), "Room became occupied"],
    [event("coverage_ended", { detail: { reason: "paused" } }), "Monitoring paused"],
    [event("coverage_ended", { detail: { reason: "disconnected" } }), "Camera disconnected"],
    [event("coverage_ended", { detail: { reason: "something new" } }), "Monitoring interrupted"],
    [event("identity_recognised", { track_id: 4, name: "Sam", person_id: 1 }), "Sam recognised"],
    [
      event("identity_assigned", { track_id: 4, name: "Sam", person_id: 1 }),
      "Track #4 assigned to Sam",
    ],
    [
      event("identity_corrected", { track_id: 4, name: "Sam", previous_name: "Alex" }),
      "Track #4 changed from Alex to Sam",
    ],
    [event("identity_cleared", { track_id: 4, previous_name: "Sam" }), "Track #4 is no longer Sam"],
    [
      event("identity_suspended", {
        track_id: 4,
        previous_name: "Sam",
        detail: { reason: "crowded" },
      }),
      "Identity of Sam on hold: people overlapping",
    ],
    [
      event("identity_suspended", { track_id: 4, detail: { reason: "was_hidden" } }),
      "Identity of Track #4 on hold: they were out of sight beside someone",
    ],
    [
      event("person_entered", { track_id: 4, detail: { experimental: true } }),
      "Person #4 came in through the doorway",
    ],
  ];
  for (const [happened, words] of cases) assert.equal(describeEvent(happened), words);
  assert.equal(isExperimental(event("person_exited")), true);
  assert.equal(isExperimental(event("room_empty")), false);
});

test("times are the time of day from a camera, the place in a video", () => {
  const at = Date.UTC(2026, 11, 19, 14, 3, 5, 900);
  assert.equal(formatEventTime(at, "camera", "UTC"), "14:03:05");
  assert.equal(formatEventTime(at, "camera", "Asia/Tokyo"), "23:03:05");
  assert.equal(formatEventTime(65_400, "video"), "01:05");
  assert.equal(formatEventTime(3_725_000, "video"), "1:02:05");
});

test("the timeline has each event once, newest first, for one session", () => {
  const started = event("monitoring_started", { at: 1000 });
  const watching = event("coverage_started", { at: 1000 });
  const sitting = event("posture_changed", { at: 5000, track_id: 1, detail: { to: "sitting" } });
  const paused = event("coverage_ended", { at: 9000, detail: { reason: "paused" } });
  const elsewhere = event("room_empty", { at: 9500, session_id: "b" });
  const recognised = event("identity_recognised", { at: 7000, track_id: 1, name: "Sam" });
  const history = [started, watching, sitting];
  const live = [sitting, recognised, paused, elsewhere];
  assert.deepEqual(timeline("a", history, live).map(describeEvent), [
    "Monitoring paused",
    "Sam recognised",
    "Person #1 started sitting",
    "Monitoring started",
  ]);
  // Stopping says so once, not as stopped watching too.
  const stopped = event("monitoring_stopped", { at: 20_000 });
  const ended = event("coverage_ended", { at: 20_000, detail: { reason: "stopped" } });
  assert.deepEqual(
    timeline("a", [ended, stopped]).map((e) => e.kind),
    ["monitoring_stopped"],
  );
});

test("identity is told in words", () => {
  assert.equal(identityWords(track(1, { identity: sam })), "Recognised by face");
  assert.equal(
    identityWords(track(1, { identity: { ...sam, source: "manual", status: "assigned" } })),
    "Assigned by you",
  );
  assert.equal(identityWords(track(1)), "Not enough evidence yet");
  assert.equal(
    identityWords(track(1, { identity: { ...sam, status: "unknown" } })),
    "Visitor, not enrolled",
  );
  // Overlapping someone puts any identity on hold.
  assert.equal(
    identityWords(track(1, { crowded: true, identity: sam })),
    "Identity on hold while people overlap",
  );
});

test("labels over the picture show only the parts chosen", () => {
  const all = { number: true, name: true, posture: true, confidence: true };
  const known = track(7, { identity: sam, posture: { state: "sitting", since: 0, seconds: 754 } });
  assert.equal(trackLabel(known, all), "#7 · Sam · Sitting 12m 34s · 87%");
  assert.equal(
    trackLabel(known, { ...all, name: false, confidence: false }),
    "#7 · Sitting 12m 34s",
  );
  assert.equal(
    trackLabel(known, { number: false, name: false, posture: false, confidence: false }),
    "",
  );
  const lost = track(9, { observed: false, state: "lost", confidence: null });
  assert.equal(trackLabel(lost, all), "#9 · Standing 18s · out of sight");
});

test("how sure a posture is, and why it isn't known", () => {
  const sure = { state: "sitting", since: 0, seconds: 754, confidence: 0.8 } as const;
  assert.equal(postureCertainty(sure), "sure 80%");
  assert.equal(postureCertainty({ ...sure, reason: "legs_hidden" }), "sure 80%, legs hidden");
  assert.equal(
    postureCertainty({ ...sure, reason: "learned" }),
    "sure 80%, read by the learned model",
  );
  const unclear = { state: "unknown", since: null, seconds: 0, confidence: null } as const;
  assert.equal(
    postureCertainty({ ...unclear, reason: "torso_short" }),
    "unclear: facing the camera too squarely to measure",
  );
  assert.equal(postureCertainty(unclear), "unclear");
  // An older backend says nothing about it
  assert.equal(postureCertainty({ state: "standing", since: 0, seconds: 3 }), "");
  // With confidence shown, the label says how sure the posture is too
  const known = track(7, { posture: sure });
  assert.equal(
    trackLabel(known, { number: true, name: false, posture: true, confidence: true }),
    "#7 · Sitting 12m 34s · sure 80% · 87%",
  );
  assert.equal(POSTURE_NAMES.bending, "Bending");
});

test("who is here: household members by name, then visitors and others", () => {
  const here = whoIsHere([
    track(1, { identity: sam }),
    track(2, { identity: { person_id: 2, name: "Alex", source: "manual", status: "assigned" } }),
    track(3, { identity: { person_id: null, name: null, source: null, status: "unknown" } }),
    track(4),
    track(5, { crowded: true, identity: { ...sam, person_id: 3, name: "Kim" } }),
  ]);
  assert.deepEqual(here, { household: ["Sam", "Alex"], visitors: 1, unidentified: 2 });
});

test("people found but not yet followed are told apart from those followed", () => {
  const followed = track(1, { bbox: [100, 100, 200, 300] });
  const predicted = track(2, { bbox: [400, 100, 500, 300], observed: false });
  const found = [
    { class_id: 0, label: "person", bbox: [102, 98, 201, 305], confidence: 0.9 },
    { class_id: 0, label: "person", bbox: [400, 100, 500, 300], confidence: 0.5 },
  ] as const;
  const left = untracked(
    found.map((f) => ({ ...f, bbox: [...f.bbox] as [number, number, number, number] })),
    [followed, predicted],
  );
  assert.deepEqual(
    left.map((f) => f.bbox[0]),
    [400],
  ); // a predicted box doesn't count as seen
});

test("skeletons line up with boxes, mirrored the same way", () => {
  const points: [number, number, number][] = Array.from({ length: 33 }, () => [0, 0, 0]);
  points[11] = [160, 120, 0.9]; // left shoulder
  points[12] = [480, 120, 0.9]; // right shoulder
  points[13] = [160, 240, 0.2]; // an elbow it can hardly see
  const plain = placeSkeleton(points, 640, 480, false);
  assert.deepEqual(plain.bones, [
    [
      { x: 25, y: 25 },
      { x: 75, y: 25 },
    ],
  ]);
  assert.deepEqual(plain.joints, [
    { x: 25, y: 25 },
    { x: 75, y: 25 },
  ]);
  const mirrored = placeSkeleton(points, 640, 480, true);
  assert.deepEqual(mirrored.bones, [
    [
      { x: 75, y: 25 },
      { x: 25, y: 25 },
    ],
  ]);
  // A point at a box's corner sits at that corner, mirrored or not.
  const box = placeBox([160, 120, 320, 360], 640, 480, true);
  assert.equal(mirrored.joints[0].x, box.left + box.width);
  assert.equal(mirrored.joints[0].y, box.top);
});

test("days are where the browser is", () => {
  const late = Date.UTC(2026, 11, 19, 23, 30);
  assert.equal(localDate(late, "UTC"), "2026-12-19");
  assert.equal(localDate(late, "Asia/Tokyo"), "2026-12-20");
  assert.equal(localDate(new Date(late), "America/New_York"), "2026-12-19");
});

test("bars share out the whole", () => {
  assert.deepEqual(shares([1, 3]), [25, 75]);
  assert.deepEqual(shares([1, 1], 4), [25, 25]);
  assert.deepEqual(shares([0, 0]), [0, 0]);
});

test("a drawn doorway is stored as fractions of the unmirrored frame", () => {
  assert.deepEqual(
    drawnDoorway({ x: 0.6, y: 0.8 }, { x: 0.2, y: 0.1 }, false),
    [0.2, 0.1, 0.6, 0.8],
  );
  // Drawn on the right of a mirrored preview: on the left of the frame.
  assert.deepEqual(
    drawnDoorway({ x: 0.7, y: 0.1 }, { x: 0.9, y: 0.9 }, true),
    [0.1, 0.1, 0.3, 0.9],
  );
  assert.deepEqual(drawnDoorway({ x: -1, y: 0 }, { x: 2, y: 1 }, false), [0, 0, 1, 1]);
  assert.equal(drawnDoorway({ x: 0.5, y: 0.5 }, { x: 0.505, y: 0.9 }, false), null);
});

test("a name says how sure it is, and a likely one says so", () => {
  const show = { number: true, name: true, posture: false, confidence: false };
  const sure = { ...sam, confidence: 0.93, alike: 0.57, face_seen: 1000, likely: null };
  assert.equal(trackLabel(track(7, { identity: sure }), show), "#7 · Sam 93%");
  assert.equal(identityWords(track(7, { identity: sure })), "Recognised by face, 93% sure");
  const likely = {
    person_id: null,
    name: null,
    source: null,
    status: "unidentified",
    likely: { person_id: 1, name: "Sam", alike: 0.9 },
  } as const;
  assert.equal(trackLabel(track(8, { identity: likely }), show), "#8 · probably Sam");
  assert.match(identityWords(track(8, { identity: likely })), /^Probably Sam, by their clothes/);
  // While people overlap nobody is anyone, however likely it was.
  assert.equal(
    identityWords(track(8, { crowded: true, identity: likely })),
    "Identity on hold while people overlap",
  );
});

test("who is present: here, perhaps here, or gone, and since when", () => {
  const visit = {
    person_id: 1,
    name: "Sam",
    arrived: 10_000,
    last_seen: 75_000,
    at_start: false,
    ended: null,
    seconds: 65,
    visits: 2,
    posture: { state: "sitting", since: 0, seconds: 20 },
    likely: false,
  } as const;
  assert.deepEqual(presenceWords(visit, "video"), {
    state: "here",
    words: "Sitting for 20s",
    detail: "In the room for 1m 5s, visit 2",
  });
  const gone = { ...visit, ended: "left", posture: null } as const;
  assert.deepEqual(presenceWords(gone, "video"), {
    state: "away",
    words: "Left at 01:15",
    detail: "Was in the room for 1m 5s, visit 2",
  });
  const lost = { ...gone, ended: "unsure" } as const;
  assert.equal(presenceWords(lost, "video").words, "Not sure");
  assert.equal(presenceWords({ ...lost, likely: true }, "video").words, "Probably here");
  assert.equal(presenceWords({ ...gone, likely: true }, "video").words, "Probably here"); // back
  assert.deepEqual(
    sortPresence([gone, { ...lost, person_id: 2 }, { ...visit, person_id: 3 }]).map(
      (person) => person.person_id,
    ),
    [3, 2, 1],
  );
});

test("samples of a face say which side is still missing", () => {
  const views = { front: 6, left: 4, right: 4 };
  assert.match(describeSamples({ samples: 14, views }), /14 samples.*both sides were seen/);
  assert.match(describeSamples({ samples: 10, views: { ...views, left: 0 } }), /to the left/);
  assert.match(
    describeSamples({ samples: 6, views: { front: 6, left: 0, right: 0 } }),
    /to either side/,
  );
});
