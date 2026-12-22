"use client";

import { useState } from "react";
import { Button, ConfirmButton, ErrorNote } from "@/components/ui";
import {
  deleteMonitorHistory,
  deleteMonitorSession,
  useMonitorSession,
  useMonitorSessions,
  type MonitorSession,
  type PastAction,
  type Segment,
} from "@/lib/api";
import { doingTitle, thingName } from "@/lib/actions";
import {
  IDENTITY_WORDS,
  describePostureTimes,
  formatDuration,
  formatEventTime,
  personName,
  timeline,
  trackColour,
} from "@/lib/human";
import { AssignIdentity } from "./identity";
import { EventList } from "./timeline";

const SOURCES: [MonitorSession["source"], string][] = [
  ["camera", "Camera"],
  ["video", "Recorded videos"],
];

/** Past sessions, who was who in them, and deleting them. Pictures are never kept. */
export function History() {
  const [source, setSource] = useState<MonitorSession["source"]>("camera");
  const [open, setOpen] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [error, setError] = useState<unknown>(null);
  const { data, error: loadError } = useMonitorSessions(source);
  const sessions = Array.isArray(data) ? data : [];

  return (
    <section className="mt-10">
      <h2 className="font-semibold">History</h2>
      <p className="mt-1 max-w-prose text-sm text-muted">
        Times, postures, names and what people did with things are kept so you can look back and
        correct who it was. Pictures never are.
      </p>
      <div className="mt-3 flex flex-wrap gap-2" role="group" aria-label="Sessions from">
        {SOURCES.map(([value, name]) => (
          <Button
            key={value}
            look={source === value ? "primary" : "plain"}
            aria-pressed={source === value}
            onClick={() => {
              setSource(value);
              setOpen(null);
            }}
          >
            {name}
          </Button>
        ))}
      </div>
      {source === "video" && (
        <p className="mt-2 text-sm text-warn">
          Recorded video — not household history. It never counts towards daily activity.
        </p>
      )}
      <ErrorNote error={loadError} />
      {data && sessions.length === 0 && <p className="mt-3 text-sm text-muted">No sessions yet.</p>}
      {sessions.length > 0 && (
        <ul
          className="mt-3 divide-y divide-line rounded-md border border-line bg-panel"
          data-testid="sessions"
        >
          {sessions.map((session) => (
            <li key={session.id} className="px-3 py-2" data-testid="session">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-sm" id={`times-${session.id}`}>
                  <SessionTimes session={session} />
                  {session.live && (
                    <span className="ml-2 rounded-sm bg-bad px-1.5 text-xs font-medium text-white">
                      Live
                    </span>
                  )}
                </span>
                <Button
                  className="h-9 px-3"
                  id={`open-${session.id}`}
                  aria-labelledby={`open-${session.id} times-${session.id}`}
                  aria-expanded={open === session.id}
                  onClick={() => setOpen((now) => (now === session.id ? null : session.id))}
                >
                  {open === session.id ? "Close" : "Open"}
                </Button>
              </div>
              {open === session.id && (
                <SessionDetail session={session} onDeleted={() => setOpen(null)} />
              )}
            </li>
          ))}
        </ul>
      )}

      <div className="mt-4 flex flex-wrap items-center gap-3">
        <ConfirmButton
          label="Delete history"
          question="Delete all monitoring history? A session being watched now is kept."
          onConfirm={async () => {
            setNote(null);
            setError(null);
            try {
              const { deleted_sessions } = await deleteMonitorHistory();
              setOpen(null);
              const sessions = deleted_sessions === 1 ? "session" : "sessions";
              setNote(`Deleted ${deleted_sessions} ${sessions}.`);
            } catch (problem) {
              setError(problem);
            }
          }}
        />
        {note && <p className="text-sm text-muted">{note}</p>}
      </div>
      <ErrorNote error={error} />
    </section>
  );
}

/** A camera session's date and times, or how long a recorded video ran: it has no date. */
function SessionTimes({ session }: { session: MonitorSession }) {
  const end = session.ended_at ?? session.last_seen_at;
  const length = formatDuration((end - session.started_at) / 1000);
  if (session.source === "video") return <>Recorded video, {length} watched</>;
  const date = new Date(session.started_at).toLocaleDateString([], {
    weekday: "short",
    day: "numeric",
    month: "short",
  });
  const from = formatEventTime(session.started_at, "camera").slice(0, 5);
  const to =
    session.ended_at === null ? "now" : formatEventTime(session.ended_at, "camera").slice(0, 5);
  return (
    <>
      {date}, {from}–{to} <span className="text-muted">({length})</span>
    </>
  );
}

function SessionDetail({ session, onDeleted }: { session: MonitorSession; onDeleted: () => void }) {
  const { data, error } = useMonitorSession(session.id, session.live);
  const [problem, setProblem] = useState<unknown>(null);
  const segments = data?.segments ?? [];
  return (
    <div className="mt-3 space-y-4 border-t border-line pt-3" data-testid="session-detail">
      <ErrorNote error={error} />
      <div>
        <h3 className="text-sm font-semibold">Who was who</h3>
        {data && segments.length === 0 && (
          <p className="mt-1 text-sm text-muted">Nobody was followed.</p>
        )}
        {segments.length > 0 && (
          <ul className="mt-2 grid items-start gap-2 sm:grid-cols-2">
            {segments.map((segment) => (
              <SegmentCard
                key={segment.id}
                segment={segment}
                actions={(data?.actions ?? []).filter((done) => done.segment_id === segment.id)}
                source={session.source}
              />
            ))}
          </ul>
        )}
      </div>
      {data && (
        <div>
          <h3 className="text-sm font-semibold">What happened</h3>
          <EventList events={timeline(session.id, data.events ?? [])} source={session.source} />
        </div>
      )}
      {!session.live && (
        <ConfirmButton
          label="Delete this session"
          question="Delete this session's history?"
          onConfirm={async () => {
            setProblem(null);
            try {
              await deleteMonitorSession(session.id);
              onDeleted();
            } catch (failure) {
              setProblem(failure);
            }
          }}
        />
      )}
      <ErrorNote error={problem} />
    </div>
  );
}

function SegmentCard({
  segment,
  actions,
  source,
}: {
  segment: Segment;
  actions: PastAction[];
  source: MonitorSession["source"];
}) {
  const who = personName(segment.name, segment.track_id);
  const until = segment.ended_at === null ? "now" : formatEventTime(segment.ended_at, source);
  return (
    <li
      className="min-w-0 rounded-md border border-l-4 border-line p-2 text-sm"
      style={{ borderLeftColor: trackColour(segment.track_id) }}
      data-testid="segment"
      data-segment={segment.id}
    >
      <p className="flex flex-wrap justify-between gap-x-2">
        <span className="font-medium">{who}</span>
        <span className="text-muted">
          Track #{segment.track_id}, {formatEventTime(segment.started_at, source)}–{until}
        </span>
      </p>
      <p className="text-muted">{IDENTITY_WORDS[segment.status]}</p>
      <p>{describePostureTimes(segment.seconds ?? {})}</p>
      {actions.length > 0 && (
        <details className="mt-1">
          <summary className="cursor-pointer text-muted">What they did ({actions.length})</summary>
          <ul className="mt-1 space-y-1" data-testid="past-actions">
            {actions.map((done) => (
              <li key={done.id} className="flex gap-2">
                <span className="shrink-0 tabular-nums text-muted">
                  {formatEventTime(done.started_at, source)}
                </span>
                <span>
                  {doingTitle(done, "past")}, for{" "}
                  {formatDuration(Math.max(1, (done.ended_at - done.started_at) / 1000))}
                  {done.object && <span className="text-muted"> · {thingName(done.object)}</span>}
                </span>
              </li>
            ))}
          </ul>
        </details>
      )}
      {!segment.reliable && <p className="text-warn">It may have mixed up two people here.</p>}
      <AssignIdentity segmentId={segment.id} personId={segment.person_id} who={who} />
    </li>
  );
}
