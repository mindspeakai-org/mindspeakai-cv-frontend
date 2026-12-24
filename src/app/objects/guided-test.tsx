import { useEffect, useState, type RefObject } from "react";
import { Button, ErrorNote, Field, inputStyle } from "@/components/ui";
import { addFeedback, useFeedback } from "@/lib/api";
import {
  NOTHING_THERE,
  Trial,
  titleOf,
  type FeedbackEntry,
  type Kinds,
  type Proposal,
} from "@/lib/inspector";
import type { Observation } from "@/lib/scene";
import { KindOptions } from "./feedback";

const READY = 5; // seconds to pick the object up in
const LASTS = 10;
// The objects this was made to be tried with. A small bag is a handbag to the detector, or nothing
const FIRST = ["phone", "mouse", "keyboard", "clock", "cup", "handbag"];
const MARKS: Record<string, [mark: string, colour: string]> = {
  "shown and kept": ["✓", "text-accent"],
  "nothing wrongly shown": ["✓", "text-accent"],
  "shown, then lost": ["~", "text-warn"],
  "said to be held by someone": ["!", "text-warn"],
  "detected but not shown": ["–", "text-bad"],
  "never detected": ["–", "text-bad"],
  "wrong name": ["✗", "text-bad"],
};

type Stage =
  | { at: "idle" }
  | { at: "ready" | "going"; until: number; before: string[] }
  | { at: "done"; trial: Trial };

/**
 * One object, in one situation, for ten seconds: counts what is recognised meanwhile, says what
 * came of it, and keeps that once whoever holds the object agrees.
 */
export function GuidedTest({
  known,
  ready,
  seen,
  trialRef,
}: {
  known: Kinds | undefined;
  ready: boolean; // answers are coming in
  seen: Observation | null;
  trialRef: RefObject<Trial | null>; // the page adds each answer to it
}) {
  const [object, setObject] = useState("phone");
  const [situation, setSituation] = useState("in front of the camera");
  const [stage, setStage] = useState<Stage>({ at: "idle" });
  const [now, setNow] = useState(0);
  const { data: feedback } = useFeedback();
  const kinds = known?.kinds ?? [];
  const negative = NOTHING_THERE.includes(situation);
  const counting = stage.at === "ready" || stage.at === "going";

  useEffect(() => {
    if (stage.at !== "ready" && stage.at !== "going") return;
    const timer = setInterval(() => {
      const time = performance.now();
      setNow(time);
      if (time < stage.until) return;
      if (stage.at === "ready") {
        trialRef.current = new Trial(object, situation, stage.before);
        setStage({ ...stage, at: "going", until: time + LASTS * 1000 });
      } else {
        const trial = trialRef.current;
        trialRef.current = null;
        setStage(trial && trial.answers > 0 ? { at: "done", trial } : { at: "idle" });
      }
    }, 100);
    return () => clearInterval(timer);
  }, [stage, object, situation, trialRef]);

  // Stopped or lost meanwhile: there is nothing to say of it.
  if (counting && !ready) setStage({ at: "idle" });
  useEffect(() => {
    if (stage.at === "idle") trialRef.current = null;
  }, [stage, trialRef]);

  function begin() {
    const time = performance.now();
    setNow(time);
    const before = seen?.object_tracks.map((thing) => thing.id) ?? [];
    setStage({ at: "ready", until: time + READY * 1000, before });
  }

  return (
    <section className="rounded-md border border-line bg-panel p-4" aria-labelledby="guided">
      <h2 id="guided" className="font-semibold">
        Guided test
      </h2>
      <p className="mt-1 text-sm text-muted">
        You get {READY} seconds to get ready, then it counts for {LASTS} what is recognised.
      </p>
      <div className="mt-3 space-y-3">
        <Field label="Object">
          <select
            className={inputStyle}
            value={negative ? "" : object}
            disabled={counting || negative}
            onChange={(event) => setObject(event.target.value)}
          >
            {negative && <option value="">None: nothing should be found</option>}
            <optgroup label="To try first">
              <KindOptions
                kinds={FIRST.flatMap((name) => kinds.filter((kind) => kind.name === name))}
              />
              <option value="other">Something it has no name for, like a pouch</option>
            </optgroup>
            <optgroup label="Others">
              <KindOptions
                kinds={kinds.filter((kind) => kind.portable && !FIRST.includes(kind.name))}
              />
            </optgroup>
          </select>
        </Field>
        <Field label="Situation">
          <select
            className={inputStyle}
            value={situation}
            disabled={counting}
            onChange={(event) => setSituation(event.target.value)}
          >
            {(known?.situations ?? [situation]).map((name) => (
              <option key={name} value={name}>
                {name.charAt(0).toUpperCase() + name.slice(1)}
              </option>
            ))}
          </select>
        </Field>
        {counting ? (
          <div>
            <p role="timer" className="text-2xl font-semibold tabular-nums">
              {stage.at === "ready" ? "Get ready: " : "Counting: "}
              {Math.max(0, Math.ceil((stage.until - now) / 1000))}
            </p>
            <Button className="mt-2" onClick={() => setStage({ at: "idle" })}>
              Cancel
            </Button>
          </div>
        ) : (
          <Button look="primary" disabled={!ready} onClick={begin}>
            {stage.at === "done" ? "Test again" : "Start test"}
          </Button>
        )}
        {!ready && !counting && stage.at !== "done" && (
          <p className="text-sm text-muted">Start inspecting first.</p>
        )}
      </div>
      {stage.at === "done" && known && (
        <Outcome
          trial={stage.trial}
          known={known}
          onDone={() => setStage({ at: "idle" })}
        />
      )}
      {known && feedback && (
        <Progress
          entries={feedback.entries}
          known={known}
          onChoose={(name, where) => {
            if (counting) return;
            setObject(name);
            setSituation(where);
          }}
        />
      )}
    </section>
  );
}

function Outcome({ trial, known, onDone }: { trial: Trial; known: Kinds; onDone: () => void }) {
  const [proposal, setProposal] = useState<Proposal>(() => trial.proposal());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const { kinds } = known;

  async function save() {
    setBusy(true);
    setError(null);
    try {
      const { verdict, predicted, expected, details } = proposal;
      await addFeedback({ verdict, predicted, expected, details });
      onDone();
    } catch (problem) {
      setError(problem);
    } finally {
      setBusy(false);
    }
  }

  // Of what was wrongly shown, it is for them to say which it was about
  const wrong = proposal.verdict === "incorrect" && proposal.predicted !== trial.expected;
  return (
    <div className="mt-4 border-t border-line pt-4 text-sm" data-testid="outcome">
      <h3 className="font-semibold">What was recognised</h3>
      {trial.names.length === 0 ? (
        <p className="mt-1">Nothing was shown.</p>
      ) : (
        <ul className="mt-1 space-y-0.5">
          {trial.names.map(({ name, share, after, numbers }) => (
            <li key={name}>
              {titleOf(kinds, name)}: {Math.round(share * 100)}% of the time, from{" "}
              {after.toFixed(1)} s{numbers > 1 && `, under ${numbers} numbers`}
            </li>
          ))}
        </ul>
      )}
      {trial.expected !== "nothing" && trial.expected !== "other" && (
        <p className="mt-1 text-muted">
          The detector itself gave it the right name in {Math.round(trial.detections * 100)}% of{" "}
          {trial.answers} pictures.
        </p>
      )}
      {trial.actions.length > 0 && (
        <p className="mt-1 text-muted">Said of somebody meanwhile: {trial.actions.join("; ")}.</p>
      )}
      <div className="mt-3 space-y-3">
        <Field label="So what came of it?">
          <select
            className={inputStyle}
            value={proposal.outcome}
            onChange={(event) => setProposal(trial.as(event.target.value))}
          >
            {known.outcomes.map((name) => (
              <option key={name} value={name}>
                {name.charAt(0).toUpperCase() + name.slice(1)}
              </option>
            ))}
          </select>
        </Field>
        {wrong && (
          <Field label="It was taken for">
            <select
              className={inputStyle}
              value={proposal.predicted ?? ""}
              onChange={(event) => setProposal({ ...proposal, predicted: event.target.value })}
            >
              <option value="">Choose…</option>
              <KindOptions kinds={kinds} except={trial.expected} />
            </select>
          </Field>
        )}
        <div className="flex gap-2">
          <Button
            look="primary"
            disabled={busy || (proposal.verdict === "incorrect" && !proposal.predicted)}
            onClick={() => void save()}
          >
            Keep this result
          </Button>
          <Button disabled={busy} onClick={onDone}>
            Discard
          </Button>
        </div>
      </div>
      <ErrorNote error={error} />
    </div>
  );
}

/** Which of the tests have been done, with the latest result of each. */
function Progress({
  entries,
  known,
  onChoose,
}: {
  entries: FeedbackEntry[];
  known: Kinds;
  onChoose: (object: string, situation: string) => void;
}) {
  const { kinds, situations } = known;
  const latest = new Map<string, FeedbackEntry>();
  for (const entry of entries) {
    const { situation } = entry.details;
    if (!situation) continue;
    // Still shown once taken away: nothing was expected then, but it was of what is shown
    const nothing = entry.expected === "nothing" && !NOTHING_THERE.includes(situation);
    const key = `${nothing ? entry.predicted : entry.expected} ${situation}`;
    if (!latest.has(key)) latest.set(key, entry); // they come latest first
  }
  if (latest.size === 0) return null;
  const withObject = situations.filter((name) => !NOTHING_THERE.includes(name));
  const cell = (object: string, title: string, situation: string) => {
    const outcome = latest.get(`${object} ${situation}`)?.details.outcome;
    const [mark, colour] = outcome ? (MARKS[outcome] ?? ["?", ""]) : ["·", "text-muted"];
    const words = `${title}, ${situation}: ${outcome ?? "not tried"}`;
    return (
      <button
        type="button"
        title={words}
        aria-label={words}
        className={`grid size-6 place-items-center rounded-sm hover:bg-page ${colour}`}
        onClick={() => onChoose(object, situation)}
      >
        {mark}
      </button>
    );
  };
  return (
    <div className="mt-4 border-t border-line pt-4 text-sm">
      <h3 className="font-semibold">Done so far</h3>
      <p className="mt-1 text-xs text-muted">
        Choose a mark to do that test. ✓ right, ~ lost, ! said to be held, – not shown, ✗ wrong name.
      </p>
      <ul className="mt-2 space-y-1" data-testid="progress">
        {FIRST.map((name) => (
          <li key={name} className="flex items-center justify-between gap-2">
            <span className="truncate">{titleOf(kinds, name)}</span>
            <span className="flex">
              {withObject.map((situation) => (
                <span key={situation}>{cell(name, titleOf(kinds, name), situation)}</span>
              ))}
            </span>
          </li>
        ))}
        <li className="flex items-center justify-between gap-2">
          <span>Nothing there</span>
          <span className="flex">
            {NOTHING_THERE.map((situation) => (
              <span key={situation}>{cell("nothing", "Nothing there", situation)}</span>
            ))}
          </span>
        </li>
      </ul>
    </div>
  );
}
