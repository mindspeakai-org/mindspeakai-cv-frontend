"use client";

import { useEffect, useRef, useState } from "react";
import { CameraView } from "@/components/camera-view";
import { Button, ErrorNote, Field, PageTitle, inputStyle } from "@/components/ui";
import { useDiagnostics } from "@/lib/api";
import { downloadReport, judgeCamera, type CameraReading } from "@/lib/diagnostics";
import { useCamera } from "@/lib/use-camera";

export default function Check() {
  const [reading, setReading] = useState<CameraReading | null>(null);
  return (
    <>
      <PageTitle hint="Whether the camera and this computer are ready, and how to fix what isn't.">
        Check
      </PageTitle>
      <div className="grid gap-8 lg:grid-cols-2">
        <CameraCheck reading={reading} onReading={setReading} />
        <ComputerCheck reading={reading} />
      </div>
    </>
  );
}

function CameraCheck({
  reading,
  onReading,
}: {
  reading: CameraReading | null;
  onReading: (reading: CameraReading | null) => void;
}) {
  const [deviceId, setDeviceId] = useState<string>();
  const camera = useCamera({ deviceId });
  const video = useRef<HTMLVideoElement>(null);
  const { stream } = camera;

  // Measured from the pictures themselves: what a camera says it can do is often more.
  useEffect(() => {
    const element = video.current;
    if (!element || !stream) return;
    const canvas = document.createElement("canvas");
    canvas.width = 32;
    canvas.height = 18;
    const context = canvas.getContext("2d", { willReadFrequently: true });
    let frames = 0;
    let since = performance.now();
    let waiting = element.requestVideoFrameCallback(count);
    function count() {
      frames++;
      waiting = element!.requestVideoFrameCallback(count);
    }
    const timer = setInterval(() => {
      const now = performance.now();
      const fps = (frames * 1000) / (now - since);
      frames = 0;
      since = now;
      if (!context || !element.videoWidth) return;
      context.drawImage(element, 0, 0, canvas.width, canvas.height);
      const { data } = context.getImageData(0, 0, canvas.width, canvas.height);
      let light = 0;
      for (let i = 0; i < data.length; i += 4)
        light += 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
      onReading({
        width: element.videoWidth,
        height: element.videoHeight,
        fps: Math.round(fps),
        brightness: Math.round(light / (data.length / 4)),
      });
    }, 2000);
    return () => {
      clearInterval(timer);
      element.cancelVideoFrameCallback(waiting);
      onReading(null);
    };
  }, [stream, onReading]);

  return (
    <section aria-label="Camera" className="space-y-4">
      <h2 className="font-semibold">Camera</h2>
      <CameraView camera={camera} video={video} />
      {camera.devices.length > 1 && (
        <Field label="Camera to use">
          <select
            className={inputStyle}
            value={deviceId ?? ""}
            onChange={(e) => setDeviceId(e.target.value || undefined)}
          >
            <option value="">The browser&apos;s choice</option>
            {camera.devices.map((device) => (
              <option key={device.id} value={device.id}>
                {device.label}
              </option>
            ))}
          </select>
        </Field>
      )}
      {!stream && camera.error && <Button onClick={camera.retry}>Try again</Button>}
      {stream && !reading && <p className="text-sm text-muted">Measuring…</p>}
      {reading && (
        <ul className="space-y-1.5 text-sm">
          {judgeCamera(reading).map(({ ok, text }) => (
            <Line key={text} ok={ok} name={text} />
          ))}
          <li className="text-muted">
            Stand where you will be recorded. Your head and feet should both be in the picture.
          </li>
        </ul>
      )}
    </section>
  );
}

function ComputerCheck({ reading }: { reading: CameraReading | null }) {
  const { data, error, isValidating, mutate } = useDiagnostics();
  return (
    <section aria-label="Computer" className="space-y-4">
      <h2 className="font-semibold">Computer</h2>
      <ErrorNote error={error} />
      {!data && !error && <p className="text-sm text-muted">Checking…</p>}
      {data && (
        <ul className="space-y-1.5 text-sm">
          {data.checks.map((check) => (
            <Line key={check.name} {...check} />
          ))}
          <Line
            ok={data.database.sound}
            name="saved data"
            detail={
              data.database.sound
                ? `${data.database.megabytes} MB`
                : "damaged: stop the program and put back a copy of backend/data"
            }
          />
        </ul>
      )}
      <Button disabled={isValidating} onClick={() => void mutate()}>
        {isValidating ? "Checking…" : "Check again"}
      </Button>

      <div className="border-t border-line pt-4">
        <h3 className="text-sm font-semibold">Report</h3>
        <p className="mt-1 max-w-prose text-sm text-muted">
          A file to send when you ask for help. It has versions, settings, counts and timings. It
          has no pictures, faces, body points, names or notes.
        </p>
        <Button
          look="primary"
          className="mt-3"
          disabled={!data || isValidating}
          onClick={() => data && downloadReport(data, reading)}
        >
          Download the report
        </Button>
      </div>
    </section>
  );
}

function Line({
  ok,
  needed = true,
  name,
  detail,
}: {
  ok: boolean;
  needed?: boolean;
  name: string;
  detail?: string;
}) {
  const [word, tone] = ok
    ? ["OK", "text-accent"]
    : needed
      ? ["Problem", "text-bad"]
      : ["Note", "text-warn"];
  return (
    <li className="flex gap-3">
      <span className={`w-16 shrink-0 font-medium ${tone}`}>{word}</span>
      <span className="min-w-0 break-words">
        {name}
        {detail && <span className="text-muted"> · {detail}</span>}
      </span>
    </li>
  );
}
