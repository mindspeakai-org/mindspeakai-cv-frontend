"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { ErrorNote, PageTitle } from "@/components/ui";
import { useModel, type LiveReply } from "@/lib/api";
import { drawFrame } from "@/lib/skeleton";
import { useCamera } from "@/lib/use-camera";
import { useLive } from "@/lib/use-live";

const HISTORY = 8;

export default function Live() {
  const { data: model, error: modelError } = useModel();
  return (
    <>
      <PageTitle hint="Do one of the activities you recorded. Camera frames are checked on this computer and not saved.">
        Live
      </PageTitle>
      <ErrorNote error={modelError} />
      {model && !model.report && (
        <p className="text-sm">
          There is no trained model yet.{" "}
          <Link href="/train" className="text-accent underline">
            Train one first
          </Link>
          .
        </p>
      )}
      {model?.report && <Camera cutoff={model.report.cutoff} />}
    </>
  );
}

type Seen = { what: string; at: Date };

function Camera({ cutoff }: { cutoff: number }) {
  const camera = useCamera();
  const video = useRef<HTMLVideoElement>(null);
  const overlay = useRef<HTMLCanvasElement>(null);
  const { reply, error } = useLive(video, camera.stream !== null);
  const [history, setHistory] = useState<Seen[]>([]);
  const [previous, setPrevious] = useState<string | null>(null);

  // Note each activity as it starts.
  const activity = reply?.activity ?? null;
  if (activity !== previous) {
    setPrevious(activity);
    if (activity) {
      const what = reply?.person ? `${reply.person.name}, ${activity}` : activity;
      setHistory([{ what, at: new Date() }, ...history].slice(0, HISTORY));
    }
  }

  useEffect(() => {
    if (video.current) video.current.srcObject = camera.stream;
  }, [camera.stream]);

  useEffect(() => {
    const canvas = overlay.current;
    if (!canvas) return;
    const landmarks = reply?.landmarks ?? { pose: null, left_hand: null, right_hand: null };
    if (reply && canvas.width !== reply.landmarks.width) {
      canvas.width = reply.landmarks.width;
      canvas.height = reply.landmarks.height;
    }
    drawFrame(canvas, landmarks);
  }, [reply]);

  return (
    <div className="grid gap-6 lg:grid-cols-[1fr_18rem]">
      <div>
        <div className="relative aspect-video overflow-hidden rounded-md bg-black">
          <video
            ref={video}
            autoPlay
            muted
            playsInline
            aria-label="Camera"
            className="size-full -scale-x-100 object-contain"
          />
          <canvas
            ref={overlay}
            className="absolute inset-0 size-full -scale-x-100 object-contain"
            aria-hidden
          />
          {!camera.stream && (
            <p className="absolute inset-0 grid place-items-center p-6 text-center text-white">
              {camera.error ?? "Starting the camera…"}
            </p>
          )}
        </div>
        <p
          role="status"
          className={`mt-4 text-4xl font-semibold tracking-tight ${activity ? "text-accent" : "text-muted"}`}
        >
          {describe(reply)}
        </p>
        {reply && reply.status !== "nobody" && (
          <dl className="mt-4 flex flex-wrap gap-x-12 gap-y-3">
            <div>
              <dt className="text-sm text-muted">Face</dt>
              <dd className="text-xl font-medium">{whoseFace(reply)}</dd>
            </div>
            <div>
              <dt className="text-sm text-muted">Moves like</dt>
              <dd className="text-xl font-medium">{whoseStyle(reply)}</dd>
            </div>
          </dl>
        )}
        <ErrorNote error={error} />
      </div>

      <div className="space-y-8">
        <section>
          <h2 className="font-semibold">Closest matches</h2>
          <p className="mt-1 text-sm text-muted">
            Names an activity once it stays above {Math.round(cutoff * 100)}%.
          </p>
          <Scores reply={reply} />
        </section>
        <section>
          <h2 className="font-semibold">Recognised</h2>
          {history.length === 0 && <p className="mt-2 text-sm text-muted">Nothing yet.</p>}
          <ol className="mt-2 space-y-1.5 text-sm">
            {history.map((seen) => (
              <li key={seen.at.getTime()} className="flex justify-between gap-3">
                <span className="truncate">{seen.what}</span>
                <span className="shrink-0 tabular-nums text-muted">
                  {seen.at.toLocaleTimeString()}
                </span>
              </li>
            ))}
          </ol>
        </section>
      </div>
    </div>
  );
}

function describe(reply: LiveReply | null): string {
  switch (reply?.status) {
    case undefined:
      return "Connecting…";
    case "nobody":
      return "Nobody in view";
    case "warming_up":
      return "Watching…";
    case "nothing":
      return "No activity";
    case "unsure":
      return "Not sure";
    case "activity":
      return reply.activity ?? "";
  }
}

function whoseFace(reply: LiveReply): string {
  if (reply.person) return reply.person.name;
  return reply.stranger ? "Not enrolled" : "Not seen yet";
}

function whoseStyle(reply: LiveReply): string {
  if (!reply.activity) return "Waiting for an activity";
  if (reply.style?.person) return reply.style.person.name;
  if (reply.style?.unsure) return "Nobody in particular";
  return reply.style ? "Watching…" : "No styles learned for this";
}

function Scores({ reply }: { reply: LiveReply | null }) {
  if (!reply?.scores) return <p className="mt-2 text-sm text-muted">Waiting for movement.</p>;
  const scores = Object.entries(reply.scores).sort(([a], [b]) => a.localeCompare(b));
  return (
    <>
      <ul className="mt-3 space-y-3 text-sm">
        {scores.map(([name, score]) => (
          <li key={name}>
            <span className="flex justify-between gap-3">
              <span className="truncate">{name}</span>
              <span className="tabular-nums text-muted">{Math.round(score * 100)}%</span>
            </span>
            <span className="mt-1 block h-1.5 rounded-full bg-line">
              <span
                className="block h-full rounded-full bg-accent"
                style={{ width: `${score * 100}%` }}
              />
            </span>
          </li>
        ))}
      </ul>
      {reply.familiar === false && (
        <p className="mt-3 text-sm text-warn">This movement is unlike anything recorded.</p>
      )}
    </>
  );
}
