"use client";

import { useEffect, useRef, useState } from "react";
import { CameraView } from "@/components/camera-view";
import { Button, ErrorNote } from "@/components/ui";
import { enrolFace, type FaceSamples, type Person } from "@/lib/api";
import { describeSamples } from "@/lib/human";
import { photosFrom, toPhoto } from "@/lib/photos";
import { wait } from "@/lib/recorder";
import { useCamera } from "@/lib/use-camera";

const STEPS: { say: string; photos: number }[] = [
  { say: "Look straight at the camera", photos: 4 },
  { say: "Turn your head a little to your left", photos: 3 },
  { say: "Now a little to your right", photos: 3 },
  { say: "Lift your chin a little", photos: 2 },
  { say: "Lower your chin a little", photos: 2 },
];
const PHOTOS = STEPS.reduce((sum, step) => sum + step.photos, 0);
const MOVE_MS = 1600; // to follow each instruction
const GAP_MS = 350;
const MOST = 20; // photos the backend takes at once

/** Takes photos of a face from several sides, or takes them from files, to be measured. */
export function EnrolFace({ person, onDone }: { person: Person; onDone: () => void }) {
  const camera = useCamera();
  const video = useRef<HTMLVideoElement>(null);
  const run = useRef<AbortController | null>(null);
  const [doing, setDoing] = useState<string | null>(null); // null when not running
  const [taken, setTaken] = useState(0);
  const [add, setAdd] = useState(person.has_face);
  const [saved, setSaved] = useState<FaceSamples | null>(null);
  const [error, setError] = useState<unknown>(null);

  useEffect(() => () => run.current?.abort(), []);

  async function learn(take: (signal: AbortSignal) => Promise<Blob[]>) {
    const controller = new AbortController();
    run.current = controller;
    setError(null);
    setSaved(null);
    setTaken(0);
    try {
      const photos = await take(controller.signal);
      controller.signal.throwIfAborted();
      setDoing("Checking…");
      setSaved(await enrolFace(person.id, photos, add && person.has_face));
      setAdd(true);
    } catch (problem) {
      if (!controller.signal.aborted) setError(problem);
    } finally {
      setDoing(null);
    }
  }

  async function scan(signal: AbortSignal) {
    const photos: Blob[] = [];
    for (const step of STEPS) {
      setDoing(step.say);
      await wait(MOVE_MS, signal);
      for (let i = 0; i < step.photos; i++) {
        const source = video.current;
        if (!source?.videoWidth) throw new Error("The camera stopped. Try again.");
        photos.push(await toPhoto(source, source.videoWidth, source.videoHeight));
        setTaken(photos.length);
        await wait(GAP_MS, signal);
      }
    }
    return photos;
  }

  async function read(files: File[], signal: AbortSignal) {
    setDoing("Reading the files…");
    const photos = await photosFrom(files, signal);
    if (photos.length > MOST)
      throw new Error(`Choose at most ${MOST} photos, or one video, at a time.`);
    return photos;
  }

  const busy = doing !== null;
  return (
    <div className="mt-4 grid max-w-3xl gap-5 sm:grid-cols-[1fr_15rem]">
      <div>
        <CameraView camera={camera} video={video} busy={busy} />
        <p
          role="status"
          className={`mt-3 min-h-8 text-center text-xl font-semibold ${busy ? "" : "invisible"}`}
        >
          {doing}
        </p>
      </div>
      <div className="space-y-3 text-sm">
        <p>
          {person.name} should be alone in view, with light on their face. The scan asks for the
          front of the face, each side, up and down.
        </p>
        <p className="text-muted">
          This saves measurements of the face on this computer, not photos, to recognise{" "}
          {person.name}.
        </p>
        {person.has_face && (
          <label className="flex items-start gap-2.5">
            <input
              type="checkbox"
              className="mt-0.5 size-4 accent-accent"
              checked={add}
              disabled={busy}
              onChange={(event) => setAdd(event.target.checked)}
            />
            Keep the samples already saved, and add these
          </label>
        )}
        <Button
          look="primary"
          className="w-full"
          disabled={!camera.stream || busy}
          onClick={() => void learn(scan)}
        >
          {!busy ? "Scan face" : taken > 0 && taken < PHOTOS ? `${taken} of ${PHOTOS}` : "Wait…"}
        </Button>
        <label className="block">
          <span className="text-muted">Or use photos or a video of {person.name} alone</span>
          <input
            type="file"
            accept="image/*,video/*"
            multiple
            disabled={busy}
            className="mt-1 block w-full text-sm file:mr-3 file:h-9 file:rounded-md file:border file:border-line file:bg-panel file:px-3 file:text-ink"
            onChange={(event) => {
              const files = [...(event.target.files ?? [])];
              event.target.value = "";
              if (files.length > 0) void learn((signal) => read(files, signal));
            }}
          />
        </label>
        {saved && (
          <div data-testid="samples" className="space-y-2">
            <p>{describeSamples(saved)}</p>
            <Button onClick={onDone}>Done</Button>
          </div>
        )}
        <ErrorNote error={error} />
      </div>
    </div>
  );
}
