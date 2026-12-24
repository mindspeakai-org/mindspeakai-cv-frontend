"use client";

import Link from "next/link";
import { QUALITY_WORDS, doingTitle, kindName } from "@/lib/actions";
import { NO_ACTIVITIES, useActivityModels, type MonitorStatus } from "@/lib/api";
import { personName, trackColour } from "@/lib/human";
import type { Diagnosis, Observation, PartCosts, Paths, TrackedPerson } from "@/lib/scene";

const WAYS: { way: keyof Paths; name: string; hint: string }[] = [
  { way: "objects", name: "Things and hands", hint: "What is in a hand, and where it goes." },
  {
    way: "closer",
    name: "Closer look",
    hint: "Looks again, larger, where a hand is, for something small in it.",
  },
  {
    way: "movement",
    name: "Movement",
    hint: "How somebody moves, whatever is in their hands.",
  },
  {
    way: "video",
    name: "Video model",
    hint: "What a few seconds of pictures of somebody look like, while a hand is up. Activities you taught need it, and with one switched on it watches whoever is there.",
  },
];

/**
 * For showing and comparing the ways of recognising what people do: each can be switched off, and
 * what each makes of everybody by itself is laid beside what they come to together. The backend
 * is only asked for that while this is open.
 */
export function Ways({
  open,
  onOpen,
  paths,
  onPaths,
  observation,
  costs,
  human,
}: {
  open: boolean;
  onOpen: (open: boolean) => void;
  paths: Paths;
  onPaths: (paths: Paths) => void;
  observation: Observation | null;
  costs: PartCosts;
  human: MonitorStatus["human"] | null;
}) {
  const time = (ms: number | null, what = "a frame") =>
    ms === null || !observation ? null : `${ms.toFixed(ms < 10 ? 1 : 0)} ms ${what}`;
  const state: Record<keyof Paths, string | null> = {
    objects: time(costs.interaction_ms, "a frame, with all that is on"),
    closer: costs.closer_ms === null ? "Not needed yet" : time(costs.closer_ms),
    movement: time(costs.movement_ms),
    video:
      human?.video === "unavailable"
        ? `Not available${human.problems?.video ? `: ${human.problems.video}` : ""}`
        : costs.video_model_ms
          ? time(costs.video_model_ms, "a picture, beside the frames")
          : "Loads when a hand first comes up",
  };
  const tracks = (observation?.tracks ?? [])
    .filter((track) => track.paths)
    .sort((a, b) => a.track_id - b.track_id); // so that nobody changes places
  return (
    <details
      className="mt-8 rounded-md border border-line p-4"
      data-testid="ways"
      open={open}
      onToggle={(event) => onOpen(event.currentTarget.open)}
    >
      <summary className="cursor-pointer font-semibold">How activities are recognised</summary>
      <fieldset className="mt-3 grid gap-x-6 gap-y-2 text-sm sm:grid-cols-2">
        <legend className="mb-2 max-w-prose text-muted">
          Switch any of these off to see what the others make of it by themselves. With only the
          first on, it works as it did before the others were added.
        </legend>
        {WAYS.map(({ way, name, hint }) => {
          const needs = way === "closer" && !paths.objects; // it looks for things
          return (
            <div key={way} className={needs ? "opacity-50" : ""}>
              <label className="flex min-h-8 items-center gap-2 font-medium">
                <input
                  type="checkbox"
                  className="size-4 accent-accent"
                  aria-describedby={`way-${way}`}
                  checked={paths[way]}
                  disabled={needs}
                  onChange={(event) => onPaths({ ...paths, [way]: event.target.checked })}
                />
                {name}
              </label>
              <p id={`way-${way}`} className="text-muted">
                {hint}
                <span className="block tabular-nums" data-testid={`way-state-${way}`}>
                  {paths[way] && !needs ? state[way] : "Off"}
                </span>
              </p>
            </div>
          );
        })}
      </fieldset>
      {open && <Taught />}

      <h3 className="mt-5 text-sm font-semibold">What each makes of people now</h3>
      {tracks.length === 0 ? (
        <p className="mt-1 text-sm text-muted">Nobody is being followed.</p>
      ) : (
        <ul className="mt-2 grid items-start gap-3 sm:grid-cols-2">
          {tracks.map((track) => (
            <Made key={track.track_id} track={track} paths={paths} />
          ))}
        </ul>
      )}
      <p className="mt-3 max-w-prose text-xs text-muted">
        Scores, from 0 to 1, are how far each model leans that way. They aren&apos;t chances of
        being right, and one model&apos;s can&apos;t be compared with another&apos;s. What is
        shown on a person&apos;s card is decided from which kinds of evidence agree, not from an
        average of scores.
      </p>
      <p className="mt-2 max-w-prose text-xs text-muted">
        No model here was taught what brushing teeth looks like: it is recognised only once you
        teach it. Reading, phones, laptops, picking up and putting down are recognised only when
        the thing itself is seen.
      </p>
    </details>
  );
}

/** Which activities taught at home are recognised, and where to change that. */
function Taught() {
  const { data } = useActivityModels();
  if (!data) return null;
  const active = data.versions.find((version) => version.active);
  return (
    <p className="mt-4 text-sm" data-testid="taught">
      <span className="font-medium">Activities you taught: </span>
      {data.problem ??
        (active && data.active_version !== NO_ACTIVITIES
          ? `${active.metrics.names.join(", ")}.`
          : "none switched on.")}{" "}
      <Link href="/train" className="text-accent underline">
        Teach or switch them on the Train page
      </Link>
    </p>
  );
}

function Made({ track, paths }: { track: TrackedPerson; paths: Paths }) {
  const { rules, movement, video, watching, missing } = (track.paths ?? {}) as Partial<Diagnosis>;
  const together = track.actions?.[0];
  const rows: [name: string, value: string, more?: string][] = [
    [
      "Things and hands",
      !paths.objects
        ? "Off"
        : rules
          ? `${kindName(rules.kind)}${rules.category ? `, ${rules.category}` : ""}`
          : "Nothing",
      paths.objects && rules ? QUALITY_WORDS[rules.quality].toLowerCase() : undefined,
    ],
    [
      "Movement",
      !paths.movement
        ? "Off"
        : movement
          ? `${kindName(movement.kind)} ${movement.share.toFixed(2)}`
          : "Nothing",
      paths.movement && movement?.hand ? `${movement.hand} hand` : undefined,
    ],
    [
      "Video model",
      !paths.video
        ? "Off"
        : video
          ? `${kindName(video.kind)} ${video.share.toFixed(2)}${video.sure ? "" : ", too little to count"}`
          : watching
            ? "Watching"
            : "Not watching",
      paths.video && video
        ? `${video.seconds.toFixed(1)} s of pictures, the last ${video.age.toFixed(1)} s ago. ` +
          `Looks most like: ${video.top.map(([label, share]) => `${label} ${share.toFixed(2)}`).join(", ")}`
        : undefined,
    ],
    [
      "Together",
      together ? doingTitle(together) : "Unknown",
      together ? QUALITY_WORDS[together.quality].toLowerCase() : undefined,
    ],
  ];
  return (
    <li
      data-testid="made"
      data-track={track.track_id}
      className="min-w-0 rounded-md border border-l-4 border-line bg-panel p-3 text-sm"
      style={{ borderLeftColor: trackColour(track.track_id) }}
    >
      <h4 className="font-semibold">{personName(track.identity.name, track.track_id)}</h4>
      <dl className="mt-1 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1">
        {rows.map(([name, value, more]) => (
          <div key={name} className="contents">
            <dt className="text-muted">{name}</dt>
            <dd className="min-w-0 tabular-nums [overflow-wrap:anywhere]">
              {value}
              {more && <span className="text-muted"> · {more}</span>}
            </dd>
          </div>
        ))}
        {missing && missing.length > 0 && (
          <>
            <dt className="text-muted">Missing</dt>
            <dd className="min-w-0">{missing.join(". ")}.</dd>
          </>
        )}
      </dl>
    </li>
  );
}
