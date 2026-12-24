"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { OWNER_PAGES } from "@/components/gate";
import { signOut, useMe } from "@/lib/api";

const LINKS = [
  ["/", "Overview"],
  ["/people", "People"],
  ["/activities", "Activities"],
  ["/record", "Record"],
  ["/collect", "Collect"],
  ["/annotate", "Annotate"],
  ["/clips", "Clips"],
  ["/train", "Train"],
  ["/live", "Live"],
  ["/monitor", "Monitor"],
  ["/objects", "Object Inspector"],
  ["/check", "Check"],
] as const;

export function Nav() {
  const path = usePathname();
  const { data: me } = useMe();
  if (!me) return null;
  const links = LINKS.filter(([href]) => me.owner || !OWNER_PAGES.includes(href));
  return (
    <nav className="border-b border-line bg-panel" aria-label="Main">
      <ul className="mx-auto flex max-w-6xl gap-5 overflow-x-auto px-4 sm:px-6">
        {links.map(([href, label]) => {
          const current = (path.replace(/\/$/, "") || "/") === href;
          return (
            <li key={href}>
              <Link
                href={href}
                aria-current={current ? "page" : undefined}
                className={`block whitespace-nowrap border-b-2 py-3.5 text-sm font-medium ${
                  current
                    ? "border-accent text-ink"
                    : "border-transparent text-muted hover:text-ink"
                }`}
              >
                {href === "/people" && !me.owner ? "Your data" : label}
              </Link>
            </li>
          );
        })}
        {me.hosted && (
          <li className="ml-auto">
            <button
              type="button"
              className="whitespace-nowrap py-3.5 text-sm font-medium text-muted hover:text-ink"
              onClick={() => void signOut().catch(() => {})}
            >
              Sign out
            </button>
          </li>
        )}
      </ul>
    </nav>
  );
}
