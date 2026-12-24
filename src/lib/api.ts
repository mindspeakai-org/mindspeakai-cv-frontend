import useSWR, { mutate } from "swr";
import type { Diagnostics } from "./diagnostics";
import { localDate, type Doorway } from "./human";
import type { FeedbackEntry, FeedbackSummary, Kinds, NewFeedback } from "./inspector";
import type {
  Action,
  IdentityStatus,
  MonitorEvent,
  Occupancy,
  Posture,
  RoomState,
  TrackedPerson,
} from "./scene";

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
  // The part that shows the activity, from and to in seconds. Null: all of it.
  interval: [number, number] | null;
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
/** What the Monitor page can recognise of the activities recorded here, as it was taught once. */
export type ActivityVersion = {
  version_id: string;
  created_at: string;
  active: boolean;
  affected_by_deletion: boolean; // a clip it learned from has been deleted since
  gates: { passed: boolean; checks: { name: string; passed: boolean; detail: string }[] };
  metrics: {
    names: string[];
    clips: Record<string, number>; // tested on, by activity,
    recognised: Record<string, number>; // and how many of them were recognised
    backgrounds: number; // clips of everyday movement from this home,
    false_alarms: number; // and how many of them were taken for an activity
    other_activities?: number; // film clips of other activities, likewise. Older versions have none
    other_activities_taken?: number;
    tested_on: Report["tested_on"];
  };
};
export type ActivityModels = {
  active_version: string; // NO_ACTIVITIES when none is switched on
  problem: string | null; // why the one that is switched on can't be used
  versions: ActivityVersion[]; // newest first
};
export const NO_ACTIVITIES = "none";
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
export const ON_PHONE = API.startsWith("/");

export class SignedOut extends Error {}

/** The backend said no; `status` says how. */
export class RequestFailed extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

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
    throw new RequestFailed(detail ?? `Request failed (${reply.status})`, reply.status);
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

/** Send a change, then refresh everything on screen: if it was refused, things may have moved. */
async function change<T>(method: string, path: string, body?: unknown): Promise<T> {
  try {
    return await request<T>(path, {
      method,
      headers: body === undefined ? undefined : { "Content-Type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } finally {
    await mutate(() => true);
  }
}

export const addPerson = (name: string) =>
  change<Person>("POST", "/people", { name, consent: true });
export const deletePerson = (id: number) => change("DELETE", `/people/${id}`);
export const deleteFace = (id: number) => change("DELETE", `/people/${id}/face`);
export type FaceSamples = {
  samples: number; // kept of this person now
  views: { front: number; left: number; right: number }; // of the photos just sent
};
/** Learns a face from photos, as well as what is known of it (`add`) or in its place. */
export async function enrolFace(id: number, photos: Blob[], add: boolean): Promise<FaceSamples> {
  const form = new FormData();
  photos.forEach((photo, index) => form.append("images", photo, `${index}.jpg`));
  const saved = await request<FaceSamples>(`/people/${id}/face?add=${add}`, {
    method: "PUT",
    body: form,
  });
  await mutate(() => true);
  return saved;
}
export const addActivity = (name: string, kind: Activity["kind"]) =>
  change<Activity>("POST", "/activities", { name, kind });
export const deleteActivity = (id: number) => change("DELETE", `/activities/${id}`);
export const addSession = (person_id: number, activity_id: number, copying_id: number | null) =>
  change<Session>("POST", "/sessions", { person_id, activity_id, copying_id });
export const reviewClip = (id: number, accepted: boolean) =>
  change<Clip>("PATCH", `/clips/${id}`, { accepted });
/** Say which part of a clip shows the activity, from and to in seconds. Null: all of it. */
export const markClip = (id: number, interval: Clip["interval"]) =>
  change<Clip>("PATCH", `/clips/${id}`, { interval });
export const deleteClip = (id: number) => change("DELETE", `/clips/${id}`);

export const trainModel = () => change<ModelStatus>("POST", "/model/train");

const activityModel = (id: string) => `/activity-models/${encodeURIComponent(id)}`;
/** Use a version on the Monitor page, or NO_ACTIVITIES. `anyway`: though it failed its checks. */
export const switchOnActivities = (id: string, anyway = false) =>
  change<ActivityModels>("POST", `${activityModel(id)}/activate?force=${anyway}`);
export const rollBackActivities = () =>
  change<ActivityModels>("POST", "/activity-models/rollback");
export const deleteActivities = (id: string) => change("DELETE", activityModel(id));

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

/** `inspect`: for the Object Inspector, which ends monitoring elsewhere only to "takeover". */
export const monitorUrl = (
  cameraId: string,
  source: "camera" | "video",
  inspect: false | "inspect" | "takeover" = false,
) => {
  const url = new URL(`${API}/monitor`, window.location.href);
  url.search = new URLSearchParams({
    camera_id: cameraId,
    source,
    ...(inspect && { inspect: "1" }),
    ...(inspect === "takeover" && { takeover: "1" }),
  }).toString();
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
    session_id?: string | null;
    room?: RoomState | null;
    tracks?: TrackedPerson[];
    inspecting?: boolean; // by the Object Inspector, which keeps nothing of it
  } | null;
  // Body pose and face models; missing from a backend that doesn't follow people. problems
  // says why a model is unavailable, by model, in the backend's words.
  human?: {
    pose: ModelState;
    faces: ModelState;
    hands?: ModelState; // loaded when a hand is first near something
    video?: ModelState; // and this one when a hand first comes up
    problems?: Partial<Record<"pose" | "faces" | "hands" | "video", string>>;
    posture?: "learned" | "rules"; // the rules alone, or the learned model where they can't tell
  };
};
type ModelState = "loaded" | "unavailable" | "not_loaded";

/** A stretch of monitoring. Times are ms: epoch from a camera, the place in a video. */
export type MonitorSession = {
  id: string;
  camera_id: string;
  source: "camera" | "video";
  started_at: number;
  ended_at: number | null;
  last_seen_at: number;
  live: boolean;
};

/** The part of a track that one identity belongs to. */
export type Segment = {
  id: string;
  track_id: number;
  started_at: number;
  ended_at: number | null;
  reliable: boolean; // false: it may have joined two people together
  person_id: number | null;
  name: string | null;
  source: "face" | "manual" | null;
  status: IdentityStatus;
  ended_by: string | null;
  seconds: Partial<Record<Posture, number>>;
};

/** Something someone did, from when to when. It is of whoever its segment is known to be. */
export type PastAction = Pick<
  Action,
  "id" | "kind" | "object" | "category" | "hand" | "quality" | "signs"
> & { segment_id: string; started_at: number; ended_at: number };

export type SessionDetail = {
  session: MonitorSession;
  segments: Segment[];
  actions?: PastAction[]; // oldest first, at most the last 500
  events: MonitorEvent[]; // oldest first, at most the last 500
  room: { state: Occupancy; started_at: number; ended_at: number | null }[];
};

/** Time in seconds over one day where the browser is. Recorded videos never count. */
export type DaySummary = {
  date: string;
  timezone: string;
  people: {
    person_id: number | null; // null: everyone nobody has identified
    name: string | null;
    seconds: Partial<Record<Posture, number>>;
    observed_seconds: number;
  }[];
  room: {
    occupied_seconds: number;
    empty_seconds: number;
    uncertain_seconds: number;
    paused_seconds: number;
    unavailable_seconds: number;
    covered_seconds: number;
    gaps: number;
  };
};

/** A stay in the room, in the frames' clock. */
export type Visit = {
  person_id: number;
  arrived: number;
  last_seen: number;
  at_start: boolean; // already in view when watching began
  // null: still here. unsure: lost track of among others. not_watched: watching stopped first.
  ended: "left" | "unsure" | "not_watched" | null;
  seconds: number;
};
export type PresentPerson = Visit & {
  name: string;
  visits: number; // this session
  posture: TrackedPerson["posture"] | null;
  likely: boolean; // someone in view is probably them, by their clothes
};
export type Presence = {
  session_id: string;
  source: MonitorSession["source"];
  at: number;
  people: PresentPerson[]; // each one's latest visit
  movements: {
    kind: "arrived" | "left";
    person_id: number;
    name: string;
    at: number;
    at_start: boolean;
  }[];
  unidentified: number;
};
/** Something somebody did, summed up over every time they were seen doing it. */
export type Done = {
  kind: string;
  category: string | null; // the kind of thing it was done with, or a taught activity's name
  times: number;
  seconds: number;
  usual_seconds: number; // the median
  hand: "left" | "right" | "both" | null; // the hand it was mostly done with,
  hand_times: number; // how many times with that hand,
  hand_known: number; // of those where a hand was told
  sessions: number;
  last: number | null; // null for videos, whose times can't be put in order
};
export type Memory = {
  person_id: number;
  name: string;
  source: MonitorSession["source"];
  kept_days: number;
  first_seen: number | null; // null for videos, whose times can't be put in order
  last_seen: number | null;
  visits: number;
  seconds: Partial<Record<Posture, number>>;
  observed_seconds: number;
  actions: Done[]; // what they did, the most often first
  sessions: {
    id: string;
    started_at: number;
    watched_at: number;
    visits: Visit[];
    seconds: Partial<Record<Posture, number>>;
    observed_seconds: number;
  }[]; // newest first
};

export const assignSegment = (segmentId: string, personId: number | null) =>
  change<Segment>("PUT", `/monitor/segments/${encodeURIComponent(segmentId)}/person`, {
    person_id: personId,
  });
export const deleteMonitorHistory = () =>
  change<{ deleted_sessions: number }>("DELETE", "/monitor/history");
export const deleteMonitorSession = (id: string) =>
  change("DELETE", `/monitor/sessions/${encodeURIComponent(id)}`);
export const saveDoorway = (cameraId: string, box: Doorway) =>
  change("PUT", "/monitor/doorway", { camera_id: cameraId, box });
export const clearDoorway = (cameraId: string) =>
  change("DELETE", `/monitor/doorway?camera_id=${encodeURIComponent(cameraId)}`);

/** Keeps what somebody made of a recognition in the Object Inspector. No picture is sent. */
export const addFeedback = (feedback: NewFeedback) =>
  change<FeedbackEntry>("POST", "/inspector/feedback", feedback);
export const deleteFeedback = (id: number) => change("DELETE", `/inspector/feedback/${id}`);
export const deleteAllFeedback = () =>
  change<{ deleted: number }>("DELETE", "/inspector/feedback");
export const feedbackFile = (format: "json" | "csv") =>
  `${API}/inspector/feedback/export?format=${format}`;

const load = <T>(path: string) => request<T>(path);

export const useMe = () => useSWR<Me>("/me", load);
export const usePeople = () => useSWR<Person[]>("/people", load);
export const useActivities = () => useSWR<Activity[]>("/activities", load);
export const useSummary = () => useSWR<Summary[]>("/summary", load);
/** Checked when asked, not whenever the window is looked at again: it starts a model. */
export const useDiagnostics = () =>
  useSWR<Diagnostics>("/diagnostics", load, { revalidateOnFocus: false });
/** Keeps checking while watching: some models load, or fail to, only once they are needed. */
export const useMonitorStatus = (watching = false) =>
  useSWR<MonitorStatus>("/monitor", load, { refreshInterval: watching ? 10_000 : 0 });
export const useMonitorSessions = (source: MonitorSession["source"]) =>
  useSWR<MonitorSession[]>(`/monitor/sessions?source=${source}&limit=50`, load);
/** Keeps checking while the session is being watched. */
export const useMonitorSession = (id: string | null, watching = false) =>
  useSWR<SessionDetail>(id && `/monitor/sessions/${encodeURIComponent(id)}`, load, {
    refreshInterval: watching ? 5000 : 0,
  });
/** A session starting or ending changes the history and the day's totals. */
export const refreshMonitorHistory = () =>
  mutate((key) => {
    const path = Array.isArray(key) ? key[0] : key;
    return (
      typeof path === "string" &&
      (path.startsWith("/monitor/sessions") || path.startsWith("/monitor/summary"))
    );
  });
/** Who is here, checked every other second while something is being watched. Null when not. */
export const usePresence = (watching: boolean) =>
  useSWR<Presence | null>(watching && "/monitor/presence", load, { refreshInterval: 2000 });
export const useMemory = (id: number, source: Memory["source"]) =>
  useSWR<Memory>(`/people/${id}/memory?source=${source}`, load, { refreshInterval: 5000 });
export const useDoorway = (cameraId: string | null) =>
  useSWR<{ camera_id: string; box: Doorway | null }>(
    cameraId && `/monitor/doorway?camera_id=${encodeURIComponent(cameraId)}`,
    load,
  );

/**
 * Time spent over a day, "today" being wherever the browser is when asked, so a page left open
 * past midnight moves on to the new day. Keeps checking while monitoring.
 */
export const useDaySummary = (day: string | "today", watching = false) =>
  useSWR<DaySummary>(
    ["/monitor/summary", day],
    ([path, wanted]: [string, string]) => {
      const date = wanted === "today" ? localDate(new Date()) : wanted;
      const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
      return request<DaySummary>(`${path}?date=${date}&tz=${encodeURIComponent(zone)}`);
    },
    { refreshInterval: watching ? 15_000 : 0 },
  );
export const useLandmarks = (id: number) =>
  useSWR<Landmarks>(`/clips/${id}/landmarks`, load, { revalidateOnFocus: false });

/** Keeps checking while training runs. */
export const useModel = () =>
  useSWR<ModelStatus>("/model", load, {
    refreshInterval: (model) => (model?.training ? 1000 : 0),
  });

/** Everything that can be recognised. It doesn't change while the backend runs. */
export const useKinds = () =>
  useSWR<Kinds>("/inspector/kinds", load, { revalidateOnFocus: false });
export const useFeedback = () =>
  useSWR<{ summary: FeedbackSummary; entries: FeedbackEntry[] }>("/inspector/feedback", load);

export const useActivityModels = () => useSWR<ActivityModels>("/activity-models", load);

/** Keeps checking while any clip is still being processed. */
export const useClips = () =>
  useSWR<Clip[]>("/clips", load, {
    refreshInterval: (clips) => (clips?.some((c) => c.status === "processing") ? 1000 : 0),
  });
