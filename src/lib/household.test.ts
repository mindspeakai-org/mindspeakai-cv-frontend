import assert from "node:assert/strict";
import { test } from "node:test";
import { completionRatio, formatSeconds, isEmptyRoom, labelForShortcut } from "./household.ts";

test("keyboard shortcuts map digits 1-8 to ground-truth labels", () => {
  assert.equal(labelForShortcut("1"), "standing");
  assert.equal(labelForShortcut("2"), "sitting");
  assert.equal(labelForShortcut("3"), "walking");
  assert.equal(labelForShortcut("4"), "lying");
  assert.equal(labelForShortcut("5"), "bending");
  assert.equal(labelForShortcut("6"), "unknown");
  assert.equal(labelForShortcut("7"), "person_present");
  assert.equal(labelForShortcut("8"), "person_absent");
  assert.equal(labelForShortcut("9"), null);
});

test("formatSeconds formats seconds and minutes cleanly", () => {
  assert.equal(formatSeconds(0), "0.0s");
  assert.equal(formatSeconds(12.34), "12.3s");
  assert.equal(formatSeconds(125), "2m 5s");
});

test("completionRatio summarises scenario statuses", () => {
  const counts = completionRatio([
    {
      id: "a",
      number: 1,
      title: "A",
      priority: "high",
      category: "P",
      recorded_clips: 3,
      min_clips: 3,
      duration_s: 60,
      status: "complete",
    },
    {
      id: "b",
      number: 2,
      title: "B",
      priority: "high",
      category: "P",
      recorded_clips: 1,
      min_clips: 3,
      duration_s: 20,
      status: "partial",
    },
    {
      id: "c",
      number: 3,
      title: "C",
      priority: "high",
      category: "P",
      recorded_clips: 0,
      min_clips: 3,
      duration_s: 0,
      status: "missing",
    },
  ]);
  assert.deepEqual(counts, { complete: 1, partial: 1, missing: 1 });
});

test("only scenarios of an empty room need no participant", () => {
  assert.equal(isEmptyRoom({ target_labels: ["person_absent"] }), true);
  assert.equal(isEmptyRoom({ target_labels: ["person_absent", "walking"] }), false);
  assert.equal(isEmptyRoom(undefined), false);
});
