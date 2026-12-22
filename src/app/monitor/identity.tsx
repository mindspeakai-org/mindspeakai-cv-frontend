"use client";

import Link from "next/link";
import { useId, useState } from "react";
import { Button, ErrorNote, inputStyle } from "@/components/ui";
import { assignSegment, usePeople } from "@/lib/api";

const NOBODY = "nobody";

/** Agrees with who someone probably is, without waiting for their face. */
export function ConfirmLikely({
  segmentId,
  person_id,
  name,
}: {
  segmentId: string;
  person_id: number;
  name: string;
}) {
  const [error, setError] = useState<unknown>(null);
  return (
    <>
      <Button
        className="mt-2 mr-2 h-9 px-3"
        onClick={() => {
          setError(null);
          assignSegment(segmentId, person_id).catch(setError);
        }}
      >
        Yes, this is {name}
      </Button>
      <ErrorNote error={error} />
    </>
  );
}

/**
 * Says who a stretch of a track is, corrects it, or clears it to nobody in particular. The
 * backend refuses someone who is already someone else at the same time, and says why.
 */
export function AssignIdentity({
  segmentId,
  personId,
  who,
}: {
  segmentId: string;
  personId: number | null; // who it is now, if anyone
  who: string; // "Person #4" or a name, to say which one is being changed
}) {
  const { data: people } = usePeople();
  const [open, setOpen] = useState(false);
  const [choice, setChoice] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const id = useId();

  if (!open) {
    return (
      <Button
        className="mt-2 h-9 px-3"
        aria-label={personId === null ? `Assign identity to ${who}` : `Correct ${who}`}
        onClick={() => {
          setChoice(personId === null ? "" : String(personId));
          setError(null);
          setOpen(true);
        }}
      >
        {personId === null ? "Assign identity" : "Correct"}
      </Button>
    );
  }

  async function save() {
    setBusy(true);
    setError(null);
    try {
      await assignSegment(segmentId, choice === NOBODY ? null : Number(choice));
      setOpen(false);
    } catch (problem) {
      setError(problem);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mt-2">
      <label htmlFor={id} className="sr-only">
        Who is {who}?
      </label>
      <div className="flex flex-wrap gap-2">
        <select
          id={id}
          className={`${inputStyle} min-w-0 flex-1 basis-40`}
          value={choice}
          onChange={(event) => setChoice(event.target.value)}
        >
          <option value="" disabled>
            Choose who this is
          </option>
          {(people ?? []).map((person) => (
            <option key={person.id} value={person.id}>
              {person.name}
            </option>
          ))}
          <option value={NOBODY}>Nobody in particular</option>
        </select>
        <Button look="primary" disabled={busy || choice === ""} onClick={() => void save()}>
          {busy ? "Saving…" : "Save"}
        </Button>
        <Button disabled={busy} onClick={() => setOpen(false)}>
          Cancel
        </Button>
      </div>
      {people?.length === 0 && (
        <p className="mt-1 text-xs text-muted">
          Nobody has been added yet. Add household members on{" "}
          <Link href="/people" className="underline">
            the People page
          </Link>
          .
        </p>
      )}
      <ErrorNote error={error} />
    </div>
  );
}
