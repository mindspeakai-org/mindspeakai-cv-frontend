"use client";

import { usePathname } from "next/navigation";
import type { ReactNode } from "react";
import { ErrorNote, PageTitle } from "@/components/ui";
import { SignedOut, useMe } from "@/lib/api";

export const OWNER_PAGES = ["/activities", "/train", "/live"];
const OPEN_PAGES = ["/join", "/pair"];

/** Shows a page only to people who can use it. The server checks every request as well. */
export function Gate({ children }: { children: ReactNode }) {
  const path = usePathname().replace(/\/$/, "") || "/";
  const { data: me, error } = useMe();

  if (OPEN_PAGES.includes(path)) return children;
  if (error instanceof SignedOut)
    return <PageTitle hint={error.message}>You&apos;re not signed in</PageTitle>;
  if (!me) return <ErrorNote error={error} />;
  if (!me.owner && OWNER_PAGES.includes(path))
    return <PageTitle hint="Only the organiser can use this page.">Not available</PageTitle>;
  return children;
}
