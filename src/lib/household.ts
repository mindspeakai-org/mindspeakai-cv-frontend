import useSWR, { mutate } from "swr";

const API = process.env.NEXT_PUBLIC_API_URL ?? "http://127.0.0.1:8000";

export const GROUND_TRUTH_LABELS = [
  "standing",
  "sitting",
  "walking",
  "lying",
  "bending",
  "unknown",
  "person_present",
  "person_absent",
] as const;
export type GroundTruthLabel = (typeof GROUND_TRUTH_LABELS)[number];

export const LABEL_SHORTCUTS: Record<string, GroundTruthLabel> = {
  "1": "standing",
  "2": "sitting",
  "3": "walking",
  "4": "lying",
  "5": "bending",
  "6": "unknown",
  "7": "person_present",
  "8": "person_absent",
};

export const LABEL_COLOURS: Record<GroundTruthLabel, string> = {
  standing: "#3b82f6",
  sitting: "#10b981",
  walking: "#f59e0b",
  lying: "#a855f7",
  bending: "#ef4444",
  unknown: "#6b7280",
  person_present: "#06b6d4",
  person_absent: "#334155",
};

export const LIGHTING_OPTIONS = [
  { value: "daylight", label: "Daylight" },
  { value: "indoor_bright", label: "Indoor bright" },
  { value: "indoor_dim", label: "Indoor dim" },
  { value: "evening_lamp", label: "Evening lamp" },
  { value: "night_low_light", label: "Night / low light" },
] as const;

export const OCCLUSION_OPTIONS = [
  { value: "none", label: "None" },
  { value: "partial", label: "Partial" },
  { value: "heavy", label: "Heavy" },
] as const;

export const VISIBILITY_OPTIONS = [
  { value: "full", label: "Full body" },
  { value: "upper_only", label: "Upper body only" },
  { value: "lower_only", label: "Lower body only" },
  { value: "poor", label: "Poor" },
  { value: "hidden", label: "Hidden" },
] as const;

export type HouseholdRoom = {
  id: string;
  name: string;
  camera_position: string;
  lighting_default: string;
  notes: string;
  created_at: string;
};

export type Scenario = {
  id: string;
  number: number;
  title: string;
  category: string;
  instructions: string;
  recommended_seconds: number;
  camera_placement: string;
  target_labels: string[];
  min_clips: number;
  multi_person: boolean;
  priority: "critical" | "high" | "standard";
  lighting_note: string;
};

export type HouseholdRecording = {
  id: string;
  filename: string;
  sha256: string;
  duration_s: number;
  fps: number;
  width: number;
  height: number;
  brightness_mean: number;
  quality_notes: string[];
  participant_id: string;
  participants: string[];
  room_id: string;
  session_id: string;
  camera_position: string;
  scenario: string;
  lighting: string;
  occlusion: string;
  annotation_version: number;
  review_status: "unreviewed" | "in_progress" | "reviewed" | "approved";
  consent: boolean;
  consent_at: string | null;
  source: "webcam" | "phone" | "upload";
  split: "unassigned" | "train" | "dev" | "val" | "test_sealed";
  sealed_at: string | null;
  notes: string;
  created_at: string;
  duplicate_of?: string[];
};

export type AnnotationInterval = {
  id: string;
  recording_id: string;
  track_id: number | null;
  participant_id: string;
  start_s: number;
  end_s: number;
  label: GroundTruthLabel;
  bbox: [number, number, number, number] | null;
  occlusion: "none" | "partial" | "heavy";
  visibility: "full" | "upper_only" | "lower_only" | "poor" | "hidden";
  uncertain: boolean;
  missed_person: boolean;
  notes: string;
  provenance: "human" | "ai_corrected";
  review_status: "draft" | "reviewed" | "approved";
  annotation_version: number;
  updated_at: string;
};

export type AiSuggestion = {
  id: string;
  recording_id: string;
  track_id: number | null;
  start_s: number;
  end_s: number;
  label: string;
  confidence: number | null;
  bbox: [number, number, number, number] | null;
  model_version: string;
  status: "pending" | "accepted" | "dismissed";
  created_at: string;
};

export type DatasetCoverage = {
  total_recordings: number;
  participants: string[];
  participant_count: number;
  rooms: string[];
  room_count: number;
  camera_positions: string[];
  lighting_counts: Record<string, number>;
  total_duration_s: number;
  labelled_duration_s: number;
  labelled_ratio: number;
  total_ground_truth_intervals: number;
  reviewed_intervals: number;
  class_distribution: {
    label: string;
    seconds: number;
    intervals: number;
    sufficient: boolean;
  }[];
  scenarios: {
    id: string;
    number: number;
    title: string;
    priority: string;
    category: string;
    recorded_clips: number;
    min_clips: number;
    duration_s: number;
    status: "complete" | "partial" | "missing";
  }[];
  missing_scenarios: string[];
  insufficient_classes: { label: string; seconds: number; target_seconds: number }[];
  training_ready: boolean;
  training_blockers: string[];
  evaluation_ready: boolean;
  evaluation_blockers: string[];
  leakage_ok: boolean;
  split_unit: "participant" | "session";
  duplicate_count: number;
  split_counts: Record<string, number>;
};

export type LeakageReport = {
  ok: boolean;
  errors: { kind: string; message: string; splits?: string[]; recording_ids?: string[] }[];
  warnings: { kind: string; message: string }[];
  split_counts: Record<string, number>;
  duplicates: { exact: { sha256: string; recording_ids: string[] }[]; near: unknown[] };
};

export type PostureMetrics = {
  macro_f1: number;
  accuracy: number;
  unknown: number;
  accuracy_when_known: number;
  samples: number;
  per_class: Record<string, { precision: number; recall: number; f1: number; samples: number }>;
};

/** How models did on the recordings kept back for testing, as the Monitor page would show them. */
export type Evaluation = {
  id: string;
  version_id: string;
  created_at: string;
  independence: "new_people" | "same_people" | "some_same_people";
  recordings: number;
  sessions: number;
  people: number;
  labelled_seconds: number;
  unclear_seconds: number;
  models_tried: number;
  models: Record<
    string,
    {
      posture: PostureMetrics | null;
      presence_recall: number | null;
      false_presence: number | null;
      present_seconds: number;
      absent_seconds: number;
    }
  >;
};

export type PostureModelVersion = {
  version_id: string;
  active: boolean;
  builtin: boolean;
  created_at: string;
  feature_version: number;
  selected_model: string;
  dataset_version?: number;
  metrics: PostureMetrics | null;
  gates: { passed: boolean; checks: { name: string; passed: boolean; detail: string }[] };
  training_recording_ids: string[];
  participant_ids: string[];
  affected_by_deletion?: boolean;
  deletion_notes?: string[];
  note?: string;
};

export type PostureModelsResponse = {
  active_version: string;
  training: { running: boolean; error: string | null; last_result: PostureModelVersion | null };
  evaluation: {
    running: boolean;
    error: string | null;
    version_id?: string;
    done: number;
    total: number;
  };
  evaluations: Evaluation[]; // newest first
  versions: PostureModelVersion[];
};

export type WorkflowStatus = {
  steps: { id: string; title: string; done: boolean; href: string }[];
  recommended_next_action: { title: string; href: string };
  current_model_version: string;
  model_ready: boolean;
  dataset_ready: boolean;
  evaluation_ready: boolean;
  missing_dependencies: string[];
  training: { running: boolean; error: string | null };
  latest_evaluation: PostureModelVersion["metrics"];
  affected_models: number;
};

async function hhRequest<T>(path: string, init?: RequestInit): Promise<T> {
  const reply = await fetch(API + path, { credentials: "include", ...init });
  if (!reply.ok) {
    const body = await reply.json().catch(() => null);
    throw new Error(body?.detail ?? `Request failed (${reply.status})`);
  }
  return reply.status === 204 ? (undefined as T) : reply.json();
}

export const refreshDataset = () =>
  mutate((key) => typeof key === "string" && key.startsWith("/dataset"));

export const useWorkflow = () =>
  useSWR<WorkflowStatus>("/dataset/workflow", hhRequest, { refreshInterval: 10_000 });
export const useScenarios = () => useSWR<Scenario[]>("/dataset/scenarios", hhRequest);
export const useRooms = () => useSWR<HouseholdRoom[]>("/dataset/rooms", hhRequest);
export const useRecordings = () => useSWR<HouseholdRecording[]>("/dataset/recordings", hhRequest);
export const useCoverage = () => useSWR<DatasetCoverage>("/dataset/coverage", hhRequest);
export const useLeakage = () => useSWR<LeakageReport>("/dataset/leakage", hhRequest);
export const usePostureModels = () =>
  useSWR<PostureModelsResponse>("/dataset/models", hhRequest, {
    refreshInterval: (data) => (data?.training.running || data?.evaluation.running ? 1500 : 0),
  });
export const useAnnotations = (recordingId: string | null) =>
  useSWR<AnnotationInterval[]>(
    recordingId ? `/dataset/recordings/${recordingId}/annotations` : null,
    hhRequest,
  );
export const useSuggestions = (recordingId: string | null) =>
  useSWR<AiSuggestion[]>(
    recordingId ? `/dataset/recordings/${recordingId}/suggestions` : null,
    hhRequest,
  );

export const recordingVideoUrl = (id: string) => `${API}/dataset/recordings/${id}/video`;
export const labelsCsvUrl = () => `${API}/dataset/labels.csv`;
export const exportBundleUrl = (includeVideos: boolean) =>
  `${API}/dataset/export?include_videos=${includeVideos}`;

export async function createRoom(body: {
  name: string;
  camera_position: string;
  lighting_default: string;
  notes?: string;
}) {
  const res = await hhRequest<HouseholdRoom>("/dataset/rooms", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  await refreshDataset();
  return res;
}

export async function deleteRoom(id: string) {
  await hhRequest(`/dataset/rooms/${id}`, { method: "DELETE" });
  await refreshDataset();
}

export async function uploadHouseholdRecording(form: FormData): Promise<HouseholdRecording> {
  const res = await hhRequest<HouseholdRecording>("/dataset/recordings", {
    method: "POST",
    body: form,
  });
  await refreshDataset();
  return res;
}

export async function deleteHouseholdRecording(id: string) {
  const res = await hhRequest<{
    deleted_id: string;
    affected_models: unknown[];
    retrain_recommended: boolean;
  }>(`/dataset/recordings/${id}`, { method: "DELETE" });
  await refreshDataset();
  return res;
}

export async function createAnnotation(
  recordingId: string,
  body: Partial<AnnotationInterval> & { start_s: number; end_s: number; label: GroundTruthLabel },
) {
  const res = await hhRequest<AnnotationInterval>(
    `/dataset/recordings/${recordingId}/annotations`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    },
  );
  await refreshDataset();
  return res;
}

export async function updateAnnotation(annId: string, body: Partial<AnnotationInterval>) {
  const res = await hhRequest<AnnotationInterval>(`/dataset/annotations/${annId}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  await refreshDataset();
  return res;
}

export async function deleteAnnotation(annId: string) {
  await hhRequest(`/dataset/annotations/${annId}`, { method: "DELETE" });
  await refreshDataset();
}

export async function splitAnnotation(annId: string, split_at_s: number) {
  const res = await hhRequest<AnnotationInterval[]>(`/dataset/annotations/${annId}/split`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ split_at_s }),
  });
  await refreshDataset();
  return res;
}

export async function mergeAnnotations(first_id: string, second_id: string) {
  const res = await hhRequest<AnnotationInterval>("/dataset/annotations/merge", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ first_id, second_id }),
  });
  await refreshDataset();
  return res;
}

export async function generateSuggestions(recordingId: string) {
  const res = await hhRequest<AiSuggestion[]>(`/dataset/recordings/${recordingId}/suggestions`, {
    method: "POST",
  });
  await refreshDataset();
  return res;
}

export async function acceptSuggestion(
  suggestionId: string,
  body: { label_override?: string; participant_id?: string } = {},
) {
  const res = await hhRequest<AnnotationInterval>(`/dataset/suggestions/${suggestionId}/accept`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  await refreshDataset();
  return res;
}

export async function dismissSuggestion(suggestionId: string) {
  await hhRequest(`/dataset/suggestions/${suggestionId}/dismiss`, { method: "POST" });
  await refreshDataset();
}

export async function runDatasetSplit(body: {
  seed: number;
  keep_sealed: boolean;
  group_by_room: boolean;
}) {
  const res = await hhRequest("/dataset/split", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  await refreshDataset();
  return res;
}

export async function importDatasetBundle(file: File) {
  const form = new FormData();
  form.append("bundle", file);
  const res = await hhRequest<{
    imported_recordings: number;
    imported_annotations: number;
    warnings: string[];
  }>("/dataset/import", { method: "POST", body: form });
  await refreshDataset();
  return res;
}

export async function evaluatePostureModel(versionId: string) {
  const res = await hhRequest(`/dataset/models/${versionId}/evaluate`, { method: "POST" });
  await refreshDataset();
  return res;
}

export async function trainPostureModel(auto_activate: boolean) {
  const res = await hhRequest("/dataset/models/train", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ auto_activate }),
  });
  await refreshDataset();
  return res;
}

export async function activatePostureModel(versionId: string, force = false) {
  const res = await hhRequest(`/dataset/models/${versionId}/activate?force=${force}`, {
    method: "POST",
  });
  await refreshDataset();
  return res;
}

export async function rollbackPostureModel() {
  const res = await hhRequest("/dataset/models/rollback", { method: "POST" });
  await refreshDataset();
  return res;
}

export const annotateUrl = (recordingId: string) => `/annotate?recording=${recordingId}`;

/** A scenario filmed with nobody in the room, the only kind that needs no participant. */
export const isEmptyRoom = (scenario: Pick<Scenario, "target_labels"> | undefined) =>
  scenario?.target_labels.length === 1 && scenario.target_labels[0] === "person_absent";

export function formatSeconds(seconds: number): string {
  const s = Math.max(0, Math.round(seconds * 10) / 10);
  if (s >= 60) {
    const mins = Math.floor(s / 60);
    const rem = Math.round(s - mins * 60);
    return `${mins}m ${rem}s`;
  }
  return `${s.toFixed(1)}s`;
}

export function labelForShortcut(key: string): GroundTruthLabel | null {
  return LABEL_SHORTCUTS[key] ?? null;
}

export function completionRatio(scenarios: DatasetCoverage["scenarios"]): {
  complete: number;
  partial: number;
  missing: number;
} {
  let complete = 0;
  let partial = 0;
  let missing = 0;
  for (const s of scenarios) {
    if (s.status === "complete") complete += 1;
    else if (s.status === "partial") partial += 1;
    else missing += 1;
  }
  return { complete, partial, missing };
}
