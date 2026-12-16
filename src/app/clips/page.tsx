"use client";

import { useState } from "react";
import { ClipPlayer } from "@/components/clip-player";
import { Button, ConfirmButton, ErrorNote, Field, inputStyle, PageTitle } from "@/components/ui";
import { deleteClip, reviewClip, useActivities, useClips, useMe, usePeople, type Clip } from "@/lib/api";

const STATES = { all: "All clips", used: "Used", unused: "Not used" };

export default function Clips() {
  const { data: me } = useMe();
  const { data: people } = usePeople();
  const { data: activities } = useActivities();
  const { data: clips, error: loadError } = useClips();
  const [personId, setPersonId] = useState(0);
  const [activityId, setActivityId] = useState(0);
  const [state, setState] = useState<keyof typeof STATES>("all");
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [error, setError] = useState<unknown>(null);

  const shown = clips?.filter(
    (clip) =>
      (!personId || clip.person_id === personId) &&
      (!activityId || clip.activity_id === activityId) &&
      (state === "all" || clip.accepted === (state === "used")),
  );
  const selected = clips?.find((clip) => clip.id === selectedId) ?? shown?.[0];

  function act(action: Promise<unknown>) {
    setError(null);
    return action.catch(setError);
  }

  return (
    <>
      <PageTitle
        hint={
          me?.owner
            ? "Check that the landmarks follow the body. Clips marked as used will be used for training, or for testing if someone is copying."
            : "Everything you've recorded. The organiser decides which clips are used."
        }
      >
        Clips
      </PageTitle>
      <ErrorNote error={error ?? loadError} />

      {clips?.length === 0 && <p className="text-sm text-muted">Nothing recorded yet.</p>}

      {clips && clips.length > 0 && (
        <div className="grid gap-6 lg:grid-cols-[20rem_1fr]">
          <div className="order-2 lg:order-1">
            <div className="mb-3 grid grid-cols-3 gap-2 lg:grid-cols-2">
              <Field label="Person">
                <select
                  className={inputStyle}
                  value={personId}
                  onChange={(e) => setPersonId(Number(e.target.value))}
                >
                  <option value={0}>Everyone</option>
                  {people?.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="Activity">
                <select
                  className={inputStyle}
                  value={activityId}
                  onChange={(e) => setActivityId(Number(e.target.value))}
                >
                  <option value={0}>All</option>
                  {activities?.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.name}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="Show">
                <select
                  className={inputStyle}
                  value={state}
                  onChange={(e) => setState(e.target.value as keyof typeof STATES)}
                >
                  {Object.entries(STATES).map(([value, label]) => (
                    <option key={value} value={value}>
                      {label}
                    </option>
                  ))}
                </select>
              </Field>
            </div>
            <ul className="max-h-[36rem] divide-y divide-line overflow-y-auto rounded-md border border-line bg-panel">
              {shown?.map((clip) => (
                <li key={clip.id}>
                  <button
                    type="button"
                    aria-current={clip.id === selected?.id}
                    onClick={() => setSelectedId(clip.id)}
                    className={`w-full px-3 py-2.5 text-left text-sm -outline-offset-2 ${
                      clip.id === selected?.id ? "bg-accent/15" : "hover:bg-page"
                    }`}
                  >
                    <span className="flex justify-between gap-3">
                      <span className="truncate font-medium">
                        {clip.person}
                        {clip.copying && ` copying ${clip.copying}`}, {clip.activity}
                      </span>
                      <Status clip={clip} />
                    </span>
                    <span className="text-muted">
                      {new Date(clip.created_at).toLocaleString([], {
                        dateStyle: "medium",
                        timeStyle: "short",
                      })}
                    </span>
                  </button>
                </li>
              ))}
              {shown?.length === 0 && (
                <li className="px-3 py-4 text-sm text-muted">No clips match these filters.</li>
              )}
            </ul>
          </div>

          {selected && (
            <section className="order-1 lg:order-2" aria-label="Selected clip">
              {selected.status === "ready" && <ClipPlayer key={selected.id} clipId={selected.id} />}
              {selected.status === "processing" && (
                <p className="text-sm text-muted">Finding landmarks in this clip…</p>
              )}
              {selected.status === "failed" && <ErrorNote error={selected.error} />}

              {selected.quality && <Quality quality={selected.quality} />}

              <div className="mt-5 flex flex-wrap gap-3">
                {me?.owner && selected.status === "ready" && (
                  <Button onClick={() => act(reviewClip(selected.id, !selected.accepted))}>
                    {selected.accepted ? "Don't use this clip" : "Use this clip"}
                  </Button>
                )}
                <ConfirmButton
                  key={selected.id}
                  label="Delete clip"
                  question="Delete this clip?"
                  onConfirm={() => act(deleteClip(selected.id))}
                />
              </div>
            </section>
          )}
        </div>
      )}
    </>
  );
}

function Status({ clip }: { clip: Clip }) {
  if (clip.status === "processing") return <span className="shrink-0 text-muted">Checking</span>;
  if (clip.status === "failed") return <span className="shrink-0 text-bad">Failed</span>;
  return clip.accepted ? (
    <span className="shrink-0 text-accent">Used</span>
  ) : (
    <span className="shrink-0 text-warn">Not used</span>
  );
}

function Quality({ quality }: { quality: NonNullable<Clip["quality"]> }) {
  const percent = (share: number) => `${Math.round(share * 100)}%`;
  const facts = [
    ["Length", `${quality.duration.toFixed(1)}s`],
    ["Body visible", percent(quality.pose_coverage)],
    ["Wrist in view", percent(quality.wrist_coverage)],
    ["Fingers detected", percent(quality.hand_coverage)],
  ];
  return (
    <div className="mt-5">
      {quality.problems.length > 0 && (
        <ul className="mb-3 text-sm text-warn">
          {quality.problems.map((problem) => (
            <li key={problem}>{problem}.</li>
          ))}
        </ul>
      )}
      <dl className="flex flex-wrap gap-x-8 gap-y-3">
        {facts.map(([label, value]) => (
          <div key={label}>
            <dt className="text-sm text-muted">{label}</dt>
            <dd className="font-medium tabular-nums">{value}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}
