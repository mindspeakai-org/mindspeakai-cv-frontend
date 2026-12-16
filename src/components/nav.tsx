"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

const LINKS = [
  ["/", "Overview"],
  ["/people", "People"],
  ["/activities", "Activities"],
  ["/record", "Record"],
  ["/clips", "Clips"],
  ["/train", "Train"],
  ["/live", "Live"],
] as const;

export function Nav() {
  const path = usePathname();
  return (
    <nav className="border-b border-line bg-panel" aria-label="Main">
      <ul className="mx-auto flex max-w-6xl gap-5 overflow-x-auto px-4 sm:px-6">
        {LINKS.map(([href, label]) => {
          const current = (path.replace(/\/$/, "") || "/") === href;
          return (
            <li key={href}>
              <Link
                href={href}
                aria-current={current ? "page" : undefined}
                className={`block border-b-2 py-3.5 text-sm font-medium ${
                  current
                    ? "border-accent text-ink"
                    : "border-transparent text-muted hover:text-ink"
                }`}
              >
                {label}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
