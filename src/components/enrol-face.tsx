"use client";

import { useEffect, useRef, useState } from "react";
import { Button, ErrorNote } from "@/components/ui";
import { enrolFace, type Person } from "@/lib/api";
import { wait } from "@/lib/recorder";
import { useCamera } from "@/lib/use-camera";

const PHOTOS = 10;
const GAP_MS = 500;

/** Takes a few photos over five seconds and sends them to be measured. */
export function EnrolFace({ person, onDone }: { person: Person; onDone: () => void }) {
  const camera = useCamera();
  const video = useRef<HTMLVideoElement>(null);
  const run = useRef<AbortController | null>(null);
  const [taken, setTaken] = useState<number | null>(null); // null when not running
  const [error, setError] = useState<unknown>(null);

  useEffect(() => {
    if (video.current) video.current.srcObject = camera.stream;
  }, [camera.stream]);
  useEffect(() => () => run.current?.abort(), []);

  async function start() {
    const source = video.current;
    if (!source?.videoWidth) return;
    const controller = new AbortController();
    run.current = controller;
    setError(null);
    setTaken(0);
    try {
      const canvas = document.createElement("canvas");
      canvas.width = source.videoWidth;
      canvas.height = source.videoHeight;
      const photos: Blob[] = [];
      for (let i = 0; i < PHOTOS; i++) {
        canvas.getContext("2d")?.drawImage(source, 0, 0);
        const photo = await new Promise<Blob | null>((done) =>
          canvas.toBlob(done, "image/jpeg", 0.92),
        );
        if (photo) photos.push(photo);
        setTaken(i + 1);
        await wait(GAP_MS, controller.signal);
      }
      await enrolFace(person.id, photos);
      onDone();
    } catch (problem) {
      if (!controller.signal.aborted) setError(problem);
    } finally {
      setTaken(null);
    }
  }

  return (
    <div className="mt-4 grid max-w-3xl gap-5 sm:grid-cols-[1fr_15rem]">
      <div className="relative aspect-video overflow-hidden rounded-md bg-black">
        <video
          ref={video}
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
      </div>
      <div className="space-y-3 text-sm">
        <p>
          {person.name} should be alone in view. Look at the camera, then slowly turn a little to
          each side.
        </p>
        <p className="text-muted">
          This saves measurements of the face, not photos, to recognise {person.name} live.
        </p>
        <Button
          look="primary"
          className="w-full"
          disabled={!camera.stream || taken !== null}
          onClick={start}
        >
          {taken === null
            ? "Scan face"
            : taken < PHOTOS
              ? `Scanning, ${taken} of ${PHOTOS}`
              : "Checking…"}
        </Button>
        <ErrorNote error={error} />
      </div>
    </div>
  );
}
