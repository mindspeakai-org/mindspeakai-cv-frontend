"use client";

import type { DaySummary, Segment } from "@/lib/api";
import {
  POSTURE_NAMES,
  describePostureTimes,
  formatDuration,
  formatEventTime,
  identityWords,
  isKnown,
  personName,
  postureFor,
  postureTimes,
  trackColour,
} from "@/lib/human";
import type { Observation, TrackedPerson } from "@/lib/scene";
import { DoingNow, DoneLast } from "./doing";
import { AssignIdentity, ConfirmLikely } from "./identity";

/** Whether what is on screen is happening now, and if not, why. */
export type Watching = "off" | "waiting" | "live" | "paused" | "unavailable";

const NOT_LIVE: Record<Exclude<Watching, "live">, string> = {
  off: "Start monitoring to follow people in view.",
  waiting: "Waiting for the first frame…",
  paused: "Paused. Nobody is followed until monitoring resumes.",
  unavailable: "The camera isn't available, so nobody can be followed.",
};

/** One card for each person followed now, with what they are doing and who they are. */
export function PeopleHere({
  watching,
  observation,
  today,
  segments,
}: {
  watching: Watching;
  observation: Observation | null;
  today: DaySummary | undefined;
  segments: Segment[] | undefined;
}) {
  const tracks = [...(observation?.tracks ?? [])].sort(
    (a, b) => Number(a.state === "lost") - Number(b.state === "lost") || a.track_id - b.track_id,
  );
  return (
    <section className="mt-8">
      <h2 className="font-semibold">Who is here</h2>
      {watching !== "live" || !observation ? (
        <p className="mt-2 text-sm text-muted">
          {NOT_LIVE[watching === "live" ? "waiting" : watching]}
        </p>
      ) : tracks.length === 0 ? (
        <p className="mt-2 text-sm text-muted">Nobody is being followed.</p>
      ) : (
        <ul className="mt-3 grid items-start gap-3 sm:grid-cols-2">
          {tracks.map((track) => (
            <PersonCard
              key={track.track_id}
              track={track}
              source={observation.source}
              today={today}
              segment={segments?.find((segment) => segment.id === track.segment_id)}
            />
          ))}
        </ul>
      )}
    </section>
  );
}

function PersonCard({
  track,
  source,
  today,
  segment,
}: {
  track: TrackedPerson;
  source: Observation["source"];
  today: DaySummary | undefined;
  segment: Segment | undefined;
}) {
  const { identity } = track;
  const name = personName(identity.name, track.track_id);
  // Recorded videos never count towards the day.
  const totals =
    source === "camera" && identity.person_id !== null
      ? today?.people?.find((person) => person.person_id === identity.person_id)
      : undefined;
  const lost = track.state === "lost" || !track.observed;
  return (
    <li
      data-testid="person-card"
      data-track={track.track_id}
      className="min-w-0 rounded-md border border-l-4 border-line bg-panel p-3"
      style={{ borderLeftColor: trackColour(track.track_id) }}
    >
      <div className="flex flex-wrap items-baseline justify-between gap-x-3">
        <h3 className="font-semibold">{name}</h3>
        <span className="text-xs text-muted">
          Track #{track.track_id}
          {lost && " · out of sight"}
        </span>
      </div>
      <p className="mt-1 text-sm">{postureFor(track.posture)}</p>
      <p className="text-sm text-muted">Observed for {formatDuration(track.observed_seconds)}</p>
      <DoingNow actions={track.actions} />
      {track.last_action && <DoneLast action={track.last_action} source={source} />}
      {totals && (
        <ul className="mt-1 text-sm text-muted" aria-label="Today">
          {postureTimes(totals.seconds)
            .filter(([posture]) => posture !== "unknown")
            .map(([posture, seconds]) => (
              <li key={posture}>
                {POSTURE_NAMES[posture]} today: {formatDuration(seconds)}
              </li>
            ))}
        </ul>
      )}
      <p className={`mt-2 text-sm ${isKnown(identity) && !track.crowded ? "" : "text-warn"}`}>
        {identityWords(track)}
      </p>
      {identity.likely?.name && (
        <ConfirmLikely segmentId={track.segment_id} {...identity.likely} name={identity.likely.name} />
      )}
      {/* A new segment is someone else as far as anyone knows: a form open for the old one closes. */}
      <AssignIdentity
        key={track.segment_id}
        segmentId={track.segment_id}
        personId={identity.person_id}
        who={name}
      />
      <details className="mt-2 text-sm">
        <summary className="cursor-pointer text-muted">Details</summary>
        <dl className="mt-2 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1">
          <dt className="text-muted">Track</dt>
          <dd>#{track.track_id}, for this camera and session only</dd>
          <dt className="text-muted">Seen</dt>
          <dd>{lost ? "Not in this frame: the box is where they should be" : "In this frame"}</dd>
          <dt className="text-muted">First seen</dt>
          <dd>{formatEventTime(track.first_seen, source)}</dd>
          {track.confidence !== null && (
            <>
              <dt className="text-muted">Confidence</dt>
              <dd>{Math.round(track.confidence * 100)}%</dd>
            </>
          )}
          {identity.alike != null && (
            <>
              <dt className="text-muted">Face</dt>
              <dd>
                {Math.round(identity.alike * 100)} out of 100 alike to the one enrolled (40 is
                enough)
              </dd>
            </>
          )}
          {identity.face_seen != null && (
            <>
              <dt className="text-muted">Face last seen</dt>
              <dd>{formatEventTime(identity.face_seen, source)}</dd>
            </>
          )}
          <dt className="text-muted">Body pose</dt>
          <dd>{track.pose.available ? "Seen" : "Not seen"}</dd>
          {segment && (
            <>
              <dt className="text-muted">This stretch</dt>
              <dd data-testid="segment-postures">
                {describePostureTimes(segment.seconds)}
                {!segment.reliable && " (may mix up two people)"}
              </dd>
            </>
          )}
        </dl>
      </details>
    </li>
  );
}
