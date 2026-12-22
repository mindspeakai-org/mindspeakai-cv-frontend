"use client";

import { Button } from "@/components/ui";
import {
  POSTURE_NAMES,
  formatDuration,
  formatEventTime,
  postureCertainty,
  trackColour,
} from "@/lib/human";
import type { Candidate, Observation } from "@/lib/scene";
import type { Pace } from "@/lib/use-monitor";
import { poseWords, speedWords, validationLog, type TrackingNote } from "@/lib/validation";

const SHOWN_NOTES = 30;
const VERIFIED: Record<string, string> = {
  moved: "moved",
  changed: "picture changed",
  detected: "detected steadily",
  face: "face seen",
};

/** Why a box isn't counted as a person yet, from what was measured. */
function notCountedBecause(candidate: Candidate): string {
  const sure =
    candidate.mean_confidence == null
      ? ""
      : `, detected ${Math.round(candidate.mean_confidence * 100)}% sure on average`;
  const face = candidate.face_looked ? ", no face seen" : "";
  return (
    `#${candidate.track_id} not counted yet: seen for ${candidate.seconds.toFixed(1)} s` +
    `${sure}, without moving or changing${face}. It may be a thing, such as clothes.`
  );
}

/**
 * For testing the system on a camera or video: how fast answers come, how sure each posture
 * is and why, boxes not counted as anyone, and what the tracker did. Nothing here is stored;
 * the log is a file made in the browser, of numbers and notes, never pictures.
 */
export function Validation({
  observation,
  source,
  pace,
  notes,
}: {
  observation: Observation | null;
  source: Observation["source"];
  pace: Pace;
  notes: TrackingNote[];
}) {
  const ms = (value: number | null | undefined) => (value == null ? "–" : `${Math.round(value)}`);
  const tracks = observation?.tracks ?? [];
  const candidates = observation?.candidates ?? [];

  function download() {
    const text = validationLog({
      source,
      answers: pace.answers,
      rate: pace.rate,
      roundTrip: pace.roundTrip,
      notes,
    });
    const link = document.createElement("a");
    link.href = URL.createObjectURL(new Blob([text], { type: "application/json" }));
    link.download = `monitor-validation-${new Date().toISOString().slice(0, 19)}.json`;
    link.click();
    URL.revokeObjectURL(link.href);
  }

  return (
    <details className="mt-8 rounded-md border border-line p-4" data-testid="validation">
      <summary className="cursor-pointer font-semibold">Validation details</summary>
      <dl className="mt-3 grid grid-cols-2 gap-x-6 gap-y-1.5 text-sm sm:grid-cols-4">
        {[
          ["Answers a second", pace.rate === null ? "–" : pace.rate.toFixed(1), "rate"],
          ["Round trip, median", `${ms(pace.roundTrip.median)} ms`, "median"],
          ["Round trip, 95%", `${ms(pace.roundTrip.p95)} ms`, "p95"],
          ["Detection", `${ms(observation?.metrics.inference_ms)} ms`, "inference"],
          ["Frames answered", String(pace.answers), "answers"],
          ["People counted", String(tracks.length), "counted"],
          ["Not counted yet", String(candidates.length), "candidates"],
          ["Tracker notes", String(notes.length), "note-count"],
        ].map(([name, value, id]) => (
          <div key={id}>
            <dt className="text-muted">{name}</dt>
            <dd className="tabular-nums" data-testid={`validation-${id}`}>
              {value}
            </dd>
          </div>
        ))}
      </dl>
      <p className="mt-2 text-xs text-muted">
        Measured in this browser. Round trip is from taking a frame to seeing its answer, over the
        last 100 answers. Postures are “sure” by the share of recent poses that agree, weighted by
        how well each was seen: a guide, not a probability.
      </p>

      {tracks.length > 0 && (
        <table className="mt-4 w-full text-left text-sm" data-testid="validation-people">
          <thead className="text-muted">
            <tr>
              <th className="font-normal">Person</th>
              <th className="font-normal">Posture</th>
              <th className="font-normal">For</th>
              <th className="font-normal">How sure</th>
              <th className="font-normal">Detected</th>
              <th className="font-normal">Pose</th>
              <th className="font-normal">Counted because</th>
              <th className="font-normal">Speed</th>
            </tr>
          </thead>
          <tbody>
            {tracks.map((track) => (
              <tr key={track.track_id} data-track={track.track_id}>
                <td>
                  <span
                    aria-hidden
                    className="mr-1.5 inline-block size-2.5 rounded-full"
                    style={{ background: trackColour(track.track_id) }}
                  />
                  #{track.track_id}
                  {!track.observed && <span className="text-muted"> (out of sight)</span>}
                </td>
                <td>{POSTURE_NAMES[track.posture.state]}</td>
                <td className="tabular-nums">
                  {track.posture.state === "unknown" ? "–" : formatDuration(track.posture.seconds)}
                </td>
                <td>{postureCertainty(track.posture) || "–"}</td>
                <td className="tabular-nums">
                  {track.confidence == null ? "–" : `${Math.round(track.confidence * 100)}%`}
                </td>
                <td className="tabular-nums">{poseWords(track.pose)}</td>
                <td>{track.verified_by ? VERIFIED[track.verified_by] : "–"}</td>
                <td className="tabular-nums">{speedWords(track.speed)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}

      {candidates.length > 0 && (
        <ul className="mt-3 space-y-1 text-sm" data-testid="validation-uncounted">
          {candidates.map((candidate) => (
            <li key={candidate.track_id}>{notCountedBecause(candidate)}</li>
          ))}
        </ul>
      )}

      <div className="mt-4 flex items-center justify-between gap-3">
        <h3 className="text-sm font-semibold">What the tracker did</h3>
        <Button onClick={download} disabled={pace.answers === 0 && notes.length === 0}>
          Download log
        </Button>
      </div>
      {notes.length === 0 ? (
        <p className="mt-2 text-sm text-muted">Nothing yet.</p>
      ) : (
        <ol className="mt-2 space-y-0.5 text-sm" data-testid="validation-notes">
          {notes
            .slice(-SHOWN_NOTES)
            .reverse()
            .map((note, index) => (
              <li key={`${note.at} ${index}`} data-kind={note.kind}>
                <span className="mr-2 tabular-nums text-muted">
                  {formatEventTime(note.at, source)}
                </span>
                {note.text}
              </li>
            ))}
        </ol>
      )}
    </details>
  );
}
