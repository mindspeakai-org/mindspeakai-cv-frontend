import { useEffect, useRef, useState } from "react";
import { detectorName, type Observation, type PartCosts } from "@/lib/scene";
import type { CameraFormat } from "@/lib/use-camera";
import type { Pace, Sending } from "@/lib/use-monitor";

const ms = (value: number | null | undefined) => (value == null ? "–" : `${Math.round(value)} ms`);
const rate = (value: number | null | undefined) =>
  value == null ? "–" : `${value.toFixed(1)} a second`;
const pixels = (size: readonly (number | null)[]) =>
  size.some((side) => side === null) ? "–" : size.join(" × ");

/** What becomes of a picture on its way, and how long each part of it takes. */
export function Performance({
  seen,
  captured,
  format,
  sending,
  pace,
  costs,
  looks,
}: {
  seen: Observation | null;
  captured: number | null;
  format: CameraFormat | null;
  sending: Sending | null;
  pace: Pace;
  costs: PartCosts;
  looks: number;
}) {
  const crops = seen?.inspection?.crops ?? [];
  const detector = seen?.inspection?.detector;
  const [lastLook, setLastLook] = useState<number | null>(null);
  if (crops.length > 0 && crops[0].ms !== lastLook) setLastLook(crops[0].ms);
  if (!seen && lastLook !== null) setLastLook(null);
  const parts: [string, [string, string][]][] = [
    [
      "Speed",
      [
        ["Camera gives", rate(captured)],
        ["Sent", rate(sending?.sentRate)],
        ["Analysed", rate(pace.rate)],
        ["From picture to answer", ms(sending?.latency)],
        ["Age of what is shown", ""],
      ],
    ],
    [
      "Time spent on a picture",
      [
        ["Preparing it, in the browser", ms(sending?.encoding)],
        ["There, analysing, and back", ms(sending?.wire)],
        ["Detector, whole picture", ms(seen?.metrics.inference_ms)],
        ["Detector, one closer look", ms(lastLook)],
        ["Closer looks, on average", ms(seen ? costs.closer_ms : null)],
        ["Extra detector runs so far", String(looks)],
      ],
    ],
    [
      "Picture",
      [
        ["Asked of the camera", format ? pixels(format.asked) : "–"],
        [
          "Camera gives",
          format
            ? `${pixels([format.width, format.height])}${
                format.frameRate ? `, ${Math.round(format.frameRate)} a second` : ""
              }`
            : "–",
        ],
        ["Before shrinking", sending ? pixels(sending.source) : "–"],
        [
          "Sent",
          sending ? `${pixels(sending.sent)}, ${Math.round(sending.bytes / 1000)} kB` : "–",
        ],
        ["JPEG quality", sending ? sending.quality.toFixed(1) : "–"],
        ["Detector", detector ? detectorName(detector.model) : "–"],
        [
          "The detector is given",
          detector ? `${detector.input_size} × ${detector.input_size}` : "–",
        ],
      ],
    ],
  ];
  return (
    <section data-testid="performance">
      <h2 className="font-semibold">Performance</h2>
      {parts.map(([title, rows]) => (
        <div key={title} className="mt-3">
          <h3 className="text-xs font-semibold text-muted">{title}</h3>
          <dl className="mt-1 space-y-1 text-sm">
            {rows.map(([name, value]) => (
              <div key={name} className="flex justify-between gap-3">
                <dt className="text-muted">{name}</dt>
                <dd className="text-right tabular-nums">
                  {value || <Age since={seen ? (sending?.takenAt ?? null) : null} />}
                </dd>
              </div>
            ))}
          </dl>
        </div>
      ))}
      <p className="mt-3 text-xs text-muted">
        Whatever its shape, a picture is squeezed into the detector&apos;s square. A closer look
        gives it only the part round a hand, so that is shrunk less, or not at all.
      </p>
    </section>
  );
}

/** How long ago the picture was taken that the boxes are about. It goes on growing. */
function Age({ since }: { since: number | null }) {
  const [age, setAge] = useState<number | null>(null);
  const latest = useRef(since);
  useEffect(() => {
    latest.current = since;
  }, [since]);
  // Not started again with each answer: they may come faster than it ticks
  useEffect(() => {
    const timer = setInterval(
      () => setAge(latest.current === null ? null : performance.now() - latest.current),
      250,
    );
    return () => clearInterval(timer);
  }, []);
  return <>{ms(age)}</>;
}
