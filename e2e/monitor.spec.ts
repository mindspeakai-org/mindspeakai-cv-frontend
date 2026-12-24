import { expect, test, type Page, type WebSocketRoute } from "@playwright/test";

const API = "http://127.0.0.1:8000";
const OWNER = { hosted: false, owner: true, person_id: null };
const STATUS = {
  detector: { model: "yolox_tiny", input_size: 416, loaded: true },
  watching: null,
};
// What the fake backend finds, as fractions of the frame: [x_min, y_min, x_max, y_max].
const FOUND = {
  people: [
    ["person", 0, [0.1, 0.1, 0.5, 1.0]],
    ["person", 0, [0.6, 0.2, 0.9, 0.95]],
  ],
  objects: [
    ["cup", 41, [0.3, 0.5, 0.36, 0.6]],
    ["couch", 57, [0.0, 0.6, 1.0, 1.0]],
    ["cup", 41, [0.7, 0.5, 0.75, 0.6]],
  ],
  pets: [["dog", 16, [0.4, 0.7, 0.6, 0.95]]],
} as const;

/** A JPEG's width and height, from its header. */
function jpegSize(data: Buffer): [number, number] {
  let at = 2;
  while (at < data.length) {
    const marker = data[at + 1];
    if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker))
      return [data.readUInt16BE(at + 7), data.readUInt16BE(at + 5)];
    at += 2 + data.readUInt16BE(at + 2);
  }
  throw new Error("not a JPEG");
}

type Backend = {
  frames: number;
  times: number[]; // each frame's timestamp_ms
  urls: string[];
  statuses: string[];
  options: Options[];
  connections: number;
  sockets: WebSocketRoute[];
  requests: { method: string; path: string; query: URLSearchParams; body: unknown }[];
};

/** What the page asks for, all of it each time. */
type Options = {
  skeleton: boolean;
  diagnosis: boolean;
  paths: { objects: boolean; closer: boolean; movement: boolean; video: boolean };
};

/** A frame's size and time, for a backend that follows people to place them and date things. */
type Frame = { id: number; width: number; height: number; time: number } & Options;

/** What a backend that follows people adds: to each observation, and over HTTP. */
type Human = {
  observe: (frame: Frame) => object;
  // An answer to a request, or undefined for the usual one.
  api: (
    method: string,
    path: string,
    query: URLSearchParams,
    body: unknown,
  ) => { status: number; json?: unknown } | undefined;
};

/**
 * Answers like the backend: the API over HTTP, and /monitor finding FOUND in every frame.
 * With `human`, it also follows people, as the backend does with its body pose and face models.
 */
async function fakeBackend(page: Page, me: object = OWNER, human?: Human): Promise<Backend> {
  const backend: Backend = {
    frames: 0,
    times: [],
    urls: [],
    statuses: [],
    options: [],
    connections: 0,
    sockets: [],
    requests: [],
  };
  await page.route(`${API}/**`, (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const headers = {
      "access-control-allow-origin": new URL(page.url() || "http://localhost:3100").origin,
      "access-control-allow-credentials": "true",
      "access-control-allow-methods": "GET, PUT, DELETE",
      "access-control-allow-headers": "content-type",
    };
    if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers });
    const body = request.postData() ? request.postDataJSON() : undefined;
    const { pathname: path, searchParams: query } = url;
    backend.requests.push({ method: request.method(), path, query, body });
    const answer = human?.api(request.method(), path, query, body);
    if (answer?.status === 204) return route.fulfill({ status: 204, headers });
    if (answer) return route.fulfill({ status: answer.status, json: answer.json, headers });
    const usual: Record<string, unknown> = {
      "/me": me,
      "/monitor": STATUS,
      "/monitor/presence": null,
      "/activity-models": { active_version: "none", problem: null, versions: [] },
    };
    const json = path in usual ? usual[path] : [];
    return route.fulfill({ json, headers });
  });
  await page.routeWebSocket(/\/monitor\?/, (socket) => {
    backend.connections += 1;
    backend.sockets.push(socket);
    backend.urls.push(socket.url());
    const source = new URL(socket.url()).searchParams.get("source");
    let frameId = 0;
    let asked: Options;
    socket.onMessage((message) => {
      if (typeof message === "string") {
        const { camera_status, options } = JSON.parse(message);
        if (options) {
          backend.options.push(options);
          asked = options;
          socket.send(JSON.stringify({ type: "options", ...options }));
          return;
        }
        backend.statuses.push(camera_status);
        socket.send(JSON.stringify({ type: "status", camera_id: "browser", camera_status }));
        return;
      }
      backend.frames += 1;
      backend.times.push(message.readDoubleLE(0));
      const [width, height] = jpegSize(message.subarray(8));
      const detections = (group: keyof typeof FOUND) =>
        FOUND[group].map(([label, class_id, [x1, y1, x2, y2]]) => ({
          label,
          class_id,
          bbox: [x1 * width, y1 * height, x2 * width, y2 * height].map(Math.round),
          confidence: 0.87,
        }));
      const frame = { id: frameId++, width, height, time: message.readDoubleLE(0), ...asked };
      socket.send(
        JSON.stringify({
          type: "observation",
          camera_id: "browser",
          frame_id: frame.id,
          timestamp_ms: frame.time,
          source,
          frame_width: width,
          frame_height: height,
          people: detections("people"),
          objects: detections("objects"),
          pets: detections("pets"),
          metrics: { inference_ms: 52.4, processing_fps: 9.6 },
          ...human?.observe(frame),
        }),
      );
    });
  });
  // Keep the camera's streams where the tests can reach them.
  await page.addInitScript(() => {
    const media = navigator.mediaDevices;
    const open = media.getUserMedia.bind(media);
    (window as unknown as { streams: MediaStream[] }).streams = [];
    media.getUserMedia = async (constraints) => {
      const stream = await open(constraints);
      (window as unknown as { streams: MediaStream[] }).streams.push(stream);
      return stream;
    };
  });
  return backend;
}

const streams = (page: Page) =>
  page.evaluate(() =>
    (window as unknown as { streams: MediaStream[] }).streams.map(
      (stream) => stream.getVideoTracks()[0].readyState,
    ),
  );

// Inside the page: Next.js adds a status of its own to pages being developed.
const statusLine = (page: Page) => page.getByRole("main").getByRole("status");

async function start(page: Page) {
  await page.goto("/monitor");
  await page.getByRole("button", { name: "Start monitoring" }).click();
  await expect(statusLine(page)).toHaveText("Monitoring. Frames are being analysed.");
  await expect(page.getByTestId("count-people")).toHaveText("2");
}

test.describe("with the camera allowed", () => {
  test.use({ permissions: ["camera"] });

  test("asks for nothing until started, then shows what is in view", async ({ page }) => {
    const backend = await fakeBackend(page);
    await page.goto("/monitor");
    await expect(page.getByRole("link", { name: "Monitor" })).toHaveAttribute(
      "aria-current",
      "page",
    );
    await expect(statusLine(page)).toHaveText("Not monitoring. The camera is off.");
    await expect(page.getByText("Press Start to turn the camera on.")).toBeVisible();
    expect(await streams(page)).toEqual([]);
    expect(backend.connections).toBe(0);

    await page.getByRole("button", { name: "Start monitoring" }).click();
    await expect(statusLine(page)).toHaveText("Monitoring. Frames are being analysed.");
    await expect(page.getByTestId("count-people")).toHaveText("2");
    await expect(page.getByTestId("count-objects")).toHaveText("3");
    await expect(page.getByTestId("count-pets")).toHaveText("1");
    await expect(page.getByTestId("object-kinds")).toHaveText(/cup\s*2\s*couch\s*1/);
    await expect(page.getByTestId("health-analysed")).toHaveText("9.6 frames a second");
    await expect(page.getByTestId("health-detection")).toHaveText("52 ms a frame");
    await expect(page.getByTestId("health-round-trip")).toHaveText(/^\d+ ms$/);
    await expect(page.getByTestId("health-detector")).toHaveText("YOLOX-tiny, 416 px");
    const overlay = page.getByTestId("overlay");
    await expect(overlay.locator("[data-category=people]")).toHaveCount(2);
    await expect(overlay.locator("[data-category=objects]")).toHaveCount(3);
    await expect(overlay.locator("[data-category=pets]")).toHaveText("dog");
    // It keeps going, one frame at a time.
    await expect.poll(() => backend.frames).toBeGreaterThan(5);
  });

  for (const size of [
    { width: 1280, height: 800 },
    { width: 390, height: 844 },
  ]) {
    test(`boxes line up with the picture at ${size.width} pixels wide`, async ({ page }) => {
      await fakeBackend(page);
      await page.setViewportSize(size);
      await start(page);
      const video = await page.getByLabel("Camera preview").boundingBox();
      const dog = await page.locator("[data-category=pets]").boundingBox();
      // The dog is at 40-60% across and 70-95% down; mirroring keeps it at 40-60%.
      for (const [found, expected] of [
        [dog!.x, video!.x + 0.4 * video!.width],
        [dog!.x + dog!.width, video!.x + 0.6 * video!.width],
        [dog!.y, video!.y + 0.7 * video!.height],
        [dog!.y + dog!.height, video!.y + 0.95 * video!.height],
      ])
        expect(Math.abs(found - expected)).toBeLessThan(2);
      // The first person is on the left of the frame, so on the right of a mirrored preview.
      const person = await page.locator("[data-category=people]").first().boundingBox();
      expect(Math.abs(person!.x - (video!.x + 0.5 * video!.width))).toBeLessThan(2);
      // Nothing spills sideways, and on a phone the numbers come below the picture.
      const width = await page.evaluate(() => document.documentElement.scrollWidth);
      expect(width).toBeLessThanOrEqual(size.width);
      const numbers = await page.getByRole("heading", { name: "In view" }).boundingBox();
      if (size.width < 1024) expect(numbers!.y).toBeGreaterThan(video!.y + video!.height);
      else expect(numbers!.x).toBeGreaterThan(video!.x + video!.width);
    });
  }

  test("a camera can be asked for a larger picture", async ({ page }) => {
    await fakeBackend(page);
    await start(page);
    const picture = page.getByTestId("health-picture");
    await expect(picture).toHaveText(/^\d+ × \d+, \d+ kB$/);
    // Asked for while it runs: the camera is opened again, and monitoring goes on
    await page.getByRole("combobox", { name: "Picture", exact: true }).selectOption({ index: 2 });
    await expect(statusLine(page)).toHaveText("Monitoring. Frames are being analysed.");
    await expect(picture).toHaveText(/^\d+ × \d+, \d+ kB$/);
    const asked = await page.evaluate(() =>
      (window as unknown as { streams: MediaStream[] }).streams
        .at(-1)!
        .getVideoTracks()[0]
        .getConstraints(),
    );
    expect(asked.width).toEqual({ exact: 1920 });
  });

  test("what is drawn can be chosen", async ({ page }) => {
    await fakeBackend(page);
    await start(page);
    const overlay = page.getByTestId("overlay");
    await page.getByLabel("People").uncheck();
    await expect(overlay.locator("[data-category=people]")).toHaveCount(0);
    await expect(page.getByTestId("count-people")).toHaveText("2"); // still counted
    await page.getByLabel("Confidence and diagnostics").check();
    await expect(overlay.locator("[data-category=pets]")).toHaveText("dog 87%");
    await page.getByLabel("Show boxes").uncheck();
    await expect(overlay).toHaveCount(0);
  });

  test("pausing stops analysis, and stopping turns the camera off", async ({ page }) => {
    const backend = await fakeBackend(page);
    await start(page);
    await page.getByRole("button", { name: "Pause" }).click();
    await expect(statusLine(page)).toHaveText("Paused. Nothing is being analysed.");
    await expect(page.getByTestId("count-people")).toHaveText("–");
    await expect.poll(() => backend.statuses).toEqual(["paused"]);
    const frames = backend.frames;
    await page.waitForTimeout(1500);
    expect(backend.frames - frames).toBeLessThanOrEqual(1); // at most one already on its way
    expect(await streams(page)).toEqual(["live"]); // the preview stays on

    await page.getByRole("button", { name: "Resume" }).click();
    await expect.poll(() => backend.statuses).toEqual(["paused", "active"]);
    await expect.poll(() => backend.frames).toBeGreaterThan(frames + 3);

    await page.getByRole("button", { name: "Stop" }).click();
    await expect(statusLine(page)).toHaveText("Not monitoring. The camera is off.");
    expect(await streams(page)).toEqual(["ended"]);
    await expect(page.getByTestId("count-people")).toHaveText("–");
  });

  test("reconnects after losing the backend, but not after being replaced", async ({ page }) => {
    const backend = await fakeBackend(page);
    await start(page);
    await backend.sockets[0].close({ code: 1001, reason: "Server restarting" });
    await expect(statusLine(page)).toHaveText("Monitoring. Frames are being analysed.");
    expect(backend.connections).toBe(2);
    await expect.poll(() => backend.frames).toBeGreaterThan(3);

    await backend.sockets[1].close({ code: 4409, reason: "The camera is now used by another window" });
    await expect(page.getByText("The camera is now used by another window.")).toBeVisible();
    await expect(statusLine(page)).toHaveText("Stopped.");
    await page.waitForTimeout(2500);
    expect(backend.connections).toBe(2);
  });

  test("a camera that is unplugged and plugged back in", async ({ page }) => {
    const backend = await fakeBackend(page);
    await start(page);
    await page.evaluate(() => {
      const [stream] = (window as unknown as { streams: MediaStream[] }).streams;
      stream.getVideoTracks()[0].dispatchEvent(new Event("ended"));
    });
    await expect(statusLine(page)).toHaveText(
      "The camera was disconnected. Waiting for it…",
    );
    await expect(page.getByTestId("health-camera")).toHaveText("Disconnected");
    await expect.poll(() => backend.statuses).toEqual(["disconnected"]);

    await page.evaluate(() => navigator.mediaDevices.dispatchEvent(new Event("devicechange")));
    await expect(statusLine(page)).toHaveText("Monitoring. Frames are being analysed.");
    await expect.poll(() => backend.statuses).toEqual(["disconnected", "active"]);
    await expect(page.getByTestId("health-camera")).toHaveText("On");
  });
});

test("watches a video file like a camera, on the video's clock", async ({ page }) => {
  const backend = await fakeBackend(page);
  await page.goto("/monitor");
  // Chosen before the page is ready, the choice is lost: choose again until it holds
  await expect(async () => {
    await page.getByLabel("Watch").selectOption("A video file");
    await expect(page.getByRole("button", { name: "Start monitoring" })).toBeDisabled({
      timeout: 1000,
    });
  }).toPass();
  await page.getByLabel("Video", { exact: true }).setInputFiles("e2e/fixtures/test-pattern.webm");
  await page.getByRole("button", { name: "Start monitoring" }).click();
  await expect(page.getByTestId("count-pets")).toHaveText("1");
  await expect(page.getByText("The video has finished.")).toBeVisible();
  // Nothing is being analysed any more, and the status line says so.
  await expect(statusLine(page)).toHaveText("Video finished. What is shown is its last frame.");
  expect(backend.urls).toEqual([expect.stringContaining("camera_id=video&source=video")]);
  // Timestamps are the video's position in milliseconds, each later than the last.
  expect(backend.times.length).toBeGreaterThan(3);
  const times = backend.times;
  expect(times.every((time, i) => time >= 0 && time <= 3000 && (i === 0 || time > times[i - 1])))
    .toBe(true);
  // A video is shown as it is, so boxes aren't mirrored: the dog is 40-60% across.
  const video = await page.getByLabel("Video being monitored").boundingBox();
  const dog = await page.locator("[data-category=pets]").boundingBox();
  expect(Math.abs(dog!.x - (video!.x + 0.4 * video!.width))).toBeLessThan(2);
  expect(await streams(page)).toEqual([]); // the camera was never turned on
});

test("says so when the camera is blocked", async ({ page }) => {
  await fakeBackend(page);
  await page.goto("/monitor");
  await page.getByRole("button", { name: "Start monitoring" }).click();
  await expect(page.getByText(/Camera access is blocked/)).toBeVisible();
  await expect(statusLine(page)).toHaveText("No camera to watch.");
  await expect(page.getByTestId("health-camera")).toHaveText("Blocked");
});

test("is not for contributors", async ({ page }) => {
  await fakeBackend(page, { hosted: true, owner: false, person_id: 3 });
  await page.goto("/monitor");
  await expect(page.getByRole("heading", { name: "Not available" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Monitor" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Start monitoring" })).toHaveCount(0);
});

// A household the fake backend follows. Camera times are epoch ms; these are on 19 December 2026.
const T0 = Date.UTC(2026, 11, 19, 14, 0, 0);
const SESSION = "s1";
type Box = [number, number, number, number]; // fractions of the frame
type Who = {
  person_id: number | null;
  name: string | null;
  source: "face" | "manual" | null;
  status: string;
};
const NOBODY: Who = { person_id: null, name: null, source: null, status: "unidentified" };
const SAM: Who = { person_id: 1, name: "Sam", source: "face", status: "recognised" };
const PEOPLE = [
  { id: 1, name: "Sam", consented_at: "2026-12-01T10:00:00Z", has_face: true },
  { id: 2, name: "Alex", consented_at: "2026-12-01T10:00:00Z", has_face: false },
];
// Sam's left shoulder is at 20% across and 30% down the frame.
const SAM_POINTS: Record<number, [number, number]> = {
  0: [0.3, 0.15], 2: [0.28, 0.13], 5: [0.32, 0.13], 7: [0.26, 0.14], 8: [0.34, 0.14],
  11: [0.2, 0.3], 12: [0.4, 0.3], 13: [0.17, 0.5], 14: [0.43, 0.5], 15: [0.16, 0.65],
  16: [0.44, 0.65], 23: [0.24, 0.6], 24: [0.36, 0.6], 25: [0.23, 0.8], 26: [0.37, 0.8],
  27: [0.23, 0.97], 28: [0.37, 0.97],
};
const event = (id: string, kind: string, at: number, more: object = {}) => ({
  id,
  session_id: SESSION,
  kind,
  at: T0 + at,
  track_id: null,
  segment_id: null,
  person_id: null,
  previous_person_id: null,
  name: null,
  previous_name: null,
  detail: {},
  ...more,
});
// Already in the session's history when the page asks.
const HISTORY = [
  event("e1", "monitoring_started", 0),
  event("e1b", "coverage_started", 0),
  event("e2", "person_observed", 2000, { track_id: 7, person_id: 1, name: "Sam" }),
  event("e3", "posture_changed", 5000, {
    track_id: 7,
    person_id: 1,
    name: "Sam",
    detail: { from: "standing", to: "sitting" },
  }),
];
// Arriving with frames: one already in the history, and one arriving again and again.
const RECOGNISED = event("e4", "identity_recognised", 6000, {
  track_id: 7,
  person_id: 1,
  name: "Sam",
});
const ENTERED = event("e5", "person_entered", 8000, { track_id: 4, detail: { experimental: true } });

/**
 * Sam sitting on the left, someone not yet identified standing on the right, and someone just
 * out of sight. Their order changes every frame, so colours must follow the track, not the order.
 */
function household(): Human & {
  who: Map<string, Who>;
  doorway: Box | null;
  segments: Map<number, string>; // a track's segment, when it is no longer seg-<track>
  ended: boolean; // the live session has ended, so deleting history deletes it too
  deleted: Set<string>;
} {
  const who = new Map<string, Who>([
    ["seg-7", SAM],
    ["seg-4", NOBODY],
    ["seg-9", NOBODY],
    ["seg-old", NOBODY],
  ]);
  const followed = [
    { id: 7, box: [0.1, 0.1, 0.5, 1.0], posture: "sitting", seconds: 754, observed: 1680 },
    { id: 4, box: [0.6, 0.2, 0.9, 0.95], posture: "standing", seconds: 18, observed: 18 },
    { id: 9, box: [0.0, 0.05, 0.08, 0.3], posture: "walking", seconds: 3, observed: 40, lost: true },
  ] as const;
  const segment = (id: string, track: number, seconds: object, reliable = true) => ({
    id,
    track_id: track,
    started_at: T0,
    ended_at: null,
    reliable,
    ...who.get(id)!,
    ended_by: null,
    seconds,
  });
  const scenario = {
    who,
    doorway: null as Box | null,
    segments: new Map<number, string>(),
    ended: false,
    deleted: new Set<string>(),
    observe(frame: Frame) {
      const px = ([x1, y1, x2, y2]: readonly number[]) =>
        [x1 * frame.width, y1 * frame.height, x2 * frame.width, y2 * frame.height].map(Math.round);
      const segmentOf = (id: number) => scenario.segments.get(id) ?? `seg-${id}`;
      const tracks = followed.map((person) => ({
        track_id: person.id,
        segment_id: segmentOf(person.id),
        state: "lost" in person ? "lost" : "confirmed",
        observed: !("lost" in person),
        bbox: px(person.box),
        confidence: "lost" in person ? null : 0.91,
        crowded: false,
        identity: who.get(segmentOf(person.id)),
        posture: { state: person.posture, since: T0, seconds: person.seconds },
        observed_seconds: person.observed,
        first_seen: T0 + 2000,
        pose: {
          available: person.id === 7,
          ...(frame.skeleton &&
            person.id === 7 && {
              points: Array.from({ length: 33 }, (_, index) => {
                const [x, y] = SAM_POINTS[index] ?? [0, 0];
                return [x * frame.width, y * frame.height, SAM_POINTS[index] ? 0.9 : 0];
              }),
            }),
        },
      }));
      if (frame.id % 2) tracks.reverse();
      return {
        session_id: SESSION,
        room: {
          occupancy: "occupied",
          since: frame.time - 65_000,
          visible: 2,
          followed: 2,
          missing: 1,
          tentative: 0,
          left: 1,
          occupied_seconds: 65,
          last_person_at: T0 + 9000,
          covered_seconds: 3725,
          gaps: 1,
          recognition: "on",
        },
        tracks,
        events: [
          ...(frame.id === 0 ? [HISTORY[3]] : []),
          ...(frame.id < 4 ? [RECOGNISED] : []),
          ...(frame.id === 5 ? [ENTERED] : []),
        ],
        metrics: {
          inference_ms: 52.4,
          processing_fps: 9.6,
          tracking_ms: 3.2,
          pose_ms: 21.6,
          face_ms: 14.4,
          poses: 1,
          faces: 1,
        },
      };
    },
    api(method: string, path: string, query: URLSearchParams, body: unknown) {
      if (path === "/people") return { status: 200, json: PEOPLE };
      if (path === "/monitor/summary")
        return {
          status: 200,
          json: {
            date: query.get("date"),
            timezone: query.get("tz"),
            people: [
              {
                person_id: 1,
                name: "Sam",
                seconds: { sitting: 4440, standing: 300, walking: 1320, lying: 0, unknown: 0 },
                observed_seconds: 6060,
              },
              {
                person_id: null,
                name: null,
                seconds: { sitting: 0, standing: 600, walking: 120, lying: 0, unknown: 45 },
                observed_seconds: 765,
              },
            ],
            room: {
              occupied_seconds: 6500,
              empty_seconds: 900,
              uncertain_seconds: 100,
              paused_seconds: 600,
              unavailable_seconds: 0,
              covered_seconds: 7500,
              gaps: 1,
            },
          },
        };
      if (path === "/monitor/sessions")
        return {
          status: 200,
          json:
            query.get("source") === "video"
              ? [
                  {
                    id: "v1",
                    camera_id: "video",
                    source: "video",
                    started_at: 0,
                    ended_at: 151_000,
                    last_seen_at: 151_000,
                    live: false,
                  },
                ]
              : [
                  {
                    id: SESSION,
                    camera_id: "browser",
                    source: "camera",
                    started_at: T0,
                    ended_at: null,
                    last_seen_at: T0 + 60_000,
                    live: true,
                  },
                  {
                    id: "s0",
                    camera_id: "browser",
                    source: "camera",
                    started_at: T0 - 86_400_000,
                    ended_at: T0 - 82_800_000,
                    last_seen_at: T0 - 82_800_000,
                    live: false,
                  },
                ],
        };
      if (path === `/monitor/sessions/${SESSION}` && scenario.deleted.has(SESSION))
        return { status: 404, json: { detail: "Session not found" } };
      if (path === `/monitor/sessions/${SESSION}`)
        return {
          status: 200,
          json: {
            session: {
              id: SESSION,
              camera_id: "browser",
              source: "camera",
              started_at: T0,
              ended_at: null,
              last_seen_at: T0,
              live: true,
            },
            segments: [
              segment("seg-7", 7, { sitting: 754, standing: 5 }),
              segment("seg-4", 4, { standing: 18 }),
            ],
            events: HISTORY,
            room: [{ state: "occupied", started_at: T0, ended_at: null }],
          },
        };
      if (path === "/monitor/sessions/s0" && method === "GET")
        return {
          status: 200,
          json: {
            session: {
              id: "s0",
              camera_id: "browser",
              source: "camera",
              started_at: T0 - 86_400_000,
              ended_at: T0 - 82_800_000,
              last_seen_at: T0 - 82_800_000,
              live: false,
            },
            segments: [segment("seg-old", 2, { lying: 1800 }, false)],
            events: [],
            room: [],
          },
        };
      if (path === "/monitor/sessions/s0" && method === "DELETE") return { status: 204 };
      if (path === "/monitor/history" && method === "DELETE") {
        if (scenario.ended) scenario.deleted.add(SESSION);
        return { status: 200, json: { deleted_sessions: 1 } };
      }
      if (path === "/monitor/sessions/v1")
        return {
          status: 200,
          json: {
            session: {
              id: "v1",
              camera_id: "video",
              source: "video",
              started_at: 0,
              ended_at: 151_000,
              last_seen_at: 151_000,
              live: false,
            },
            segments: [],
            events: [
              event("v-e1", "monitoring_started", 0, { session_id: "v1", at: 0 }),
              // Named afterwards: timed by the clock, not by the video.
              event("v-e2", "identity_assigned", 0, {
                session_id: "v1",
                track_id: 2,
                person_id: 1,
                name: "Sam",
                detail: { later: true },
              }),
            ],
            room: [],
          },
        };
      const assigned = path.match(/^\/monitor\/segments\/(.+)\/person$/);
      if (assigned && method === "PUT") {
        const id = decodeURIComponent(assigned[1]);
        const { person_id } = body as { person_id: number | null };
        if (person_id === 1 && id !== "seg-7" && id !== "seg-old")
          return { status: 409, json: { detail: "Sam is already Person #7 at this time." } };
        const person = PEOPLE.find((p) => p.id === person_id);
        who.set(
          id,
          person
            ? { person_id: person.id, name: person.name, source: "manual", status: "assigned" }
            : { person_id: null, name: null, source: "manual", status: "cleared" },
        );
        return { status: 200, json: segment(id, 0, {}) };
      }
      if (path === "/monitor/doorway") {
        if (method === "PUT") scenario.doorway = (body as { box: Box }).box;
        if (method === "DELETE") {
          scenario.doorway = null;
          return { status: 204 };
        }
        return { status: 200, json: { camera_id: "browser", box: scenario.doorway } };
      }
      return undefined;
    },
  };
  return scenario;
}

/** The household, with Sam drinking from a bottle held in the right hand, a cup behind it. */
function drinking(): Human {
  const usual = household();
  const bottle = { object: "bottle_01", category: "bottle", hand: "right", quality: "strong" };
  const signs = [
    ["The bottle was raised to the mouth", true],
    ["The bottle tilted", null],
  ];
  const by = { track_id: 7, person_id: 1, name: "Sam" };
  return {
    api(method, path, query, body) {
      const answer = usual.api(method, path, query, body);
      if (path === `/monitor/sessions/${SESSION}` && answer?.json)
        Object.assign(answer.json, {
          actions: [
            {
              id: "a1", kind: "drinking", ...bottle, signs, source: "rules",
              segment_id: "seg-7", started_at: T0 + 9000, ended_at: T0 + 15_200,
            },
          ],
        });
      return answer;
    },
    observe(frame) {
      const seen = usual.observe(frame) as {
        tracks: { track_id: number }[];
        events: object[];
        metrics: object;
      };
      const at = (x: number, y: number) => [x * frame.width, y * frame.height];
      const box = (x1: number, y1: number, x2: number, y2: number) =>
        [...at(x1, y1), ...at(x2, y2)].map(Math.round);
      const [, , place] = FOUND.objects[0];
      const thing = {
        number: 1, portable: true, observed: true, predicted: false, last_seen: frame.time,
        age: 0, confidence: 0.87, tracking: 1, held_by: null, hand: null, state: "stationary",
      };
      const doing = { ...bottle, since: frame.time - 4000, seconds: 4.2, signs };
      return {
        ...seen,
        tracks: seen.tracks.map((track) =>
          track.track_id === 7
            ? {
                ...track,
                actions: [
                  { id: "a1", kind: "drinking", ...doing },
                  { id: "a2", kind: "holding", ...doing },
                ],
                hands: {
                  right: {
                    points: Array.from({ length: 21 }, (_, i) => at(0.44 + i / 1000, 0.4)),
                    grasp: "curled", openness: 0.5, direction: 90, age: 0,
                  },
                },
              }
            : track,
        ),
        object_tracks: [
          {
            ...thing, id: "sofa_01", category: "sofa", portable: false,
            bbox: box(...(FOUND.objects[1]?.[2] ?? place)),
          },
          {
            ...thing, id: "cup_01", category: "cup", bbox: box(0.7, 0.05, 0.75, 0.15),
            state: "temporarily_lost", observed: false, age: 3, last_seen: frame.time - 3000,
          },
          {
            ...thing, id: "bottle_01", category: "bottle", bbox: box(...place),
            state: "moving", held_by: 7, hand: "right",
          },
        ],
        relationships: [
          {
            track_id: 7, object: "bottle_01", relation: "near_mouth", hand: "right",
            hand_at: at(0.44, 0.4), since: frame.time - 6000, distance: 0,
          },
          {
            track_id: 7, object: "cup_01", relation: "near", hand: "right",
            hand_at: at(0.44, 0.4), since: null, distance: 0.7,
          },
        ],
        events: [
          ...(frame.id === 0
            ? [event("d1", "drinking_started", 9000, { ...by, detail: { ...bottle, signs } })]
            : []),
          ...(frame.id === 1
            ? [
                RECOGNISED,
                event("d0", "picked_up", 8000, {
                  ...by,
                  detail: { ...bottle, signs: [["It moved away from its place", true]] },
                }),
              ]
            : []),
        ],
        metrics: { ...seen.metrics, interaction_ms: 6.1 },
      };
    },
  };
}

/** Sam drinking from something nobody can see, and a hand at the mouth of whoever is on the right. */
function unseen(): Human {
  const usual = household();
  const signs = [
    ["In the pictures it looks like drinking", true],
    ["The right hand is at the mouth: 2.9 s so far", true],
    ["What is in the hand is seen", null],
  ];
  const doing = {
    object: null, category: null, hand: "right", quality: "fair", signs, source: "movement+video",
  };
  const nothing = { rules: null, movement: null, video: null, watching: false, missing: [] };
  const made: Record<number, object> = {
    4: { ...nothing, watching: true },
    7: {
      rules: null,
      movement: { kind: "hand_to_mouth", share: 0.41, hand: "right", seen: 0.9 },
      video: {
        kind: "drinking", share: 0.62, sure: true, age: 0.4, seconds: 3,
        top: [["drinking shots", 0.31], ["eating cake", 0.12]],
      },
      watching: true,
      missing: ["Nothing is seen in a hand"],
    },
    9: nothing,
  };
  return {
    api: usual.api,
    observe(frame) {
      const seen = usual.observe(frame) as {
        tracks: { track_id: number }[];
        events: object[];
        metrics: object;
      };
      const now = { since: frame.time - 3000, seconds: 3.1 };
      const doings: Record<number, object[]> = {
        4: [{ id: "b1", kind: "hand_at_mouth", ...doing, ...now }],
        7: frame.paths.video ? [{ id: "a1", kind: "drinking", ...doing, ...now }] : [],
      };
      return {
        ...seen,
        tracks: seen.tracks.map((track) => ({
          ...track,
          actions: doings[track.track_id] ?? [],
          last_action:
            track.track_id === 7
              ? {
                  kind: "combing_hair", category: null, quality: "strong",
                  seconds: 6.2, ended_at: T0 + 5000,
                }
              : null,
          ...(frame.diagnosis && { paths: made[track.track_id] }),
        })),
        events: [
          ...seen.events,
          ...(frame.id === 0
            ? [
                event("d1", "drinking_started", 9000, {
                  track_id: 7, person_id: 1, name: "Sam", detail: { quality: "fair", signs },
                }),
              ]
            : []),
        ],
        metrics: { ...seen.metrics, interaction_ms: 6.1, movement_ms: 1.4, video_model_ms: 9.2 },
      };
    },
  };
}

const visit = (person_id: number, name: string, more: object) => ({
  person_id,
  name,
  arrived: T0,
  last_seen: T0 + 65_000,
  at_start: false,
  ended: null,
  seconds: 65,
  visits: 1,
  posture: null,
  likely: false,
  ...more,
});

const card = (page: Page, track: number) =>
  page.locator(`[data-testid=person-card][data-track="${track}"]`);

test.describe("following people", () => {
  test.use({ permissions: ["camera"], timezoneId: "UTC" });

  test("shows who is present, how surely, and who came and went", async ({ page }) => {
    const human = household();
    // Sam is recognised by face; #4 is probably Alex, who was lost track of in a crossing.
    human.who.set("seg-7", { ...SAM, confidence: 0.93, alike: 0.57, face_seen: T0 } as Who);
    human.who.set("seg-4", { ...NOBODY, likely: { person_id: 2, name: "Alex", alike: 0.9 } } as Who);
    const presence = {
      session_id: SESSION,
      source: "camera",
      at: T0 + 65_000,
      people: [
        visit(2, "Alex", { ended: "unsure", likely: true, last_seen: T0 + 30_000 }),
        visit(1, "Sam", { visits: 2, posture: { state: "sitting", since: T0, seconds: 20 } }),
      ],
      movements: [
        { kind: "arrived", person_id: 1, name: "Sam", at: T0 - 90_000, at_start: true },
        { kind: "left", person_id: 1, name: "Sam", at: T0 - 60_000, at_start: false },
        { kind: "arrived", person_id: 1, name: "Sam", at: T0, at_start: false },
      ],
      unidentified: 1,
    };
    const api = human.api;
    human.api = (method, path, query, body) =>
      path === "/monitor/presence"
        ? { status: 200, json: presence }
        : api(method, path, query, body);
    const backend = await fakeBackend(page, OWNER, human);
    await start(page);

    const overlay = page.getByTestId("overlay");
    await expect(overlay.locator("[data-track='7']")).toHaveText("#7 · Sam 93% · Sitting 12m 34s");
    await expect(overlay.locator("[data-track='4']")).toHaveText(
      "#4 · probably Alex · Standing 18s",
    );
    await expect(card(page, 7)).toContainText("Recognised by face, 93% sure");

    const people = page.getByTestId("presence").getByRole("listitem");
    await expect(people.nth(0)).toHaveText(/SamSitting for 20sIn the room for 1m 5s, visit 2/);
    await expect(people.nth(1)).toHaveText(/AlexProbably hereLast identified at 14:00:30/);
    await expect(page.getByText("And 1 person who isn't identified.")).toBeVisible();
    await expect(page.getByTestId("movements").getByRole("listitem")).toHaveText([
      "14:00:00Sam arrived",
      "13:59:00Sam left",
      "13:58:30Sam was here when watching began",
    ]);

    // The owner can agree without waiting for a face.
    await card(page, 4).getByRole("button", { name: "Yes, this is Alex" }).click();
    await expect(card(page, 4)).toContainText("Assigned by you");
    expect(backend.requests.findLast((request) => request.method === "PUT")).toMatchObject({
      path: "/monitor/segments/seg-4/person",
      body: { person_id: 2 },
    });

    await page.getByRole("button", { name: "Stop" }).click();
    await expect(page.getByTestId("presence")).toHaveCount(0); // nobody is known to be here now
  });

  test("each person keeps a colour and a label, lined up with the picture", async ({ page }) => {
    const backend = await fakeBackend(page, OWNER, household());
    await start(page);
    const overlay = page.getByTestId("overlay");
    const sam = overlay.locator("[data-track='7']");
    const other = overlay.locator("[data-track='4']");
    await expect(sam).toHaveText("#7 · Sam · Sitting 12m 34s");
    await expect(other).toHaveText("#4 · Standing 18s");
    // People followed aren't drawn twice: no plain boxes are left for them.
    await expect(overlay.locator("[data-category=people]:not([data-track])")).toHaveCount(0);
    for (let round = 0; round < 2; round++) {
      await expect(sam).toHaveCSS("border-top-color", "rgb(181, 229, 80)");
      await expect(other).toHaveCSS("border-top-color", "rgb(79, 209, 165)");
      const frames = backend.frames;
      await expect.poll(() => backend.frames).toBeGreaterThan(frames + 2); // and again, later
    }
    // Someone out of sight is where they should be, dashed and faded.
    const lost = overlay.locator("[data-track='9']");
    await expect(lost).toHaveAttribute("data-observed", "false");
    await expect(lost).toHaveCSS("border-top-style", "dashed");
    await expect(lost).toHaveText("#9 · Walking 3s · out of sight");
    await expect(sam).toHaveCSS("border-top-style", "solid");

    // Sam is at 10-50% across and 10-100% down; the mirrored preview puts him at 50-90%.
    const video = (await page.getByLabel("Camera preview").boundingBox())!;
    const box = (await sam.boundingBox())!;
    for (const [found, expected] of [
      [box.x, video.x + 0.5 * video.width],
      [box.x + box.width, video.x + 0.9 * video.width],
      [box.y, video.y + 0.1 * video.height],
      [box.y + box.height, video.y + video.height],
    ])
      expect(Math.abs(found - expected)).toBeLessThan(2);

    // Labels show only the parts chosen.
    await page.getByLabel("Names").uncheck();
    await expect(sam).toHaveText("#7 · Sitting 12m 34s");
    await page.getByLabel("Posture").uncheck();
    await page.getByLabel("Confidence and diagnostics").check();
    await expect(sam).toHaveText("#7 · 91%");
    await page.getByLabel("Track labels").uncheck();
    await expect(sam).toHaveText("");
    await expect(page.getByLabel("Names")).toBeDisabled();
    await page.getByLabel("People").uncheck();
    await expect(overlay.locator("[data-track]")).toHaveCount(0);
  });

  test("skeletons are asked for, and drawn, only when chosen", async ({ page }) => {
    const backend = await fakeBackend(page, OWNER, household());
    await start(page);
    // Asked for on connecting, and the backend's answer is not taken for a frame's.
    const asked = () => backend.options.map(({ skeleton }) => skeleton);
    await expect.poll(asked).toEqual([false]);
    await expect(page.getByTestId("overlay").locator("[data-track='7']")).toBeVisible();
    await expect(page.locator("[data-skeleton]")).toHaveCount(0);
    expect(backend.statuses).toEqual([]);

    await page.getByLabel("Skeletons").check();
    await expect.poll(asked).toEqual([false, true]);
    const skeleton = page.locator("[data-skeleton='7']");
    await expect(skeleton).toBeVisible();
    await expect(skeleton.locator("line")).toHaveCount(16);
    // The left shoulder, 20% across and 30% down, shows at 80% across a mirrored preview.
    const video = (await page.getByLabel("Camera preview").boundingBox())!;
    const shoulder = (await skeleton.locator("circle").first().boundingBox())!;
    const middle = { x: shoulder.x + shoulder.width / 2, y: shoulder.y + shoulder.height / 2 };
    expect(Math.abs(middle.x - (video.x + 0.8 * video.width))).toBeLessThan(2);
    expect(Math.abs(middle.y - (video.y + 0.3 * video.height))).toBeLessThan(2);
    // Frames keep coming: the options answer didn't stall the loop.
    const frames = backend.frames;
    await expect.poll(() => backend.frames).toBeGreaterThan(frames + 3);

    await page.getByLabel("Skeletons").uncheck();
    await expect.poll(asked).toEqual([false, true, false]);
    await expect(page.locator("[data-skeleton]")).toHaveCount(0);
  });

  test("what is detected but not believed is neither drawn nor counted", async ({ page }) => {
    const people = drinking();
    // Both cups and the couch are of kinds that are followed: two are, and one cup isn't yet
    const following = {
      ...people,
      observe: (frame: Frame) => ({ ...people.observe(frame), others: [] }),
    };
    await fakeBackend(page, OWNER, following);
    await start(page);
    const overlay = page.getByTestId("overlay");
    await expect(overlay.locator("[data-thing='sofa_01']")).toBeVisible();
    await expect(overlay.locator("[data-category='objects']:not([data-thing])")).toHaveCount(0);
    // The cup out of sight is remembered, and not in view
    await expect(page.getByTestId("count-objects")).toHaveText("2");
    await expect(page.getByTestId("object-kinds")).toHaveText(/bottle\s*1\s*sofa\s*1/);
  });

  test("a card for each person: what they do, for how long, and who they are", async ({
    page,
  }) => {
    const backend = await fakeBackend(page, OWNER, household());
    await start(page);
    await expect(page.getByTestId("person-card")).toHaveCount(3);
    const sam = card(page, 7);
    await expect(sam.getByRole("heading")).toHaveText("Sam");
    for (const text of [
      "Sitting for 12m 34s",
      "Observed for 28m",
      "Sitting today: 1h 14m",
      "Walking today: 22m",
      "Recognised by face",
    ])
      await expect(sam).toContainText(text);
    const other = card(page, 4);
    await expect(other.getByRole("heading")).toHaveText("Person #4");
    await expect(other).toContainText("Standing for 18s");
    await expect(other).toContainText("Not enough evidence yet");
    await expect(other.getByRole("button", { name: "Assign identity" })).toBeVisible();
    await expect(card(page, 9)).toContainText("out of sight");
    // More on request.
    await sam.getByText("Details").click();
    await expect(sam.getByTestId("segment-postures")).toHaveText("Sitting 12m 34s · Standing 5s");
    await expect(sam).toContainText("First seen14:00:02");

    // Today is asked for where the browser is.
    const asked = backend.requests.find((request) => request.path === "/monitor/summary")!;
    expect(asked.query.get("tz")).toBe("UTC");
    expect(asked.query.get("date")).toBe(new Date().toISOString().slice(0, 10));

    // The room, and how well the backend keeps up.
    await expect(page.getByTestId("occupancy")).toHaveText("Occupied");
    await expect(page.getByTestId("occupancy-detail")).toHaveText("Someone is here. For 1m 5s.");
    await expect(page.getByTestId("room-household")).toHaveText("Sam");
    await expect(page.getByTestId("room-not-identified")).toHaveText("2");
    await expect(page.getByTestId("room-watched")).toHaveText("1h 2m");
    await expect(page.getByTestId("room-gaps")).toHaveText("1 (paused or camera lost)");
    await expect(page.getByTestId("health-tracking")).toHaveText("3 ms a frame");
    await expect(page.getByTestId("health-body-pose")).toHaveText("22 ms a frame");
    await expect(page.getByTestId("health-faces")).toHaveText("14 ms a frame");
  });

  test("what someone does with a thing: over the picture, on their card, and why", async ({
    page,
  }) => {
    await fakeBackend(page, OWNER, drinking());
    await start(page);
    const overlay = page.getByTestId("overlay");
    // Doing something is shown beside the posture, not in its place.
    await expect(overlay.locator("[data-track='7'] > span > span")).toHaveText([
      "#7 · Sam · Sitting 12m 34s",
      "appears to be drinking from a bottle 4s",
    ]);
    const bottle = overlay.locator("[data-thing='bottle_01']");
    await expect(bottle.locator("span > span")).toHaveText(["Bottle #01", "held by Sam"]);
    await expect(overlay.locator("[data-thing='cup_01']")).toHaveCSS("border-top-style", "dashed");
    // The bottle and the sofa are found and followed, but drawn once: with the two cups, four.
    await expect(overlay.locator("[data-category=objects]")).toHaveCount(4);

    // A line from the hand to the bottle. The cup is only near, so its line is a diagnostic.
    await expect(overlay.locator("[data-link]")).toHaveCount(1);
    const line = overlay.locator("[data-link='7 bottle_01'] line");
    const video = (await page.getByLabel("Camera preview").boundingBox())!;
    const hand = (await overlay.locator("[data-link='7 bottle_01'] circle").boundingBox())!;
    expect(Math.abs(hand.x + hand.width / 2 - (video.x + 0.56 * video.width))).toBeLessThan(2);
    await expect(line).toBeVisible();
    await page.getByLabel("Confidence and diagnostics").check();
    await expect(overlay.locator("[data-link]")).toHaveCount(2);
    await expect(overlay.locator("[data-link='7 cup_01']")).toContainText("Near 0.7");
    await expect(overlay.locator("[data-thing='cup_01']")).toContainText("seen 3s ago");
    await page.getByLabel("Confidence and diagnostics").uncheck();

    // Each part can be left out.
    await expect(overlay.locator("[data-hand]")).toHaveCount(0);
    await page.getByLabel("Hands", { exact: true }).check();
    await expect(overlay.locator("[data-hand='7 right'] circle")).toHaveCount(21);
    await page.getByLabel("Relationships").uncheck();
    await expect(overlay.locator("[data-link]")).toHaveCount(0);
    await page.getByLabel("Actions").uncheck();
    await expect(overlay.locator("[data-track='7'] > span > span")).toHaveCount(1);
    await page.getByLabel("Objects").uncheck();
    await expect(overlay.locator("[data-thing]")).toHaveCount(0);

    // The card says what, with what, in which hand and for how long, and why it is thought so.
    const doing = card(page, 7).getByTestId("doing");
    await expect(card(page, 7)).toContainText("Sitting for 12m 34s");
    await expect(doing).toContainText("Appears to be drinking from a bottle");
    for (const text of [
      "Object:Bottle #01",
      "Hand:Right",
      "For:4s",
      "Evidence:Strongly supported",
      "Also holding a bottle",
    ])
      await expect(doing).toContainText(text);
    await doing.getByText("Why").click();
    await expect(doing.getByTestId("signs").locator("li")).toHaveText([
      /Seen: The bottle was raised to the mouth/,
      /Could not tell: The bottle tilted/,
    ]);
    await expect(doing).toContainText("1 of 1 sign seen");
    await expect(doing).not.toContainText("%");
    await expect(card(page, 4).getByTestId("doing")).toHaveCount(0); // not known to do anything

    // Things followed: who has them, and when they were last really seen.
    const things = page.getByTestId("thing-card");
    await expect(things).toHaveCount(2);
    await expect(things.first()).toContainText("StateHeldWithSam, right handLast seenNow");
    await expect(things.nth(1)).toContainText("StateOut of sightLast seen3s ago");
    await expect(page.getByText("Furniture: Sofa #01")).toBeVisible();

    // Recognised late, told in its place, with its reasons.
    const lines = page.getByTestId("timeline").locator("> li");
    await expect(lines).toContainText([
      /14:00:09\s*Sam appears to be drinking/,
      /14:00:08.*Sam picked up the bottle/,
      /14:00:06\s*Sam recognised/,
    ]);
    await lines.nth(1).getByText("Why (Bottle #01)").click();
    await expect(lines.nth(1)).toContainText("It moved away from its place");
    await expect(page.getByTestId("health-actions")).toHaveText("6 ms a frame");
    // and in the history, under whoever it was
    await page.getByTestId("session").first().getByRole("button", { name: "Open" }).click();
    const past = page.getByTestId("session-detail").getByTestId("segment").first();
    await past.getByText("What they did (1)").click();
    await expect(past.getByTestId("past-actions")).toContainText(
      "Appeared to be drinking from a bottle, for 6s · Bottle #01",
    );
    // All of it open, on a phone.
    await page.setViewportSize({ width: 390, height: 844 });
    const width = await page.evaluate(() => document.documentElement.scrollWidth);
    expect(width).toBeLessThanOrEqual(390);
  });

  test("an activity is told from how it looks when the thing in the hand isn't seen", async ({
    page,
  }) => {
    await fakeBackend(page, OWNER, unseen());
    await start(page);
    await expect(
      page.getByTestId("overlay").locator("[data-track='7'] > span > span").nth(1),
    ).toHaveText("possibly drinking 3s");
    const sam = card(page, 7);
    const doing = sam.getByTestId("doing");
    await expect(sam).toContainText("Sitting for 12m 34s");
    await expect(doing.locator("p").first()).toHaveText("Possibly drinking");
    for (const text of ["Object:None seen", "Hand:Right", "For:3s", "Evidence:Possible"])
      await expect(doing).toContainText(text);
    await doing.getByText("Why").click();
    await expect(doing).toContainText(
      "Possible: 2 of 2 signs seen. Recognised from how they move and what the pictures look like.",
    );
    await expect(sam.getByTestId("last-action")).toHaveText(
      "Before: appeared to be combing or brushing their hair for 6s, until 14:00:05",
    );
    // What can't be told apart is described
    const other = card(page, 4).getByTestId("doing");
    await expect(other).toContainText("A hand at the mouth");
    await expect(other).toContainText("it can't tell which");
    await expect(card(page, 9).getByTestId("doing-nothing")).toHaveText("No activity recognised");
    await expect(page.getByTestId("timeline").locator("[data-kind=drinking_started]")).toContainText(
      "Sam is possibly drinking",
    );
  });

  test("the ways of recognising can be compared, and switched off one by one", async ({ page }) => {
    const backend = await fakeBackend(page, OWNER, unseen());
    await start(page);
    const latest = () => backend.options.at(-1)!;
    const all = { objects: true, closer: true, movement: true, video: true };
    expect(backend.options).toEqual([{ skeleton: false, diagnosis: false, paths: all }]);
    const panel = page.getByTestId("ways");
    await expect(panel.getByTestId("made")).toHaveCount(0);

    // Asked for only while it is looked at
    await panel.locator("summary").click();
    await expect.poll(latest).toEqual({ skeleton: false, diagnosis: true, paths: all });
    const sam = panel.locator("[data-testid=made][data-track='7']");
    for (const text of [
      "Things and handsNothing",
      "MovementHand to the mouth 0.41 · right hand",
      "Video modelDrinking 0.62 · 3.0 s of pictures, the last 0.4 s ago",
      "Looks most like: drinking shots 0.31, eating cake 0.12",
      "TogetherPossibly drinking · possible",
      "MissingNothing is seen in a hand.",
    ])
      await expect(sam).toContainText(text);
    await expect(panel.locator("[data-track='4']")).toContainText("TogetherA hand at the mouth");
    await expect(panel.locator("[data-track='9']")).toContainText("TogetherUnknown");
    await expect(panel.getByTestId("way-state-video")).toHaveText("9.2 ms a picture, beside the frames");
    await expect(page.getByTestId("health-video-model")).toHaveText("9 ms a picture");
    await expect(panel.getByTestId("taught")).toContainText("none switched on");
    await expect(panel).toContainText("No model here was taught what brushing teeth looks like");

    await panel.getByLabel("Video model").uncheck();
    await expect.poll(latest).toEqual({
      skeleton: false,
      diagnosis: true,
      paths: { ...all, video: false },
    });
    await expect(sam).toContainText("Video modelOff");
    await expect(sam).toContainText("TogetherUnknown");
    await expect(panel.getByTestId("way-state-video")).toHaveText("Off");
    // Nothing is looked at closer if things aren't looked for
    await panel.getByLabel("Things and hands").uncheck();
    await expect(panel.getByLabel("Closer look")).toBeDisabled();

    // What was chosen is asked for again after the connection was lost
    await backend.sockets.at(-1)!.close({ code: 1006 });
    await expect.poll(() => backend.connections).toBe(2);
    await expect.poll(latest).toEqual({
      skeleton: false,
      diagnosis: true,
      paths: { ...all, objects: false, video: false },
    });
    await panel.locator("summary").click();
    await expect.poll(() => latest().diagnosis).toBe(false);
  });

  test("the owner can say who someone is, correct it and clear it", async ({ page }) => {
    const backend = await fakeBackend(page, OWNER, household());
    await start(page);
    const other = card(page, 4);
    const puts = () => backend.requests.filter((request) => request.method === "PUT");

    await other.getByRole("button", { name: "Assign identity" }).click();
    await other.getByLabel("Who is Person #4?").selectOption("Alex");
    await other.getByRole("button", { name: "Save" }).click();
    await expect(other.getByRole("heading")).toHaveText("Alex");
    await expect(other).toContainText("Assigned by you");
    expect(puts()).toEqual([
      expect.objectContaining({ path: "/monitor/segments/seg-4/person", body: { person_id: 2 } }),
    ]);

    // Someone who is already someone else at the same time is refused, and the reason shown.
    await other.getByRole("button", { name: "Correct" }).click();
    await other.getByLabel("Who is Alex?").selectOption("Sam");
    await other.getByRole("button", { name: "Save" }).click();
    await expect(other.getByRole("alert")).toHaveText("Sam is already Person #7 at this time.");
    await expect(other.getByRole("heading")).toHaveText("Alex");

    await other.getByLabel("Who is Alex?").selectOption("Nobody in particular");
    await other.getByRole("button", { name: "Save" }).click();
    await expect(other.getByRole("heading")).toHaveText("Person #4");
    await expect(other).toContainText("Nobody in particular, as you said");
    await expect(other.getByRole("alert")).toHaveCount(0);
    expect(puts().map((request) => request.body)).toEqual([
      { person_id: 2 },
      { person_id: 1 },
      { person_id: null },
    ]);
  });

  test("the timeline joins the history with what arrives live, once each", async ({ page }) => {
    await fakeBackend(page, OWNER, household());
    await start(page);
    const lines = page.getByTestId("timeline").locator("li");
    await expect(lines).toHaveText([
      /^14:00:08\s*Person #4 came in through the doorway\s*experimental$/,
      /^14:00:06\s*Sam recognised$/,
      /^14:00:05\s*Sam sat down$/,
      /^14:00:02\s*Sam came into view$/,
      /^14:00:00\s*Monitoring started$/,
    ]);
  });

  test("daily activity, for each person and the room", async ({ page }) => {
    await fakeBackend(page, OWNER, household());
    await page.goto("/monitor");
    const rows = page.getByTestId("day-person");
    await expect(rows).toHaveCount(2);
    await expect(rows.first()).toContainText("SamObserved 1h 41m");
    for (const text of [
      "Sitting1h 14m",
      "Standing5m",
      "Walking22m",
      "Lying down0s",
      "Uncertain posture0s",
    ])
      await expect(rows.first()).toContainText(text);
    await expect(rows.nth(1)).toContainText("Unidentified peopleObserved 12m 45s");
    await expect(rows.nth(1)).toContainText("Uncertain posture45s");
    const room = page.getByTestId("day-room");
    await expect(room).toContainText("Watched 2h 5m, 1 gap");
    for (const text of [
      "Occupied1h 48m",
      "Empty15m",
      "Not sure1m 40s",
      "Paused10m",
      "Camera unavailable0s",
    ])
      await expect(room).toContainText(text);
    await expect(page.getByLabel("Day", { exact: true })).toHaveValue(new Date().toISOString().slice(0, 10));
    await expect(page.getByText("Recorded videos never count.")).toBeVisible();
  });

  test("nobody is shown as here while paused or without a camera", async ({ page }) => {
    await fakeBackend(page, OWNER, household());
    await start(page);
    await expect(page.getByTestId("person-card")).toHaveCount(3);
    await page.getByRole("button", { name: "Pause" }).click();
    await expect(page.getByTestId("occupancy")).toHaveText("Paused");
    await expect(page.getByTestId("person-card")).toHaveCount(0);
    await expect(page.getByTestId("overlay")).toHaveCount(0);
    await expect(
      page.getByText("Paused. Nobody is followed until monitoring resumes."),
    ).toBeVisible();
    // What happened stays, though.
    await expect(page.getByTestId("timeline").locator("li")).not.toHaveCount(0);

    await page.getByRole("button", { name: "Resume" }).click();
    await expect(page.getByTestId("occupancy")).toHaveText("Occupied");
    await expect(page.getByTestId("person-card")).toHaveCount(3);

    await page.evaluate(() => {
      const [stream] = (window as unknown as { streams: MediaStream[] }).streams;
      stream.getVideoTracks()[0].dispatchEvent(new Event("ended"));
    });
    await expect(page.getByTestId("occupancy")).toHaveText("Can't tell");
    await expect(page.getByTestId("person-card")).toHaveCount(0);
    await expect(page.getByTestId("overlay")).toHaveCount(0);
  });

  test("past sessions can be looked at, corrected and deleted", async ({ page }) => {
    const backend = await fakeBackend(page, OWNER, household());
    await page.goto("/monitor");
    const sessions = page.getByTestId("session");
    await expect(sessions).toHaveCount(2);
    await expect(sessions.first()).toContainText("Live");
    await sessions.nth(1).getByRole("button", { name: "Open" }).click();
    const detail = page.getByTestId("session-detail");
    const segment = detail.getByTestId("segment");
    await expect(segment).toContainText("Person #2");
    await expect(segment).toContainText("Lying down 30m");
    await expect(segment).toContainText("It may have mixed up two people here.");
    await segment.getByRole("button", { name: "Assign identity" }).click();
    await segment.getByLabel("Who is Person #2?").selectOption("Sam");
    await segment.getByRole("button", { name: "Save" }).click();
    await expect(segment).toContainText("Sam");
    await expect(segment).toContainText("Assigned by you");
    expect(backend.requests).toContainEqual(
      expect.objectContaining({
        method: "PUT",
        path: "/monitor/segments/seg-old/person",
        body: { person_id: 1 },
      }),
    );
    await detail.getByRole("button", { name: "Delete this session" }).click();
    await detail.getByRole("button", { name: "Delete", exact: true }).click();
    await expect(detail).toHaveCount(0);
    expect(backend.requests).toContainEqual(
      expect.objectContaining({ method: "DELETE", path: "/monitor/sessions/s0" }),
    );

    // Recorded videos are kept apart from the household's history.
    await page.getByRole("button", { name: "Recorded videos" }).click();
    await expect(page.getByText("Recorded video — not household history.")).toBeVisible();
    await expect(sessions).toHaveText([/Recorded video, 2m 31s watched/]);

    await page.getByRole("button", { name: "Delete history" }).click();
    await page.getByRole("button", { name: "Delete", exact: true }).click();
    await expect(page.getByText("Deleted 1 session.")).toBeVisible();
    expect(backend.requests).toContainEqual(
      expect.objectContaining({ method: "DELETE", path: "/monitor/history" }),
    );
  });

  test("a doorway can be drawn, saved and cleared", async ({ page }) => {
    const human = household();
    const backend = await fakeBackend(page, OWNER, human);
    await start(page);
    await page.locator("summary", { hasText: "Doorway" }).click();
    await page.getByRole("button", { name: "Draw doorway" }).click();
    const preview = page.getByLabel("Camera preview");
    await preview.evaluate((element) => element.scrollIntoView({ block: "center" }));
    const video = (await preview.boundingBox())!;
    // Drawn over the left of a mirrored preview: the right of the frame.
    await page.mouse.move(video.x + 0.1 * video.width, video.y + 0.2 * video.height);
    await page.mouse.down();
    await page.mouse.move(video.x + 0.3 * video.width, video.y + 0.8 * video.height, { steps: 5 });
    await page.mouse.up();
    await page.getByRole("button", { name: "Save doorway" }).click();
    await expect.poll(() => human.doorway).not.toBeNull();
    const [x1, y1, x2, y2] = human.doorway!;
    for (const [found, expected] of [
      [x1, 0.7],
      [y1, 0.2],
      [x2, 0.9],
      [y2, 0.8],
    ])
      expect(Math.abs(found - expected)).toBeLessThan(0.01);
    const shown = (await page.getByTestId("doorway").boundingBox())!;
    expect(Math.abs(shown.x - (video.x + 0.1 * video.width))).toBeLessThan(2);
    await page.getByRole("button", { name: "Clear doorway" }).click();
    await expect(page.getByTestId("doorway")).toHaveCount(0);
    expect(backend.requests).toContainEqual(
      expect.objectContaining({ method: "DELETE", path: "/monitor/doorway" }),
    );
  });

  test("nothing out of date stays on screen", async ({ page }) => {
    const human = household();
    await fakeBackend(page, OWNER, human);
    await start(page);

    // A form open for one stretch of someone closes when that stretch ends, so a choice made
    // for it can't land on the next.
    await card(page, 4).getByRole("button", { name: "Assign identity" }).click();
    await expect(page.getByLabel("Who is Person #4?")).toBeVisible();
    human.who.set("seg-4b", NOBODY);
    human.segments.set(4, "seg-4b");
    await expect(page.getByLabel("Who is Person #4?")).toHaveCount(0);
    await expect(card(page, 4).getByRole("button", { name: "Assign identity" })).toBeVisible();

    // Once a session's history is deleted, what happened in it goes from the page too.
    await page.getByRole("button", { name: "Stop" }).click();
    await expect(page.getByTestId("timeline").locator("li")).not.toHaveCount(0);
    human.ended = true;
    await page.getByRole("button", { name: "Delete history" }).click();
    await page.getByRole("button", { name: "Delete", exact: true }).click();
    await expect(page.getByText("This session's history has been deleted.")).toBeVisible();
    await expect(page.getByTestId("timeline")).toHaveCount(0);

    // A correction made later to a recorded video is timed by the clock, not as a place in it.
    await page.getByRole("button", { name: "Recorded videos" }).click();
    await page.getByTestId("session").getByRole("button", { name: "Open" }).click();
    const detail = page.getByTestId("session-detail");
    await expect(detail.locator("li", { hasText: "Monitoring started" }).locator("time")).toHaveText(
      "00:00",
    );
    await expect(detail.locator("li", { hasText: "assigned to Sam" }).locator("time")).toHaveText(
      "14:00:00",
    );
  });

  test("fits a phone without spilling sideways", async ({ page }) => {
    await fakeBackend(page, OWNER, household());
    await page.setViewportSize({ width: 390, height: 844 });
    await start(page);
    await expect(page.getByTestId("person-card")).toHaveCount(3);
    await card(page, 4).getByRole("button", { name: "Assign identity" }).click();
    await card(page, 7).getByText("Details").click();
    await page.getByLabel("Skeletons").check();
    await expect(page.getByTestId("timeline").locator("li")).toHaveCount(5);
    await expect(page.getByTestId("day-person")).toHaveCount(2);
    await page.getByTestId("session").nth(1).getByRole("button", { name: "Open" }).click();
    await expect(page.getByTestId("segment")).toBeVisible();
    await page.locator("summary", { hasText: "Doorway" }).click();
    await page.locator("summary", { hasText: "Validation details" }).click();
    await expect(page.getByTestId("validation-people")).toBeVisible();
    await page.locator("summary", { hasText: "How activities are recognised" }).click();
    await expect(page.getByLabel("Video model")).toBeVisible();
    const width = await page.evaluate(() => document.documentElement.scrollWidth);
    expect(width).toBeLessThanOrEqual(390);
  });

  test("health says which detector runs, and why a model can't", async ({ page }) => {
    const status = {
      detector: { model: "dfine_n", input_size: 512, loaded: true },
      human: {
        pose: "unavailable",
        faces: "loaded",
        video: "unavailable",
        problems: {
          pose: "libGLESv2.so.2 is missing. Install it: sudo apt install libgles2",
          video: "movinet_a0 isn't downloaded",
        },
        posture: "learned",
      },
      watching: null,
    };
    await fakeBackend(page, OWNER, {
      api: (_method, path) => (path === "/monitor" ? { status: 200, json: status } : undefined),
      observe: () => ({}),
    });
    await start(page);
    await expect(page.getByTestId("health-detector")).toHaveText("D-FINE-n, 512 px");
    await expect(page.getByTestId("health-postures")).toHaveText("Rules, then learned model");
    await expect(page.getByTestId("health-body-pose")).toHaveText("Not available");
    await expect(page.getByTestId("health-problems").locator("li")).toHaveText([
      "Body pose: libGLESv2.so.2 is missing. Install it: sudo apt install libgles2",
      "Video model: movinet_a0 isn't downloaded",
    ]);
    await expect(page.getByTestId("health-video-model")).toHaveText("Not available");
    await page.getByTestId("ways").locator("summary").click();
    await expect(page.getByTestId("way-state-video")).toHaveText(
      "Not available: movinet_a0 isn't downloaded",
    );
  });

  test("validation: pace, how sure postures are, uncounted boxes, what the tracker did", async ({
    page,
  }) => {
    const home = household();
    let coat = true; // a coat on the door, followed but never shown to be a person
    const human: Human = {
      api: home.api,
      observe(frame) {
        const seen = home.observe(frame) as { tracks: { track_id: number }[] };
        const tracks = seen.tracks.map((track) =>
          track.track_id === 7
            ? {
                ...track,
                posture: { state: "sitting", since: T0, seconds: 754, confidence: 0.8 },
                verified_by: "detected",
                speed: 0.02,
                pose: { available: true, age: 0.4 },
              }
            : track.track_id === 4
              ? {
                  ...track,
                  posture: {
                    state: "unknown",
                    since: null,
                    seconds: 0,
                    confidence: null,
                    reason: "legs_hidden",
                  },
                  verified_by: "moved",
                  speed: 0.31,
                }
              : track,
        );
        const candidates = coat
          ? [
              {
                track_id: 12,
                observed: true,
                bbox: [0, 0, Math.round(0.08 * frame.width), Math.round(0.6 * frame.height)],
                confidence: 0.66,
                seconds: 2.5,
                mean_confidence: 0.55,
                face_looked: true,
              },
            ]
          : [];
        return { ...seen, tracks, candidates };
      },
    };
    await fakeBackend(page, OWNER, human);
    await start(page);
    // The coat is drawn grey and dotted, saying it isn't counted, and not as a person
    const overlay = page.getByTestId("overlay");
    const unverified = overlay.locator("[data-category=candidate][data-track='12']");
    await expect(unverified).toHaveText("#12 not counted yet");
    await expect(unverified).toHaveCSS("border-top-style", "dotted");
    await expect(overlay.locator("[data-category=people]:not([data-track])")).toHaveCount(0);
    await page.getByLabel("Confidence and diagnostics").check();
    await expect(overlay.locator("[data-track='7']")).toHaveText(
      "#7 · Sam · Sitting 12m 34s · sure 80% · 91%",
    );
    await page.getByLabel("Uncounted boxes").uncheck();
    await expect(unverified).toHaveCount(0);

    const panel = page.getByTestId("validation");
    await panel.locator("summary").click();
    await expect(page.getByTestId("validation-rate")).toHaveText(/^\d+\.\d$/);
    await expect(page.getByTestId("validation-median")).toHaveText(/^\d+ ms$/);
    await expect(page.getByTestId("validation-p95")).toHaveText(/^\d+ ms$/);
    await expect(page.getByTestId("validation-inference")).toHaveText("52 ms");
    await expect(page.getByTestId("validation-counted")).toHaveText("3");
    await expect(page.getByTestId("validation-candidates")).toHaveText("1");
    const people = page.getByTestId("validation-people");
    await expect(people.locator("[data-track='7']")).toContainText("sure 80%");
    await expect(people.locator("[data-track='7']")).toContainText("detected steadily");
    await expect(people.locator("[data-track='7']")).toContainText("read 0.4 s ago");
    await expect(people.locator("[data-track='7'] td").nth(4)).toHaveText("91%");
    await expect(people.locator("[data-track='4']")).toContainText("unclear: legs hidden");
    await expect(people.locator("[data-track='4']")).toContainText("0.31 heights/s");
    await expect(people.locator("[data-track='9']")).toContainText("(out of sight)");
    await expect(panel).toContainText(
      "#12 not counted yet: seen for 2.5 s, detected 55% sure on average, without moving or " +
        "changing, no face seen.",
    );

    const notes = page.getByTestId("validation-notes");
    await expect(notes).toContainText("#7 followed: it was detected confidently");
    await expect(notes).toContainText("#12 not yet shown to be a person, so not counted");
    coat = false;
    await expect(notes).toContainText("#12 dropped: never shown to be a person");
    await expect(page.getByTestId("validation-candidates")).toHaveText("0");

    const [download] = await Promise.all([
      page.waitForEvent("download"),
      panel.getByRole("button", { name: "Download log" }).click(),
    ]);
    const log = JSON.parse(
      await new Promise<string>((done, fail) =>
        download.createReadStream().then((stream) => {
          let text = "";
          stream.on("data", (chunk) => (text += chunk));
          stream.on("end", () => done(text));
          stream.on("error", fail);
        }, fail),
      ),
    );
    expect(log.source).toBe("camera");
    expect(log.answers).toBeGreaterThan(3);
    expect(log.notes.map((note: { kind: string }) => note.kind)).toContain("dropped");
    expect(JSON.stringify(log)).not.toContain("bbox"); // numbers and notes, never pictures
  });
});
