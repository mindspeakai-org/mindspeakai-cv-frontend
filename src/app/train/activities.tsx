"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { Button, ConfirmButton, ErrorNote } from "@/components/ui";
import {
  NO_ACTIVITIES,
  deleteActivities,
  rollBackActivities,
  switchOnActivities,
  useActivityModels,
  type ActivityVersion,
} from "@/lib/api";

/**
 * What the Monitor page can recognise of the activities recorded here. Each training adds a
 * version, and none is used until it is switched on.
 */
export function ActivitiesInMonitor({ training }: { training: boolean }) {
  const { data, error: loadError, mutate } = useActivityModels();
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);

  // Training has ended: it may have added a version.
  useEffect(() => {
    if (!training) void mutate();
  }, [training, mutate]);

  async function run(action: () => Promise<unknown>) {
    setBusy(true);
    setError(null);
    await action().catch(setError);
    setBusy(false);
  }

  const versions = data?.versions ?? [];
  const on = data !== undefined && data.active_version !== NO_ACTIVITIES;
  return (
    <section className="mt-12 max-w-4xl" aria-labelledby="in-monitor">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 id="in-monitor" className="text-xl font-semibold tracking-tight">
            Activities on the Monitor page
          </h2>
          <p className="mt-1 max-w-prose text-sm text-muted">
            Training also teaches these activities to{" "}
            <Link href="/monitor" className="text-accent underline">
              Monitor
            </Link>
            , from what its video model sees in your clips. They are told apart from your everyday
            movement and from film clips of other activities. Each training adds a version. None
            is used until you switch it on, and it never decides who somebody is.
          </p>
        </div>
        {versions.length > 0 && (
          <div className="flex flex-wrap gap-2">
            <Button
              disabled={busy || !on}
              onClick={() => void run(() => switchOnActivities(NO_ACTIVITIES))}
            >
              Switch off
            </Button>
            <Button disabled={busy || !on} onClick={() => void run(rollBackActivities)}>
              Back to the one before
            </Button>
          </div>
        )}
      </div>
      <ErrorNote error={error ?? loadError ?? data?.problem} />
      {data && (
        <p role="status" className="mt-3 text-sm font-medium" data-testid="activities-on">
          {on ? `${data.active_version} is switched on.` : "None is switched on."}
        </p>
      )}
      {data && versions.length === 0 && (
        <p className="mt-1 text-sm text-muted">
          Nothing has been taught yet. Record an activity and some everyday movement, in two
          sittings each, then train.
        </p>
      )}
      <ul className="mt-3 space-y-3">
        {versions.map((version) => (
          <Version key={version.version_id} version={version} busy={busy} run={run} />
        ))}
      </ul>
    </section>
  );
}

function Version({
  version,
  busy,
  run,
}: {
  version: ActivityVersion;
  busy: boolean;
  run: (action: () => Promise<unknown>) => Promise<void>;
}) {
  const { version_id: id, metrics, gates, active, affected_by_deletion: affected } = version;
  const [sure, setSure] = useState(false);
  const failed = gates.checks.filter((check) => !check.passed);
  const good = gates.passed && !affected;
  return (
    <li
      className="rounded-md border border-line bg-panel p-3 text-sm"
      data-testid="activity-version"
      data-version={id}
    >
      <div className="flex flex-wrap items-baseline justify-between gap-x-3">
        <h3 className="font-semibold">
          {metrics.names.join(", ")}
          {active && (
            <span className="ml-2 rounded-sm bg-accent/20 px-1.5 text-xs font-medium text-accent">
              On
            </span>
          )}
        </h3>
        <span className="text-xs text-muted">
          {id}, taught{" "}
          {new Date(version.created_at).toLocaleString([], {
            dateStyle: "medium",
            timeStyle: "short",
          })}
        </span>
      </div>
      <p className="mt-1">
        Recognised{" "}
        {metrics.names
          .map((name) => `${name} in ${metrics.recognised[name]} of ${metrics.clips[name]} clips`)
          .join(", ")}
        . Everyday movement taken for one of them in {metrics.false_alarms} of{" "}
        {metrics.backgrounds} clips.
        {metrics.other_activities
          ? ` Other activities, from films, in ${metrics.other_activities_taken} of ${metrics.other_activities} clips.`
          : ""}
      </p>
      <p className="text-muted">
        {metrics.tested_on === "new sessions"
          ? "Measured on sittings left out of its training, with the people who recorded them."
          : "Measured on clips left out of training, but from sittings it had seen. Expect worse on another day."}
      </p>
      {failed.length > 0 && (
        <ul className="mt-1 list-disc pl-5 text-warn">
          {failed.map((check) => (
            <li key={check.name}>{check.detail}.</li>
          ))}
        </ul>
      )}
      {affected && (
        <p className="mt-1 text-warn">
          It learned from a clip that has been deleted since. Train again without it.
        </p>
      )}
      <div className="mt-3 flex flex-wrap items-center gap-2">
        {!active && good && (
          <Button
            look="primary"
            disabled={busy}
            onClick={() => void run(() => switchOnActivities(id))}
          >
            Use in Monitor
          </Button>
        )}
        {!active && !good && !sure && (
          <Button disabled={busy} onClick={() => setSure(true)}>
            Use anyway
          </Button>
        )}
        {!active && !good && sure && (
          <span className="flex flex-wrap items-center gap-2">
            <span>It didn&apos;t pass its checks. Use it all the same?</span>
            <Button
              autoFocus
              disabled={busy}
              onClick={() => void run(() => switchOnActivities(id, true)).then(() => setSure(false))}
            >
              Use it
            </Button>
            <Button disabled={busy} onClick={() => setSure(false)}>
              Don&apos;t
            </Button>
          </span>
        )}
        <ConfirmButton
          label="Delete"
          question={`Delete ${id}?`}
          onConfirm={() => run(() => deleteActivities(id))}
        />
      </div>
    </li>
  );
}
