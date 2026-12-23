"use client";

import {
  NEEDS_THING,
  QUALITY_WORDS,
  doingTitle,
  handWords,
  lastSeen,
  leftOpen,
  signsSeen,
  sortThings,
  sourceWords,
  thingName,
  thingState,
} from "@/lib/actions";
import { formatDuration, formatEventTime, personName, trackColour } from "@/lib/human";
import type {
  Action,
  LastAction,
  Observation,
  Quality,
  Sign,
  TrackedThing,
} from "@/lib/scene";

const MARKS: [mark: string, words: string, style: string][] = [
  ["✓", "Seen", "text-accent"],
  ["✗", "Not seen", "text-bad"],
  ["–", "Could not tell", "text-muted"],
];

/** Why something was recognised: each sign looked for, and whether it was there. */
export function Signs({
  signs,
  quality,
  source,
}: {
  signs: Sign[];
  quality?: Quality;
  source?: string;
}) {
  return (
    <div data-testid="signs">
      <ul className="mt-1 space-y-0.5">
        {signs.map(([text, seen]) => {
          const [mark, words, style] = MARKS[seen === null ? 2 : seen ? 0 : 1];
          return (
            <li key={text} className="flex gap-2">
              <span aria-hidden className={`w-3 shrink-0 text-center font-semibold ${style}`}>
                {mark}
              </span>
              <span className="min-w-0">
                <span className="sr-only">{words}: </span>
                {text}
              </span>
            </li>
          );
        })}
      </ul>
      <p className="mt-1 text-xs text-muted">
        {quality && `${QUALITY_WORDS[quality]}: `}
        {signsSeen(signs)}. {source && `${sourceWords(source)} `}
        This counts what was seen, not how likely it is to be right.
      </p>
    </div>
  );
}

/** What someone did last, once it is over, in one line. */
export function DoneLast({
  action,
  source,
}: {
  action: LastAction;
  source: Observation["source"];
}) {
  const words = doingTitle(action, "past");
  return (
    <p className="mt-1 text-sm text-muted [overflow-wrap:anywhere]" data-testid="last-action">
      Before: {words.charAt(0).toLowerCase() + words.slice(1)} for{" "}
      {formatDuration(Math.max(1, action.seconds))}, until{" "}
      {formatEventTime(action.ended_at, source)}
    </p>
  );
}

/** What someone is doing now, the most telling first, and why it is thought so. */
export function DoingNow({ actions }: { actions: Action[] | undefined }) {
  if (!actions) return null; // this backend doesn't recognise any
  if (actions.length === 0)
    return (
      <p className="mt-2 text-sm text-muted" data-testid="doing-nothing">
        No activity recognised
      </p>
    );
  const [first, ...others] = actions;
  const unseen = NEEDS_THING.includes(first.kind) ? "None seen" : null;
  const rows: [string, string | null][] = [
    ["Object", first.object ? thingName(first.object) : unseen],
    ["Hand", handWords(first.hand)],
    ["For", first.seconds >= 1 ? formatDuration(first.seconds) : "Just now"],
    ["Evidence", QUALITY_WORDS[first.quality]],
  ];
  const open = leftOpen(first.kind);
  return (
    <div className="mt-2 rounded-sm border border-line px-2 py-1.5 text-sm" data-testid="doing">
      <p className="font-medium [overflow-wrap:anywhere]">{doingTitle(first)}</p>
      {open && <p className="text-muted">{open}</p>}
      <dl className="mt-0.5 flex flex-wrap gap-x-4 text-muted">
        {rows
          .filter(([, value]) => value)
          .map(([name, value]) => (
            <div key={name} className="flex gap-1">
              <dt>{name}:</dt>
              <dd className="text-ink">{value}</dd>
            </div>
          ))}
      </dl>
      {others.length > 0 && (
        <p className="text-muted">Also {others.map((other) => doingTitle(other).toLowerCase()).join(", ")}</p>
      )}
      {first.signs.length > 0 && (
        <details>
          <summary className="cursor-pointer text-muted">Why</summary>
          <Signs signs={first.signs} quality={first.quality} source={first.source} />
        </details>
      )}
    </div>
  );
}

/** The things followed now: how each is, who has it, and when it was last really seen. */
export function ThingsHere({ observation }: { observation: Observation | null }) {
  if (!observation) return null;
  const things = sortThings(observation.object_tracks);
  const portable = things.filter((thing) => thing.portable);
  const furniture = things.filter((thing) => !thing.portable);
  return (
    <section className="mt-8">
      <h2 className="font-semibold">Things followed</h2>
      {portable.length === 0 ? (
        <p className="mt-2 text-sm text-muted">Nothing that can be picked up is in view.</p>
      ) : (
        <ul className="mt-3 grid items-start gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {portable.map((thing) => (
            <ThingCard key={thing.id} thing={thing} observation={observation} />
          ))}
        </ul>
      )}
      {furniture.length > 0 && (
        <p className="mt-2 text-sm text-muted">
          Furniture: {furniture.map((thing) => thingName(thing.id)).join(", ")}
        </p>
      )}
      <p className="mt-2 text-xs text-muted">
        Numbers last for this session. A thing that was out of sight for long gets a new one,
        because it can&apos;t be told apart from another like it.
      </p>
    </section>
  );
}

function ThingCard({ thing, observation }: { thing: TrackedThing; observation: Observation }) {
  const holder = observation.tracks.find((track) => track.track_id === thing.held_by);
  const seen = lastSeen(thing);
  return (
    <li
      data-testid="thing-card"
      data-thing={thing.id}
      className="min-w-0 rounded-md border border-l-4 border-line bg-panel p-3 text-sm"
      style={thing.held_by === null ? undefined : { borderLeftColor: trackColour(thing.held_by) }}
    >
      <h3 className="font-semibold">{thingName(thing.id)}</h3>
      <dl className="mt-1 grid grid-cols-[auto_1fr] gap-x-3">
        <dt className="text-muted">State</dt>
        <dd>{thingState(thing)}</dd>
        {thing.held_by !== null && (
          <>
            <dt className="text-muted">With</dt>
            <dd>
              {personName(holder?.identity.name ?? null, thing.held_by)}
              {thing.hand && `, ${thing.hand === "both" ? "both hands" : `${thing.hand} hand`}`}
            </dd>
          </>
        )}
        <dt className="text-muted">Last seen</dt>
        <dd>
          {seen}
          {seen !== "Now" && `, at ${formatEventTime(thing.last_seen, observation.source)}`}
        </dd>
      </dl>
    </li>
  );
}
