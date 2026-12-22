import assert from "node:assert/strict";
import { test } from "node:test";
import { judgeCamera } from "./diagnostics.ts";

const verdicts = (change: object) =>
  judgeCamera({ width: 1280, height: 720, fps: 30, brightness: 110, ...change }).map((v) => v.ok);

test("a camera is judged by its size, its rate and the light", () => {
  assert.deepEqual(verdicts({}), [true, true, true]);
  assert.deepEqual(verdicts({ width: 720, height: 1280 }), [true, true, true]); // a phone, upright
  assert.deepEqual(verdicts({ width: 320, height: 240 }), [false, true, true]);
  assert.deepEqual(verdicts({ fps: 5 }), [true, false, true]);
  assert.deepEqual(verdicts({ brightness: 20 }), [true, true, false]);
  assert.deepEqual(verdicts({ brightness: 240 }), [true, true, false]);
});
