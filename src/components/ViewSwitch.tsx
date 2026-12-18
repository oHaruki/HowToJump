"use client";

import { useTransition } from "react";
import { useRouter } from "next/navigation";
import { PACK_VIEW_COOKIE, type PackView } from "@/lib/view";

/** Swaps a pack page between its list and grid, remembered in a cookie for a year. */
export function ViewSwitch({ view }: { view: PackView }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const pick = (v: PackView) => {
    if (v === view) return;
    document.cookie = PACK_VIEW_COOKIE + "=" + v + "; path=/; max-age=31536000; samesite=lax";
    start(() => router.refresh());
  };
  return (
    <div className="view-switch" role="group" aria-label="View" data-pending={pending || undefined}>
      {(["list", "grid"] as const).map((v) => (
        <button key={v} type="button" aria-pressed={v === view} onClick={() => pick(v)}>
          {v === "list" ? (
            <svg viewBox="0 0 16 16" aria-hidden="true">
              <path d="M2 3.5h12M2 8h12M2 12.5h12" />
            </svg>
          ) : (
            <svg viewBox="0 0 16 16" aria-hidden="true">
              <rect x="2" y="2" width="5" height="5" rx="1" />
              <rect x="9" y="2" width="5" height="5" rx="1" />
              <rect x="2" y="9" width="5" height="5" rx="1" />
              <rect x="9" y="9" width="5" height="5" rx="1" />
            </svg>
          )}
          {v === "list" ? "List" : "Grid"}
        </button>
      ))}
    </div>
  );
}
