"use client";

import { OCCUPANCY, formatDuration, formatEventTime, whoIsHere } from "@/lib/human";
import type { Observation, RoomState } from "@/lib/scene";
import type { Watching } from "./people-here";

const RECOGNITION: Record<RoomState["recognition"], string> = {
  on: "On",
  off: "Off",
  nobody_enrolled: "Nobody enrolled",
};

/** Whether anyone is here, who, and how much of the time the room has really been watched. */
export function RoomOverview({
  watching,
  observation,
}: {
  watching: Watching;
  observation: Observation | null;
}) {
  const room = watching === "live" ? (observation?.room ?? null) : null;
  const { title, detail } =
    watching === "paused" || watching === "unavailable"
      ? OCCUPANCY[watching]
      : room
        ? OCCUPANCY[room.occupancy]
        : watching === "off"
          ? { title: "Not monitoring", detail: "Nothing is being watched." }
          : {
              title: "Waiting",
              detail: observation
                ? "This backend doesn't say whether the room is occupied."
                : "Waiting for the first frame…",
            };
  const lasted = room && observation ? (observation.timestamp_ms - room.since) / 1000 : null;
  const here = observation && room ? whoIsHere(observation.tracks) : null;

  const rows: [string, string][] =
    room && observation && here
      ? [
          ["Household", here.household.length ? here.household.join(", ") : "Nobody recognised"],
          ["Visitors", String(here.visitors)],
          ["Not identified", String(here.unidentified)],
          ["People seen now", String(room.visible)],
          ["Out of sight", String(room.missing)],
          ["Not yet confirmed", String(room.tentative)],
          ["Left this session", String(room.left)],
          ["Watched", formatDuration(room.covered_seconds)],
          ["Gaps", room.gaps === 0 ? "None" : `${room.gaps} (paused or camera lost)`],
          [
            "Last person seen",
            room.last_person_at === null
              ? "–"
              : formatEventTime(room.last_person_at, observation.source),
          ],
          ["Face recognition", RECOGNITION[room.recognition]],
        ]
      : [];

  return (
    <section>
      <h2 className="font-semibold">Room</h2>
      <div className="mt-3 rounded-md border border-line bg-panel px-3 py-2">
        <p className="text-2xl font-semibold" data-testid="occupancy">
          {title}
        </p>
        <p className="text-sm text-muted" data-testid="occupancy-detail">
          {detail}
          {lasted !== null && lasted >= 1 && ` For ${formatDuration(lasted)}.`}
        </p>
      </div>
      {rows.length > 0 && (
        <dl className="mt-3 space-y-1.5 text-sm">
          {rows.map(([name, value]) => (
            <div key={name} className="flex justify-between gap-3">
              <dt className="shrink-0 text-muted">{name}</dt>
              <dd
                className="min-w-0 text-right tabular-nums [overflow-wrap:anywhere]"
                data-testid={`room-${name.toLowerCase().replaceAll(" ", "-")}`}
              >
                {value}
              </dd>
            </div>
          ))}
        </dl>
      )}
    </section>
  );
}
