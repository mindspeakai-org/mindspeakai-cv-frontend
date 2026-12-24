import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync } from "node:fs";

export default function setup() {
  const fixture = "e2e/fixtures/test-pattern.webm";
  if (existsSync(fixture)) return;

  mkdirSync("e2e/fixtures", { recursive: true });
  execFileSync("ffmpeg", [
    "-nostdin", "-loglevel", "error", "-n",
    "-f", "lavfi", "-i", "testsrc2=size=320x240:rate=10:duration=3",
    "-c:v", "libvpx", fixture,
  ]);
}
