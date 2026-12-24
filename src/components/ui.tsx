"use client";

import { useState, type ComponentProps, type ReactNode } from "react";

const STYLES = {
  primary: "bg-accent text-accent-ink hover:opacity-90",
  plain: "border border-line bg-panel text-ink hover:border-muted",
  danger: "border border-line bg-panel text-bad hover:border-bad",
};

export function Button({
  look = "plain",
  className = "",
  ...props
}: ComponentProps<"button"> & { look?: keyof typeof STYLES }) {
  return (
    <button
      type="button"
      className={`inline-flex h-10 shrink-0 items-center justify-center rounded-md px-4 text-sm font-medium disabled:cursor-not-allowed disabled:opacity-50 ${STYLES[look]} ${className}`}
      {...props}
    />
  );
}

/** Asks once more, in place, before doing something that can't be undone. */
export function ConfirmButton({
  label,
  question,
  onConfirm,
}: {
  label: string;
  question: string;
  onConfirm: () => Promise<unknown>;
}) {
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);

  if (!asking) {
    return (
      <Button look="danger" onClick={() => setAsking(true)}>
        {label}
      </Button>
    );
  }
  return (
    <span className="flex flex-wrap items-center gap-2">
      <span className="text-sm">{question}</span>
      <Button
        look="danger"
        autoFocus
        disabled={busy}
        onClick={async () => {
          setBusy(true);
          try {
            await onConfirm();
          } finally {
            setBusy(false);
            setAsking(false);
          }
        }}
      >
        {busy ? "Deleting…" : "Delete"}
      </Button>
      <Button disabled={busy} onClick={() => setAsking(false)}>
        Keep
      </Button>
    </span>
  );
}

export const inputStyle =
  "h-10 w-full rounded-md border border-line bg-panel px-3 text-sm text-ink disabled:opacity-50";

export function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="block text-sm font-medium">
      <span className="mb-1.5 block">{label}</span>
      {children}
    </label>
  );
}

export function PageTitle({ children, hint }: { children: ReactNode; hint?: string }) {
  return (
    <header className="mb-6">
      <h1 className="text-2xl font-semibold tracking-tight">{children}</h1>
      {hint && <p className="mt-1 max-w-prose text-sm text-muted">{hint}</p>}
    </header>
  );
}

export function ErrorNote({ error }: { error: unknown }) {
  if (!error) return null;
  return (
    <p role="alert" className="my-3 text-sm text-bad">
      {error instanceof Error ? error.message : String(error)}
    </p>
  );
}

export function Toggle({
  checked,
  onChange,
  disabled = false,
  children,
}: {
  checked: boolean;
  onChange: (on: boolean) => void;
  disabled?: boolean;
  children: ReactNode;
}) {
  return (
    <label className={`flex min-h-11 items-center gap-2 ${disabled ? "opacity-50" : ""}`}>
      <input
        type="checkbox"
        className="size-4 accent-accent"
        checked={checked}
        disabled={disabled}
        onChange={(event) => onChange(event.target.checked)}
      />
      {children}
    </label>
  );
}
