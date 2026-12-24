"use client";

import Link from "next/link";
import { ErrorNote, PageTitle } from "@/components/ui";
import { useActivities, useMe, useMonitorStatus, usePeople, useSummary } from "@/lib/api";
import { useWorkflow } from "@/lib/household";

const TARGET_CLIPS = 25;
const TARGET_SESSIONS = 2;

export default function Overview() {
  const { data: me } = useMe();
  const { data: people, error: peopleError } = usePeople();
  const { data: activities, error: activitiesError } = useActivities();
  const { data: summary, error: summaryError } = useSummary();
  const { data: workflow } = useWorkflow();
  const { data: monitor } = useMonitorStatus();
  const loaded = people && activities && summary;

  return (
    <>
      <PageTitle
        hint={`Usable clips so far. Aim for ${TARGET_CLIPS} per person and activity, over at least ${TARGET_SESSIONS} separate sessions.`}
      >
        Overview
      </PageTitle>
      <ErrorNote error={peopleError ?? activitiesError ?? summaryError} />

      {me?.owner && workflow && (
        <section
          aria-label="Household workflow"
          className="mb-8 rounded-md border border-line bg-panel p-5"
        >
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <h2 className="text-base font-semibold">Household monitoring workflow</h2>
              <p className="mt-0.5 text-xs text-muted">
                Active posture model: <strong>{workflow.current_model_version}</strong>
                {monitor?.detector && ` · Detector: ${monitor.detector.model}`}
              </p>
            </div>
            <span className="flex items-center gap-4">
              <Link href="/check" className="text-sm text-accent underline">
                Check camera and computer
              </Link>
              <Link
                href={workflow.recommended_next_action.href}
                className="inline-flex h-9 items-center rounded-md bg-accent px-3.5 text-sm font-medium text-accent-ink hover:opacity-90"
              >
                Next: {workflow.recommended_next_action.title}
              </Link>
            </span>
          </div>

          <ol className="mt-4 grid gap-2 sm:grid-cols-2 lg:grid-cols-7">
            {workflow.steps.map((step, idx) => (
              <li key={step.id}>
                <Link
                  href={step.href}
                  className={`block rounded border px-3 py-2 text-xs ${
                    step.done
                      ? "border-accent/50 bg-accent/10 text-ink"
                      : "border-line text-muted hover:border-muted"
                  }`}
                >
                  <span className="tabular-nums opacity-70">{idx + 1}. </span>
                  {step.title}
                </Link>
              </li>
            ))}
          </ol>

          <div className="mt-4 flex flex-wrap gap-x-6 gap-y-1 text-xs text-muted">
            <span>Model: {workflow.model_ready ? "Ready" : "Missing dependencies"}</span>
            <span>Dataset: {workflow.dataset_ready ? "Ready to train" : "Needs more footage/labels"}</span>
            <span>
              Camera:{" "}
              {monitor?.watching
                ? monitor.watching.inspecting
                  ? "In use by the Object Inspector"
                  : `Connected (${monitor.watching.camera_id})`
                : "Idle"}
            </span>
            {workflow.training.running && <span className="text-accent">Training in progress…</span>}
            {workflow.latest_evaluation && (
              <span>
                Active model on kept-back footage: macro F1{" "}
                {(workflow.latest_evaluation.macro_f1 * 100).toFixed(1)}%
              </span>
            )}
            {workflow.affected_models > 0 && (
              <span className="text-warn">
                {workflow.affected_models} model(s) learned from data deleted since: train again
              </span>
            )}
          </div>
          {workflow.missing_dependencies.length > 0 && (
            <ul className="mt-2 list-disc pl-5 text-xs text-bad">
              {workflow.missing_dependencies.map((dep) => (
                <li key={dep}>{dep}</li>
              ))}
            </ul>
          )}
        </section>
      )}

      {me?.owner && loaded && (people.length === 0 || activities.length === 0) && (
        <p className="text-sm">
          To start recording, add{" "}
          <Link href="/people" className="text-accent underline">
            a person
          </Link>{" "}
          and{" "}
          <Link href="/activities" className="text-accent underline">
            an activity
          </Link>
          .
        </p>
      )}

      {me && !me.owner && activities?.length === 0 && (
        <p className="text-sm">There is nothing to record yet. Check back soon.</p>
      )}

      {loaded && people.length > 0 && activities.length > 0 && (
        <div className="overflow-x-auto rounded-md border border-line bg-panel">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-line text-left">
                <th className="px-4 py-3 font-medium text-muted">Person</th>
                {activities.map((activity) => (
                  <th key={activity.id} className="px-4 py-3 font-medium">
                    {activity.name}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {people.map((person) => (
                <tr key={person.id}>
                  <th className="px-4 py-3 text-left font-medium">{person.name}</th>
                  {activities.map((activity) => {
                    const cell = summary.find(
                      (s) => s.person_id === person.id && s.activity_id === activity.id,
                    );
                    return (
                      <td key={activity.id} className="px-4 py-3">
                        <Progress clips={cell?.clips ?? 0} sessions={cell?.sessions ?? 0} />
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}

function Progress({ clips, sessions }: { clips: number; sessions: number }) {
  const oneSitting = clips >= TARGET_CLIPS && sessions < TARGET_SESSIONS;
  return (
    <div className="min-w-32 tabular-nums">
      <div className="h-1.5 rounded-full bg-line">
        <div
          className="h-full rounded-full bg-accent"
          style={{ width: `${Math.min(clips / TARGET_CLIPS, 1) * 100}%` }}
        />
      </div>
      <p className="mt-1.5">
        {clips} of {TARGET_CLIPS}
        <span className={oneSitting ? "text-warn" : "text-muted"}>
          {oneSitting
            ? ", needs another session"
            : clips > 0 && `, ${sessions} ${sessions === 1 ? "session" : "sessions"}`}
        </span>
      </p>
    </div>
  );
}
