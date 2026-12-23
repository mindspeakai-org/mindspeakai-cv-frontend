"use client";

import Link from "next/link";
import { useState } from "react";
import { Button, ErrorNote, PageTitle } from "@/components/ui";
import { ActivitiesInMonitor } from "./activities";
import { Styles } from "./styles";
import { trainModel, useActivities, useModel, type Report } from "@/lib/api";
import {
  activatePostureModel,
  evaluatePostureModel,
  rollbackPostureModel,
  trainPostureModel,
  usePostureModels,
  type Evaluation,
} from "@/lib/household";

export default function Train() {
  const { data: model, error: loadError } = useModel();
  const [error, setError] = useState<unknown>(null);

  return (
    <>
      <PageTitle hint="Teaches the model from every clip marked as used. Train again after adding or removing clips.">
        Train
      </PageTitle>

      <div className="flex flex-wrap items-center gap-4">
        <Button
          look="primary"
          disabled={!model || model.training}
          onClick={() => {
            setError(null);
            trainModel().catch(setError);
          }}
        >
          {model?.training ? "Training…" : model?.report ? "Train again" : "Train the model"}
        </Button>
        {model?.trained_at && (
          <p className="text-sm text-muted">
            Last trained{" "}
            {new Date(model.trained_at).toLocaleString([], {
              dateStyle: "medium",
              timeStyle: "short",
            })}
            {model.out_of_date && (
              <span className="text-warn">. Clips have changed since then.</span>
            )}
          </p>
        )}
      </div>
      <ErrorNote error={error ?? loadError ?? (model?.training ? null : model?.error)} />

      {model?.report && <Results report={model.report} />}
      {model?.styles && <Styles styles={model.styles} />}

      <ActivitiesInMonitor training={model?.training ?? false} />
      <PostureModelSection />
    </>
  );
}

function PostureModelSection() {
  const { data, error: loadError } = usePostureModels();
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);

  async function run(action: () => Promise<unknown>) {
    setBusy(true);
    setError(null);
    try {
      await action();
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="mt-10 max-w-4xl border-t border-line pt-8" aria-label="Household posture models">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-lg font-semibold">Household posture model</h2>
          <p className="mt-0.5 text-sm text-muted">
            Reads postures on the Monitor page. Train it on your labelled footage, test it on
            footage you kept back, then activate it. It takes effect the next time monitoring starts.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button
            look="primary"
            disabled={!data || data.training.running || data.evaluation.running || busy}
            onClick={() => void run(() => trainPostureModel(false))}
          >
            {data?.training.running ? "Training posture model…" : "Train posture model"}
          </Button>
          <Button
            disabled={!data || busy}
            onClick={() => void run(() => rollbackPostureModel())}
          >
            Roll back to the previous one
          </Button>
        </div>
      </div>

      <ErrorNote error={error ?? loadError ?? data?.training.error ?? data?.evaluation.error} />

      {data && (
        <div className="mt-4 overflow-x-auto rounded-md border border-line bg-panel">
          <table className="w-full text-xs">
            <thead>
              <tr className="border-b border-line text-left text-muted">
                <th className="px-3 py-2">Version</th>
                <th className="px-3 py-2">Model</th>
                <th className="px-3 py-2">Features</th>
                <th className="px-3 py-2">Macro F1 in training</th>
                <th className="px-3 py-2">Acc (known)</th>
                <th className="px-3 py-2">Unknown</th>
                <th className="px-3 py-2">Checks</th>
                <th className="px-3 py-2 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {data.versions.map((v) => (
                <tr key={v.version_id}>
                  <td className="px-3 py-2 font-medium">
                    {v.version_id}
                    {v.active && (
                      <span className="ml-2 rounded bg-accent/20 px-1.5 py-0.5 text-[10px] text-accent">
                        active
                      </span>
                    )}
                    {v.affected_by_deletion && (
                      <span className="ml-2 rounded bg-bad/15 px-1.5 py-0.5 text-[10px] text-bad">
                        data deleted
                      </span>
                    )}
                  </td>
                  <td className="px-3 py-2">{v.selected_model}</td>
                  <td className="px-3 py-2 tabular-nums">v{v.feature_version}</td>
                  <td className="px-3 py-2 tabular-nums">
                    {v.metrics ? `${(v.metrics.macro_f1 * 100).toFixed(1)}%` : "baseline"}
                  </td>
                  <td className="px-3 py-2 tabular-nums">
                    {v.metrics ? `${(v.metrics.accuracy_when_known * 100).toFixed(1)}%` : "—"}
                  </td>
                  <td className="px-3 py-2 tabular-nums">
                    {v.metrics ? `${(v.metrics.unknown * 100).toFixed(1)}%` : "—"}
                  </td>
                  <td className="px-3 py-2">
                    <span className={v.gates.passed ? "text-accent" : "text-warn"}>
                      {v.gates.passed ? "Passed" : "Not good enough to use"}
                    </span>
                    {v.gates.checks
                      .filter((check) => !check.passed)
                      .map((check) => (
                        <p key={check.name} className="text-muted">
                          {check.name.replaceAll("_", " ")}: {check.detail}
                        </p>
                      ))}
                  </td>
                  <td className="space-x-3 whitespace-nowrap px-3 py-2 text-right">
                    <button
                      type="button"
                      className="text-accent underline disabled:opacity-50"
                      disabled={busy || data.training.running || data.evaluation.running}
                      onClick={() => void run(() => evaluatePostureModel(v.version_id))}
                    >
                      Test
                    </button>
                    {!v.active && v.gates.passed && !v.affected_by_deletion && (
                      <button
                        type="button"
                        className="text-accent underline disabled:opacity-50"
                        disabled={busy}
                        onClick={() => void run(() => activatePostureModel(v.version_id, false))}
                      >
                        Activate
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {data?.evaluation.running && (
        <p role="status" className="mt-4 text-sm">
          Testing {data.evaluation.version_id}: {data.evaluation.done} of {data.evaluation.total}{" "}
          recordings done…
        </p>
      )}
      {data && data.evaluations.length > 0 && <Tested found={data.evaluations[0]} />}
    </section>
  );
}

const WHO = {
  new_people: "None of the people in it are in the model's training footage.",
  same_people:
    "It shows the same people as the training footage, on another occasion. It says nothing about how the model does with anyone else.",
  some_same_people: "Some of the people in it are also in the training footage.",
};

/** The latest test. The shipped model is always tested beside one's own, on the same footage. */
function Tested({ found }: { found: Evaluation }) {
  const share = (value: number | null | undefined) =>
    value === null || value === undefined ? "Not tested" : `${(value * 100).toFixed(1)}%`;
  const models = Object.entries(found.models);
  const postures = [
    ...new Set(models.flatMap(([, model]) => Object.keys(model.posture?.per_class ?? {}))),
  ];
  const rows: [string, (model: Evaluation["models"][string]) => string][] = [
    ["Macro F1, all postures", (m) => share(m.posture?.macro_f1)],
    ...postures.map(
      (name) =>
        [`F1, ${name}`, (m: Evaluation["models"][string]) => share(m.posture?.per_class[name]?.f1)] as [
          string,
          (model: Evaluation["models"][string]) => string,
        ],
    ),
    ["Posture not known or person missed", (m) => share(m.posture?.unknown)],
    ["Someone there, and shown", (m) => share(m.presence_recall)],
    ["Nobody there, but someone shown", (m) => share(m.false_presence)],
  ];
  return (
    <div className="mt-6" aria-label="Test on kept-back footage" role="region">
      <h3 className="font-semibold">Test on kept-back footage</h3>
      <p className="mt-1 max-w-prose text-sm text-muted">
        {found.recordings} recordings from {found.sessions}{" "}
        {found.sessions === 1 ? "occasion" : "occasions"}, {found.labelled_seconds.toFixed(0)}{" "}
        labelled seconds, played as the Monitor page would see them. {WHO[found.independence]}
        {found.unclear_seconds > 0 &&
          ` ${found.unclear_seconds.toFixed(0)} seconds were left out: several people were in view and the label had no box.`}
        {found.models_tried > 1 &&
          ` ${found.models_tried} of your models have now been tested on it. The more you try, the more the best score owes to luck, so record new test footage.`}
      </p>
      <div className="mt-3 overflow-x-auto rounded-md border border-line bg-panel">
        <table className="w-full text-xs tabular-nums">
          <thead>
            <tr className="border-b border-line text-left text-muted">
              <th className="px-3 py-2">Measure</th>
              {models.map(([name]) => (
                <th key={name} className="px-3 py-2">
                  {name}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {rows.map(([title, value]) => (
              <tr key={title}>
                <th className="px-3 py-2 text-left font-medium">{title}</th>
                {models.map(([name, model]) => (
                  <td key={name} className="px-3 py-2">
                    {value(model)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function Results({ report }: { report: Report }) {
  return (
    <section className="mt-8 max-w-4xl" aria-label="Results">
      <dl className="grid gap-x-10 gap-y-5 sm:grid-cols-2">
        <div>
          <dt className="text-sm text-muted">Activities recognised</dt>
          <dd className="mt-1 text-3xl font-semibold tabular-nums">
            {report.recognised} of {report.activities}
          </dd>
        </div>
        <div>
          <dt className="text-sm text-muted">Background mistaken for an activity</dt>
          <dd className="mt-1 text-3xl font-semibold tabular-nums">
            {report.backgrounds ? `${report.false_alarms} of ${report.backgrounds}` : "Not tested"}
          </dd>
        </div>
      </dl>
      <p className="mt-4 max-w-prose text-sm text-muted">
        {report.tested_on === "new sessions"
          ? "Measured on sessions left out of training, so it's a fair guide to how it will do on another day."
          : "Measured on clips left out of training, but from sessions the model had seen. Expect it to do worse on another day."}
      </p>

      {report.warnings.length > 0 && (
        <ul className="mt-4 max-w-prose list-disc space-y-1 pl-5 text-sm text-warn">
          {report.warnings.map((warning) => (
            <li key={warning}>{warning}.</li>
          ))}
        </ul>
      )}

      <h2 className="mt-8 font-semibold">What each clip was recognised as</h2>
      <Confusion report={report} />
      <p className="mt-4 text-sm">
        <Link href="/live" className="text-accent underline">
          Try it live
        </Link>
      </p>
    </section>
  );
}

function Confusion({ report }: { report: Report }) {
  const { data: activities } = useActivities();
  const background = new Set(activities?.filter((a) => a.kind === "background").map((a) => a.name));
  const columns = [...report.labels, "unsure"];

  return (
    <div className="mt-3 overflow-x-auto rounded-md border border-line bg-panel">
      <table className="w-full text-sm tabular-nums">
        <thead>
          <tr className="border-b border-line text-left">
            <th className="px-4 py-3 font-medium text-muted">Recorded as</th>
            {columns.map((name) => (
              <th key={name} className="px-4 py-3 text-right font-medium">
                {name === "unsure" ? "Not sure" : name}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-line">
          {report.labels.map((actual) => (
            <tr key={actual}>
              <th className="px-4 py-3 text-left font-medium">{actual}</th>
              {columns.map((said) => {
                const count = report.confusion[actual][said];
                const right = said === actual;
                // Naming the wrong activity is the mistake that matters.
                const wrong = !right && said !== "unsure" && !background.has(said);
                const tone = !count
                  ? "text-muted"
                  : right
                    ? "bg-accent/15"
                    : wrong
                      ? "text-bad"
                      : "";
                return (
                  <td key={said} className={`px-4 py-3 text-right ${tone}`}>
                    {count}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
