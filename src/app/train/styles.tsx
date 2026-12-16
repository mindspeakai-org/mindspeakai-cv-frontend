"use client";

import { usePeople, type ModelStatus, type StyleReport } from "@/lib/api";

/** How well movement alone tells people apart, and how each of them moves. */
export function Styles({ styles }: { styles: NonNullable<ModelStatus["styles"]> }) {
  const { data: people } = usePeople();
  const name = (id: string) => people?.find((p) => String(p.id) === id)?.name ?? "Someone";
  const reports = Object.entries(styles.reports);
  const leftOut = Object.entries(styles.left_out);

  return (
    <section className="mt-12 max-w-4xl" aria-labelledby="styles">
      <h2 id="styles" className="text-xl font-semibold tracking-tight">
        Personal styles
      </h2>
      <p className="mt-1 max-w-prose text-sm text-muted">
        Who did it, judged from movement alone. Faces are not used here.
      </p>

      {reports.map(([activity, report]) => (
        <div key={activity} className="mt-6">
          <h3 className="font-semibold">{activity}</h3>
          <p className="mt-1 text-sm">
            Right person for {report.recognised} of {report.clips} clips, wrong person for{" "}
            {report.mistaken}, not sure for {report.clips - report.recognised - report.mistaken}.{" "}
            {report.tested_on === "new sessions" && (
              <span className="text-muted">Measured on sessions left out of training.</span>
            )}
          </p>
          <p className="mt-1 text-sm">
            {report.copies > 0
              ? `Copying noticed in ${report.copies_caught} of ${report.copies} deliberate copies. `
              : "No deliberate copies recorded yet, so noticing copying is untested. "}
            Natural movement wrongly called copying in {report.accused} of {report.clips}.
          </p>
          {report.warnings.map((warning) => (
            <p key={warning} className="mt-1 max-w-prose text-sm text-warn">
              {warning}.
            </p>
          ))}
          <People report={report} name={name} />
        </div>
      ))}

      {leftOut.length > 0 && (
        <ul className="mt-6 space-y-1 text-sm">
          {leftOut.map(([activity, reason]) => (
            <li key={activity}>
              <span className="font-medium">{activity}:</span>{" "}
              <span className="text-warn">{reason}.</span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function People({ report, name }: { report: StyleReport; name: (id: string) => string }) {
  return (
    <div className="mt-3 overflow-x-auto rounded-md border border-line bg-panel">
      <table className="w-full text-sm tabular-nums">
        <thead>
          <tr className="border-b border-line text-left">
            {[
              "Person",
              "Recognised",
              "Mistaken for",
              "Hand",
              "Movement",
              "Pace",
              "Stroke size",
            ].map((title) => (
              <th key={title} className="whitespace-nowrap px-4 py-3 font-medium text-muted">
                {title}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-line">
          {report.people.map((id) => {
            const row = report.confusion[id];
            const total = Object.values(row).reduce((sum, count) => sum + count, 0);
            const mistaken = report.people.filter((other) => other !== id && row[other] > 0);
            const traits = report.traits[id];
            return (
              <tr key={id}>
                <th className="px-4 py-3 text-left font-medium">{name(id)}</th>
                <td className="whitespace-nowrap px-4 py-3">
                  {row[id]} of {total}
                </td>
                <td className={`px-4 py-3 ${mistaken.length ? "text-bad" : "text-muted"}`}>
                  {mistaken.map((other) => `${name(other)} (${row[other]})`).join(", ") || "Nobody"}
                </td>
                <td className="px-4 py-3 first-letter:uppercase">{traits.hand}</td>
                <td className="whitespace-nowrap px-4 py-3 first-letter:uppercase">
                  {traits.direction}
                </td>
                <td className="whitespace-nowrap px-4 py-3">
                  {traits.strokes_per_second === null
                    ? "Not steady"
                    : `${traits.strokes_per_second} per second`}
                </td>
                <td className="whitespace-nowrap px-4 py-3">
                  {traits.stroke_length.toFixed(1)} shoulder widths
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
