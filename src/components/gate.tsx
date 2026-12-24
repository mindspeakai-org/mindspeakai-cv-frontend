"use client";

import { usePathname } from "next/navigation";
import type { ReactNode } from "react";
import { ErrorNote, PageTitle } from "@/components/ui";
import { SignedOut, useMe } from "@/lib/api";

export const OWNER_PAGES = [
  "/activities",
  "/collect",
  "/annotate",
  "/train",
  "/live",
  "/monitor",
  "/objects",
  "/check",
];
const OPEN_PAGES = ["/join", "/pair"];

/** Shows a page only to people who can use it. The server checks every request as well. */
export function Gate({ children }: { children: ReactNode }) {
  const path = usePathname().replace(/\/$/, "") || "/";
  const { data: me, error } = useMe();

  const open = OPEN_PAGES.includes(path);

  if (!open && error instanceof SignedOut)
    return <PageTitle hint={error.message}>You&apos;re not signed in</PageTitle>;
  if (!open && error && !me) return <ErrorNote error={error} />;
  if (!open && me && !me.owner && OWNER_PAGES.includes(path))
    return <PageTitle hint="Only the organiser can use this page.">Not available</PageTitle>;
  // Hidden rather than left out while checking, so Next.js can still prerender the page.
  return <div hidden={!open && !me}>{children}</div>;
}
