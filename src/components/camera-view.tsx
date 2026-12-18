"use client";

import {
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
  type ReactNode,
  type RefObject,
} from "react";
import type { useCamera } from "@/lib/use-camera";

/**
 * Shows the camera, shaped to fit it: phones held upright give tall video.
 * The front camera is mirrored on screen, like a mirror. What gets recorded never is.
 */
export function CameraView({
  camera,
  video,
  busy = false,
  idle,
  children,
}: {
  camera: ReturnType<typeof useCamera>;
  video: RefObject<HTMLVideoElement | null>;
  busy?: boolean; // hides the switch button
  idle?: string; // shown while the camera is off on purpose
  children?: (mirror: string) => ReactNode; // drawn on top; `mirror` matches the video
}) {
  const element = useRef<HTMLVideoElement>(null);
  const [shape, setShape] = useState(16 / 9);
  const mirror = camera.facing === "user" ? "-scale-x-100" : "";

  useEffect(() => {
    if (element.current) element.current.srcObject = camera.stream;
  }, [camera.stream]);
  // Let the page read the video too.
  useImperativeHandle(video, () => element.current!, []);

  return (
    <div
      className="relative mx-auto overflow-hidden rounded-md bg-black"
      style={{ aspectRatio: shape, width: `min(100%, calc(70svh * ${shape}))` }}
    >
      <video
        ref={element}
        autoPlay
        muted
        playsInline
        aria-label="Camera preview"
        // Also fires when a phone is turned.
        onResize={(e) => {
          const { videoWidth, videoHeight } = e.currentTarget;
          if (videoWidth && videoHeight) setShape(videoWidth / videoHeight);
        }}
        className={`size-full object-contain ${mirror}`}
      />
      {children?.(mirror)}
      {!camera.stream && (
        <p className="absolute inset-0 grid place-items-center p-6 text-center text-white">
          {camera.error ?? (idle && camera.state === "off" ? idle : "Starting the camera…")}
        </p>
      )}
      {camera.flip && !busy && (
        <button
          type="button"
          onClick={camera.flip}
          className="absolute bottom-3 right-3 h-11 rounded-md bg-black/70 px-4 text-sm font-medium text-white"
        >
          Switch camera
        </button>
      )}
    </div>
  );
}
