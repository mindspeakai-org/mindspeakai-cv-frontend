"use client";

import { useState } from "react";
import { ErrorNote } from "@/components/ui";
import { RequestFailed, useMonitorSession } from "@/lib/api";
import { thingName } from "@/lib/actions";
import { describeEvent, formatEventTime, isExperimental, timeline, trackColour } from "@/lib/human";
import type { MonitorEvent, Observation } from "@/lib/scene";
import { Signs } from "./doing";

const SHOWN = 30;

/**
 * What happened in the session being watched: its history from the backend, which is checked
 * every few seconds, joined with what arrives with each frame in between.
 */
export function Timeline({
  session,
  live,
  watching,
}: {
  session: { id: string; source: Observation["source"] } | null;
  live: MonitorEvent[];
  watching: boolean;
}) {
  const { data, error } = useMonitorSession(session?.id ?? null, watching);
  // Deleted since: none of it is shown, not even what came with the frames.
  const deleted = !watching && error instanceof RequestFailed && error.status === 404;
  const events = session && !deleted ? timeline(session.id, data?.events ?? [], live) : [];
  return (
    <section>
      <h2 className="font-semibold">What happened</h2>
      {!session ? (
        <p className="mt-2 text-sm text-muted">Start monitoring to see what happens here.</p>
      ) : (
        <>
          {session.source === "video" && (
            <p className="mt-1 text-xs text-muted">Times are places in the video.</p>
          )}
          {deleted ? (
            <p className="mt-2 text-sm text-muted">This session&apos;s history has been deleted.</p>
          ) : (
            <>
              <EventList events={events} source={session.source} testId="timeline" />
              <ErrorNote error={error} />
            </>
          )}
        </>
      )}
    </section>
  );
}

/** Events newest first, with their times, the first few unless asked for all. */
export function EventList({
  events,
  source,
  testId,
}: {
  events: MonitorEvent[]; // newest first
  source: Observation["source"];
  testId?: string;
}) {
  const [all, setAll] = useState(false);
  if (events.length === 0) return <p className="mt-2 text-sm text-muted">Nothing yet.</p>;
  const shown = all ? events : events.slice(0, SHOWN);
  return (
    <>
      <ol className="mt-2 space-y-1.5 text-sm" data-testid={testId}>
        {shown.map((event) => {
          // A correction made afterwards is timed by the clock, even in a video.
          const clock = source === "camera" || event.detail.later === true;
          return (
            <li key={event.id} className="flex gap-2" data-kind={event.kind}>
              <time
                className="shrink-0 tabular-nums text-muted"
                dateTime={clock ? new Date(event.at).toISOString() : undefined}
              >
                {formatEventTime(event.at, clock ? "camera" : "video")}
              </time>
              <span className="min-w-0 [overflow-wrap:anywhere]">
                {event.track_id !== null && (
                  <span
                    aria-hidden
                    className="mr-1.5 inline-block size-2.5 rounded-full"
                    style={{ background: trackColour(event.track_id) }}
                  />
                )}
                {describeEvent(event)}
                {isExperimental(event) && (
                  <span className="ml-1.5 rounded-sm border border-line px-1 text-xs text-muted">
                    experimental
                  </span>
                )}
                {event.detail.signs && event.detail.signs.length > 0 && (
                  <details className="text-muted">
                    <summary className="cursor-pointer text-xs">
                      Why{event.detail.object && ` (${thingName(event.detail.object)})`}
                    </summary>
                    <Signs signs={event.detail.signs} quality={event.detail.quality} />
                  </details>
                )}
              </span>
            </li>
          );
        })}
      </ol>
      {events.length > SHOWN && (
        <button
          type="button"
          className="mt-2 text-sm font-medium text-accent underline"
          onClick={() => setAll((now) => !now)}
        >
          {all ? "Show fewer" : `Show all ${events.length}`}
        </button>
      )}
    </>
  );
}
