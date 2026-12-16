"use client";

import { useState } from "react";
import { EnrolFace } from "@/components/enrol-face";
import { Button, ConfirmButton, ErrorNote, Field, inputStyle, PageTitle } from "@/components/ui";
import { addPerson, deleteFace, deletePerson, useClips, usePeople } from "@/lib/api";

export default function People() {
  const people = usePeople();
  const clips = useClips();
  const [name, setName] = useState("");
  const [consent, setConsent] = useState(false);
  const [enrolling, setEnrolling] = useState<number | null>(null);
  const [error, setError] = useState<unknown>(null);

  async function add(event: React.FormEvent) {
    event.preventDefault();
    setError(null);
    try {
      await addPerson(name);
      setName("");
      setConsent(false);
    } catch (problem) {
      setError(problem);
    }
  }

  return (
    <>
      <PageTitle hint="Everyone who will be recorded. Recordings stay on the computer running the demo.">
        People
      </PageTitle>

      <form onSubmit={add} className="max-w-xl space-y-3">
        <div className="flex items-end gap-3">
          <div className="grow">
            <Field label="Name">
              <input
                className={inputStyle}
                value={name}
                onChange={(e) => setName(e.target.value)}
                maxLength={60}
                required
                autoComplete="off"
              />
            </Field>
          </div>
          <Button look="primary" type="submit" disabled={!name.trim() || !consent}>
            Add person
          </Button>
        </div>
        <label className="flex items-start gap-2.5 text-sm">
          <input
            type="checkbox"
            className="mt-0.5 size-4 accent-accent"
            checked={consent}
            onChange={(e) => setConsent(e.target.checked)}
          />
          They agree to being recorded, to their video and movement data being used to train this
          demo, and to their face being measured if they enrol it.
        </label>
      </form>
      <ErrorNote error={error ?? people.error} />

      <ul className="mt-8 divide-y divide-line border-y border-line">
        {people.data?.map((person) => {
          const count = clips.data?.filter((c) => c.person_id === person.id).length ?? 0;
          const clipCount = `${count} ${count === 1 ? "clip" : "clips"}`;
          return (
            <li key={person.id} className="py-3">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className="truncate font-medium">{person.name}</p>
                  <p className="text-sm text-muted">
                    {clipCount}, {person.has_face ? "face enrolled" : "no face enrolled"}, consent
                    given {new Date(person.consented_at).toLocaleDateString()}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    aria-expanded={enrolling === person.id}
                    onClick={() => setEnrolling(enrolling === person.id ? null : person.id)}
                  >
                    {enrolling === person.id
                      ? "Cancel"
                      : person.has_face
                        ? "Enrol face again"
                        : "Enrol face"}
                  </Button>
                  {person.has_face && (
                    <ConfirmButton
                      label="Remove face"
                      question={`Remove ${person.name}'s face?`}
                      onConfirm={() => deleteFace(person.id).catch(setError)}
                    />
                  )}
                  <ConfirmButton
                    label="Delete"
                    question={`Delete ${person.name} and ${clipCount}?`}
                    onConfirm={() => deletePerson(person.id).catch(setError)}
                  />
                </div>
              </div>
              {enrolling === person.id && (
                <EnrolFace person={person} onDone={() => setEnrolling(null)} />
              )}
            </li>
          );
        })}
      </ul>
      {people.data?.length === 0 && (
        <p className="py-4 text-sm text-muted">Nobody yet. Add the first person above.</p>
      )}
    </>
  );
}
