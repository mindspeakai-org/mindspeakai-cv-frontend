"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { Button, ErrorNote, Field, inputStyle, PageTitle } from "@/components/ui";
import { addSession, uploadClip, useActivities, useClips, usePeople, type Clip } from "@/lib/api";
import { beep, recordTake, wait } from "@/lib/recorder";
import { useCamera } from "@/lib/use-camera";

const FIRST_COUNTDOWN = 5; // time to step back from the keyboard
const NEXT_COUNTDOWN = 3;
const SAME_SITTING_MS = 30 * 60 * 1000;

// Only called after a click, never while rendering.
const now = () => Date.now();

type Phase = { name: "idle" } | { name: "countdown"; left: number } | { name: "recording" };
type Take = { key: number; video: Blob; sessionId: number; clipId?: number; error?: string };

export default function Record() {
  const people = usePeople();
  const activities = useActivities();
  const clips = useClips();
  const camera = useCamera();

  const [personId, setPersonId] = useState(0);
  const [activityId, setActivityId] = useState(0);
  const [copyingId, setCopyingId] = useState(0); // 0 means moving naturally
  const [reps, setReps] = useState(10);
  const [seconds, setSeconds] = useState(5);

  const [phase, setPhase] = useState<Phase>({ name: "idle" });
  const [rep, setRep] = useState(0);
  const [takes, setTakes] = useState<Take[]>([]);
  const [error, setError] = useState<unknown>(null);

  const preview = useRef<HTMLVideoElement>(null);
  const run = useRef<AbortController | null>(null);
  const sitting = useRef<{ id: number; key: string; lastUsed: number } | null>(null);

  const running = phase.name !== "idle";
  const unsent = takes.some((take) => !take.clipId);
  const person = people.data?.find((p) => p.id === personId);
  const activity = activities.data?.find((a) => a.id === activityId);

  // Copying only makes sense for an activity, and someone else.
  const others = activity?.kind === "action" ? people.data?.filter((p) => p.id !== personId) : [];
  const copied = others?.find((p) => p.id === copyingId);

  useEffect(() => {
    if (preview.current) preview.current.srcObject = camera.stream;
  }, [camera.stream]);

  useEffect(() => () => run.current?.abort(), []);

  useEffect(() => {
    if (!running && !unsent) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [running, unsent]);

  function update(key: number, changes: Partial<Take>) {
    setTakes((all) => all.map((take) => (take.key === key ? { ...take, ...changes } : take)));
  }

  async function send(take: Take) {
    update(take.key, { error: undefined });
    try {
      const clip = await uploadClip(take.sessionId, take.video);
      update(take.key, { clipId: clip.id, video: new Blob() }); // free the memory
    } catch (problem) {
      update(take.key, { error: (problem as Error).message });
    }
  }

  /** Reuse the session if you record more of the same thing soon after. */
  async function getSession(): Promise<number> {
    const key = `${personId}/${activityId}/${copied?.id ?? 0}`;
    const current = sitting.current;
    if (current?.key === key && now() - current.lastUsed < SAME_SITTING_MS) return current.id;
    const { id } = await addSession(personId, activityId, copied?.id ?? null);
    sitting.current = { id, key, lastUsed: now() };
    setTakes([]);
    return id;
  }

  async function start() {
    if (!camera.stream) return;
    const controller = new AbortController();
    const { signal } = controller;
    const sound = new AudioContext();
    run.current = controller;
    setError(null);
    setRep(1);
    setPhase({ name: "countdown", left: FIRST_COUNTDOWN });
    try {
      const sessionId = await getSession();
      for (let current = 1; current <= reps; current++) {
        setRep(current);
        for (let left = current === 1 ? FIRST_COUNTDOWN : NEXT_COUNTDOWN; left > 0; left--) {
          setPhase({ name: "countdown", left });
          beep(sound, "tick");
          await wait(1000, signal);
        }
        beep(sound, "start");
        setPhase({ name: "recording" });
        const video = await recordTake(camera.stream, seconds, signal);
        beep(sound, "end");
        const take = { key: now(), video, sessionId };
        setTakes((all) => [...all, take]);
        void send(take);
        if (sitting.current) sitting.current.lastUsed = now();
      }
      await new Promise((done) => setTimeout(done, 300)); // let the last beep finish
    } catch (problem) {
      if (!signal.aborted) {
        sitting.current = null;
        setError(problem);
      }
    } finally {
      setPhase({ name: "idle" });
      void sound.close();
    }
  }

  const results = takes.map((take) => ({
    take,
    clip: clips.data?.find((clip) => clip.id === take.clipId),
  }));
  const usable = results.filter(({ clip }) => clip?.accepted).length;
  const failed = takes.filter((take) => take.error);

  return (
    <>
      <PageTitle hint="Face the camera with your head, shoulders and hands in view. Already be doing the activity when a take starts, and keep going until it ends.">
        Record
      </PageTitle>

      <div className="grid gap-6 lg:grid-cols-[1fr_18rem]">
        <div>
          <div className="relative aspect-video overflow-hidden rounded-md bg-black">
            {/* Mirrored on screen only. The recording itself isn't. */}
            <video
              ref={preview}
              autoPlay
              muted
              playsInline
              aria-label="Camera preview"
              className="size-full -scale-x-100 object-contain"
            />
            {!camera.stream && (
              <p className="absolute inset-0 grid place-items-center p-6 text-center text-white">
                {camera.error ?? "Starting the camera…"}
              </p>
            )}
            {phase.name === "countdown" && (
              <p className="absolute inset-0 grid place-items-center bg-black/40 text-[min(16rem,40vw)] font-semibold leading-none tabular-nums text-white">
                {phase.left}
              </p>
            )}
            {phase.name === "recording" && (
              <div className="absolute inset-0 border-8 border-red-500" aria-hidden />
            )}
            {running && (
              <p
                className={`absolute left-5 top-5 rounded px-3 py-1.5 text-2xl font-semibold tabular-nums text-white ${
                  phase.name === "recording" ? "bg-red-700" : "bg-black/70"
                }`}
              >
                {phase.name === "recording" ? "Recording" : "Get ready"}, {rep} of {reps}
              </p>
            )}
          </div>

          {takes.length > 0 && (
            <section className="mt-5" aria-label="Takes in this session">
              <p className="text-sm">
                <span className="font-medium">
                  {usable} of {takes.length} usable in this session.
                </span>{" "}
                <Link href="/clips" className="text-accent underline">
                  Review clips
                </Link>
              </p>
              <ol className="mt-3 flex flex-wrap gap-2">
                {results.map(({ take, clip }, index) => (
                  <li
                    key={take.key}
                    className="rounded border border-line bg-panel px-2.5 py-1.5 text-sm"
                  >
                    <span className="tabular-nums text-muted">{index + 1}</span>{" "}
                    <TakeStatus take={take} clip={clip} />
                  </li>
                ))}
              </ol>
              {failed.length > 0 && (
                <div className="mt-3 flex flex-wrap items-center gap-3">
                  <ErrorNote error={failed[0].error} />
                  <Button onClick={() => failed.forEach(send)}>Upload again</Button>
                </div>
              )}
            </section>
          )}
        </div>

        <form
          className="space-y-4"
          onSubmit={(event) => {
            event.preventDefault();
            void start();
          }}
        >
          <Field label="Person">
            <select
              className={inputStyle}
              value={person ? personId : 0}
              disabled={running}
              onChange={(e) => setPersonId(Number(e.target.value))}
            >
              <option value={0}>Choose a person</option>
              {people.data?.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Activity">
            <select
              className={inputStyle}
              value={activity ? activityId : 0}
              disabled={running}
              onChange={(e) => setActivityId(Number(e.target.value))}
            >
              <option value={0}>Choose an activity</option>
              {activities.data?.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name}
                </option>
              ))}
            </select>
          </Field>
          {person && others && others.length > 0 && (
            <div>
              <Field label="Moving">
                <select
                  className={inputStyle}
                  value={copied?.id ?? 0}
                  disabled={running}
                  onChange={(e) => setCopyingId(Number(e.target.value))}
                >
                  <option value={0}>Naturally</option>
                  {others.map((p) => (
                    <option key={p.id} value={p.id}>
                      Copying {p.name}
                    </option>
                  ))}
                </select>
              </Field>
              {copied && (
                <p className="mt-1.5 text-sm text-muted">
                  {person.name} should imitate how {copied.name} does it. These takes test whether
                  copying is noticed and are never trained on.
                </p>
              )}
            </div>
          )}
          <div className="grid grid-cols-2 gap-3">
            <Field label="Repetitions">
              <input
                type="number"
                className={inputStyle}
                min={1}
                max={50}
                required
                disabled={running}
                value={reps || ""}
                onChange={(e) => setReps(Number(e.target.value))}
              />
            </Field>
            <Field label="Seconds each">
              <input
                type="number"
                className={inputStyle}
                min={2}
                max={30}
                required
                disabled={running}
                value={seconds || ""}
                onChange={(e) => setSeconds(Number(e.target.value))}
              />
            </Field>
          </div>

          {/* Separate keys: otherwise Stop becomes the submit button mid-click and restarts. */}
          {running ? (
            <Button key="stop" className="w-full" onClick={() => run.current?.abort()}>
              Stop
            </Button>
          ) : (
            <Button
              key="start"
              look="primary"
              type="submit"
              className="w-full"
              disabled={!person || !activity || !camera.stream}
            >
              Start recording
            </Button>
          )}
          <ErrorNote error={error ?? people.error ?? activities.error} />
          <p className="text-sm text-muted">
            A high beep starts each take and a low beep ends it. Stopping discards the current take
            and keeps the finished ones.
          </p>
        </form>
      </div>
    </>
  );
}

function TakeStatus({ take, clip }: { take: Take; clip?: Clip }) {
  if (take.error) return <span className="text-bad">Not uploaded</span>;
  if (!take.clipId) return <span className="text-muted">Uploading</span>;
  if (!clip || clip.status === "processing") return <span className="text-muted">Checking</span>;
  if (clip.status === "failed") return <span className="text-bad">Failed</span>;
  if (clip.accepted) return <span className="text-accent">Usable</span>;
  return <span className="text-warn">{clip.quality?.problems[0] ?? "Not used"}</span>;
}
