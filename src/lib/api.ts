import useSWR, { mutate } from "swr";

const API = process.env.NEXT_PUBLIC_API_URL ?? "http://127.0.0.1:8000";

/** Contributors are one person and see only their own data. The owner sees everything. */
export type Me = { hosted: boolean; owner: boolean; person_id: number | null };
export type Person = { id: number; name: string; consented_at: string; has_face: boolean };
export type Activity = { id: number; name: string; kind: "action" | "background" };
export type Session = { id: number; person_id: number; activity_id: number };
export type Clip = {
  id: number;
  session_id: number;
  person_id: number;
  activity_id: number;
  person: string;
  activity: string;
  copying_id: number | null;
  copying: string | null; // who they were deliberately copying
  status: "processing" | "ready" | "failed";
  accepted: boolean;
  quality: {
    problems: string[];
    duration: number;
    pose_coverage: number;
    wrist_coverage: number;
    hand_coverage: number;
  } | null;
  error: string | null;
  created_at: string;
};
export type Summary = { person_id: number; activity_id: number; clips: number; sessions: number };
/** Landmarks in one image. Null means not detected. */
export type Pose = {
  pose: [number, number, number][] | null; // x, y, visibility
  left_hand: [number, number][] | null;
  right_hand: [number, number][] | null;
};
export type Landmarks = { [Part in keyof Pose]: Pose[Part][] } & {
  fps: number;
  width: number;
  height: number;
};
export type Report = {
  tested_on: "new sessions" | "new clips";
  activities: number;
  recognised: number;
  backgrounds: number;
  false_alarms: number;
  cutoff: number; // confidence needed to name anything, 0 to 1
  labels: string[];
  confusion: Record<string, Record<string, number>>;
  activity_clips: Record<string, number>;
  warnings: string[];
};
export type StyleReport = {
  tested_on: Report["tested_on"];
  clips: number;
  recognised: number;
  mistaken: number;
  people: string[]; // person ids
  confusion: Record<string, Record<string, number>>;
  traits: Record<
    string,
    {
      hand: "left" | "right" | "both";
      direction: string;
      strokes_per_second: number | null;
      stroke_length: number; // shoulder widths
      hand_height: number; // shoulder widths above the nose
    }
  >;
  accused: number; // natural clips wrongly called copying, of `clips`
  copies: number; // deliberate copies tested
  copies_caught: number;
  warnings: string[];
};
export type ModelStatus = {
  training: boolean;
  error: string | null;
  trained_at: string | null;
  report: Report | null;
  styles: { reports: Record<string, StyleReport>; left_out: Record<string, string> } | null;
  out_of_date: boolean;
};
export type LiveReply = {
  status: "nobody" | "warming_up" | "nothing" | "unsure" | "activity";
  activity: string | null;
  scores: Record<string, number> | null;
  familiar: boolean | null;
  person: { id: number; name: string } | null; // from the face
  stranger: boolean;
  style: {
    person: { id: number; name: string } | null; // from movement alone
    unsure: boolean;
    scores: { name: string; score: number }[];
  } | null;
  manner: {
    kind: "own" | "copying" | "different" | "unclear" | "no_baseline";
    target: { id: number; name: string } | null; // who they are copying
    changes: {
      trait: "hand" | "direction" | "strokes_per_second" | "stroke_length";
      now: string | number;
      usual: string | number;
    }[];
  } | null;
  landmarks: Pose & { width: number; height: number };
};

/** On a phone the dashboard and API share an address, so the API is just a path. */
const ON_PHONE = API.startsWith("/");

export class SignedOut extends Error {}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  let reply: Response;
  try {
    reply = await fetch(API + path, { credentials: "include", ...init });
  } catch {
    throw new Error("Can't reach the backend. Check that it's running.");
  }
  if (reply.status === 401) {
    throw new SignedOut(
      ON_PHONE
        ? "This phone isn't paired. Scan the code on the computer to pair it."
        : "Open your invite link. If you've used it already, ask the organiser for a sign-in link.",
    );
  }
  if (!reply.ok) {
    const body = await reply.json().catch(() => null);
    const detail = typeof body?.detail === "string" ? body.detail : null;
    throw new Error(detail ?? `Request failed (${reply.status})`);
  }
  return reply.status === 204 ? (undefined as T) : reply.json();
}

/** Only on phones, where the dashboard and API share an address. */
export async function pairPhone(code: string): Promise<void> {
  const reply = await fetch("/pair-phone", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ code: code.replace(/\s/g, "") }),
  }).catch(() => null);
  if (!reply) throw new Error("Can't reach the computer. Check you're on the same Wi-Fi.");
  if (!reply.ok)
    throw new Error("That code is wrong or already used. Check the computer for a new one.");
  await mutate(() => true);
}

/** Trade a one-time link for a login in this browser. */
export const join = (
  token: string,
  details: { name?: string; consent?: boolean; adult?: boolean },
) => change("POST", "/join", { token, ...details });
export const signOut = () => change("POST", "/sign-out");
export async function createLink(person_id: number | null): Promise<string> {
  const { token } = await change<{ token: string }>("POST", "/links", { person_id });
  return `${window.location.origin}/join#${token}`;
}

/** Send a change, then refresh everything on screen. */
async function change<T>(method: string, path: string, body?: unknown): Promise<T> {
  const result = await request<T>(path, {
    method,
    headers: body === undefined ? undefined : { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  await mutate(() => true);
  return result;
}

export const addPerson = (name: string) =>
  change<Person>("POST", "/people", { name, consent: true });
export const deletePerson = (id: number) => change("DELETE", `/people/${id}`);
export const deleteFace = (id: number) => change("DELETE", `/people/${id}/face`);
export async function enrolFace(id: number, photos: Blob[]) {
  const form = new FormData();
  photos.forEach((photo, index) => form.append("images", photo, `${index}.jpg`));
  await request(`/people/${id}/face`, { method: "PUT", body: form });
  await mutate(() => true);
}
export const addActivity = (name: string, kind: Activity["kind"]) =>
  change<Activity>("POST", "/activities", { name, kind });
export const deleteActivity = (id: number) => change("DELETE", `/activities/${id}`);
export const addSession = (person_id: number, activity_id: number, copying_id: number | null) =>
  change<Session>("POST", "/sessions", { person_id, activity_id, copying_id });
export const reviewClip = (id: number, accepted: boolean) =>
  change<Clip>("PATCH", `/clips/${id}`, { accepted });
export const deleteClip = (id: number) => change("DELETE", `/clips/${id}`);

export const trainModel = () => change<ModelStatus>("POST", "/model/train");

export async function uploadClip(sessionId: number, video: Blob): Promise<Clip> {
  const form = new FormData();
  form.append("video", video, "clip");
  const clip = await request<Clip>(`/sessions/${sessionId}/clips`, { method: "POST", body: form });
  await mutate(() => true);
  return clip;
}

export const videoUrl = (id: number) => `${API}/clips/${id}/video`;

export const liveUrl = () =>
  new URL(`${API}/live`, window.location.href).href.replace(/^http/, "ws");

export const monitorUrl = (cameraId: string, source: "camera" | "video") => {
  const url = new URL(`${API}/monitor`, window.location.href);
  url.search = new URLSearchParams({ camera_id: cameraId, source }).toString();
  return url.href.replace(/^http/, "ws");
};

/** The detector, and the camera being watched now, from the backend's point of view. */
export type MonitorStatus = {
  detector: { model: string; input_size: number; loaded: boolean };
  watching: {
    camera_id: string;
    source: "camera" | "video";
    camera_status: "active" | "paused" | "disconnected";
    started_at: number;
    frames: number;
    last_frame_at: number | null;
    inference_ms: number | null;
    processing_fps: number | null;
  } | null;
};

const load = <T>(path: string) => request<T>(path);

export const useMe = () => useSWR<Me>("/me", load);
export const usePeople = () => useSWR<Person[]>("/people", load);
export const useActivities = () => useSWR<Activity[]>("/activities", load);
export const useSummary = () => useSWR<Summary[]>("/summary", load);
export const useMonitorStatus = () => useSWR<MonitorStatus>("/monitor", load);
export const useLandmarks = (id: number) =>
  useSWR<Landmarks>(`/clips/${id}/landmarks`, load, { revalidateOnFocus: false });

/** Keeps checking while training runs. */
export const useModel = () =>
  useSWR<ModelStatus>("/model", load, {
    refreshInterval: (model) => (model?.training ? 1000 : 0),
  });

/** Keeps checking while any clip is still being processed. */
export const useClips = () =>
  useSWR<Clip[]>("/clips", load, {
    refreshInterval: (clips) => (clips?.some((c) => c.status === "processing") ? 1000 : 0),
  });
