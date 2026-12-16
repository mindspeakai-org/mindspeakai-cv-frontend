/** Waits, but stops early (by throwing) if the signal is aborted. */
export function wait(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) return reject(signal.reason);
    const stop = () => {
      clearTimeout(timer);
      reject(signal.reason);
    };
    const timer = setTimeout(() => {
      signal.removeEventListener("abort", stop);
      resolve();
    }, ms);
    signal.addEventListener("abort", stop, { once: true });
  });
}

/** Records one take. Aborting throws the take away. */
export async function recordTake(
  stream: MediaStream,
  seconds: number,
  signal: AbortSignal,
): Promise<Blob> {
  const type = ["video/webm;codecs=vp9", "video/webm;codecs=vp8", "video/mp4"].find((t) =>
    MediaRecorder.isTypeSupported(t),
  );
  const recorder = new MediaRecorder(stream, { mimeType: type, videoBitsPerSecond: 5_000_000 });
  const parts: Blob[] = [];
  recorder.ondataavailable = (event) => parts.push(event.data);
  const finished = new Promise<void>((resolve, reject) => {
    recorder.onstop = () => resolve();
    recorder.onerror = () => reject(new Error("The browser stopped recording"));
  });
  finished.catch(() => {}); // reported below, unless the take was aborted first

  recorder.start();
  try {
    await wait(seconds * 1000, signal);
  } finally {
    if (recorder.state !== "inactive") recorder.stop();
  }
  await finished;
  if (!stream.active) throw new Error("The camera was disconnected");
  return new Blob(parts, { type: recorder.mimeType });
}

/** Short tones, so you can follow along without watching the screen. */
export function beep(context: AudioContext, kind: "tick" | "start" | "end") {
  const { frequency, length } = {
    tick: { frequency: 440, length: 0.08 },
    start: { frequency: 880, length: 0.25 },
    end: { frequency: 330, length: 0.25 },
  }[kind];
  const tone = context.createOscillator();
  const volume = context.createGain();
  tone.frequency.value = frequency;
  volume.gain.setValueAtTime(0.15, context.currentTime);
  volume.gain.exponentialRampToValueAtTime(0.001, context.currentTime + length);
  tone.connect(volume).connect(context.destination);
  tone.start();
  tone.stop(context.currentTime + length);
}
