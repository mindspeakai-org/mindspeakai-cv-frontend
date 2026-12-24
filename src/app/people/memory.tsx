"use client";

import { useState } from "react";
import { ErrorNote, Field, inputStyle } from "@/components/ui";
import { doneTitle } from "@/lib/actions";
import { useMemory, usePresence, type Memory, type Person, type Visit } from "@/lib/api";
import {
  POSTURE_NAMES,
  doneWords,
  formatDuration,
  formatEventTime,
  presenceWords,
} from "@/lib/human";

const ALWAYS = ["sitting", "standing", "walking", "lying"] as const;
const SOMETIMES = ["bending", "unknown"] as const;
const SHOWN = 5;

const when = (at: number) =>
  new Date(at).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });

/** What the computer remembers of someone: when they were here, and what they were doing. */
export function PersonMemory({ person }: { person: Person }) {
  const [source, setSource] = useState<Memory["source"]>("camera");
  const { data, error } = useMemory(person.id, source);
  const { data: presence } = usePresence(true);
  const now = presence?.people.find((p) => p.person_id === person.id);
  const here = presence && now ? presenceWords(now, presence.source) : null;
  return (
    <div className="mt-4 max-w-3xl space-y-4" data-testid="memory">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <p data-testid="memory-now">
          <span className="font-medium">Now: </span>
          {here ? here.words : presence ? "Not seen since monitoring started" : "Not monitoring"}
        </p>
        <div className="w-48">
          <Field label="Seen on">
            <select
              className={inputStyle}
              value={source}
              onChange={(event) => setSource(event.target.value as Memory["source"])}
            >
              <option value="camera">Cameras</option>
              <option value="video">Recorded videos</option>
            </select>
          </Field>
        </div>
      </div>
      <ErrorNote error={error} />
      {data && (data.sessions.length === 0 ? <Nothing name={person.name} /> : <Told memory={data} />)}
    </div>
  );
}

function Nothing({ name }: { name: string }) {
  return (
    <p className="text-sm text-muted">
      Nothing yet. This fills in when {name} is recognised, or named by you, while monitoring.
    </p>
  );
}

function Told({ memory }: { memory: Memory }) {
  const [all, setAll] = useState(false);
  const facts: [string, string][] = [
    ...(memory.first_seen !== null && memory.last_seen !== null
      ? ([
          ["First seen", when(memory.first_seen)],
          ["Last seen", when(memory.last_seen)],
        ] as [string, string][])
      : []),
    ["Visits", String(memory.visits)],
    ["Followed for", formatDuration(memory.observed_seconds)],
    ...ALWAYS.map((posture): [string, string] => [
      POSTURE_NAMES[posture],
      formatDuration(memory.seconds[posture]),
    ]),
    ...SOMETIMES.filter((posture) => (memory.seconds[posture] ?? 0) >= 1).map(
      (posture): [string, string] => [
        POSTURE_NAMES[posture],
        formatDuration(memory.seconds[posture]),
      ],
    ),
  ];
  const sessions = all ? memory.sessions : memory.sessions.slice(0, SHOWN);
  return (
    <>
      <dl className="grid grid-cols-2 gap-x-6 gap-y-3 sm:grid-cols-4">
        {facts.map(([name, value]) => (
          <div key={name}>
            <dt className="text-sm text-muted">{name}</dt>
            <dd className="font-medium tabular-nums">{value}</dd>
          </div>
        ))}
      </dl>
      <h3 className="font-medium">What they did</h3>
      {memory.actions.length === 0 ? (
        <p className="text-sm text-muted">Nothing they were seen doing has been recognised yet.</p>
      ) : (
        <ul className="space-y-1.5 text-sm" data-testid="memory-actions">
          {memory.actions.map((done) => (
            <li key={`${done.kind} ${done.category}`}>
              <span className="font-medium">{doneTitle(done.kind, done.category)}</span>
              <span className="text-muted">
                {" · "}
                {doneWords(done)}
                {done.last !== null && ` · last ${when(done.last)}`}
              </span>
            </li>
          ))}
        </ul>
      )}
      <h3 className="font-medium">Sessions</h3>
      <ul className="space-y-3 text-sm">
        {sessions.map((session) => (
          <li key={session.id}>
            <p>
              {when(memory.source === "camera" ? session.started_at : session.watched_at)}, followed
              for {formatDuration(session.observed_seconds)}
            </p>
            <ul className="mt-1 space-y-0.5 text-muted">
              {session.visits.map((visit) => (
                <li key={visit.arrived}>{visitWords(visit, memory.source)}</li>
              ))}
            </ul>
          </li>
        ))}
      </ul>
      {memory.sessions.length > SHOWN && (
        <button type="button" className="text-sm underline" onClick={() => setAll(!all)}>
          {all ? "Show fewer" : `Show all ${memory.sessions.length}`}
        </button>
      )}
      <p className="text-xs text-muted">
        Kept for {memory.kept_days} days on this computer. Correct who someone was on the Monitor
        page and this changes with it.
        {memory.source === "video" && " Times are places in each video."}
      </p>
    </>
  );
}

function visitWords(visit: Visit, source: Memory["source"]): string {
  const from = visit.at_start ? "Already here at" : "Arrived";
  const start = `${from} ${formatEventTime(visit.arrived, source)}`;
  const end = formatEventTime(visit.last_seen, source);
  if (visit.ended === null) return `${start}, still here`;
  if (visit.ended === "left") return `${start}, left ${end}`;
  if (visit.ended === "unsure") return `${start}, last identified ${end}`;
  return `${start}, still here when watching stopped at ${end}`;
}
