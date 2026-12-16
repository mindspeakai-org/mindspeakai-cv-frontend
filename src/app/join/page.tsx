"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { Button, ErrorNote, Field, inputStyle, PageTitle } from "@/components/ui";
import { join } from "@/lib/api";

/** Opened from a one-time link, which puts the secret after the # so it is never in a server log. */
export default function Join() {
  const router = useRouter();
  const [token, setToken] = useState<string | null>(null); // null until the link has been read
  const [name, setName] = useState("");
  const [consent, setConsent] = useState(false);
  const [adult, setAdult] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);

  useEffect(() => {
    const read = () => {
      const secret = window.location.hash.slice(1);
      setToken((current) => secret || (current ?? ""));
      if (secret) window.history.replaceState(null, "", window.location.pathname);
    };
    read();
    window.addEventListener("hashchange", read);
    return () => window.removeEventListener("hashchange", read);
  }, []);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (!token) return;
    setBusy(true);
    setError(null);
    try {
      await join(token, isNew ? { name, consent, adult } : {});
      router.replace("/");
    } catch (problem) {
      setError(problem);
    } finally {
      setBusy(false);
    }
  }

  if (token === null) return null;
  if (token === "")
    return (
      <PageTitle hint="Open the link you were sent again. Each link works once, so if you've already used it, ask for a new one.">
        This page needs an invite link
      </PageTitle>
    );

  // A hint for what to ask. The server decides what the link really allows.
  const isNew = token.startsWith("join-");
  if (!isNew)
    return (
      <>
        <PageTitle hint="This link signs in this browser. Only continue on a device you trust.">
          Welcome back
        </PageTitle>
        <form onSubmit={submit}>
          <Button look="primary" type="submit" disabled={busy}>
            {busy ? "Signing in…" : "Sign in"}
          </Button>
          <ErrorNote error={error} />
        </form>
      </>
    );

  return (
    <>
      <PageTitle hint="You've been invited to record short videos of everyday activities, to teach a computer to recognise them.">
        Join the recording
      </PageTitle>
      <section className="max-w-prose space-y-2 text-sm">
        <h2 className="font-medium">What happens to your recordings</h2>
        <ul className="list-disc space-y-1.5 pl-5">
          <li>Your videos, without sound, are stored on the organiser&apos;s server.</li>
          <li>
            The computer measures how your body and hands move, and learns your way of moving. It
            can be used to recognise you.
          </li>
          <li>It measures your face only if you choose to enrol it.</li>
          <li>The organiser can watch your videos. Other contributors can&apos;t.</li>
          <li>
            You can delete any clip on the Clips page, or yourself and everything you recorded on the
            Your data page, at any time.
          </li>
        </ul>
        <p>Questions? Ask the person who invited you before you join.</p>
      </section>
      <form onSubmit={submit} className="mt-6 max-w-md space-y-4">
        <Field label="Name">
          <input
            className={inputStyle}
            value={name}
            onChange={(e) => setName(e.target.value)}
            maxLength={60}
            required
            autoComplete="name"
          />
        </Field>
        <label className="flex items-start gap-2.5 text-sm">
          <input
            type="checkbox"
            className="mt-0.5 size-4 shrink-0 accent-accent"
            checked={adult}
            onChange={(e) => setAdult(e.target.checked)}
          />
          I am 18 or older, and only I will be in the videos.
        </label>
        <label className="flex items-start gap-2.5 text-sm">
          <input
            type="checkbox"
            className="mt-0.5 size-4 shrink-0 accent-accent"
            checked={consent}
            onChange={(e) => setConsent(e.target.checked)}
          />
          I agree to being recorded, and to my videos and movement being stored and used to train
          this demo as described above.
        </label>
        <Button
          look="primary"
          type="submit"
          disabled={busy || !name.trim() || !consent || !adult}
        >
          {busy ? "Joining…" : "Join"}
        </Button>
        <ErrorNote error={error} />
      </form>
    </>
  );
}
