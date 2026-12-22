export type Diagnostics = {
  checks: { name: string; ok: boolean; needed: boolean; detail: string }[];
  database: { sound: boolean; megabytes: number };
};

/** What the camera really gives, in pixels, frames a second and mean brightness (0 to 255). */
export type CameraReading = { width: number; height: number; fps: number; brightness: number };

/** Monitoring shrinks pictures to 640 pixels and reads about 10 a second. */
export function judgeCamera({ width, height, fps, brightness }: CameraReading) {
  const large = Math.max(width, height) >= 640;
  const steady = fps >= 10;
  const lit = brightness >= 50 && brightness <= 215;
  return [
    {
      ok: large,
      text: `${width}×${height} picture${large ? "" : ": too small. Choose another camera"}`,
    },
    {
      ok: steady,
      text: `${fps} frames a second${
        steady ? "" : ": too few. Add light, and close other programs that use the camera"
      }`,
    },
    {
      ok: lit,
      text: lit
        ? "Enough light"
        : brightness < 50
          ? "Too dark. Turn on a light"
          : "Too bright. Point the camera away from the window",
    },
  ];
}

export function downloadReport(report: Diagnostics, camera: CameraReading | null) {
  // Not the camera's name, which can be somebody's: "Alex's iPhone".
  const file = new Blob([JSON.stringify({ ...report, camera }, null, 2)], {
    type: "application/json",
  });
  const link = document.createElement("a");
  link.href = URL.createObjectURL(file);
  link.download = `mindspeakai-report-${new Date().toISOString().slice(0, 10)}.json`;
  link.click();
  URL.revokeObjectURL(link.href);
}
