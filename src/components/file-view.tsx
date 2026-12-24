"use client";

import { useState, type ReactNode, type RefObject } from "react";

/** A video, or a photo, analysed in place of a camera: shaped to fit it, like CameraView. */
export function FileView({
  pictureRef,
  url,
  still = false,
  label,
  idle,
  onEnded,
  children,
}: {
  pictureRef: RefObject<HTMLVideoElement | HTMLImageElement | null>;
  url: string | null;
  still?: boolean; // a photo
  label: string; // what it is, for screen readers
  idle: string; // shown until one is chosen
  onEnded?: () => void;
  children?: ReactNode;
}) {
  const [shape, setShape] = useState(16 / 9);
  const fit = (width: number, height: number) => {
    if (width && height) setShape(width / height);
  };
  const hold = (element: HTMLVideoElement | HTMLImageElement | null) => {
    pictureRef.current = element;
  };
  return (
    <div
      className="relative mx-auto overflow-hidden rounded-md bg-black"
      style={{ aspectRatio: shape, width: `min(100%, calc(70svh * ${shape}))` }}
    >
      {!url ? (
        <p className="absolute inset-0 grid place-items-center p-6 text-center text-white">
          {idle}
        </p>
      ) : still ? (
        // eslint-disable-next-line @next/next/no-img-element -- a file of theirs, not of the site
        <img
          ref={hold}
          src={url}
          alt={label}
          onLoad={(e) => fit(e.currentTarget.naturalWidth, e.currentTarget.naturalHeight)}
          className="size-full object-contain"
        />
      ) : (
        <video
          ref={hold}
          src={url}
          muted
          playsInline
          aria-label={label}
          onEnded={onEnded}
          onResize={(e) => fit(e.currentTarget.videoWidth, e.currentTarget.videoHeight)}
          className="size-full object-contain"
        />
      )}
      {children}
    </div>
  );
}
