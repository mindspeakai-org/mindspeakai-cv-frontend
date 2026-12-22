"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { CameraView } from "@/components/camera-view";
import {
  Button,
  ConfirmButton,
  ErrorNote,
  Field,
  PageTitle,
  inputStyle,
} from "@/components/ui";
import { ON_PHONE, usePeople } from "@/lib/api";
import {
  LIGHTING_OPTIONS,
  OCCLUSION_OPTIONS,
  annotateUrl,
  completionRatio,
  createRoom,
  deleteHouseholdRecording,
  deleteRoom,
  exportBundleUrl,
  formatSeconds,
  importDatasetBundle,
  isEmptyRoom,
  runDatasetSplit,
  uploadHouseholdRecording,
  useCoverage,
  useLeakage,
  useRecordings,
  useRooms,
  useScenarios,
  type HouseholdRecording,
  type Scenario,
} from "@/lib/household";
import { beep, recordTake, wait } from "@/lib/recorder";
import { useCamera } from "@/lib/use-camera";
import { useWakeLock } from "@/lib/use-wake-lock";

const COUNTDOWN_SECONDS = 5;

export default function CollectPage() {
  const [tab, setTab] = useState<"studio" | "coverage" | "rooms">("studio");
  return (
    <>
      <PageTitle hint="Collect real household footage with a guided 20-scenario protocol, upload existing videos, and verify dataset coverage and leakage before training. Everything stays local on this computer.">
        Collect
      </PageTitle>

      <div className="mb-6 flex flex-wrap gap-2 border-b border-line pb-3">
        {(
          [
            ["studio", "Guided recording"],
            ["coverage", "Coverage & dataset"],
            ["rooms", "Rooms"],
          ] as const
        ).map(([id, label]) => (
          <Button
            key={id}
            look={tab === id ? "primary" : "plain"}
            onClick={() => setTab(id)}
          >
            {label}
          </Button>
        ))}
      </div>

      {tab === "studio" && <GuidedStudio />}
      {tab === "coverage" && <CoverageDashboard />}
      {tab === "rooms" && <RoomsPanel />}
    </>
  );
}

function GuidedStudio() {
  const scenarios = useScenarios();
  const rooms = useRooms();
  const people = usePeople();
  const coverage = useCoverage();
  const camera = useCamera();

  const [selectedId, setSelectedId] = useState("standing_still");
  const [participant, setParticipant] = useState("");
  const [others, setOthers] = useState<string[]>([]);
  const [purpose, setPurpose] = useState<"train" | "test">("train");
  const [roomId, setRoomId] = useState("");
  const [cameraPos, setCameraPos] = useState("eye_level");
  const [lighting, setLighting] = useState("daylight");
  const [occlusion, setOcclusion] = useState("none");
  const [sessionId, setSessionId] = useState("");
  const [consent, setConsent] = useState(false);
  const [notes, setNotes] = useState("");

  const [phase, setPhase] = useState<"idle" | "countdown" | "recording" | "uploading">("idle");
  const [countdown, setCountdown] = useState(0);
  const [progress, setProgress] = useState(0);
  const [savedRec, setSavedRec] = useState<HouseholdRecording | null>(null);
  const [uploadFile, setUploadFile] = useState<File | null>(null);
  const [error, setError] = useState<unknown>(null);

  const preview = useRef<HTMLVideoElement>(null);
  const abortRef = useRef<AbortController | null>(null);
  const busy = phase !== "idle";
  useWakeLock(phase === "countdown" || phase === "recording");

  useEffect(() => () => abortRef.current?.abort(), []);

  const scenario: Scenario | undefined = scenarios.data?.find((s) => s.id === selectedId);
  const statusMap = new Map(coverage.data?.scenarios.map((s) => [s.id, s]) ?? []);
  const emptyRoom = isEmptyRoom(scenario);
  const names = people.data?.map((p) => p.name) ?? [];
  const inView = emptyRoom ? [] : [participant, ...others.filter((name) => name !== participant)];
  const missing = !emptyRoom && !names.includes(participant);

  async function saveBlob(blob: Blob, source: "webcam" | "phone" | "upload", filename: string) {
    if (!scenario) throw new Error("Choose a scenario.");
    const form = new FormData();
    form.append("video", blob, filename);
    form.append("participant_id", inView[0] ?? "");
    form.append("participants", JSON.stringify(inView.slice(1)));
    form.append("purpose", purpose);
    form.append("room_id", roomId);
    form.append("session_id", sessionId);
    form.append("camera_position", cameraPos);
    form.append("scenario", scenario.id);
    form.append("lighting", lighting);
    form.append("occlusion", occlusion);
    form.append("consent", "true");
    form.append("source", source);
    form.append("notes", notes);
    const created = await uploadHouseholdRecording(form);
    setSavedRec(created);
    return created;
  }

  /** Asked before recording, so that no footage is taken that couldn't be kept. */
  function ready() {
    const problem = missing
      ? "Choose who is being recorded."
      : consent
        ? null
        : "Tick the consent checkbox first.";
    setError(problem && new Error(problem));
    return !problem;
  }

  async function startRecording() {
    if (!camera.stream || !scenario || !ready()) return;
    setSavedRec(null);
    const controller = new AbortController();
    abortRef.current = controller;
    const sound = new AudioContext();
    try {
      for (let left = COUNTDOWN_SECONDS; left > 0; left--) {
        setPhase("countdown");
        setCountdown(left);
        beep(sound, "tick");
        await wait(1000, controller.signal);
      }
      beep(sound, "start");
      setPhase("recording");
      setProgress(0);
      const started = Date.now();
      const totalMs = scenario.recommended_seconds * 1000;
      const ticker = setInterval(() => {
        setProgress(Math.min(100, Math.round(((Date.now() - started) / totalMs) * 100)));
      }, 150);
      let blob: Blob;
      try {
        blob = await recordTake(camera.stream, scenario.recommended_seconds, controller.signal);
      } finally {
        clearInterval(ticker);
      }
      beep(sound, "end");
      setProgress(100);
      setPhase("uploading");
      await saveBlob(blob, ON_PHONE ? "phone" : "webcam", "take");
    } catch (err) {
      if (!controller.signal.aborted) setError(err);
    } finally {
      setPhase("idle");
      void sound.close();
    }
  }

  async function handleUpload() {
    if (!uploadFile || !ready()) return;
    setSavedRec(null);
    setPhase("uploading");
    try {
      await saveBlob(uploadFile, "upload", uploadFile.name);
      setUploadFile(null);
    } catch (err) {
      setError(err);
    } finally {
      setPhase("idle");
    }
  }

  return (
    <div className="grid gap-6 lg:grid-cols-[20rem_1fr]">
      <aside className="self-start rounded-md border border-line bg-panel p-3">
        <div className="mb-2 flex items-center justify-between">
          <h2 className="text-sm font-semibold">20 Scenarios</h2>
          {coverage.data && (
            <span className="text-xs text-muted tabular-nums">
              {completionRatio(coverage.data.scenarios).complete}/20 done
            </span>
          )}
        </div>
        <ul className="max-h-72 space-y-1 overflow-y-auto pr-1 lg:max-h-none">
          {scenarios.data?.map((s) => {
            const st = statusMap.get(s.id);
            const active = s.id === selectedId;
            return (
              <li key={s.id}>
                <button
                  type="button"
                  onClick={() => {
                    setSelectedId(s.id);
                    setSavedRec(null);
                  }}
                  className={`flex w-full items-center justify-between rounded px-2.5 py-2 text-left text-xs ${
                    active ? "bg-accent text-accent-ink" : "hover:bg-line/40"
                  }`}
                >
                  <span className="min-w-0 truncate">
                    <span className="tabular-nums opacity-70">{s.number}.</span> {s.title}
                    {s.priority === "critical" && !active && (
                      <span className="ml-1.5 text-[10px] text-warn">•</span>
                    )}
                  </span>
                  <span className="ml-2 shrink-0 tabular-nums opacity-80">
                    {st ? `${st.recorded_clips}/${st.min_clips}` : `0/${s.min_clips}`}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      </aside>

      <section className="min-w-0 space-y-5">
        {scenario && (
          <div className="rounded-md border border-line bg-panel p-4">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <p className="text-xs text-muted">
                  Scenario {scenario.number} · {scenario.category} · Priority: {scenario.priority}
                </p>
                <h2 className="text-lg font-semibold">{scenario.title}</h2>
              </div>
              <span className="rounded border border-line px-2 py-1 text-xs tabular-nums">
                Recommended: {scenario.recommended_seconds}s
              </span>
            </div>
            <p className="mt-2 text-sm">{scenario.instructions}</p>
            <p className="mt-2 text-xs text-muted">
              <strong>Camera placement:</strong> {scenario.camera_placement}
            </p>
            <p className="mt-1 text-xs text-muted">
              <strong>Lighting tip:</strong> {scenario.lighting_note}
            </p>
          </div>
        )}

        <div className="grid gap-3 rounded-md border border-line bg-panel p-4 sm:grid-cols-2 lg:grid-cols-3">
          <Field label="Participant">
            <select
              className={inputStyle}
              value={emptyRoom ? "" : participant}
              disabled={emptyRoom}
              onChange={(e) => setParticipant(e.target.value)}
            >
              <option value="">{emptyRoom ? "Nobody: film the empty room" : "Choose…"}</option>
              {names.map((name) => (
                <option key={name}>{name}</option>
              ))}
            </select>
          </Field>
          {!emptyRoom && names.length > 1 && (
            <fieldset className="text-sm">
              <legend className="mb-1.5 font-medium">Others in view</legend>
              <div className="flex min-h-10 flex-wrap items-center gap-x-4 gap-y-1">
                {names
                  .filter((name) => name !== participant)
                  .map((name) => (
                    <label key={name} className="flex items-center gap-1.5">
                      <input
                        type="checkbox"
                        checked={others.includes(name)}
                        onChange={(e) =>
                          setOthers(
                            e.target.checked
                              ? [...others, name]
                              : others.filter((other) => other !== name),
                          )
                        }
                      />
                      {name}
                    </label>
                  ))}
              </div>
            </fieldset>
          )}
          <Field label="Use for">
            <select
              className={inputStyle}
              value={purpose}
              onChange={(e) => setPurpose(e.target.value as typeof purpose)}
            >
              <option value="train">Training</option>
              <option value="test">Testing (kept back, never learned from)</option>
            </select>
          </Field>
          <Field label="Room">
            <select
              className={inputStyle}
              value={roomId}
              onChange={(e) => {
                setRoomId(e.target.value);
                const room = rooms.data?.find((r) => r.name === e.target.value);
                if (room) {
                  setCameraPos(room.camera_position);
                  setLighting(room.lighting_default);
                }
              }}
            >
              <option value="">
                {rooms.data?.length === 0 ? "Add one in the Rooms tab" : "Choose…"}
              </option>
              {rooms.data?.map((r) => (
                <option key={r.id} value={r.name}>
                  {r.name}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Camera position">
            <input
              className={inputStyle}
              value={cameraPos}
              onChange={(e) => setCameraPos(e.target.value)}
              placeholder="eye_level / corner_high / table"
            />
          </Field>
          <Field label="Lighting">
            <select
              className={inputStyle}
              value={lighting}
              onChange={(e) => setLighting(e.target.value)}
            >
              {LIGHTING_OPTIONS.map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Occlusion">
            <select
              className={inputStyle}
              value={occlusion}
              onChange={(e) => setOcclusion(e.target.value)}
            >
              {OCCLUSION_OPTIONS.map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Session name (optional)">
            <input
              className={inputStyle}
              value={sessionId}
              onChange={(e) => setSessionId(e.target.value)}
              placeholder="Blank: this sitting"
            />
          </Field>
          <Field label="Notes (optional)">
            <input
              className={inputStyle}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="e.g. wool blanket, side angle"
            />
          </Field>
          <label className="flex items-center gap-2 self-end pb-2 text-sm">
            <input
              type="checkbox"
              checked={consent}
              onChange={(e) => setConsent(e.target.checked)}
            />
            Everyone in view agrees to this recording
          </label>
          {people.data && names.length === 0 && !emptyRoom && (
            <p className="text-sm text-warn sm:col-span-2 lg:col-span-3">
              Nobody has been added yet.{" "}
              <Link href="/people" className="underline">
                Add everyone who will be recorded
              </Link>{" "}
              first, with their agreement.
            </p>
          )}
          {purpose === "test" && (
            <p className="text-sm text-muted sm:col-span-2 lg:col-span-3">
              Record test footage on another occasion than the training footage, such as another
              evening. It shows how a model does on footage it has never seen.
            </p>
          )}
        </div>

        <CameraView camera={camera} video={preview} busy={busy}>
          {() => (
            <>
              {phase === "countdown" && (
                <div className="absolute inset-0 grid place-items-center bg-black/50 text-[min(10rem,30vw)] font-semibold tabular-nums text-white">
                  {countdown}
                </div>
              )}
              {phase === "recording" && (
                <div className="absolute inset-0 border-8 border-red-500" aria-hidden />
              )}
            </>
          )}
        </CameraView>

        {phase === "recording" && (
          <div className="h-2 w-full overflow-hidden rounded bg-line">
            <div
              className="h-full bg-red-600 transition-all"
              style={{ width: `${progress}%` }}
            />
          </div>
        )}

        <div className="flex flex-wrap items-center gap-3">
          {phase === "idle" ? (
            <Button
              look="primary"
              disabled={!camera.stream || !scenario}
              onClick={() => void startRecording()}
            >
              Start guided recording ({scenario?.recommended_seconds ?? 20}s)
            </Button>
          ) : (
            <Button
              look="danger"
              disabled={phase === "uploading"}
              onClick={() => abortRef.current?.abort()}
            >
              {phase === "uploading" ? "Saving…" : "Stop and discard"}
            </Button>
          )}
          {!ON_PHONE && (
            <span className="text-xs text-muted">
              Recording with a phone? Use its own camera app, then upload the video below.
            </span>
          )}
        </div>

        <div className="rounded-md border border-line bg-panel p-4">
          <h3 className="text-sm font-semibold">Or upload an existing household video</h3>
          <div className="mt-3 flex flex-wrap items-center gap-3">
            <input
              type="file"
              accept="video/*"
              className="text-sm file:mr-3 file:h-9 file:rounded-md file:border file:border-line file:bg-panel file:px-3"
              onChange={(e) => setUploadFile(e.target.files?.[0] ?? null)}
            />
            <Button
              look="primary"
              disabled={!uploadFile || busy}
              onClick={() => void handleUpload()}
            >
              {phase === "uploading" ? "Saving…" : "Upload video"}
            </Button>
          </div>
        </div>

        <ErrorNote error={error} />

        {savedRec && (
          <div
            role="status"
            className="rounded-md border border-accent bg-accent/10 p-4 text-sm"
          >
            <p className="font-semibold">
              Saved recording {savedRec.id.slice(0, 8)} ({formatSeconds(savedRec.duration_s)},{" "}
              {savedRec.width}×{savedRec.height}
              {savedRec.split === "test_sealed" && ", kept back for testing"})
            </p>
            {savedRec.duplicate_of && savedRec.duplicate_of.length > 0 && (
              <p className="mt-1 text-warn">
                Duplicate checksum detected: matches existing recording{" "}
                {savedRec.duplicate_of.join(", ")}.
              </p>
            )}
            <ul className="mt-2 list-disc pl-5 text-xs text-muted">
              {savedRec.quality_notes.map((n) => (
                <li key={n}>{n}</li>
              ))}
            </ul>
            <div className="mt-3 flex gap-3">
              <Link href={annotateUrl(savedRec.id)} className="text-accent underline">
                Label this recording
              </Link>
              <button
                type="button"
                className="text-muted underline"
                onClick={() => setSavedRec(null)}
              >
                Dismiss
              </button>
              <button
                type="button"
                className="text-bad underline"
                onClick={() =>
                  void deleteHouseholdRecording(savedRec.id).then(() => setSavedRec(null), setError)
                }
              >
                Delete this take
              </button>
            </div>
          </div>
        )}
      </section>
    </div>
  );
}

function CoverageDashboard() {
  const coverage = useCoverage();
  const leakage = useLeakage();
  const recordings = useRecordings();
  const [seed, setSeed] = useState(42);
  const [keepSealed, setKeepSealed] = useState(true);
  const [groupByRoom, setGroupByRoom] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<unknown>(null);

  const cov = coverage.data;

  async function handleSplit() {
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      await runDatasetSplit({ seed, keep_sealed: keepSealed, group_by_room: groupByRoom });
      setMessage(`Dataset split updated (seed ${seed}).`);
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  }

  async function handleImport(file: File) {
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const res = await importDatasetBundle(file);
      setMessage(
        [
          `Imported ${res.imported_recordings} recording(s) and ${res.imported_annotations} annotation(s).`,
          ...res.warnings,
        ].join(" "),
      );
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-6">
      <ErrorNote error={error ?? coverage.error ?? leakage.error} />
      {message && <p className="text-sm text-accent">{message}</p>}

      {cov && (
        <>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <Stat label="Recordings" value={String(cov.total_recordings)} />
            <Stat label="Participants" value={String(cov.participant_count)} />
            <Stat label="Rooms" value={String(cov.room_count)} />
            <Stat label="Camera positions" value={String(cov.camera_positions.length)} />
            <Stat label="Recorded duration" value={formatSeconds(cov.total_duration_s)} />
            <Stat label="Labelled duration" value={formatSeconds(cov.labelled_duration_s)} />
            <Stat
              label="Training ready"
              value={cov.training_ready ? "Yes" : "Not yet"}
            />
            <Stat
              label="Evaluation ready"
              value={cov.evaluation_ready ? "Yes" : "Not yet"}
            />
          </div>

          {(cov.training_blockers.length > 0 || cov.evaluation_blockers.length > 0) && (
            <div className="grid gap-4 md:grid-cols-2">
              <div className="rounded-md border border-line bg-panel p-4 text-sm">
                <h3 className="font-semibold">Training readiness</h3>
                {cov.training_blockers.length === 0 ? (
                  <p className="mt-1 text-accent">Ready to train a household posture model.</p>
                ) : (
                  <ul className="mt-2 list-disc space-y-1 pl-5 text-xs text-muted">
                    {cov.training_blockers.map((b) => (
                      <li key={b}>{b}</li>
                    ))}
                  </ul>
                )}
              </div>
              <div className="rounded-md border border-line bg-panel p-4 text-sm">
                <h3 className="font-semibold">Evaluation readiness</h3>
                {cov.evaluation_blockers.length === 0 ? (
                  <p className="mt-1 text-accent">Ready for sealed evaluation.</p>
                ) : (
                  <ul className="mt-2 list-disc space-y-1 pl-5 text-xs text-muted">
                    {cov.evaluation_blockers.map((b) => (
                      <li key={b}>{b}</li>
                    ))}
                  </ul>
                )}
              </div>
            </div>
          )}

          <div className="grid gap-4 md:grid-cols-2">
            <div className="rounded-md border border-line bg-panel p-4">
              <h3 className="text-sm font-semibold">Class distribution (labelled seconds)</h3>
              <ul className="mt-3 space-y-2 text-xs">
                {cov.class_distribution.map((cls) => (
                  <li key={cls.label} className="space-y-1">
                    <div className="flex justify-between tabular-nums">
                      <span className="capitalize">{cls.label.replace("_", " ")}</span>
                      <span className={cls.sufficient ? "text-ink" : "text-warn"}>
                        {formatSeconds(cls.seconds)} ({cls.intervals} spans)
                      </span>
                    </div>
                    <div className="h-1.5 rounded bg-line">
                      <div
                        className="h-full rounded bg-accent"
                        style={{ width: `${Math.min(100, (cls.seconds / 30) * 100)}%` }}
                      />
                    </div>
                  </li>
                ))}
              </ul>
            </div>

            <div className="rounded-md border border-line bg-panel p-4">
              <h3 className="text-sm font-semibold">Missing scenarios ({cov.missing_scenarios.length})</h3>
              <div className="mt-3 flex flex-wrap gap-1.5">
                {cov.scenarios.map((s) => (
                  <span
                    key={s.id}
                    className={`rounded border px-2 py-0.5 text-[11px] tabular-nums ${
                      s.status === "complete"
                        ? "border-accent/50 bg-accent/15 text-ink"
                        : s.status === "partial"
                          ? "border-warn/50 text-warn"
                          : "border-line text-muted"
                    }`}
                  >
                    {s.number}. {s.title} ({s.recorded_clips}/{s.min_clips})
                  </span>
                ))}
              </div>
            </div>
          </div>
        </>
      )}

      <div className="rounded-md border border-line bg-panel p-4">
        <h3 className="text-sm font-semibold">Reproducible dataset splits &amp; leakage check</h3>
        <div className="mt-3 flex flex-wrap items-end gap-4 text-sm">
          <label className="block">
            <span className="mb-1 block text-xs text-muted">Seed</span>
            <input
              type="number"
              className={`${inputStyle} w-28`}
              value={seed}
              onChange={(e) => setSeed(Number(e.target.value) || 0)}
            />
          </label>
          <label className="flex items-center gap-2 pb-2">
            <input
              type="checkbox"
              checked={keepSealed}
              onChange={(e) => setKeepSealed(e.target.checked)}
            />
            Keep sealed final test set locked
          </label>
          <label className="flex items-center gap-2 pb-2">
            <input
              type="checkbox"
              checked={groupByRoom}
              onChange={(e) => setGroupByRoom(e.target.checked)}
            />
            Require disjoint rooms
          </label>
          <Button look="primary" disabled={busy} onClick={() => void handleSplit()}>
            Run split
          </Button>
          <a
            href={exportBundleUrl(false)}
            className="inline-flex h-10 items-center rounded-md border border-line px-4 text-sm"
          >
            Export labels
          </a>
          <a
            href={exportBundleUrl(true)}
            className="inline-flex h-10 items-center rounded-md border border-line px-4 text-sm"
          >
            Export with videos
          </a>
          <label className="inline-flex h-10 cursor-pointer items-center rounded-md border border-line px-4 text-sm">
            Import bundle
            <input
              type="file"
              accept=".zip"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                e.target.value = ""; // so the same file can be chosen again
                if (file) void handleImport(file);
              }}
            />
          </label>
        </div>

        {leakage.data && (
          <div className="mt-4 text-xs">
            <p className={leakage.data.ok ? "text-accent" : "text-bad"}>
              Leakage check: {leakage.data.ok ? "PASS" : "FAIL"} · Splits:{" "}
              {Object.entries(leakage.data.split_counts)
                .map(([k, v]) => `${k}: ${v}`)
                .join(", ")}
            </p>
            {leakage.data.errors.map((e, idx) => (
              <p key={idx} className="mt-1 text-bad">
                • {e.message}
              </p>
            ))}
            {leakage.data.warnings.map((w, idx) => (
              <p key={idx} className="mt-1 text-warn">
                • {w.message}
              </p>
            ))}
          </div>
        )}
      </div>

      <div className="overflow-x-auto rounded-md border border-line bg-panel">
        <table className="w-full text-xs">
          <thead>
            <tr className="border-b border-line text-left text-muted">
              <th className="px-3 py-2">Scenario</th>
              <th className="px-3 py-2">Participant</th>
              <th className="px-3 py-2">Room</th>
              <th className="px-3 py-2">Light</th>
              <th className="px-3 py-2">Duration</th>
              <th className="px-3 py-2">Split</th>
              <th className="px-3 py-2">Annotations</th>
              <th className="px-3 py-2 text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {recordings.data?.length === 0 && (
              <tr>
                <td colSpan={8} className="px-3 py-4 text-center text-muted">
                  No household recordings yet.
                </td>
              </tr>
            )}
            {recordings.data?.map((rec) => (
              <tr key={rec.id}>
                <td className="px-3 py-2 font-medium">{rec.scenario || "unassigned"}</td>
                <td className="px-3 py-2">{rec.participants.join(", ") || "Nobody"}</td>
                <td className="px-3 py-2">{rec.room_id || "—"}</td>
                <td className="px-3 py-2">{rec.lighting}</td>
                <td className="px-3 py-2 tabular-nums">{formatSeconds(rec.duration_s)}</td>
                <td className="px-3 py-2">{rec.split}</td>
                <td className="px-3 py-2 tabular-nums">
                  v{rec.annotation_version} ({rec.review_status})
                </td>
                <td className="px-3 py-2 text-right">
                  <div className="flex justify-end gap-2">
                    <Link href={annotateUrl(rec.id)} className="text-accent underline">
                      Annotate
                    </Link>
                    <ConfirmButton
                      label="Delete"
                      question="Delete video, features and annotations?"
                      onConfirm={async () => {
                        try {
                          const res = await deleteHouseholdRecording(rec.id);
                          if (res.retrain_recommended) {
                            setMessage(
                              "Recording deleted. A posture model had learned from it: train again, or roll back on the Train page.",
                            );
                          }
                        } catch (err) {
                          setError(err);
                        }
                      }}
                    />
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function RoomsPanel() {
  const rooms = useRooms();
  const [name, setName] = useState("");
  const [cameraPos, setCameraPos] = useState("eye_level");
  const [lighting, setLighting] = useState("daylight");
  const [notes, setNotes] = useState("");
  const [error, setError] = useState<unknown>(null);

  async function add() {
    setError(null);
    try {
      await createRoom({ name, camera_position: cameraPos, lighting_default: lighting, notes });
      setName("");
      setNotes("");
    } catch (err) {
      setError(err);
    }
  }

  return (
    <div className="max-w-2xl space-y-5">
      <div className="grid gap-3 rounded-md border border-line bg-panel p-4 sm:grid-cols-2">
        <Field label="Room name">
          <input
            className={inputStyle}
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="e.g. Living room"
          />
        </Field>
        <Field label="Default camera position">
          <input
            className={inputStyle}
            value={cameraPos}
            onChange={(e) => setCameraPos(e.target.value)}
          />
        </Field>
        <Field label="Default lighting">
          <select
            className={inputStyle}
            value={lighting}
            onChange={(e) => setLighting(e.target.value)}
          >
            {LIGHTING_OPTIONS.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Notes">
          <input
            className={inputStyle}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="e.g. opposite sofa, 1.5m height"
          />
        </Field>
        <div className="sm:col-span-2">
          <Button look="primary" disabled={!name.trim()} onClick={() => void add()}>
            Add room
          </Button>
        </div>
      </div>
      <ErrorNote error={error} />

      <ul className="divide-y divide-line rounded-md border border-line bg-panel">
        {rooms.data?.length === 0 && (
          <li className="px-4 py-3 text-sm text-muted">No rooms added yet.</li>
        )}
        {rooms.data?.map((r) => (
          <li key={r.id} className="flex items-center justify-between px-4 py-3 text-sm">
            <div>
              <p className="font-medium">{r.name}</p>
              <p className="text-xs text-muted">
                {r.camera_position} · {r.lighting_default}
                {r.notes ? ` · ${r.notes}` : ""}
              </p>
            </div>
            <ConfirmButton
              label="Remove"
              question={`Remove ${r.name}?`}
              onConfirm={() => deleteRoom(r.id).catch(setError)}
            />
          </li>
        ))}
      </ul>
    </div>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-md border border-line bg-panel p-3">
      <p className="text-xs text-muted">{label}</p>
      <p className="mt-1 text-xl font-semibold tabular-nums">{value}</p>
    </div>
  );
}
