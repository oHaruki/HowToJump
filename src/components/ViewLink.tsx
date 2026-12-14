"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useLayoutEffect, type ComponentProps, type MouseEvent } from "react";

let finish: (() => void) | null = null;

/** A link that moves to its page inside a view transition, where the browser has them. */
export function ViewLink({ href, onClick, ...props }: ComponentProps<typeof Link> & { href: string }) {
  const router = useRouter();

  // The new page has replaced this one once this unmounts.
  useLayoutEffect(() => () => {
    finish?.();
    finish = null;
  }, []);

  function go(e: MouseEvent<HTMLAnchorElement>) {
    onClick?.(e);
    if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    if (!document.startViewTransition || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    e.preventDefault();
    document.startViewTransition(
      () =>
        new Promise<void>((resolve) => {
          finish = resolve;
          setTimeout(resolve, 3000);
          router.push(href);
        }),
    );
  }

  return <Link href={href} onClick={go} onMouseEnter={() => router.prefetch(href)} {...props} />;
}
