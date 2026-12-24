import { Button } from "@/components/ui";
import { inOrder, labelOf, originOf, titleOf, type KindInfo } from "@/lib/inspector";
import type { Judged, Observation, TrackedThing } from "@/lib/scene";
import { trackName } from "./overlay";

const STATES = {
  confirmed: ["Shown", "text-accent"],
  unsure: ["Not sure yet", "text-warn"],
  ignored: ["Left out", "text-muted"],
} as const;
const MOST = 20; // rows: a cluttered room has dozens of faint boxes

const size = ([x1, y1, x2, y2]: Judged["bbox"]) =>
  `${Math.round(x2 - x1)} × ${Math.round(y2 - y1)}`;
const percent = (share: number) => `${Math.round(share * 100)}%`;

/** Everything detected in the picture, with what became of it and why. */
export function Candidates({
  seen,
  kinds,
  chosen,
  onChoose,
  onJudgeThing,
  onJudgeFound,
}: {
  seen: Observation | null;
  kinds: KindInfo[];
  chosen: number | null;
  onChoose: (track: number | null) => void;
  onJudgeThing: (thing: TrackedThing) => void;
  onJudgeFound: (found: Judged) => void;
}) {
  const found = inOrder(seen?.inspection?.candidates ?? []);
  // Remembered, though not detected in this very picture
  const remembered =
    seen?.object_tracks.filter(
      (thing) => !thing.observed && thing.state !== "no_longer_visible",
    ) ?? [];
  const byId = new Map(seen?.object_tracks.map((thing) => [thing.id, thing]));
  return (
    <section className="mt-8">
      <h2 className="font-semibold">Detected in this picture</h2>
      <p className="mt-1 max-w-prose text-sm text-muted">
        The names and figures are the detector&apos;s own. Pause to have time to read them, or to
        say whether one is right.
      </p>
      {found.length + remembered.length === 0 ? (
        <p className="mt-3 text-sm text-muted" data-testid="no-candidates">
          {seen ? "Nothing was detected." : "Nothing yet."}
        </p>
      ) : (
        <div className="relative mt-3 overflow-x-auto rounded-md border border-line">
          <table className="w-full min-w-[46rem] text-left text-sm" data-testid="candidates">
            <thead className="bg-panel text-xs text-muted">
              <tr>
                {["Detector says", "State", "Why", "Seen in", "Size, px", "Last seen", ""].map(
                  (name, index) => (
                    <th key={index} scope="col" className="px-3 py-2 font-medium">
                      {name || <span className="sr-only">Judge it</span>}
                    </th>
                  ),
                )}
              </tr>
            </thead>
            <tbody className="divide-y divide-line align-top">
              {found.slice(0, MOST).map((one, index) => {
                const thing = one.id === null ? undefined : byId.get(one.id);
                return (
                  <tr key={one.id ?? index} data-state={one.state}>
                    <td className="px-3 py-2">
                      {one.names.map(([name, sure], place) => (
                        <span key={name} className={place ? "block text-muted" : "block font-medium"}>
                          {labelOf(kinds, name)} {percent(sure)}
                        </span>
                      ))}
                    </td>
                    <td className={`px-3 py-2 font-medium ${STATES[one.state][1]}`}>
                      {STATES[one.state][0]}
                      {thing && (
                        <Track
                          thing={thing}
                          kinds={kinds}
                          chosen={chosen}
                          onChoose={onChoose}
                        />
                      )}
                    </td>
                    <td className="px-3 py-2">{one.reason}</td>
                    <td className="px-3 py-2">{originOf(one)}</td>
                    <td className="px-3 py-2 tabular-nums">{size(one.bbox)}</td>
                    <td className="px-3 py-2">Now</td>
                    <td className="px-3 py-1.5 text-right">
                      {kinds.some(({ name }) => name === one.names[0][0]) && (
                        <Button onClick={() => (thing ? onJudgeThing(thing) : onJudgeFound(one))}>
                          Judge
                        </Button>
                      )}
                    </td>
                  </tr>
                );
              })}
              {remembered.map((thing) => (
                <tr key={thing.id} data-state="remembered">
                  <td className="px-3 py-2 text-muted">Not detected now</td>
                  <td className="px-3 py-2 font-medium text-accent">
                    Remembered
                    <Track thing={thing} kinds={kinds} chosen={chosen} onChoose={onChoose} />
                  </td>
                  <td className="px-3 py-2">{thing.reason ?? ""}</td>
                  <td className="px-3 py-2">–</td>
                  <td className="px-3 py-2 tabular-nums">{size(thing.bbox)}</td>
                  <td className="px-3 py-2 tabular-nums">{thing.age.toFixed(1)} s ago</td>
                  <td className="px-3 py-1.5 text-right">
                    <Button onClick={() => onJudgeThing(thing)}>Judge</Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {found.length > MOST && (
            <p className="px-3 py-2 text-xs text-muted">
              And {found.length - MOST} more, less sure than these.
            </p>
          )}
        </div>
      )}
    </section>
  );
}

function Track({
  thing,
  kinds,
  chosen,
  onChoose,
}: {
  thing: TrackedThing;
  kinds: KindInfo[];
  chosen: number | null;
  onChoose: (track: number | null) => void;
}) {
  const track = thing.track ?? null;
  return (
    <span className="block font-normal text-ink">
      {titleOf(kinds, thing.category)}
      {track !== null && (
        <button
          type="button"
          aria-pressed={chosen === track}
          title="Present this one as recognised"
          className={`ml-1.5 underline ${chosen === track ? "font-semibold" : ""}`}
          onClick={() => onChoose(chosen === track ? null : track)}
        >
          {trackName(track)}
        </button>
      )}
    </span>
  );
}
