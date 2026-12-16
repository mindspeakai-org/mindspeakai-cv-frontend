import type { Landmarks } from "./api";

// Pairs of MediaPipe landmark numbers to join with a line.
const BODY = [
  [11, 12], [11, 13], [13, 15], [12, 14], [14, 16], // shoulders and arms
  [11, 23], [12, 24], [23, 24], // torso
  [23, 25], [25, 27], [24, 26], [26, 28], // legs
  [0, 2], [2, 7], [0, 5], [5, 8], // nose, eyes and ears
];
const HAND = [
  [0, 1], [1, 2], [2, 3], [3, 4],
  [0, 5], [5, 6], [6, 7], [7, 8],
  [5, 9], [9, 10], [10, 11], [11, 12],
  [9, 13], [13, 14], [14, 15], [15, 16],
  [13, 17], [0, 17], [17, 18], [18, 19], [19, 20],
];

export const COLORS = { body: "#5fd3b0", left: "#ffb454", right: "#6db3ff" };
const VISIBLE = 0.5;

export function drawFrame(canvas: HTMLCanvasElement, data: Landmarks, frame: number) {
  const context = canvas.getContext("2d");
  if (!context) return;
  context.clearRect(0, 0, canvas.width, canvas.height);
  const unit = canvas.height / 360;

  const pose = data.pose[frame]?.map(([x, y, visibility]) =>
    visibility >= VISIBLE ? ([x, y] as const) : null,
  );
  draw(context, pose, BODY, COLORS.body, unit * 2);
  draw(context, data.left_hand[frame], HAND, COLORS.left, unit * 1.25);
  draw(context, data.right_hand[frame], HAND, COLORS.right, unit * 1.25);
}

function draw(
  context: CanvasRenderingContext2D,
  points: (readonly [number, number] | null)[] | null | undefined,
  joins: number[][],
  color: string,
  width: number,
) {
  if (!points) return;
  const { width: w, height: h } = context.canvas;
  context.strokeStyle = context.fillStyle = color;
  context.lineWidth = width;
  context.beginPath();
  for (const [from, to] of joins) {
    const a = points[from];
    const b = points[to];
    if (!a || !b) continue;
    context.moveTo(a[0] * w, a[1] * h);
    context.lineTo(b[0] * w, b[1] * h);
  }
  context.stroke();
  for (const index of new Set(joins.flat())) {
    const point = points[index];
    if (!point) continue;
    context.beginPath();
    context.arc(point[0] * w, point[1] * h, width * 1.4, 0, Math.PI * 2);
    context.fill();
  }
}
