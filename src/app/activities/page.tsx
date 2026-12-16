"use client";

import { useState } from "react";
import { Button, ConfirmButton, ErrorNote, Field, inputStyle, PageTitle } from "@/components/ui";
import { addActivity, deleteActivity, useActivities, type Activity } from "@/lib/api";

const KINDS = {
  action: "Something to recognise",
  background: "Background, not an activity",
};

export default function Activities() {
  const activities = useActivities();
  const [name, setName] = useState("");
  const [kind, setKind] = useState<Activity["kind"]>("action");
  const [error, setError] = useState<unknown>(null);

  async function add(event: React.FormEvent) {
    event.preventDefault();
    setError(null);
    try {
      await addActivity(name, kind);
      setName("");
      setKind("action");
    } catch (problem) {
      setError(problem);
    }
  }

  return (
    <>
      <PageTitle hint="Add what you want to recognise, like combing. Also add background clips, like sitting still or scratching your head, so the model learns when to say nothing.">
        Activities
      </PageTitle>

      <form onSubmit={add} className="grid max-w-2xl gap-3 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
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
        <Field label="Type">
          <select
            className={inputStyle}
            value={kind}
            onChange={(e) => setKind(e.target.value as Activity["kind"])}
          >
            <option value="action">{KINDS.action}</option>
            <option value="background">{KINDS.background}</option>
          </select>
        </Field>
        <Button look="primary" type="submit" disabled={!name.trim()}>
          Add activity
        </Button>
      </form>
      <ErrorNote error={error ?? activities.error} />

      <ul className="mt-8 divide-y divide-line border-y border-line">
        {activities.data?.map((activity) => (
          <li key={activity.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
            <div className="min-w-0">
              <p className="truncate font-medium">{activity.name}</p>
              <p className="text-sm text-muted">{KINDS[activity.kind]}</p>
            </div>
            <ConfirmButton
              label="Delete"
              question={`Delete ${activity.name}?`}
              onConfirm={() => deleteActivity(activity.id).catch(setError)}
            />
          </li>
        ))}
      </ul>
      {activities.data?.length === 0 && (
        <p className="py-4 text-sm text-muted">No activities yet. Combing is a good first one.</p>
      )}
    </>
  );
}
