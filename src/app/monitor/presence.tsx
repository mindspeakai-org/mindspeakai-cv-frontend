"use client";

import Link from "next/link";
import { ErrorNote } from "@/components/ui";
import { usePresence, type Presence } from "@/lib/api";
import { formatEventTime, presenceWords, sortPresence } from "@/lib/human";

const MARKS = { here: "bg-accent", unsure: "bg-warn", away: "bg-muted" };
const RECENT = 6;

/** Which enrolled people are here, for how long, and who came and went. */
export function WhoIsPresent({ running }: { running: boolean }) {
  const { data, error } = usePresence(running);
  const presence = running ? data : null;
  return (
    <section>
      <h2 className="font-semibold">Who is present</h2>
      {!running ? (
        <p className="mt-2 text-sm text-muted">Start monitoring to see who is here.</p>
      ) : !presence ? (
        <p className="mt-2 text-sm text-muted">Waiting for the first frame…</p>
      ) : (
        <Present presence={presence} />
      )}
      {running && <ErrorNote error={error} />}
    </section>
  );
}

function Present({ presence }: { presence: Presence }) {
  const moves = [...presence.movements].reverse().slice(0, RECENT);
  return (
    <>
      {presence.people.length === 0 && (
        <p className="mt-2 text-sm text-muted">
          Nobody has been recognised yet. People are named once their face has been seen a few
          times. <Link href="/people" className="underline">Enrol a face</Link>
        </p>
      )}
      <ul className="mt-3 space-y-2" data-testid="presence">
        {sortPresence(presence.people).map((person) => {
          const { state, words, detail } = presenceWords(person, presence.source);
          return (
            <li key={person.person_id} className="rounded-md border border-line bg-panel px-3 py-2">
              <p className="flex items-center gap-2 font-medium">
                <span aria-hidden className={`size-2.5 shrink-0 rounded-full ${MARKS[state]}`} />
                <span className="min-w-0 truncate">{person.name}</span>
              </p>
              <p className="text-sm">{words}</p>
              <p className="text-sm text-muted">{detail}</p>
            </li>
          );
        })}
      </ul>
      {presence.unidentified > 0 && (
        <p className="mt-2 text-sm text-muted">
          {presence.unidentified === 1
            ? "And 1 person who isn't identified."
            : `And ${presence.unidentified} people who aren't identified.`}
        </p>
      )}
      <h3 className="mt-4 text-sm font-semibold">Recent arrivals and departures</h3>
      {moves.length === 0 ? (
        <p className="mt-1 text-sm text-muted">None yet.</p>
      ) : (
        <ul className="mt-1 space-y-1 text-sm" data-testid="movements">
          {moves.map((move) => (
            <li key={`${move.kind}-${move.person_id}-${move.at}`} className="flex gap-3">
              <span className="shrink-0 tabular-nums text-muted">
                {formatEventTime(move.at, presence.source)}
              </span>
              <span className="min-w-0 [overflow-wrap:anywhere]">
                {move.name}{" "}
                {move.kind === "left"
                  ? "left"
                  : move.at_start
                    ? "was here when watching began"
                    : "arrived"}
              </span>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
