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
  connections: number;
  sockets: WebSocketRoute[];
};

/** Answers like the backend: the API over HTTP, and /monitor finding FOUND in every frame. */
async function fakeBackend(page: Page, me: object = OWNER): Promise<Backend> {
  const backend: Backend = {
    frames: 0,
    times: [],
    urls: [],
    statuses: [],
    connections: 0,
    sockets: [],
  };
  await page.route(`${API}/**`, (route) => {
    const path = new URL(route.request().url()).pathname;
    const body = path === "/me" ? me : path === "/monitor" ? STATUS : [];
    return route.fulfill({
      json: body,
      headers: {
        "access-control-allow-origin": new URL(page.url() || "http://localhost:3100").origin,
        "access-control-allow-credentials": "true",
      },
    });
  });
  await page.routeWebSocket(/\/monitor\?/, (socket) => {
    backend.connections += 1;
    backend.sockets.push(socket);
    backend.urls.push(socket.url());
    const source = new URL(socket.url()).searchParams.get("source");
    let frameId = 0;
    socket.onMessage((message) => {
      if (typeof message === "string") {
        const { camera_status } = JSON.parse(message);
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
      socket.send(
        JSON.stringify({
          type: "observation",
          camera_id: "browser",
          frame_id: frameId++,
          timestamp_ms: message.readDoubleLE(0),
          source,
          frame_width: width,
          frame_height: height,
          people: detections("people"),
          objects: detections("objects"),
          pets: detections("pets"),
          metrics: { inference_ms: 52.4, processing_fps: 9.6 },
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

  test("what is drawn can be chosen", async ({ page }) => {
    await fakeBackend(page);
    await start(page);
    const overlay = page.getByTestId("overlay");
    await page.getByLabel("People").uncheck();
    await expect(overlay.locator("[data-category=people]")).toHaveCount(0);
    await expect(page.getByTestId("count-people")).toHaveText("2"); // still counted
    await page.getByLabel("Show confidence").check();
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

    await backend.sockets[1].close({ code: 4409, reason: "Monitoring continued elsewhere" });
    await expect(page.getByText("Monitoring continued in another window.")).toBeVisible();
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
  await page.getByLabel("Watch").selectOption("A video file");
  await expect(page.getByRole("button", { name: "Start monitoring" })).toBeDisabled();
  await page.getByLabel("Video", { exact: true }).setInputFiles("e2e/fixtures/test-pattern.webm");
  await page.getByRole("button", { name: "Start monitoring" }).click();
  await expect(page.getByTestId("count-pets")).toHaveText("1");
  await expect(page.getByText("The video has finished.")).toBeVisible();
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
