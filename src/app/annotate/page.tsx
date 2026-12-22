"use client";

import { useSearchParams } from "next/navigation";
import { Suspense, useEffect, useRef, useState } from "react";
import { Button, ConfirmButton, ErrorNote, Field, PageTitle, inputStyle } from "@/components/ui";
import {
  GROUND_TRUTH_LABELS,
  LABEL_COLOURS,
  OCCLUSION_OPTIONS,
  VISIBILITY_OPTIONS,
  acceptSuggestion,
  createAnnotation,
  deleteAnnotation,
  dismissSuggestion,
  generateSuggestions,
  labelForShortcut,
  labelsCsvUrl,
  mergeAnnotations,
  recordingVideoUrl,
  splitAnnotation,
  updateAnnotation,
  useAnnotations,
  useRecordings,
  useSuggestions,
  type AnnotationInterval,
  type GroundTruthLabel,
} from "@/lib/household";

export default function AnnotatePage() {
  return (
    <>
      <PageTitle hint="Review household videos and label what people are doing, and when. AI suggestions appear separately and never become ground truth unless you confirm them.">
        Annotate
      </PageTitle>
      <Suspense>
        <Chosen />
      </Suspense>
    </>
  );
}

/** Starts afresh for each recording linked to: Next.js keeps a page's state when you leave it. */
function Chosen() {
  const recording = useSearchParams().get("recording") ?? "";
  return <Annotate key={recording} linked={recording} />;
}

function Annotate({ linked }: { linked: string }) {
  const recordings = useRecordings();
  const [selectedId, setSelectedId] = useState(linked);
  const recording =
    recordings.data?.find((r) => r.id === selectedId) ?? recordings.data?.[0] ?? null;
  const recId = recording?.id ?? null;

  const annotations = useAnnotations(recId);
  const suggestions = useSuggestions(recId);

  const videoRef = useRef<HTMLVideoElement>(null);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [speed, setSpeed] = useState(1);

  const [startS, setStartS] = useState(0);
  const [endS, setEndS] = useState(2);
  const [label, setLabel] = useState<GroundTruthLabel>("sitting");
  const [trackId, setTrackId] = useState<string>("");
  const [participantId, setParticipantId] = useState("");
  const [occlusion, setOcclusion] = useState<AnnotationInterval["occlusion"]>("none");
  const [visibility, setVisibility] = useState<AnnotationInterval["visibility"]>("full");
  const [uncertain, setUncertain] = useState(false);
  const [missedPerson, setMissedPerson] = useState(false);
  const [notes, setNotes] = useState("");
  const [bbox, setBbox] = useState<[number, number, number, number] | null>(null);
  const [drawMode, setDrawMode] = useState(false);
  const [dragStart, setDragStart] = useState<[number, number] | null>(null);

  const [selectedAnnId, setSelectedAnnId] = useState<string | null>(null);
  const [mergeTargetId, setMergeTargetId] = useState<string | null>(null);
  const [busySug, setBusySug] = useState(false);
  const [error, setError] = useState<unknown>(null);

  useEffect(() => {
    if (videoRef.current) videoRef.current.playbackRate = speed;
  }, [speed]);

  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      const target = event.target as HTMLElement | null;
      if (target && ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName)) return;
      const vid = videoRef.current;
      if (!vid) return;
      const step = 1 / Math.max(recording?.fps || 25, 1);
      if (event.key === " ") {
        event.preventDefault();
        if (vid.paused) void vid.play();
        else vid.pause();
      } else if (event.key === "ArrowLeft") {
        event.preventDefault();
        vid.currentTime = Math.max(0, vid.currentTime - step);
      } else if (event.key === "ArrowRight") {
        event.preventDefault();
        vid.currentTime = Math.min(vid.duration || 9999, vid.currentTime + step);
      } else if (event.key.toLowerCase() === "i") {
        setStartS(Number(vid.currentTime.toFixed(2)));
      } else if (event.key.toLowerCase() === "o") {
        setEndS(Number(vid.currentTime.toFixed(2)));
      } else if (event.key.toLowerCase() === "s" && selectedAnnId) {
        void splitAnnotation(selectedAnnId, Number(vid.currentTime.toFixed(2))).catch(setError);
      } else {
        const shortcut = labelForShortcut(event.key);
        if (shortcut) setLabel(shortcut);
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [recording?.fps, selectedAnnId]);

  // The saved length, which labels are held to: a browser's own can differ by a frame.
  const effectiveDuration = recording?.duration_s || Math.max(duration, 1);
  const several = (recording?.participants.length ?? 0) > 1;
  const pendingSuggestions = suggestions.data?.filter((s) => s.status === "pending") ?? [];

  async function saveNewInterval() {
    if (!recId) return;
    setError(null);
    try {
      await createAnnotation(recId, {
        start_s: startS,
        end_s: endS,
        label,
        track_id: trackId ? Number(trackId) : null,
        participant_id: participantId || recording?.participant_id || "",
        bbox,
        occlusion,
        visibility,
        uncertain,
        missed_person: missedPerson,
        notes,
        provenance: "human",
        review_status: "reviewed",
      });
      setBbox(null);
      setNotes("");
      setStartS(Number(endS.toFixed(2)));
      setEndS(Number(Math.min(effectiveDuration, endS + 2).toFixed(2)));
    } catch (err) {
      setError(err);
    }
  }

  async function runSuggestions() {
    if (!recId) return;
    setBusySug(true);
    setError(null);
    try {
      await generateSuggestions(recId);
    } catch (err) {
      setError(err);
    } finally {
      setBusySug(false);
    }
  }

  function handleCanvasMouse(event: React.MouseEvent<HTMLDivElement>, isDown: boolean) {
    if (!drawMode) return;
    const rect = event.currentTarget.getBoundingClientRect();
    const x = Math.max(0, Math.min(1, (event.clientX - rect.left) / rect.width));
    const y = Math.max(0, Math.min(1, (event.clientY - rect.top) / rect.height));
    if (isDown) {
      setDragStart([x, y]);
    } else if (dragStart) {
      const x1 = Math.min(dragStart[0], x);
      const y1 = Math.min(dragStart[1], y);
      const x2 = Math.max(dragStart[0], x);
      const y2 = Math.max(dragStart[1], y);
      if (x2 - x1 > 0.02 && y2 - y1 > 0.02) {
        setBbox([
          Number(x1.toFixed(3)),
          Number(y1.toFixed(3)),
          Number(x2.toFixed(3)),
          Number(y2.toFixed(3)),
        ]);
      }
      setDragStart(null);
    }
  }

  return (
    <>
      <div className="mb-4 flex flex-wrap items-end gap-4">
        <Field label="Recording">
          <select
            className={`${inputStyle} min-w-72`}
            value={recId ?? ""}
            onChange={(e) => {
              setSelectedId(e.target.value);
              setSelectedAnnId(null);
              setMergeTargetId(null);
              setBbox(null);
              setParticipantId("");
              setCurrentTime(0);
              setDuration(0);
              setStartS(0);
              setEndS(2);
            }}
          >
            {recordings.data?.length === 0 && <option value="">No recordings yet</option>}
            {recordings.data?.map((rec) => (
              <option key={rec.id} value={rec.id}>
                {rec.scenario || "unassigned"} · {rec.participants.join(", ") || "nobody"} ·{" "}
                {rec.duration_s.toFixed(1)}s
                · v{rec.annotation_version} ({rec.review_status})
              </option>
            ))}
          </select>
        </Field>
        <Button disabled={!recId || busySug} onClick={() => void runSuggestions()}>
          {busySug ? "Analysing…" : "Generate AI suggestions"}
        </Button>
        <a
          href={labelsCsvUrl()}
          className="inline-flex h-10 items-center rounded-md border border-line px-4 text-sm"
        >
          Export labels.csv
        </a>
      </div>

      <ErrorNote error={error ?? recordings.error ?? annotations.error} />

      {!recId ? (
        <p className="text-sm text-muted">
          Record or upload a household video on the Collect page first.
        </p>
      ) : (
        <div className="grid gap-6 lg:grid-cols-[1fr_22rem]">
          <div className="space-y-4">
            <div
              className="relative overflow-hidden rounded-md border border-line bg-black"
              onMouseDown={(e) => handleCanvasMouse(e, true)}
              onMouseUp={(e) => handleCanvasMouse(e, false)}
            >
              <video
                ref={videoRef}
                src={recordingVideoUrl(recId)}
                controls={!drawMode}
                className="w-full"
                onTimeUpdate={(e) => setCurrentTime(e.currentTarget.currentTime)}
                onLoadedMetadata={(e) => setDuration(e.currentTarget.duration)}
              />
              {bbox && (
                <div
                  className="pointer-events-none absolute border-2 border-red-500"
                  style={{
                    left: `${bbox[0] * 100}%`,
                    top: `${bbox[1] * 100}%`,
                    width: `${(bbox[2] - bbox[0]) * 100}%`,
                    height: `${(bbox[3] - bbox[1]) * 100}%`,
                  }}
                />
              )}
              {drawMode && (
                <p className="pointer-events-none absolute left-2 top-2 rounded bg-black/75 px-2 py-1 text-xs text-white">
                  Drag on frame to draw bounding box
                </p>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2 text-xs">
              <Button
                onClick={() => {
                  const vid = videoRef.current;
                  if (vid) vid.currentTime = Math.max(0, vid.currentTime - 1 / (recording?.fps || 25));
                }}
              >
                ← Frame
              </Button>
              <Button
                onClick={() => {
                  const vid = videoRef.current;
                  if (vid) vid.currentTime = Math.min(effectiveDuration, vid.currentTime + 1 / (recording?.fps || 25));
                }}
              >
                Frame →
              </Button>
              <select
                className={`${inputStyle} w-24`}
                aria-label="Playback speed"
                value={speed}
                onChange={(e) => setSpeed(Number(e.target.value))}
              >
                {[0.25, 0.5, 1, 1.5, 2].map((s) => (
                  <option key={s} value={s}>
                    {s}x
                  </option>
                ))}
              </select>
              <span className="tabular-nums text-muted">
                {currentTime.toFixed(2)}s / {effectiveDuration.toFixed(2)}s
              </span>
              <Button
                look={drawMode ? "primary" : "plain"}
                onClick={() => setDrawMode((d) => !d)}
              >
                {drawMode ? "Finish bbox" : "Draw bbox"}
              </Button>
              {bbox && <Button onClick={() => setBbox(null)}>Clear bbox</Button>}
            </div>

            {/* Ground truth timeline lane */}
            <div className="rounded-md border border-line bg-panel p-3">
              <p className="mb-1.5 text-xs font-medium">Ground truth intervals (saved in SQLite)</p>
              <div className="relative h-8 w-full overflow-hidden rounded bg-line/40">
                {annotations.data?.map((ann) => (
                  <button
                    key={ann.id}
                    type="button"
                    title={`${ann.label} ${ann.start_s}s–${ann.end_s}s (${ann.provenance})`}
                    onClick={() => {
                      setSelectedAnnId(ann.id);
                      if (videoRef.current) videoRef.current.currentTime = ann.start_s;
                    }}
                    className={`absolute top-0 h-full border-r border-black/30 text-[10px] font-medium text-white ${
                      selectedAnnId === ann.id ? "ring-2 ring-white" : ""
                    }`}
                    style={{
                      left: `${(ann.start_s / effectiveDuration) * 100}%`,
                      width: `${Math.max(1.5, ((ann.end_s - ann.start_s) / effectiveDuration) * 100)}%`,
                      backgroundColor: LABEL_COLOURS[ann.label] ?? "#666",
                    }}
                  >
                    {ann.label}
                  </button>
                ))}
                <div
                  className="pointer-events-none absolute top-0 h-full w-0.5 bg-white"
                  style={{ left: `${(currentTime / effectiveDuration) * 100}%` }}
                />
              </div>

              <p className="mb-1.5 mt-3 text-xs font-medium text-muted">
                AI suggestions (not ground truth until confirmed)
              </p>
              <div className="relative h-6 w-full overflow-hidden rounded bg-line/30">
                {pendingSuggestions.map((sug) => (
                  <div
                    key={sug.id}
                    title={`AI: ${sug.label} ${sug.start_s}s–${sug.end_s}s`}
                    className="absolute top-0 h-full border border-dashed border-white/60 text-[10px] text-white/90"
                    style={{
                      left: `${(sug.start_s / effectiveDuration) * 100}%`,
                      width: `${Math.max(1.5, ((sug.end_s - sug.start_s) / effectiveDuration) * 100)}%`,
                      backgroundColor: "rgba(100,116,139,0.5)",
                    }}
                  >
                    {sug.label}
                  </div>
                ))}
              </div>
            </div>

            {pendingSuggestions.length > 0 && (
              <div className="rounded-md border border-line bg-panel p-3">
                <h3 className="text-xs font-semibold">Pending AI suggestions ({pendingSuggestions.length})</h3>
                <ul className="mt-2 max-h-48 space-y-1.5 overflow-y-auto text-xs">
                  {pendingSuggestions.map((sug) => (
                    <li
                      key={sug.id}
                      className="flex flex-wrap items-center justify-between gap-2 rounded border border-line px-2 py-1.5"
                    >
                      <span className="tabular-nums">
                        #{sug.track_id ?? "?"} <strong>{sug.label}</strong>{" "}
                        {sug.start_s.toFixed(2)}s–{sug.end_s.toFixed(2)}s
                        {sug.confidence !== null && ` (${Math.round(sug.confidence * 100)}%)`}
                      </span>
                      <span className="flex gap-2">
                        <button
                          type="button"
                          className="text-accent underline"
                          onClick={() =>
                            void acceptSuggestion(sug.id, {
                              participant_id: participantId || recording?.participant_id || "",
                            }).catch(setError)
                          }
                        >
                          Confirm
                        </button>
                        <button
                          type="button"
                          className="text-muted underline"
                          onClick={() => void dismissSuggestion(sug.id).catch(setError)}
                        >
                          Dismiss
                        </button>
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            <div className="rounded-md border border-line bg-panel p-3">
              <h3 className="text-xs font-semibold">
                Saved ground-truth intervals ({annotations.data?.length ?? 0})
              </h3>
              <ul className="mt-2 space-y-1.5 text-xs">
                {annotations.data?.map((ann) => (
                  <li
                    key={ann.id}
                    className={`flex flex-wrap items-center justify-between gap-2 rounded border px-2 py-1.5 ${
                      selectedAnnId === ann.id ? "border-accent bg-accent/10" : "border-line"
                    }`}
                  >
                    <button
                      type="button"
                      className="text-left tabular-nums"
                      onClick={() => {
                        setSelectedAnnId(ann.id);
                        if (videoRef.current) videoRef.current.currentTime = ann.start_s;
                      }}
                    >
                      <strong>{ann.label}</strong> {ann.start_s.toFixed(2)}s–{ann.end_s.toFixed(2)}s
                      {" · "}
                      {ann.provenance} · {ann.review_status} · v{ann.annotation_version}
                      {ann.uncertain ? " · uncertain" : ""}
                      {ann.missed_person ? " · missed" : ""}
                      {ann.bbox ? " · bbox" : ""}
                    </button>
                    <span className="flex gap-2">
                      <button
                        type="button"
                        className="underline"
                        onClick={() =>
                          void splitAnnotation(ann.id, Number(currentTime.toFixed(2))).catch(setError)
                        }
                      >
                        Split here
                      </button>
                      {mergeTargetId && mergeTargetId !== ann.id ? (
                        <button
                          type="button"
                          className="text-accent underline"
                          onClick={() =>
                            void mergeAnnotations(mergeTargetId, ann.id)
                              .then(() => setMergeTargetId(null))
                              .catch(setError)
                          }
                        >
                          Merge into this
                        </button>
                      ) : (
                        <button
                          type="button"
                          className="text-muted underline"
                          onClick={() =>
                            setMergeTargetId(mergeTargetId === ann.id ? null : ann.id)
                          }
                        >
                          {mergeTargetId === ann.id ? "Cancel merge" : "Merge"}
                        </button>
                      )}
                      {ann.review_status !== "approved" && (
                        <button
                          type="button"
                          className="text-accent underline"
                          onClick={() =>
                            void updateAnnotation(ann.id, { review_status: "approved" }).catch(
                              setError,
                            )
                          }
                        >
                          Approve
                        </button>
                      )}
                      <ConfirmButton
                        label="Delete"
                        question="Remove interval?"
                        onConfirm={() => deleteAnnotation(ann.id)}
                      />
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          </div>

          <aside className="space-y-4">
            <div className="space-y-3 rounded-md border border-line bg-panel p-4">
              <h2 className="text-sm font-semibold">Add ground-truth interval</h2>
              <div className="grid grid-cols-2 gap-2">
                <Field label="Start (s)">
                  <input
                    type="number"
                    step="0.1"
                    className={inputStyle}
                    value={startS}
                    onChange={(e) => setStartS(Number(e.target.value))}
                  />
                </Field>
                <Field label="End (s)">
                  <input
                    type="number"
                    step="0.1"
                    className={inputStyle}
                    value={endS}
                    onChange={(e) => setEndS(Number(e.target.value))}
                  />
                </Field>
              </div>
              <div className="flex flex-wrap gap-2">
                <Button onClick={() => setStartS(Number(currentTime.toFixed(2)))}>
                  Set start (I)
                </Button>
                <Button onClick={() => setEndS(Number(currentTime.toFixed(2)))}>
                  Set end (O)
                </Button>
                <Button
                  onClick={() => {
                    setStartS(0);
                    setEndS(effectiveDuration);
                  }}
                >
                  Whole recording
                </Button>
              </div>
              {several && !bbox && (
                <p className="text-xs text-warn">
                  Several people are in this recording. Use “Draw bbox” to draw round the one this
                  label is about: without it, the label can&apos;t be used for training or testing.
                </p>
              )}
              <Field label="Label (keys 1–8)">
                <select
                  className={inputStyle}
                  value={label}
                  onChange={(e) => setLabel(e.target.value as GroundTruthLabel)}
                >
                  {GROUND_TRUTH_LABELS.map((l, idx) => (
                    <option key={l} value={l}>
                      {idx + 1}. {l.replace("_", " ")}
                    </option>
                  ))}
                </select>
              </Field>
              <div className="grid grid-cols-2 gap-2">
                <Field label="Participant">
                  <select
                    className={inputStyle}
                    value={participantId || recording?.participant_id || ""}
                    onChange={(e) => setParticipantId(e.target.value)}
                  >
                    {recording?.participants.length === 0 && <option value="">Nobody</option>}
                    {recording?.participants.map((name) => (
                      <option key={name}>{name}</option>
                    ))}
                  </select>
                </Field>
                <Field label="Track ID">
                  <input
                    className={inputStyle}
                    value={trackId}
                    onChange={(e) => setTrackId(e.target.value)}
                    placeholder="optional"
                  />
                </Field>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <Field label="Occlusion">
                  <select
                    className={inputStyle}
                    value={occlusion}
                    onChange={(e) => setOcclusion(e.target.value as AnnotationInterval["occlusion"])}
                  >
                    {OCCLUSION_OPTIONS.map((o) => (
                      <option key={o.value} value={o.value}>
                        {o.label}
                      </option>
                    ))}
                  </select>
                </Field>
                <Field label="Visibility">
                  <select
                    className={inputStyle}
                    value={visibility}
                    onChange={(e) => setVisibility(e.target.value as AnnotationInterval["visibility"])}
                  >
                    {VISIBILITY_OPTIONS.map((o) => (
                      <option key={o.value} value={o.value}>
                        {o.label}
                      </option>
                    ))}
                  </select>
                </Field>
              </div>
              <div className="flex flex-wrap gap-4 text-xs">
                <label className="flex items-center gap-1.5">
                  <input
                    type="checkbox"
                    checked={uncertain}
                    onChange={(e) => setUncertain(e.target.checked)}
                  />
                  Uncertain / unobservable
                </label>
                <label className="flex items-center gap-1.5">
                  <input
                    type="checkbox"
                    checked={missedPerson}
                    onChange={(e) => setMissedPerson(e.target.checked)}
                  />
                  Missed person
                </label>
              </div>
              <Field label="Notes">
                <input
                  className={inputStyle}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Optional detail"
                />
              </Field>
              <Button look="primary" className="w-full" onClick={() => void saveNewInterval()}>
                Save interval
              </Button>
            </div>

            <div className="rounded-md border border-line bg-panel p-3 text-xs text-muted">
              <p className="font-semibold text-ink">Keyboard shortcuts</p>
              <ul className="mt-1.5 space-y-1">
                <li>Space: Play / pause</li>
                <li>← / →: Step one frame</li>
                <li>I / O: Set interval start / end</li>
                <li>1–8: Choose ground-truth label</li>
                <li>S: Split selected interval at playhead</li>
              </ul>
            </div>
          </aside>
        </div>
      )}
    </>
  );
}
