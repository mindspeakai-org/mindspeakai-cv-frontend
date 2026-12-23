"use client";

import { useEffect, useRef, useState, type RefObject } from "react";
import { ErrorNote } from "@/components/ui";
import { useLandmarks, videoUrl } from "@/lib/api";
import { COLORS, drawFrame } from "@/lib/skeleton";

/** Plays a clip with the detected landmarks drawn over it. `video` tells where it is in it. */
export function ClipPlayer({
  clipId,
  video,
}: {
  clipId: number;
  video: RefObject<HTMLVideoElement | null>;
}) {
  const { data, error } = useLandmarks(clipId);
  const [showSkeleton, setShowSkeleton] = useState(true);
  const canvas = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const player = video.current;
    const overlay = canvas.current;
    if (!player || !overlay || !data) return;

    const show = (time: number) => {
      const frame = Math.min(Math.round(time * data.fps), data.pose.length - 1);
      drawFrame(overlay, {
        pose: data.pose[frame],
        left_hand: data.left_hand[frame],
        right_hand: data.right_hand[frame],
      });
    };

    show(player.currentTime);
    // Called for each frame the browser puts on screen, with that frame's exact time.
    let request = player.requestVideoFrameCallback(function onFrame(_, frame) {
      show(frame.mediaTime);
      request = player.requestVideoFrameCallback(onFrame);
    });
    return () => player.cancelVideoFrameCallback(request);
  }, [data, video]);

  return (
    <div>
      <div
        className="relative overflow-hidden rounded-md bg-black"
        style={{ aspectRatio: data ? `${data.width} / ${data.height}` : "16 / 9" }}
      >
        <video
          ref={video}
          src={videoUrl(clipId)}
          controls
          loop
          autoPlay
          muted
          playsInline
          className="size-full"
        />
        <canvas
          ref={canvas}
          width={data?.width}
          height={data?.height}
          hidden={!showSkeleton}
          className="pointer-events-none absolute inset-0 size-full"
        />
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-x-5 gap-y-2 text-sm">
        <label className="flex items-center gap-2">
          <input
            type="checkbox"
            className="size-4 accent-accent"
            checked={showSkeleton}
            onChange={(e) => setShowSkeleton(e.target.checked)}
          />
          Show landmarks
        </label>
        {(["body", "left", "right"] as const).map((part) => (
          <span key={part} className="flex items-center gap-1.5 text-muted">
            <span className="size-2.5 rounded-full" style={{ background: COLORS[part] }} />
            {{ body: "Body", left: "Left hand", right: "Right hand" }[part]}
          </span>
        ))}
      </div>
      <ErrorNote error={error} />
    </div>
  );
}
