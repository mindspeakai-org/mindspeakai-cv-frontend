import assert from "node:assert/strict";
import { test } from "node:test";
import { readObservation, type Candidate, type Observation, type TrackedPerson } from "./scene.ts";
import { AnswerRate, poseWords, speedWords, trackingNotes, validationLog } from "./validation.ts";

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

const candidate = (id: number): Candidate => ({
  track_id: id,
  observed: true,
  bbox: [0, 0, 50, 200],
  confidence: 0.6,
  seconds: 2,
});

const seen = (
  at: number,
  tracks: TrackedPerson[],
  candidates: Candidate[] = [],
  session = "a",
): Observation =>
  readObservation({
    type: "observation",
    camera_id: "browser",
    frame_id: at,
    timestamp_ms: at,
    source: "video",
    frame_width: 640,
    frame_height: 360,
    people: [],
    objects: [],
    pets: [],
    metrics: { inference_ms: 40, processing_fps: 8 },
    session_id: session,
    tracks,
    candidates,
  });

const kinds = (before: Observation | null, after: Observation) =>
  trackingNotes(before, after).map((note) => `${note.kind} ${note.track_id}`);

test("the first answer notes everyone followed and every box not counted", () => {
  const first = seen(100, [track(1, { verified_by: "moved" })], [candidate(2)]);
  const notes = trackingNotes(null, first);
  assert.deepEqual(
    notes.map((n) => [n.at, n.kind, n.text]),
    [
      [100, "followed", "#1 followed: it moved"],
      [100, "candidate", "#2 not yet shown to be a person, so not counted"],
    ],
  );
});

test("going out of sight, coming back, changing posture and ending are noted", () => {
  const first = seen(0, [track(1), track(2)]);
  const hidden = seen(100, [track(1, { observed: false }), track(2)]);
  assert.deepEqual(kinds(first, hidden), ["lost 1"]);
  const back = seen(200, [track(1, { posture: { state: "walking", since: 200, seconds: 0 } })]);
  assert.deepEqual(kinds(hidden, back), ["back 1", "posture 1", "ended 2"]);
  assert.equal(trackingNotes(hidden, back)[1].text, "#1 standing → walking");
  assert.deepEqual(kinds(back, back), []);
});

test("a candidate is either shown to be a person or dropped", () => {
  const waiting = seen(0, [], [candidate(3), candidate(4)]);
  const later = seen(100, [track(3, { verified_by: "changed" })], []);
  assert.deepEqual(kinds(waiting, later), ["verified 3", "dropped 4"]);
  assert.equal(
    trackingNotes(waiting, later)[0].text,
    "#3 shown to be a person: the picture in its box changed",
  );
});

test("a new session starts afresh, without ending the old one's people", () => {
  const old = seen(0, [track(1)]);
  assert.deepEqual(kinds(old, seen(0, [track(1)], [], "b")), ["followed 1"]);
});

test("the answer rate is measured over the last few seconds", () => {
  const rate = new AnswerRate(5000);
  assert.equal(rate.rate(), null);
  for (let ms = 0; ms <= 900; ms += 100) rate.add(ms);
  assert.equal(rate.rate(), null); // under a second
  for (let ms = 1000; ms <= 3000; ms += 100) rate.add(ms);
  assert.equal(rate.rate(), 10);
  for (let ms = 3500; ms <= 10_000; ms += 500) rate.add(ms);
  assert.equal(rate.rate(), 2); // the 10 a second has gone out of the window
  rate.clear();
  assert.equal(rate.rate(), null);
});

test("pose availability says how old the pose is", () => {
  assert.equal(poseWords(undefined), "none");
  assert.equal(poseWords({ available: false }), "none");
  assert.equal(poseWords({ available: true }), "read");
  assert.equal(poseWords({ available: true, age: 0.42 }), "read 0.4 s ago");
});

test("speeds and the log", () => {
  assert.equal(speedWords(null), "–");
  assert.equal(speedWords(0.234), "0.23 heights/s");
  const log = JSON.parse(
    validationLog({
      source: "camera",
      answers: 12,
      rate: 7.5,
      roundTrip: { median: 120, p95: 210 },
      notes: [{ at: 1, kind: "lost", track_id: 1, text: "#1 out of sight" }],
    }),
  );
  assert.equal(log.answers, 12);
  assert.equal(log.roundTrip.p95, 210);
  assert.equal(log.notes[0].kind, "lost");
  assert.ok(!JSON.stringify(log).includes("bbox")); // numbers and notes, never pictures or boxes
});
