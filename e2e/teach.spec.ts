import { expect, test, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";

const API = "http://127.0.0.1:8000";
const AT = "2026-12-19T14:00:00Z";
const CLIP = {
  id: 5,
  session_id: 1,
  person_id: 1,
  activity_id: 1,
  person: "Sam",
  activity: "Watering plants",
  copying_id: null,
  copying: null,
  status: "ready",
  accepted: true,
  quality: { problems: [], duration: 5, pose_coverage: 1, wrist_coverage: 1, hand_coverage: 0.5 },
  error: null,
  interval: null as [number, number] | null,
  created_at: AT,
};
const version = (id: string, more: object = {}) => ({
  version_id: id,
  created_at: AT,
  active: false,
  affected_by_deletion: false,
  gates: { passed: true, checks: [] as object[] },
  metrics: {
    names: ["Watering plants"],
    clips: { "Watering plants": 6 },
    recognised: { "Watering plants": 5 },
    backgrounds: 12,
    false_alarms: 0,
    other_activities: 350,
    other_activities_taken: 3,
    tested_on: "new sessions",
  },
  ...more,
});
type Request = { method: string; path: string; body: unknown };

/** Somebody's clip, and two versions taught from such clips: the older one failed a check. */
async function fakeBackend(page: Page) {
  const clip = { ...CLIP };
  const requests: Request[] = [];
  const history = ["none"]; // what was switched on, one after the other
  let versions = [
    version("activities-2"),
    version("activities-1", {
      gates: {
        passed: false,
        checks: [
          { name: "recognised", passed: true, detail: "Watering plants: 5 of 6 clips" },
          { name: "another_day", passed: false, detail: "Only tested on sittings it had seen" },
        ],
      },
    }),
  ];
  const models = () => ({
    active_version: history.at(-1),
    problem: null,
    versions: versions.map((v) => ({ ...v, active: v.version_id === history.at(-1) })),
  });
  await page.route(`${API}/**`, (route) => {
    const request = route.request();
    const { pathname: path, search } = new URL(request.url());
    const headers = {
      "access-control-allow-origin": new URL(page.url() || "http://localhost:3100").origin,
      "access-control-allow-credentials": "true",
      "access-control-allow-methods": "GET, POST, PATCH, DELETE",
      "access-control-allow-headers": "content-type",
    };
    const method = request.method();
    if (method === "OPTIONS") return route.fulfill({ status: 204, headers });
    const reply = (json: unknown, status = 200) => route.fulfill({ json, status, headers });
    if (path === "/clips/5/video")
      return route.fulfill({
        body: readFileSync("e2e/fixtures/test-pattern.webm"),
        contentType: "video/webm",
        headers,
      });
    if (method !== "GET")
      requests.push({
        method,
        path: path + search,
        body: request.postData() ? request.postDataJSON() : null,
      });
    if (path === "/clips/5" && method === "PATCH")
      return reply(Object.assign(clip, request.postDataJSON()));
    if (path === "/activity-models/rollback") {
      history.pop();
      return reply(models());
    }
    const change = path.match(/^\/activity-models\/([^/]+)(\/activate)?$/);
    if (change && method === "DELETE") {
      versions = versions.filter((v) => v.version_id !== change[1]);
      return route.fulfill({ status: 204, headers });
    }
    if (change) {
      history.push(change[1]);
      return reply(models());
    }
    const usual: Record<string, unknown> = {
      "/me": { hosted: false, owner: true, person_id: null },
      "/people": [{ id: 1, name: "Sam", consented_at: AT, has_face: false }],
      "/activities": [{ id: 1, name: "Watering plants", kind: "action" }],
      "/clips": [clip],
      "/clips/5/landmarks": {
        fps: 10, width: 320, height: 240,
        pose: Array(50).fill(null), left_hand: Array(50).fill(null),
        right_hand: Array(50).fill(null),
      },
      "/model": {
        training: false, error: null, trained_at: null, report: null, styles: null,
        out_of_date: false,
      },
      "/activity-models": models(),
      "/dataset/models": {
        active_version: "builtin",
        training: { running: false, error: null, last_result: null },
        evaluation: { running: false, error: null, version_id: null, done: 0, total: 0 },
        versions: [], evaluations: [],
      },
    };
    return path in usual ? reply(usual[path]) : reply({ detail: `No ${path}` }, 404);
  });
  return requests;
}

test("the part of a clip that shows the activity can be marked, and unmarked", async ({ page }) => {
  const requests = await fakeBackend(page);
  await page.goto("/clips");
  const part = page.getByTestId("part-used");
  await expect(part).toContainText("All of it is learned from.");
  const use = part.getByRole("button", { name: "Use this part" });
  await expect(use).toBeDisabled(); // it already is
  await part.getByLabel("Starts at (s)", { exact: true }).fill("4");
  await expect(part).toContainText("It has to be at least 1.5 s long.");
  await expect(use).toBeDisabled();
  await part.getByLabel("Ends at (s)", { exact: true }).fill("9");
  await expect(part).toContainText("Choose times between 0 and 5.0 s.");

  // Taken from where the video is
  const video = page.locator("video");
  const at = () => video.evaluate((element: HTMLVideoElement) => element.currentTime);
  await expect.poll(at).toBeGreaterThan(0.3);
  await video.evaluate((element: HTMLVideoElement) => element.pause());
  const start = Number((await at()).toFixed(1));
  await part.getByRole("button", { name: /^Here.*Starts at/ }).click();
  await expect(part.getByLabel("Starts at (s)", { exact: true })).toHaveValue(start.toFixed(1));
  await part.getByLabel("Ends at (s)", { exact: true }).fill("4.8");
  await use.click();
  await expect(part).toContainText(`Only ${start} to 4.8 s is learned from.`);
  await part.getByRole("button", { name: "Use all of it" }).click();
  await expect(part).toContainText("All of it is learned from.");
  expect(requests).toEqual([
    { method: "PATCH", path: "/clips/5", body: { interval: [start, 4.8] } },
    { method: "PATCH", path: "/clips/5", body: { interval: null } },
  ]);
});

test("what was taught is switched on in Monitor by its owner, and off or back again", async ({
  page,
}) => {
  const requests = await fakeBackend(page);
  await page.goto("/train");
  const on = page.getByTestId("activities-on");
  await expect(on).toHaveText("None is switched on.");
  const [good, poor] = ["activities-2", "activities-1"].map((id) =>
    page.locator(`[data-testid=activity-version][data-version=${id}]`),
  );
  await expect(good).toContainText("Recognised Watering plants in 5 of 6 clips.");
  await expect(good).toContainText("Everyday movement taken for one of them in 0 of 12 clips.");
  await expect(good).toContainText("Other activities, from films, in 3 of 350 clips.");
  await expect(good.getByRole("button", { name: "Use anyway" })).toHaveCount(0);

  // One that failed a check says which, and is only used once that has been thought about
  await expect(poor).toContainText("Only tested on sittings it had seen.");
  await expect(poor.getByRole("button", { name: "Use in Monitor" })).toHaveCount(0);
  await poor.getByRole("button", { name: "Use anyway" }).click();
  await poor.getByRole("button", { name: "Don't" }).click();
  await expect(on).toHaveText("None is switched on.");
  await poor.getByRole("button", { name: "Use anyway" }).click();
  await poor.getByRole("button", { name: "Use it", exact: true }).click();
  await expect(on).toHaveText("activities-1 is switched on.");

  await good.getByRole("button", { name: "Use in Monitor" }).click();
  await expect(on).toHaveText("activities-2 is switched on.");
  await expect(good.getByRole("heading")).toHaveText("Watering plantsOn");
  await page.getByRole("button", { name: "Back to the one before" }).click();
  await expect(on).toHaveText("activities-1 is switched on.");
  await page.getByRole("button", { name: "Switch off" }).click();
  await expect(on).toHaveText("None is switched on.");
  await good.getByRole("button", { name: "Delete" }).click();
  await good.getByRole("button", { name: "Delete", exact: true }).click();
  await expect(good).toHaveCount(0);
  expect(requests.map(({ method, path }) => `${method} ${path}`)).toEqual([
    "POST /activity-models/activities-1/activate?force=true",
    "POST /activity-models/activities-2/activate?force=false",
    "POST /activity-models/rollback",
    "POST /activity-models/none/activate?force=false",
    "DELETE /activity-models/activities-2",
  ]);
});

test("the clips and training pages fit a phone", async ({ page }) => {
  await fakeBackend(page);
  await page.setViewportSize({ width: 390, height: 844 });
  for (const [path, shown] of [
    ["/clips", "part-used"],
    ["/train", "activities-on"],
  ]) {
    await page.goto(path);
    await expect(page.getByTestId(shown)).toBeVisible();
    const width = await page.evaluate(() => document.documentElement.scrollWidth);
    expect(width).toBeLessThanOrEqual(390);
  }
});
