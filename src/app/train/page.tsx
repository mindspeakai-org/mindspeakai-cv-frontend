"use client";

import Link from "next/link";
import { useState } from "react";
import { Button, ErrorNote, PageTitle } from "@/components/ui";
import { Styles } from "./styles";
import { trainModel, useActivities, useModel, type Report } from "@/lib/api";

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
    </>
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
