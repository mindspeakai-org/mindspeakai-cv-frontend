"use client";

import Link from "next/link";
import { ErrorNote, PageTitle } from "@/components/ui";
import { useActivities, useMe, usePeople, useSummary } from "@/lib/api";

const TARGET_CLIPS = 25;
const TARGET_SESSIONS = 2;

export default function Overview() {
  const { data: me } = useMe();
  const { data: people, error: peopleError } = usePeople();
  const { data: activities, error: activitiesError } = useActivities();
  const { data: summary, error: summaryError } = useSummary();
  const loaded = people && activities && summary;

  return (
    <>
      <PageTitle
        hint={`Usable clips so far. Aim for ${TARGET_CLIPS} per person and activity, over at least ${TARGET_SESSIONS} separate sessions.`}
      >
        Overview
      </PageTitle>
      <ErrorNote error={peopleError ?? activitiesError ?? summaryError} />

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
