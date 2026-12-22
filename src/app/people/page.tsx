"use client";

import { useState } from "react";
import { EnrolFace } from "@/components/enrol-face";
import { InviteLink } from "@/components/invite-link";
import { Button, ConfirmButton, ErrorNote, Field, inputStyle, PageTitle } from "@/components/ui";
import { addPerson, deleteFace, deletePerson, useClips, useMe, usePeople } from "@/lib/api";
import { PersonMemory } from "./memory";

export default function People() {
  const { data: me } = useMe();
  const people = usePeople();
  const clips = useClips();
  const [name, setName] = useState("");
  const [consent, setConsent] = useState(false);
  const [enrolling, setEnrolling] = useState<number | null>(null);
  const [remembering, setRemembering] = useState<number | null>(null);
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
      {me?.owner ? (
        <PageTitle
          hint={
            me.hosted
              ? "Everyone who will be recorded. Invite them to record themselves, or add them here and record them yourself."
              : "Everyone who will be recorded. Recordings stay on the computer running the demo."
          }
        >
          People
        </PageTitle>
      ) : (
        <PageTitle hint="Deleting yourself removes your videos, movement data and face from the server, along with any model that learned from them, and signs you out.">
          Your data
        </PageTitle>
      )}

      {me?.owner && me.hosted && (
        <div className="mb-8">
          <InviteLink />
        </div>
      )}
      {me?.owner && (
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
      )}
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
                  {me?.owner && (
                    <Button
                      aria-expanded={remembering === person.id}
                      aria-label={`What is remembered of ${person.name}`}
                      onClick={() =>
                        setRemembering(remembering === person.id ? null : person.id)
                      }
                    >
                      {remembering === person.id ? "Hide history" : "History"}
                    </Button>
                  )}
                  <Button
                    aria-expanded={enrolling === person.id}
                    onClick={() => setEnrolling(enrolling === person.id ? null : person.id)}
                  >
                    {enrolling === person.id
                      ? "Close"
                      : person.has_face
                        ? "Update face"
                        : "Enrol face"}
                  </Button>
                  {me?.owner && me.hosted && <InviteLink person={person} />}
                  {person.has_face && (
                    <ConfirmButton
                      label="Remove face"
                      question={`Remove ${person.name}'s face?`}
                      onConfirm={() => deleteFace(person.id).catch(setError)}
                    />
                  )}
                  <ConfirmButton
                    label={me?.owner ? "Delete" : "Delete me"}
                    question={`Delete ${person.name}, ${clipCount} and all household footage of them?`}
                    onConfirm={() => deletePerson(person.id).catch(setError)}
                  />
                </div>
              </div>
              {remembering === person.id && <PersonMemory person={person} />}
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
