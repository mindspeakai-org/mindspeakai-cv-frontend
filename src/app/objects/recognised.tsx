import { titleOf, type KindInfo, type Result } from "@/lib/inspector";
import { formatDuration } from "@/lib/human";
import { doingTitle } from "@/lib/actions";
import type { Observation } from "@/lib/scene";
import { trackName } from "./overlay";

const COLOUR = {
  Confirmed: "text-accent",
  Remembered: "text-warn",
  "Not sure": "text-warn",
  "Nothing recognised": "",
};

/** The answer, in one place: what it is, or that it can't be told and why. */
export function Recognised({
  result,
  kinds,
  seen,
}: {
  result: Result | null;
  kinds: KindInfo[];
  seen: Observation | null;
}) {
  const doing = seen?.tracks.flatMap((track) => track.actions ?? []) ?? [];
  const rows: [string, string | null][] = result
    ? [
        ["Source", result.source],
        ["Track", result.track === null ? null : trackName(result.track)],
        ["In view for", result.seconds === null ? null : formatDuration(result.seconds)],
        ["Detector", result.confidence === null ? null : `${Math.round(result.confidence * 100)}% sure`],
        [
          "Uncertainty",
          result.uncertainty == null ? null : `${Math.round(result.uncertainty * 100)}%`,
        ],
        ["Reason", result.reason || null],
        [
          "Candidates",
          result.candidates.map(([name]) => titleOf(kinds, name)).join(", ") || null,
        ],
      ]
    : [];
  return (
    <section
      className="rounded-md border border-line bg-panel p-4"
      aria-labelledby="recognised"
      data-testid="recognised"
    >
      <h2 id="recognised" className="text-sm font-semibold text-muted">
        Recognised
      </h2>
      <p className="mt-1 text-2xl font-semibold" data-testid="recognised-object">
        {result?.title ?? "–"}
      </p>
      <p
        className={`text-sm font-medium ${result ? COLOUR[result.status] : "text-muted"}`}
        data-testid="recognised-status"
      >
        {result?.status ?? "Nothing is being inspected."}
      </p>
      <dl className="mt-3 space-y-1.5 text-sm">
        {rows
          .filter(([, value]) => value !== null)
          .map(([name, value]) => (
            <div key={name} className="flex justify-between gap-3">
              <dt className="shrink-0 text-muted">{name}</dt>
              <dd className="text-right">{value}</dd>
            </div>
          ))}
      </dl>
      {doing.length > 0 && (
        <p className="mt-3 border-t border-line pt-3 text-xs text-muted">
          Monitor would say of somebody: {doing.map((action) => doingTitle(action)).join("; ")}.
        </p>
      )}
    </section>
  );
}
