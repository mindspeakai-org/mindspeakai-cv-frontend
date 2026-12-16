"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { Button, ErrorNote, Field, inputStyle, PageTitle } from "@/components/ui";
import { pairPhone } from "@/lib/api";

/** Opened by scanning the QR code, which puts the code after the #. */
export default function Pair() {
  const router = useRouter();
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);

  // Fill in the code but leave the tap to the person, so a link alone can't pair a phone.
  useEffect(() => {
    const read = () => {
      const scanned = window.location.hash.slice(1);
      if (!scanned) return;
      setCode(scanned);
      window.history.replaceState(null, "", window.location.pathname);
    };
    read();
    window.addEventListener("hashchange", read);
    return () => window.removeEventListener("hashchange", read);
  }, []);

  async function pair(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await pairPhone(code);
      router.replace("/");
    } catch (problem) {
      setError(problem);
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <PageTitle hint="Enter the code shown on the computer running the demo. Each code works once.">
        Pair this phone
      </PageTitle>
      <form onSubmit={pair} className="max-w-xs space-y-4">
        <Field label="Code">
          <input
            className={`${inputStyle} text-lg uppercase tracking-widest`}
            value={code}
            onChange={(e) => setCode(e.target.value)}
            autoCapitalize="characters"
            autoComplete="off"
            autoCorrect="off"
            spellCheck={false}
            required
          />
        </Field>
        <Button look="primary" type="submit" className="w-full" disabled={busy || !code.trim()}>
          {busy ? "Pairing…" : "Pair"}
        </Button>
        <ErrorNote error={error} />
      </form>
    </>
  );
}
