"use client";

import { useState } from "react";
import { Button, ErrorNote, inputStyle } from "@/components/ui";
import { createLink, type Person } from "@/lib/api";

/** Makes a one-time link: for someone new, or to let a person back in. */
export function InviteLink({ person }: { person?: Person }) {
  const [link, setLink] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);

  async function make() {
    setBusy(true);
    setError(null);
    setCopied(false);
    try {
      setLink(await createLink(person?.id ?? null));
    } catch (problem) {
      setError(problem);
    } finally {
      setBusy(false);
    }
  }

  async function copy() {
    try {
      await navigator.clipboard.writeText(link ?? "");
      setCopied(true);
    } catch {
      setError("Couldn't copy. Select the link and copy it yourself.");
    }
  }

  return (
    <div className={link ? "w-full" : undefined}>
      <Button look={person ? "plain" : "primary"} onClick={make} disabled={busy}>
        {person ? "Sign-in link" : link ? "Make another invite" : "Invite someone"}
      </Button>
      {link && (
        <div className="mt-3 max-w-xl">
          <div className="flex gap-2">
            <input
              className={inputStyle}
              readOnly
              value={link}
              aria-label={person ? `Sign-in link for ${person.name}` : "Invite link"}
              onFocus={(e) => e.target.select()}
            />
            <Button onClick={copy}>{copied ? "Copied" : "Copy"}</Button>
          </div>
          <p className="mt-1.5 text-sm text-muted">
            {person
              ? `Works once, for a day. It opens ${person.name}'s recordings, so send it only to them.`
              : "Works once, for 7 days. Send it to one person."}
          </p>
        </div>
      )}
      <ErrorNote error={error} />
    </div>
  );
}
