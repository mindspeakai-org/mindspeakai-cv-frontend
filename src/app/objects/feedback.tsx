import { useState } from "react";
import { Button, ConfirmButton, ErrorNote, Field, inputStyle } from "@/components/ui";
import {
  addFeedback,
  deleteAllFeedback,
  deleteFeedback,
  feedbackFile,
  useFeedback,
} from "@/lib/api";
import {
  titleOf,
  type FeedbackDetails,
  type FeedbackEntry,
  type KindInfo,
  type Verdict,
} from "@/lib/inspector";

/** A recognition somebody chose to judge, as it was when they did. */
export type Judging = { predicted: string; details: FeedbackDetails };

const MISSED = "missed";
const VERDICTS: Record<Verdict, string> = {
  correct: "Correct",
  incorrect: "Incorrect",
  unknown: "Can't tell",
  missed: "Missed",
};

export function KindOptions({ kinds, except }: { kinds: KindInfo[]; except?: string | null }) {
  return kinds
    .filter(({ name }) => name !== except)
    .map(({ name, title }) => (
      <option key={name} value={name}>
        {title}
      </option>
    ));
}

/** Say whether something was recognised rightly. Only that is kept, with figures: no picture. */
export function Feedback({
  judging,
  onDone,
  kinds,
}: {
  judging: Judging | null;
  onDone: () => void;
  kinds: KindInfo[];
}) {
  const { data, error } = useFeedback();
  const summary = data?.summary;
  return (
    <section
      id="feedback"
      className="rounded-md border border-line bg-panel p-4"
      aria-labelledby="feedback-title"
    >
      <h2 id="feedback-title" className="font-semibold">
        Is it right?
      </h2>
      <p className="mt-1 max-w-prose text-sm text-muted">
        Choose Judge beside something detected, or say what was missed. What you say is kept on the
        computer running the demo, with sizes and confidences. No pictures are kept, and nothing is
        trained from it.
      </p>
      {/* A new form for each thing judged, so nothing chosen for the one before is left in it */}
      <Judge
        key={judging ? `${judging.predicted} ${judging.details.confidence}` : "none"}
        judging={judging}
        kinds={kinds}
        onDone={onDone}
      />
      <ErrorNote error={error} />
      {summary && summary.tested > 0 && (
        <>
          <dl className="mt-5 grid grid-cols-2 gap-2 sm:grid-cols-5" data-testid="summary">
            {(
              [
                ["Judged", summary.tested],
                ["Correct", summary.correct],
                ["Incorrect", summary.incorrect],
                ["Missed", summary.missed],
                ["Can't tell", summary.unknown],
              ] as const
            ).map(([name, count]) => (
              <div key={name} className="rounded-md border border-line px-3 py-2">
                <dt className="text-sm text-muted">{name}</dt>
                <dd className="text-2xl font-semibold tabular-nums">{count}</dd>
              </div>
            ))}
          </dl>
          <div className="mt-4 grid gap-6 lg:grid-cols-2">
            <div>
              <h3 className="text-sm font-semibold">Most often confused</h3>
              {summary.confused.length === 0 ? (
                <p className="mt-1 text-sm text-muted">Nothing was taken for something else.</p>
              ) : (
                <ul className="mt-1 space-y-1 text-sm">
                  {summary.confused.map(({ expected, predicted, times }) => (
                    <li key={`${expected} ${predicted}`} className="flex justify-between gap-3">
                      <span>
                        {expected === null ? "Something else" : expectedName(kinds, expected)} taken
                        for {titleOf(kinds, predicted).toLowerCase()}
                      </span>
                      <span className="tabular-nums text-muted">{times}</span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
            <div>
              <h3 className="text-sm font-semibold">Latest</h3>
              <ul className="mt-1 max-h-60 space-y-1 overflow-y-auto text-sm">
                {data.entries.slice(0, 30).map((entry) => (
                  <Entry key={entry.id} entry={entry} kinds={kinds} />
                ))}
              </ul>
            </div>
          </div>
          <div className="mt-4 flex flex-wrap items-center gap-3">
            <a className="text-sm text-accent underline" href={feedbackFile("csv")} download>
              Export as CSV
            </a>
            <a className="text-sm text-accent underline" href={feedbackFile("json")} download>
              Export as JSON
            </a>
            <ConfirmButton
              label="Delete all of it"
              question="Delete everything you judged?"
              onConfirm={deleteAllFeedback}
            />
          </div>
        </>
      )}
    </section>
  );
}

export function expectedName(kinds: KindInfo[], expected: string): string {
  if (expected === "other") return "Something without a name here";
  if (expected === "nothing") return "Nothing there,";
  return titleOf(kinds, expected);
}

function Judge({
  judging,
  kinds,
  onDone,
}: {
  judging: Judging | null;
  kinds: KindInfo[];
  onDone: () => void;
}) {
  const [asking, setAsking] = useState<"incorrect" | "missed" | null>(null);
  const [expected, setExpected] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [saved, setSaved] = useState(false);

  async function save(verdict: Verdict, isReally: string | null) {
    setBusy(true);
    setError(null);
    try {
      const about = verdict === MISSED ? null : judging;
      await addFeedback({
        verdict,
        predicted: about?.predicted ?? null,
        expected: isReally,
        details: about?.details ?? {},
      });
      setAsking(null);
      setExpected("");
      setSaved(true);
      if (about) onDone();
    } catch (problem) {
      setError(problem);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mt-4" data-testid="judge">
      {judging && (
        <p>
          Detected: <strong>{titleOf(kinds, judging.predicted)}</strong>
          {judging.details.confidence !== undefined &&
            ` (${Math.round(judging.details.confidence * 100)}%)`}
        </p>
      )}
      <div className="mt-2 flex flex-wrap gap-2">
        {judging && (
          <>
            <Button look="primary" disabled={busy} onClick={() => void save("correct", null)}>
              Correct
            </Button>
            <Button
              aria-pressed={asking === "incorrect"}
              disabled={busy}
              onClick={() => setAsking("incorrect")}
            >
              Incorrect
            </Button>
            <Button disabled={busy} onClick={() => void save("unknown", null)}>
              Can&apos;t tell
            </Button>
          </>
        )}
        <Button
          aria-pressed={asking === MISSED}
          disabled={busy}
          onClick={() => {
            setAsking(MISSED);
            setSaved(false);
          }}
        >
          It missed something
        </Button>
        {judging && (
          <Button disabled={busy} onClick={onDone}>
            Never mind
          </Button>
        )}
      </div>
      {asking && (
        <div className="mt-3 flex flex-wrap items-end gap-3">
          <div className="min-w-56">
            <Field label={asking === MISSED ? "What did it miss?" : "What is it really?"}>
              <select
                className={inputStyle}
                value={expected}
                onChange={(event) => setExpected(event.target.value)}
              >
                <option value="">Choose…</option>
                <KindOptions
                  kinds={kinds}
                  except={asking === "incorrect" ? judging?.predicted : null}
                />
                <option value="other">Something not in this list</option>
                {asking === "incorrect" && <option value="nothing">Nothing: there is no object</option>}
              </select>
            </Field>
          </div>
          <Button look="primary" disabled={busy || !expected} onClick={() => void save(asking, expected)}>
            Save
          </Button>
        </div>
      )}
      {saved && !judging && !asking && (
        <p role="status" className="mt-2 text-sm text-accent">
          Saved.
        </p>
      )}
      <ErrorNote error={error} />
    </div>
  );
}

function Entry({ entry, kinds }: { entry: FeedbackEntry; kinds: KindInfo[] }) {
  const { verdict, predicted, expected, details } = entry;
  const what =
    verdict === "incorrect" && predicted
      ? `${expected ? expectedName(kinds, expected) : "Something else"} taken for ${titleOf(kinds, predicted).toLowerCase()}`
      : expected === "nothing"
        ? "Nothing shown, rightly"
        : expectedName(kinds, expected ?? predicted ?? "other");
  return (
    <li className="flex items-baseline justify-between gap-3">
      <span>
        <span className="font-medium">{VERDICTS[verdict]}:</span> {what}
        {details.situation && (
          <span className="text-muted">
            {" "}
            ({details.situation}
            {details.outcome && `: ${details.outcome}`})
          </span>
        )}
      </span>
      <button
        type="button"
        className="shrink-0 text-xs text-muted underline hover:text-bad"
        aria-label={`Delete: ${VERDICTS[verdict]}, ${what}`}
        onClick={() => void deleteFeedback(entry.id).catch(() => {})}
      >
        Delete
      </button>
    </li>
  );
}
