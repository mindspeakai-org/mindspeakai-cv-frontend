/**
 * What the Monitor page's validation panel shows while testing the system on a camera or video:
 * how fast answers come back, and what the tracker did, frame by frame. Notes are made here in
 * the browser by comparing each answer with the one before; nothing is sent or stored. Kept free
 * of React so its logic can be tested with plain Node: `pnpm test`.
 */
import type { Observation } from "./scene.ts";

export type NoteKind =
  | "followed" // a new person is followed
  | "verified" // a candidate was shown to be a person
  | "candidate" // a box followed but not yet shown to be a person
  | "dropped" // a candidate that ended without being shown to be a person
  | "lost" // out of sight, expected where last seen
  | "back" // seen again
  | "ended" // no longer followed
  | "posture";

/** `at` is a frame time, like timestamp_ms. */
export type TrackingNote = { at: number; kind: NoteKind; track_id: number; text: string };

export const KEPT_NOTES = 200;

const VERIFIED_BY: Record<string, string> = {
  moved: "it moved",
  changed: "the picture in its box changed",
  detected: "it was detected confidently",
};

/** What changed between two answers. A new session starts afresh: nothing ends with the old one. */
export function trackingNotes(before: Observation | null, after: Observation): TrackingNote[] {
  const at = after.timestamp_ms;
  const same = before !== null && before.session_id === after.session_id;
  const tracks = new Map((same ? before.tracks : []).map((t) => [t.track_id, t]));
  const candidates = new Set((same ? before.candidates : []).map((c) => c.track_id));
  const nowTracks = new Set(after.tracks.map((t) => t.track_id));
  const nowCandidates = new Set(after.candidates.map((c) => c.track_id));
  const notes: TrackingNote[] = [];
  const note = (kind: NoteKind, trackId: number, text: string) =>
    notes.push({ at, kind, track_id: trackId, text });

  for (const track of after.tracks) {
    const id = track.track_id;
    const was = tracks.get(id);
    const why = track.verified_by ? `: ${VERIFIED_BY[track.verified_by] ?? track.verified_by}` : "";
    if (!was) {
      if (candidates.has(id)) note("verified", id, `#${id} shown to be a person${why}`);
      else note("followed", id, `#${id} followed${why}`);
      continue;
    }
    if (was.observed && !track.observed) note("lost", id, `#${id} out of sight`);
    if (!was.observed && track.observed) note("back", id, `#${id} seen again`);
    if (was.posture.state !== track.posture.state)
      note("posture", id, `#${id} ${was.posture.state} → ${track.posture.state}`);
  }
  for (const id of tracks.keys())
    if (!nowTracks.has(id)) note("ended", id, `#${id} no longer followed`);
  for (const candidate of after.candidates)
    if (!candidates.has(candidate.track_id) && !tracks.has(candidate.track_id))
      note(
        "candidate",
        candidate.track_id,
        `#${candidate.track_id} not yet shown to be a person, so not counted`,
      );
  for (const id of candidates)
    if (!nowCandidates.has(id) && !nowTracks.has(id))
      note("dropped", id, `#${id} dropped: never shown to be a person`);
  return notes;
}

/** Answers a second over the last few seconds, as measured here. Null until there is a second. */
export class AnswerRate {
  private times: number[] = [];
  private readonly window: number;

  constructor(windowMs = 5000) {
    this.window = windowMs;
  }

  add(now: number): void {
    this.times.push(now);
    while (this.times.length > 0 && now - this.times[0] > this.window) this.times.shift();
  }

  rate(): number | null {
    const span = this.times.length > 1 ? this.times[this.times.length - 1] - this.times[0] : 0;
    return span >= 1000 ? ((this.times.length - 1) * 1000) / span : null;
  }

  clear(): void {
    this.times = [];
  }
}

/** Words for the measured speed, in body heights a second. */
export function speedWords(speed: number | null | undefined): string {
  return speed == null ? "–" : `${speed.toFixed(2)} heights/s`;
}

/** "read 0.4 s ago", or "none" while no body points are read for someone in view. */
export function poseWords(pose: { available: boolean; age?: number } | undefined): string {
  if (!pose?.available) return "none";
  return pose.age == null ? "read" : `read ${pose.age.toFixed(1)} s ago`;
}

/** A file of what was seen while validating: notes and measurements, never pictures. */
export function validationLog(summary: {
  source: Observation["source"];
  answers: number;
  rate: number | null;
  roundTrip: { median: number | null; p95: number | null };
  notes: TrackingNote[];
}): string {
  return JSON.stringify({ made: new Date().toISOString(), ...summary }, null, 2);
}
