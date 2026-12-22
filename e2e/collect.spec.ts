import { expect, test } from "@playwright/test";

const API = "http://127.0.0.1:8000";

test("household workflow overview, collect studio and annotate persistence", async ({ page }) => {
  const annotations: Record<string, unknown>[] = [];
  const scenarios = [
    {
      id: "standing_still",
      number: 1,
      title: "Standing still",
      category: "Postures",
      instructions: "Stand naturally facing the camera.",
      recommended_seconds: 20,
      camera_placement: "Eye-level camera.",
      target_labels: ["standing"],
      min_clips: 3,
      multi_person: false,
      priority: "high",
      lighting_note: "Daylight.",
    },
    {
      id: "low_light_conditions",
      number: 20,
      title: "Low-light conditions",
      category: "Lighting",
      instructions: "Dim the room and move slowly.",
      recommended_seconds: 30,
      camera_placement: "Normal room camera.",
      target_labels: ["walking"],
      min_clips: 4,
      multi_person: false,
      priority: "critical",
      lighting_note: "Evening lamp.",
    },
  ];
  const recording = {
    id: "rec1",
    filename: "video.mp4",
    sha256: "abc",
    duration_s: 12.0,
    fps: 10.0,
    width: 640,
    height: 360,
    brightness_mean: 110,
    quality_notes: ["Video quality looks usable for labelling."],
    participant_id: "Alice",
    participants: ["Alice"],
    room_id: "Living room",
    session_id: "sess1",
    camera_position: "eye_level",
    scenario: "standing_still",
    lighting: "daylight",
    occlusion: "none",
    annotation_version: 1,
    review_status: "in_progress",
    consent: true,
    consent_at: "2026-12-22T00:00:00Z",
    source: "upload",
    split: "unassigned",
    sealed_at: null,
    notes: "",
    created_at: "2026-12-22T00:00:00Z",
  };

  await page.route(`${API}/**`, async (route) => {
    const url = new URL(route.request().url());
    const method = route.request().method();
    if (url.pathname === "/me")
      return route.fulfill({ json: { hosted: false, owner: true, person_id: null } });
    if (url.pathname === "/people") return route.fulfill({ json: [] });
    if (url.pathname === "/activities") return route.fulfill({ json: [] });
    if (url.pathname === "/summary") return route.fulfill({ json: [] });
    if (url.pathname === "/monitor")
      return route.fulfill({
        json: {
          detector: { model: "dfine_n", input_size: 512, loaded: true, schedule: "always" },
          human: { pose: "loaded", faces: "loaded", problems: {} },
          watching: null,
        },
      });
    if (url.pathname === "/dataset/workflow")
      return route.fulfill({
        json: {
          steps: [
            { id: "room", title: "Set up a room", done: false, href: "/collect" },
            { id: "people", title: "Add consenting participants", done: false, href: "/people" },
          ],
          recommended_next_action: { title: "Set up a room", href: "/collect" },
          current_model_version: "builtin-9a1",
          model_ready: true,
          dataset_ready: false,
          evaluation_ready: false,
          missing_dependencies: [],
          training: { running: false, error: null },
          latest_evaluation: null,
          affected_models: 0,
        },
      });
    if (url.pathname === "/dataset/scenarios") return route.fulfill({ json: scenarios });
    if (url.pathname === "/dataset/rooms") return route.fulfill({ json: [] });
    if (url.pathname === "/dataset/recordings") return route.fulfill({ json: [recording] });
    if (url.pathname === "/dataset/coverage")
      return route.fulfill({
        json: {
          total_recordings: 1,
          participants: ["Alice"],
          participant_count: 1,
          rooms: ["Living room"],
          room_count: 1,
          camera_positions: ["eye_level"],
          lighting_counts: { daylight: 1 },
          total_duration_s: 12,
          labelled_duration_s: 0,
          labelled_ratio: 0,
          total_ground_truth_intervals: annotations.length,
          reviewed_intervals: annotations.length,
          class_distribution: [],
          scenarios: scenarios.map((s) => ({
            id: s.id,
            number: s.number,
            title: s.title,
            priority: s.priority,
            category: s.category,
            recorded_clips: s.id === "standing_still" ? 1 : 0,
            min_clips: s.min_clips,
            duration_s: s.id === "standing_still" ? 12 : 0,
            status: s.id === "standing_still" ? "partial" : "missing",
          })),
          missing_scenarios: ["low_light_conditions"],
          insufficient_classes: [],
          training_ready: false,
          training_blockers: ["Record at least 2 consenting participants (currently 1)."],
          evaluation_ready: false,
          evaluation_blockers: ["No sealed final evaluation split created yet."],
          leakage_ok: true,
          duplicate_count: 0,
          split_counts: { unassigned: 1, train: 0, dev: 0, val: 0, test_sealed: 0 },
        },
      });
    if (url.pathname === "/dataset/leakage")
      return route.fulfill({
        json: {
          ok: true,
          errors: [],
          warnings: [],
          split_counts: { unassigned: 1, train: 0, dev: 0, val: 0, test_sealed: 0 },
          duplicates: { exact: [], near: [] },
        },
      });
    if (url.pathname === "/dataset/recordings/rec1/suggestions")
      return route.fulfill({ json: [] });
    if (url.pathname === "/dataset/recordings/rec1/annotations" && method === "GET")
      return route.fulfill({ json: annotations });
    if (url.pathname === "/dataset/recordings/rec1/annotations" && method === "POST") {
      const body = route.request().postDataJSON();
      const created = {
        id: `ann-${annotations.length + 1}`,
        recording_id: "rec1",
        annotation_version: 2,
        updated_at: "2026-12-22T00:00:00Z",
        ...body,
      };
      annotations.push(created);
      return route.fulfill({ status: 201, json: created });
    }
    if (url.pathname === "/dataset/recordings/rec1/video")
      return route.fulfill({ status: 204 });
    return route.fulfill({ json: {} });
  });

  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Overview" })).toBeVisible();
  await expect(page.getByLabel("Household workflow")).toBeVisible();

  await page.goto("/collect");
  await expect(page.getByRole("heading", { name: "Collect" })).toBeVisible();
  await expect(page.getByText("20 Scenarios")).toBeVisible();
  await expect(page.getByText("1. Standing still")).toBeVisible();
  await expect(page.getByText("20. Low-light conditions")).toBeVisible();

  await page.getByRole("button", { name: "Coverage & dataset" }).click();
  await expect(page.getByText("Training readiness")).toBeVisible();
  await expect(page.getByText("Reproducible dataset splits & leakage check")).toBeVisible();

  await page.getByRole("button", { name: "Rooms" }).click();
  await expect(page.getByRole("button", { name: "Add room" })).toBeVisible();

  await page.goto("/annotate");
  await expect(page.getByRole("heading", { name: "Annotate" })).toBeVisible();
  await page.getByRole("button", { name: "Save interval" }).click();
  await expect(page.getByText("Saved ground-truth intervals (1)")).toBeVisible();
  await page.reload();
  await expect(page.getByText("Saved ground-truth intervals (1)")).toBeVisible();
});
