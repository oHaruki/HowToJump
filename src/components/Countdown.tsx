"use client";

import { useEffect, useState } from "react";

const pad = (n: number) => String(n).padStart(2, "0");

/** Time left until `end` (ms), as h:mm:ss, ticking each second. */
export function Countdown({ end }: { end: number }) {
  const [now, setNow] = useState<number | null>(null);

  useEffect(() => {
    setNow(Date.now());
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);

  if (now == null) return <span suppressHydrationWarning>&nbsp;</span>;
  const left = Math.max(0, Math.floor((end - now) / 1000));
  const h = Math.floor(left / 3600);
  const m = Math.floor((left % 3600) / 60);
  return (
    <time dateTime={new Date(end).toISOString()}>
      {h}:{pad(m)}:{pad(left % 60)}
    </time>
  );
}
