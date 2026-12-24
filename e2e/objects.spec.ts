import { expect, test, type Page, type WebSocketRoute } from "@playwright/test";

const API = "http://127.0.0.1:8000";
const kind = (name: string, label: string, title: string, portable = true) => ({
  name,
  label,
  title,
  limit: 0.4,
  portable,
  handheld: portable,
  actions: false,
});
const KINDS = {
  kinds: [
    kind("phone", "cell phone", "Mobile phone"),
    kind("mouse", "mouse", "Computer mouse"),
    kind("keyboard", "keyboard", "Keyboard"),
    kind("clock", "clock", "Clock"),
    kind("cup", "cup", "Cup"),
    kind("handbag", "handbag", "Handbag"),
    kind("remote", "remote", "Remote control"),
    kind("sofa", "couch", "Sofa", false),
  ],
  limits: { people: 0.55, people_going_on: 0.25, things_seen: 0.2, things_candidate: 0.25 },
  situations: ["in front of the camera", "in one hand", "taken away", "empty hands"],
  outcomes: [
    "never detected",
    "detected but not shown",
    "wrong name",
    "shown, then lost",
    "shown and kept",
    "nothing wrongly shown",
  ],
};

type Frame = { id: number; width: number; height: number; time: number; way: string };
type Box = [number, number, number, number];
type Backend = {
  frames: Frame[];
  urls: URL[];
  options: Record<string, unknown>[];
  looks: number;
  posts: { path: string; body: Record<string, unknown> }[];
  kept: Record<string, unknown>[];
  sockets: WebSocketRoute[];
};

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

const at = (frame: Frame, [x1, y1, x2, y2]: Box): Box => [
  Math.round(x1 * frame.width),
  Math.round(y1 * frame.height),
  Math.round(x2 * frame.width),
  Math.round(y2 * frame.height),
];
const MOUSE: Box = [0.6, 0.5, 0.7, 0.6];
const CROP: Box = [0.5, 0.3, 0.8, 0.8];

/** A mouse that is confirmed, a remote control that isn't, and a vase that never is. */
function mouse(frame: Frame) {
  return {
    object_tracks: [
      {
        id: "mouse_01",
        category: "mouse",
        number: 1,
        state: "visible",
        portable: true,
        bbox: at(frame, MOUSE),
        observed: true,
        predicted: false,
        last_seen: frame.time,
        age: 0,
        confidence: 0.71,
        tracking: 1,
        held_by: null,
        hand: null,
        track: 4,
        since: frame.time - 3200,
        sources: ["whole", "closer"],
        stability: 1,
        reason: "Seen repeatedly, and a closer look agrees",
      },
    ],
    inspection: {
      way: frame.way,
      detector: { model: "dfine_n", input_size: 512 },
      hands: [
        { track_id: 1, hand: "right", at: at(frame, [0.65, 0.6, 0, 0]).slice(0, 2), scale: 90 },
      ],
      crops: [
        {
          bbox: at(frame, CROP),
          why: "hand",
          hands: ["right"],
          track_id: 1,
          ms: 81.4,
          found: [{ name: "mouse", confidence: 0.68, bbox: at(frame, MOUSE) }],
          left_out: [
            {
              name: "chair",
              confidence: 0.41,
              bbox: at(frame, CROP),
              reason: "Cut off by the edge of the crop",
            },
          ],
        },
      ],
      candidates: [
        judged(frame, [["vase", 0.6]], "ignored", "Not a kind that is followed", [0, 0, 0.1, 0.2]),
        judged(
          frame,
          [
            ["remote", 0.32],
            ["phone", 0.3],
          ],
          "unsure",
          "Conflicting names: remote control or mobile phone",
          [0.1, 0.5, 0.2, 0.6],
        ),
        {
          ...judged(frame, [["mouse", 0.71]], "confirmed", "Seen repeatedly", MOUSE),
          id: "mouse_01",
          track: 4,
          closer: 0.68,
        },
      ],
    },
  };
}
const judged = (
  frame: Frame,
  names: [string, number][],
  state: string,
  reason: string,
  box: Box,
) => ({
  names,
  whole: names[0][1],
  closer: null,
  bbox: at(frame, box),
  state,
  id: null,
  track: null,
  lately: state === "ignored" ? null : names,
  seconds: state === "ignored" ? null : 1.4,
  reason,
});

async function fakeBackend(
  page: Page,
  {
    observe = mouse,
    owner = true,
    monitoring = false,
  }: { observe?: (frame: Frame) => object; owner?: boolean; monitoring?: boolean } = {},
): Promise<Backend> {
  const backend: Backend = {
    frames: [],
    urls: [],
    options: [],
    looks: 0,
    posts: [],
    kept: [],
    sockets: [],
  };
  await page.route(`${API}/**`, (route) => {
    const request = route.request();
    const headers = {
      "access-control-allow-origin": "http://localhost:3100",
      "access-control-allow-credentials": "true",
      "access-control-allow-methods": "GET, POST, DELETE",
      "access-control-allow-headers": "content-type",
    };
    if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers });
    const path = new URL(request.url()).pathname;
    if (request.method() === "POST") {
      const body = request.postDataJSON();
      backend.posts.push({ path, body });
      const expected = body.expected ?? (body.verdict === "correct" ? body.predicted : null);
      backend.kept.unshift({ ...body, expected, id: backend.kept.length + 1, at: 0 });
      return route.fulfill({ status: 201, json: backend.kept[0], headers });
    }
    if (request.method() === "DELETE") {
      backend.kept = [];
      return route.fulfill({ json: { deleted: 1 }, headers });
    }
    const count = (verdict: string) => backend.kept.filter((k) => k.verdict === verdict).length;
    const answers: Record<string, unknown> = {
      "/me": { hosted: false, owner, person_id: null },
      "/inspector/kinds": KINDS,
      "/inspector/feedback": {
        summary: {
          tested: backend.kept.length,
          correct: count("correct"),
          incorrect: count("incorrect"),
          missed: count("missed"),
          unknown: count("unknown"),
          kinds: [],
          confused: backend.kept
            .filter((k) => k.verdict === "incorrect")
            .map(({ expected, predicted }) => ({ expected, predicted, times: 1 })),
        },
        entries: backend.kept,
      },
    };
    return route.fulfill({ json: answers[path] ?? [], headers });
  });
  await page.routeWebSocket(/\/monitor\?/, (socket) => {
    const url = new URL(socket.url());
    backend.urls.push(url);
    backend.sockets.push(socket);
    if (monitoring && !url.searchParams.has("takeover"))
      return void socket.close({ code: 4423, reason: "A camera is being monitored" });
    let way = "both";
    let id = 0;
    socket.onMessage((message) => {
      if (typeof message === "string") {
        const said = JSON.parse(message);
        if (said.look) {
          backend.looks += 1;
          return socket.send(JSON.stringify({ type: "look" }));
        }
        if (said.options) {
          backend.options.push(said.options);
          way = said.options.way;
          return socket.send(JSON.stringify({ type: "options", ...said.options }));
        }
        return socket.send(JSON.stringify({ type: "status", ...said }));
      }
      const [width, height] = jpegSize(message.subarray(8));
      const frame = { id: id++, width, height, time: message.readDoubleLE(0), way };
      backend.frames.push(frame);
      socket.send(
        JSON.stringify({
          type: "observation",
          camera_id: "browser",
          frame_id: frame.id,
          timestamp_ms: frame.time,
          source: url.searchParams.get("source"),
          frame_width: width,
          frame_height: height,
          people: [],
          objects: [],
          pets: [],
          metrics: { inference_ms: 92.3, processing_fps: 5.1, closer_ms: 40 },
          ...observe(frame),
        }),
      );
    });
  });
  return backend;
}

// Inside the page: Next.js adds a status of its own to pages being developed.
const statusLine = (page: Page) => page.getByRole("main").getByRole("status").first();
const INSPECTING = "Inspecting. Pictures are being analysed, and not kept.";

async function start(page: Page) {
  await page.goto("/objects");
  await page.getByRole("button", { name: "Start inspecting" }).click();
  await expect(statusLine(page)).toHaveText(INSPECTING);
  await expect(page.getByTestId("recognised-status")).not.toHaveText("Nothing is being inspected.");
}

test.describe("with the camera allowed", () => {
  test.use({ permissions: ["camera"] });

  test("says what an object is, how it knows, and what it left out", async ({ page }) => {
    const backend = await fakeBackend(page);
    await page.goto("/objects");
    await expect(page.getByRole("link", { name: "Object Inspector" })).toHaveAttribute(
      "aria-current",
      "page",
    );
    await expect(statusLine(page)).toHaveText("Not inspecting. The camera is off.");
    expect(backend.urls).toEqual([]);

    await page.getByRole("button", { name: "Start inspecting" }).click();
    await expect(page.getByTestId("recognised-object")).toHaveText("Computer mouse");
    await expect(page.getByTestId("recognised-status")).toHaveText("Confirmed");
    const card = page.getByTestId("recognised");
    await expect(card).toContainText("Whole picture and closer look, seen repeatedly");
    await expect(card).toContainText("#04");
    // It says that it only inspects, and doesn't end monitoring that goes on elsewhere
    expect(backend.urls[0].searchParams.get("inspect")).toBe("1");
    expect(backend.urls[0].searchParams.has("takeover")).toBe(false);
    expect(backend.options[0]).toEqual({ skeleton: false, way: "both" });

    const rows = page.getByTestId("candidates").locator("tbody tr");
    await expect(rows).toHaveCount(3);
    await expect(rows.nth(0)).toContainText("mouse 71%");
    await expect(rows.nth(0)).toContainText("Shown");
    await expect(rows.nth(1)).toContainText(/remote 32%\s*cell phone 30%/);
    await expect(rows.nth(1)).toContainText("Conflicting names");
    await expect(rows.nth(2)).toContainText("vase 60%");
    await expect(rows.nth(2)).toContainText("Not a kind that is followed");
    await expect(rows.nth(1).getByRole("button", { name: "Judge" })).toBeVisible();
    await expect(rows.nth(2).getByRole("button", { name: "Judge" })).toHaveCount(0);
    const measured = page.getByTestId("performance");
    await expect(measured).toContainText("D-FINE-n");
    await expect(measured).toContainText("512 × 512");
    await expect(measured).toContainText("92 ms");
    await expect(measured).toContainText(/Camera gives\d+\.\d a second/);
    await expect(measured).toContainText(/Age of what is shown\d+ ms/);
  });

  test("what isn't sure is unknown, with the names it was given", async ({ page }) => {
    await fakeBackend(page, {
      observe: (frame) => ({ ...mouse(frame), object_tracks: [] }),
    });
    await start(page);
    await expect(page.getByTestId("recognised-object")).toHaveText("Unknown");
    await expect(page.getByTestId("recognised-status")).toHaveText("Not sure");
    await expect(page.getByTestId("recognised")).toContainText("Remote control, Mobile phone");
    await expect(page.locator("[data-box=unsure]")).toHaveText("Not sure what this is");
  });

  test("a closer look is shown as it was cut out of the picture analysed", async ({ page }) => {
    const backend = await fakeBackend(page);
    await start(page);
    await expect(page.getByTestId("crop-right").locator("canvas")).toBeVisible();
    await expect(page.getByTestId("crop-right")).toContainText("mouse 68%");
    await expect(page.getByTestId("crop-right")).toContainText(
      "chair 41%: cut off by the edge of the crop",
    );
    await expect(page.getByTestId("crop-left")).toContainText("No closer look yet.");
    await page.getByRole("button", { name: "Pause" }).click();
    await expect(page.getByText("Paused at the picture last analysed.")).toBeVisible();
    await page.waitForTimeout(500); // an answer that was on its way
    // Pixel for pixel, but for the lines drawn over it
    const [same, width, height] = await page.evaluate(() => {
      const crop = document.querySelector<HTMLCanvasElement>("[data-testid=crop-right] canvas")!;
      const whole = document.querySelector<HTMLCanvasElement>("[data-testid=analysed-picture]")!;
      const left = Math.round(0.5 * whole.width);
      const top = Math.round(0.3 * whole.height);
      const read = (canvas: HTMLCanvasElement, x: number, y: number) =>
        canvas.getContext("2d")!.getImageData(x, y, crop.width, 20).data;
      const one = read(crop, 0, 0);
      const other = read(whole, left, top);
      return [one.every((value, index) => value === other[index]), crop.width, crop.height];
    });
    expect(same).toBe(true);
    const { width: across, height: down } = backend.frames[0];
    expect([width, height]).toEqual([
      Math.round(0.8 * across) - Math.round(0.5 * across),
      Math.round(0.8 * down) - Math.round(0.3 * down),
    ]);
  });

  test("boxes line up with a mirrored picture, and a phone shows all of it", async ({ page }) => {
    await fakeBackend(page);
    await page.setViewportSize({ width: 390, height: 844 });
    await start(page);
    const video = (await page.getByLabel("Camera preview").boundingBox())!;
    const box = (await page.locator("[data-box=thing]").boundingBox())!;
    expect(Math.abs(box.x - (video.x + 0.3 * video.width))).toBeLessThan(2); // 1 - 0.7
    expect(Math.abs(box.y - (video.y + 0.5 * video.height))).toBeLessThan(2);
    await expect(page.locator("[data-hand=right]")).toHaveText("R");
    // Nothing spills sideways. The table of what was detected scrolls within itself
    const wide = await page.evaluate(() =>
      [...document.querySelectorAll("main *")]
        .filter((part) => part.getBoundingClientRect().right > 391 && !part.closest("table"))
        .map((part) => `${part.tagName} ${part.className}`),
    );
    expect(wide).toEqual([]);
    const width = await page.evaluate(() => document.documentElement.scrollWidth);
    expect(width).toBeLessThanOrEqual(390);
  });

  test("the ways of detecting can be compared while it runs", async ({ page }) => {
    const backend = await fakeBackend(page);
    await start(page);
    await expect(page.locator("[data-box=thing]")).toContainText("Computer mouse 71%");
    await expect(page.locator("[data-box=ignored]")).toHaveCount(0);
    await page.getByLabel("Everything detected").check();
    await expect(page.locator("[data-box=ignored]")).toHaveText("vase 60%");
    await expect(page.locator("[data-box=unsure]")).toHaveText("remote 32%");

    await page.getByRole("button", { name: "Look closer now" }).click();
    await expect.poll(() => backend.looks).toBe(1);
    await page.getByLabel("Whole picture only").check();
    await expect.poll(() => backend.options.at(-1)).toEqual({ skeleton: false, way: "whole" });
    await expect(page.getByRole("button", { name: "Look closer now" })).toBeDisabled();
    await page.getByLabel("Closer looks only").check();
    await expect.poll(() => backend.options.at(-1)).toEqual({ skeleton: false, way: "hands" });
    expect(backend.urls).toHaveLength(1); // without connecting again
  });

  test("monitoring elsewhere is ended only when asked to", async ({ page }) => {
    const backend = await fakeBackend(page, { monitoring: true });
    await page.goto("/objects");
    await page.getByRole("button", { name: "Start inspecting" }).click();
    await expect(page.getByRole("main").getByRole("alert")).toContainText(
      "A camera is being monitored in another window.",
    );
    await page.waitForTimeout(1500);
    expect(backend.urls).toHaveLength(1); // it doesn't try again by itself
    expect(backend.frames).toHaveLength(0);
    await page.getByRole("button", { name: "End monitoring and inspect here" }).click();
    await expect(statusLine(page)).toHaveText(INSPECTING);
    expect(backend.urls[1].searchParams.get("takeover")).toBe("1");
  });

  test("pausing keeps what was seen, so that it can be read and judged", async ({ page }) => {
    const backend = await fakeBackend(page);
    await start(page);
    await expect(page.getByTestId("analysed-picture")).toBeHidden();
    await page.getByRole("button", { name: "Pause" }).click();
    await expect(page.getByTestId("analysed-picture")).toBeVisible();
    await expect(page.getByTestId("recognised-object")).toHaveText("Computer mouse");
    const sent = backend.frames.length;
    await page.waitForTimeout(800);
    expect(backend.frames.length - sent).toBeLessThanOrEqual(1);

    // It was a remote control: say so
    const row = page.getByTestId("candidates").locator("tr", { hasText: "mouse 71%" });
    await row.getByRole("button", { name: "Judge" }).click();
    const judge = page.getByTestId("judge");
    await expect(judge).toContainText("Detected: Computer mouse (71%)");
    await judge.getByRole("button", { name: "Incorrect" }).click();
    const expected = judge.getByLabel("What is it really?");
    await expect(expected.locator("option", { hasText: "Computer mouse" })).toHaveCount(0);
    await expected.selectOption("Remote control");
    await judge.getByRole("button", { name: "Save" }).click();
    await expect(page.getByTestId("summary")).toContainText(/Judged\s*1\s*Correct\s*0\s*Incorrect\s*1/);
    const { path, body } = backend.posts[0];
    expect(path).toBe("/inspector/feedback");
    expect(body).toMatchObject({ verdict: "incorrect", predicted: "mouse", expected: "remote" });
    expect(body.details).toMatchObject({
      track: 4,
      confidence: 0.71,
      sources: ["whole", "closer"],
      way: "both",
      detector: "dfine_n",
    });
    expect(JSON.stringify(body)).not.toContain("data:"); // figures, and no picture
    await expect(page.getByText("Remote control taken for computer mouse").first()).toBeVisible();

    await page.getByRole("button", { name: "Stop" }).click();
    await expect(page.getByTestId("recognised-object")).toHaveText("–");
  });

  test("something missed can be told, exported and deleted", async ({ page }) => {
    const backend = await fakeBackend(page);
    await page.goto("/objects");
    const judge = page.getByTestId("judge");
    await judge.getByRole("button", { name: "It missed something" }).click();
    await expect(judge.getByRole("button", { name: "Save" })).toBeDisabled();
    await judge.getByLabel("What did it miss?").selectOption("Clock");
    await judge.getByRole("button", { name: "Save" }).click();
    await expect(page.getByTestId("summary")).toContainText(/Missed\s*1/);
    expect(backend.posts[0].body).toEqual({
      verdict: "missed",
      predicted: null,
      expected: "clock",
      details: {},
    });
    for (const format of ["csv", "json"])
      await expect(
        page.getByRole("link", { name: `Export as ${format.toUpperCase()}` }),
      ).toHaveAttribute("href", `${API}/inspector/feedback/export?format=${format}`);
    await page.getByRole("button", { name: "Delete all of it" }).click();
    await page.getByRole("button", { name: "Delete", exact: true }).click();
    await expect(page.getByTestId("summary")).toHaveCount(0);
  });

  test("a guided test tells what came of an object", async ({ page }) => {
    // The remote control is there all along; the mouse comes up after the test has begun
    let shown = false;
    const backend = await fakeBackend(page, {
      observe: (frame) => (shown ? mouse(frame) : { ...mouse(frame), object_tracks: [] }),
    });
    await page.clock.install();
    await start(page);
    await page.getByRole("combobox", { name: "Object", exact: true }).selectOption("Computer mouse");
    await page.getByLabel("Situation").selectOption("In one hand");
    await page.getByRole("button", { name: "Start test" }).click();
    await expect(page.getByRole("timer")).toContainText("Get ready");
    await page.clock.fastForward(5000);
    await expect(page.getByRole("timer")).toContainText("Counting");
    shown = true;
    const sent = backend.frames.length;
    await expect.poll(() => backend.frames.length).toBeGreaterThan(sent + 4);
    await page.clock.fastForward(10_000);
    const outcome = page.getByTestId("outcome");
    await expect(outcome).toContainText(/Computer mouse: \d+% of the time/);
    await expect(outcome.getByLabel("So what came of it?")).toHaveValue("shown and kept");
    await outcome.getByRole("button", { name: "Keep this result" }).click();
    await expect(outcome).toHaveCount(0);
    expect(backend.posts[0].body).toMatchObject({
      verdict: "correct",
      predicted: "mouse",
      expected: "mouse",
      details: { situation: "in one hand", outcome: "shown and kept", track: 4 },
    });
    await expect(
      page.getByRole("button", { name: "Computer mouse, in one hand: shown and kept" }),
    ).toHaveText("✓");
  });

  test("a larger picture is asked for, and done without where there is none", async ({ page }) => {
    await fakeBackend(page);
    await page.addInitScript(() => {
      const media = navigator.mediaDevices;
      const open = media.getUserMedia.bind(media);
      const asked: unknown[] = ((window as unknown as { asked: unknown[] }).asked = []);
      media.getUserMedia = async (constraints) => {
        const video = constraints!.video as MediaTrackConstraints;
        asked.push([video.width, video.height]);
        if ((video.width as ConstrainULongRange).exact)
          throw Object.assign(new Error("no such size"), { name: "OverconstrainedError" });
        return open(constraints);
      };
    });
    await page.goto("/objects");
    await page.getByRole("combobox", { name: "Picture", exact: true }).selectOption("1080p, where the camera has it");
    await page.getByRole("button", { name: "Start inspecting" }).click();
    await expect(statusLine(page)).toHaveText(INSPECTING);
    expect(await page.evaluate(() => (window as unknown as { asked: unknown[] }).asked)).toEqual([
      [{ exact: 1920 }, { exact: 1080 }],
      [{ ideal: 1920 }, { ideal: 1080 }],
    ]);
    await expect(page.getByTestId("performance")).toContainText("Asked of the camera1920 × 1080");
  });
});

test("a photo is looked at again and again, like a camera that keeps still", async ({ page }) => {
  const backend = await fakeBackend(page);
  await page.goto("/objects");
  // Chosen before the page is ready, the choice is lost: choose again until it holds
  await expect(async () => {
    await page.getByLabel("Look at").selectOption("A video or photo");
    await expect(page.getByRole("button", { name: "Start inspecting" })).toBeDisabled({
      timeout: 1000,
    });
  }).toPass();
  await page.getByLabel("File").setInputFiles("src/app/apple-icon.png");
  await page.getByRole("button", { name: "Start inspecting" }).click();
  await expect(statusLine(page)).toHaveText(INSPECTING);
  await expect.poll(() => backend.frames.length).toBeGreaterThan(3);
  const [first, second] = backend.frames;
  expect(second.time).toBeGreaterThan(first.time);
  expect(first.width).toBe(180); // as it is, never enlarged
  expect(backend.urls[0].searchParams.get("source")).toBe("video");
  await expect(page.getByAltText("Photo being inspected")).toBeVisible();
});

test("is not for contributors", async ({ page }) => {
  await fakeBackend(page, { owner: false });
  await page.goto("/objects");
  await expect(page.getByRole("heading", { name: "Not available" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Object Inspector" })).toHaveCount(0);
});
