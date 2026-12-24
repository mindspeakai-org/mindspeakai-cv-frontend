import assert from "node:assert/strict";
import { test } from "node:test";
import {
  CLOSED,
  Recent,
  countNames,
  placeBox,
  readObservation,
  retryDelay,
  type Detection,
} from "./scene.ts";

const box = (label: string, bbox: Detection["bbox"]): Detection => ({
  class_id: 0,
  label,
  bbox,
  confidence: 0.9,
});

test("boxes line up with the picture at any size", () => {
  assert.deepEqual(placeBox([64, 48, 320, 480], 640, 480, false), {
    left: 10,
    top: 10,
    width: 40,
    height: 90,
  });
  // The whole frame covers the whole picture.
  assert.deepEqual(placeBox([0, 0, 640, 360], 640, 360, false), {
    left: 0,
    top: 0,
    width: 100,
    height: 100,
  });
});

test("boxes follow a mirrored preview", () => {
  // Something at the left of the frame shows at the right of a mirrored preview.
  const placed = placeBox([0, 0, 160, 120], 640, 480, true);
  assert.equal(placed.left, 75);
  assert.equal(placed.width, 25);
  const centred = placeBox([270, 0, 370, 10], 640, 480, true); // centred stays centred
  assert.equal(centred.left + centred.width / 2, 50);
});

test("objects are counted by kind", () => {
  const found = [box("cup", [0, 0, 1, 1]), box("book", [0, 0, 1, 1]), box("cup", [1, 1, 2, 2])];
  assert.deepEqual(countNames(found.map(({ label }) => label)), [
    ["cup", 2],
    ["book", 1],
  ]);
  assert.deepEqual(countNames([]), []);
});

test("recent values give a steady middle", () => {
  const recent = new Recent(3);
  assert.equal(recent.median(), null);
  for (const value of [100, 10, 30, 20]) recent.add(value); // 100 has dropped out
  assert.equal(recent.median(), 20);
  assert.equal(recent.mean(), 20);
  recent.add(40);
  assert.equal(recent.median(), 30);
  assert.equal(recent.mean(), 30);
  recent.clear();
  assert.equal(recent.median(), null);
  assert.equal(recent.mean(), null);
});

test("the 95th percentile of recent values is by the nearest rank", () => {
  const recent = new Recent(100);
  assert.equal(recent.percentile(0.95), null);
  for (let value = 1; value <= 100; value++) recent.add(value);
  assert.equal(recent.percentile(0.95), 95);
  assert.equal(recent.percentile(0.5), 50);
  assert.equal(recent.percentile(1), 100);
  recent.clear();
  recent.add(7);
  assert.equal(recent.percentile(0.95), 7);
});

test("an older backend's answer has no candidates", () => {
  const seen = readObservation({
    type: "observation",
    camera_id: "c",
    frame_id: 1,
    timestamp_ms: 0,
    source: "camera",
    frame_width: 10,
    frame_height: 10,
    people: [],
    objects: [],
    pets: [],
    metrics: { inference_ms: 1, processing_fps: null },
  });
  assert.deepEqual(seen.candidates, []);
});

test("reconnecting waits longer each time, up to a limit", () => {
  assert.deepEqual([0, 1, 2, 3, 4, 9].map(retryDelay), [1000, 2000, 4000, 8000, 10000, 10000]);
});

test("only a detector that failed to load is worth reconnecting for", () => {
  assert.deepEqual(
    Object.entries(CLOSED)
      .filter(([, why]) => why.retry)
      .map(([code]) => code),
    ["1011"],
  );
});

test("a backend that doesn't follow people still gives a whole observation", () => {
  const older = {
    type: "observation",
    camera_id: "browser",
    frame_id: 1,
    timestamp_ms: 0,
    source: "camera",
    frame_width: 640,
    frame_height: 480,
    people: [],
    objects: [],
    pets: [],
    metrics: { inference_ms: 50, processing_fps: null },
  } as const;
  const read = readObservation({ ...older, people: [], objects: [], pets: [] });
  assert.equal(read.session_id, null);
  assert.equal(read.room, null);
  assert.deepEqual(read.tracks, []);
  assert.deepEqual(read.events, []);
});
