import { expect, test, type Page } from "@playwright/test";

const API = "http://127.0.0.1:8000";
const T0 = Date.UTC(2026, 11, 19, 14, 0, 0);
const SAM = { id: 1, name: "Sam", consented_at: "2026-12-01T10:00:00Z", has_face: false };

type Enrolment = { query: string; photos: number };

/** Knows Sam, takes photos of a face, and remembers one session with two visits. */
async function fakeBackend(page: Page, views = { front: 8, left: 3, right: 3 }) {
  const person = { ...SAM };
  const enrolments: Enrolment[] = [];
  await page.route(`${API}/**`, (route) => {
    const request = route.request();
    const { pathname: path, search } = new URL(request.url());
    const headers = {
      "access-control-allow-origin": new URL(page.url() || "http://localhost:3100").origin,
      "access-control-allow-credentials": "true",
      "access-control-allow-methods": "GET, PUT, DELETE",
    };
    if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers });
    const reply = (json: unknown) => route.fulfill({ json, headers });
    if (path === "/me") return reply({ hosted: false, owner: true, person_id: null });
    if (path === "/people") return reply([person]);
    if (path === "/monitor/presence") return reply(null);
    if (path === "/people/1/face") {
      const photos = request.postDataBuffer()!.toString("latin1").split('name="images"').length - 1;
      enrolments.push({ query: search, photos });
      person.has_face = true;
      return reply({ samples: 14 * enrolments.length, views });
    }
    if (path === "/people/1/memory") {
      const camera = !search.includes("video");
      const visit = { person_id: 1, at_start: false, seconds: 60 };
      return reply({
        person_id: 1,
        name: "Sam",
        source: camera ? "camera" : "video",
        kept_days: 30,
        first_seen: camera ? T0 : null,
        last_seen: camera ? T0 + 600_000 : null,
        visits: camera ? 2 : 0,
        seconds: { sitting: 754, standing: 60, walking: 18, lying: 0, bending: 0, unknown: 0 },
        observed_seconds: 832,
        actions: camera
          ? [
              {
                kind: "drinking",
                category: "cup",
                times: 4,
                seconds: 25,
                usual_seconds: 6.4,
                hand: "right",
                hand_times: 3,
                hand_known: 4,
                sessions: 1,
                last: T0 + 540_000,
              },
              {
                kind: "custom",
                category: "Watering plants",
                times: 1,
                seconds: 12,
                usual_seconds: 12,
                hand: null,
                hand_times: 0,
                hand_known: 0,
                sessions: 1,
                last: T0 + 300_000,
              },
            ]
          : [],
        sessions: camera
          ? [
              {
                id: "s1",
                started_at: T0,
                watched_at: T0,
                seconds: {},
                observed_seconds: 832,
                visits: [
                  { ...visit, arrived: T0, last_seen: T0 + 60_000, ended: "left", at_start: true },
                  {
                    ...visit,
                    arrived: T0 + 120_000,
                    last_seen: T0 + 600_000,
                    ended: "not_watched",
                  },
                ],
              },
            ]
          : [],
      });
    }
    return reply([]);
  });
  return enrolments;
}

test.describe("enrolling a face", () => {
  test.use({ permissions: ["camera"] });

  test("asks for each side in turn, then more can be added", async ({ page }) => {
    const enrolments = await fakeBackend(page);
    await page.goto("/people");
    await page.getByRole("button", { name: "Enrol face" }).click();
    await page.getByRole("button", { name: "Scan face" }).click();
    const say = page.getByRole("main").getByRole("status");
    await expect(say).toHaveText("Look straight at the camera");
    await expect(say).toHaveText("Turn your head a little to your left");
    await expect(say).toHaveText("Now a little to your right");
    await expect(page.getByTestId("samples")).toContainText("14 samples of this face are kept");
    await expect(page.getByTestId("samples")).toContainText("both sides were seen");
    expect(enrolments).toEqual([{ query: "?add=false", photos: 14 }]);

    // Doing it again adds to what is known, unless told otherwise.
    await expect(page.getByLabel(/Keep the samples already saved/)).toBeChecked();
    await page.getByRole("button", { name: "Scan face" }).click();
    await expect(page.getByTestId("samples")).toContainText("28 samples");
    expect(enrolments[1]).toEqual({ query: "?add=true", photos: 14 });
  });
});

test("a face can be learnt from a video, and a side it lacks is asked for", async ({ page }) => {
  const enrolments = await fakeBackend(page, { front: 12, left: 0, right: 4 });
  await page.goto("/people");
  await page.getByRole("button", { name: "Enrol face" }).click();
  await page.getByLabel(/Or use photos or a video/).setInputFiles("e2e/fixtures/test-pattern.webm");
  await expect(page.getByTestId("samples")).toContainText("It wasn't seen turned to the left");
  expect(enrolments).toEqual([{ query: "?add=false", photos: 16 }]);
});

test.describe("what is remembered of someone", () => {
  test.use({ timezoneId: "UTC", locale: "en-GB" });

  test("shows when they were seen, doing what, and each visit", async ({ page }) => {
    await fakeBackend(page);
    await page.goto("/people");
    await page.getByRole("button", { name: "What is remembered of Sam" }).click();
    const memory = page.getByTestId("memory");
    await expect(page.getByTestId("memory-now")).toHaveText("Now: Not monitoring");
    await expect(memory).toContainText("First seen19 Dec 2026, 14:00");
    await expect(memory).toContainText("Last seen19 Dec 2026, 14:10");
    await expect(memory).toContainText("Sitting12m 34s");
    await expect(memory).toContainText("Lying down0s");
    await expect(memory).toContainText("Already here at 14:00:00, left 14:01:00");
    await expect(memory).toContainText(
      "Arrived 14:02:00, still here when watching stopped at 14:10:00",
    );
    const done = page.getByTestId("memory-actions").getByRole("listitem");
    await expect(done).toHaveText([
      "Drinking from a cup · 4 times, usually for about 6s, mostly with the right hand (3 of 4) · last 19 Dec 2026, 14:09",
      "Watering plants · Once, for 12s · last 19 Dec 2026, 14:05",
    ]);
    await memory.getByLabel("Seen on").selectOption("Recorded videos");
    await expect(memory).toContainText("Nothing yet.");
  });
});
