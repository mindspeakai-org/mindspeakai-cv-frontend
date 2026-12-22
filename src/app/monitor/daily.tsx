"use client";

import { useState } from "react";
import { Button, ErrorNote, Field, inputStyle } from "@/components/ui";
import { useDaySummary, type DaySummary } from "@/lib/api";
import { POSTURES, POSTURE_NAMES, formatDuration, shares } from "@/lib/human";
import type { Posture } from "@/lib/scene";

// Told apart with common colour blindness, on light and dark pages. Every value is also written.
const POSTURE_COLOURS: Record<Posture, string> = {
  sitting: "#0072b2",
  standing: "#e69f00",
  walking: "#009e73",
  bending: "#56b4e9",
  lying: "#cc79a7",
  unknown: "#8b9893",
};
const ROOM: [keyof DaySummary["room"], string, string][] = [
  ["occupied_seconds", "Occupied", "#009e73"],
  ["empty_seconds", "Empty", "#56b4e9"],
  ["uncertain_seconds", "Not sure", "#e69f00"],
  ["paused_seconds", "Paused", "#8b9893"],
  ["unavailable_seconds", "Camera unavailable", "#d55e00"],
];

type Part = { name: string; seconds: number; colour: string };

/** How long each person spent sitting, standing and so on over a day, and how well it was seen. */
export function DailyActivity({ watching }: { watching: boolean }) {
  const [day, setDay] = useState<string>("today");
  const { data, error } = useDaySummary(day, watching && day === "today");
  const people = data?.people ?? [];
  const longest = Math.max(0, ...people.map((person) => person.observed_seconds));

  return (
    <section className="mt-10">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="font-semibold">Daily activity</h2>
          <p className="mt-1 max-w-prose text-sm text-muted">
            Time seen by the camera, where this browser is
            {data?.timezone ? ` (${data.timezone})` : ""}. Recorded videos never count.
          </p>
        </div>
        <div className="flex items-end gap-2">
          <Field label="Day">
            <input
              type="date"
              className={inputStyle}
              value={day === "today" ? (data?.date ?? "") : day}
              onChange={(event) => setDay(event.target.value || "today")}
            />
          </Field>
          {day !== "today" && <Button onClick={() => setDay("today")}>Today</Button>}
        </div>
      </div>
      <ErrorNote error={error} />

      {data && (
        <div className="mt-4 grid gap-6 lg:grid-cols-[1fr_20rem]">
          <div className="min-w-0">
            <h3 className="text-sm font-semibold">By person</h3>
            {people.length === 0 ? (
              <p className="mt-1 text-sm text-muted">Nobody was seen on this day.</p>
            ) : (
              <ul className="mt-2 space-y-4" data-testid="day-people">
                {people.map((person) => (
                  <li key={person.person_id ?? "nobody"} data-testid="day-person">
                    <Totals
                      name={
                        person.name ??
                        (person.person_id === null
                          ? "Unidentified people"
                          : `Person ${person.person_id}`)
                      }
                      total={`Observed ${formatDuration(person.observed_seconds)}`}
                      whole={longest}
                      parts={POSTURES.map((posture) => ({
                        name: posture === "unknown" ? "Uncertain posture" : POSTURE_NAMES[posture],
                        seconds: person.seconds?.[posture] ?? 0,
                        colour: POSTURE_COLOURS[posture],
                      }))}
                    />
                  </li>
                ))}
              </ul>
            )}
          </div>
          <div className="min-w-0" data-testid="day-room">
            <h3 className="text-sm font-semibold">Coverage</h3>
            <div className="mt-2">
              <Totals
                name="Room"
                total={`Watched ${formatDuration(data.room?.covered_seconds)}, ${
                  data.room?.gaps === 1 ? "1 gap" : `${data.room?.gaps ?? 0} gaps`
                }`}
                parts={ROOM.map(([key, name, colour]) => ({
                  name,
                  seconds: data.room?.[key] ?? 0,
                  colour,
                }))}
              />
            </div>
          </div>
        </div>
      )}
    </section>
  );
}

/**
 * A bar split into parts, with every part also written out, so nothing depends on telling
 * colours apart. `whole` makes bars for different people comparable.
 */
function Totals({
  name,
  total,
  parts,
  whole,
}: {
  name: string;
  total: string;
  parts: Part[];
  whole?: number;
}) {
  const widths = shares(
    parts.map((part) => part.seconds),
    whole,
  );
  return (
    <>
      <p className="flex flex-wrap justify-between gap-x-3 text-sm">
        <span className="font-medium">{name}</span>
        <span className="text-muted">{total}</span>
      </p>
      <div aria-hidden className="mt-1 flex h-3 overflow-hidden rounded-sm bg-line">
        {parts.map((part, index) =>
          widths[index] > 0 ? (
            <span
              key={part.name}
              className="h-full border-r border-panel last:border-r-0"
              style={{ width: `${widths[index]}%`, background: part.colour }}
            />
          ) : null,
        )}
      </div>
      <dl className="mt-1.5 flex flex-wrap gap-x-4 gap-y-0.5 text-xs">
        {parts.map((part) => (
          <div key={part.name} className="flex items-center gap-1.5">
            <span
              aria-hidden
              className="inline-block size-2.5 rounded-sm"
              style={{ background: part.colour }}
            />
            <dt className="text-muted">{part.name}</dt>
            <dd className="tabular-nums">{formatDuration(part.seconds)}</dd>
          </div>
        ))}
      </dl>
    </>
  );
}
