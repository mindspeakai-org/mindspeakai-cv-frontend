/**
 * What the backend's /monitor sends: the same shapes as cvpipeline.scene, whose docstring says
 * exactly what each field means. In short: boxes are [x_min, y_min, x_max, y_max] in pixels of
 * the analysed frame, from its top-left corner; confidence runs from 0 to 1; timestamp_ms is
 * epoch milliseconds from a camera, or the place in a video. Empty lists mean an empty room;
 * a paused or disconnected camera sends a status instead, never an empty observation.
 *
 * Kept free of imports so its logic can be tested with plain Node: `pnpm test`.
 */

export type Detection = {
  class_id: number; // COCO's class number
  label: string;
  bbox: [number, number, number, number];
  confidence: number;
};

export type Observation = {
  type: "observation";
  camera_id: string;
  frame_id: number;
  timestamp_ms: number;
  source: "camera" | "video";
  frame_width: number;
  frame_height: number;
  people: Detection[];
  objects: Detection[];
  pets: Detection[];
  metrics: { inference_ms: number; processing_fps: number | null };
};

export type CameraStatus = "active" | "paused" | "disconnected";

export type StatusMessage = {
  type: "status";
  camera_id: string;
  camera_status: CameraStatus;
  timestamp_ms: number; // when it changed, epoch milliseconds
};

export type MonitorMessage = Observation | StatusMessage;

export const CATEGORIES = ["people", "objects", "pets"] as const;
export type Category = (typeof CATEGORIES)[number];

/** Where a box sits over the picture, in percent of its width and height. */
export type Placement = { left: number; top: number; width: number; height: number };

/**
 * Places a box over the video. Percentages keep it lined up at any size, as long as the overlay
 * covers exactly the picture, which has the analysed frame's shape. `mirrored` matches a
 * preview shown like a mirror: the box moves, its text doesn't flip.
 */
export function placeBox(
  [xMin, yMin, xMax, yMax]: Detection["bbox"],
  frameWidth: number,
  frameHeight: number,
  mirrored: boolean,
): Placement {
  const left = mirrored ? frameWidth - xMax : xMin;
  return {
    left: (100 * left) / frameWidth,
    top: (100 * yMin) / frameHeight,
    width: (100 * (xMax - xMin)) / frameWidth,
    height: (100 * (yMax - yMin)) / frameHeight,
  };
}

/** How many of each kind of object, most first, then by name. */
export function countLabels(found: Detection[]): [string, number][] {
  const counts = new Map<string, number>();
  for (const { label } of found) counts.set(label, (counts.get(label) ?? 0) + 1);
  return [...counts].sort(([a, m], [b, n]) => n - m || a.localeCompare(b));
}

/** The middle of the last few values, to show a steady number. Null until there is one. */
export class Recent {
  private values: number[] = [];
  private readonly size: number;

  constructor(size = 30) {
    this.size = size;
  }

  add(value: number): void {
    this.values.push(value);
    if (this.values.length > this.size) this.values.shift();
  }

  median(): number | null {
    if (this.values.length === 0) return null;
    const sorted = [...this.values].sort((a, b) => a - b);
    const middle = sorted.length >> 1;
    return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
  }

  clear(): void {
    this.values = [];
  }
}

/** Waits between attempts to reconnect: 1, 2, 4 and 8 seconds, then every 10. */
export function retryDelay(attempt: number): number {
  return Math.min(1000 * 2 ** attempt, 10_000);
}

/**
 * Close codes the backend sends on purpose. Trying again won't help with these, except a
 * detector that couldn't be loaded (1011), which may load next time.
 */
export const CLOSED: Record<number, { message: string; retry: boolean }> = {
  1008: { message: "Only the organiser can use monitoring.", retry: false },
  1011: { message: "The backend couldn't load the detector. Trying again…", retry: true },
  4400: { message: "The backend couldn't read a frame, so monitoring stopped.", retry: false },
  4409: { message: "Monitoring continued in another window.", retry: false },
};
