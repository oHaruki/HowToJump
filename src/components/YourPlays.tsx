import { GradeLetter } from "@/components/ui";
import { timeAgo } from "@/lib/time";
import { bestsOver } from "@/lib/history";
import type { HistoryPlay } from "@/lib/queries";
import "./history.css";

/** How many plays the list shows. */
const SHOWN = 10;

/** The signed in player's plays on a map: each new best in turn, then the latest plays. */
export function YourPlays({ rows, plays, passes }: { rows: HistoryPlay[]; plays: number; passes: number }) {
  const bests = bestsOver(rows);
  const best = new Set(bests.map((b) => b.osuScoreId));
  return (
    <section className="sb yp">
      <div className="sb-head">
        <div className="sb-title">
          <h2>Your plays</h2>
          <span className="sb-count">
            {plays} {plays === 1 ? "play" : "plays"}, {passes} {passes === 1 ? "pass" : "passes"}
          </span>
        </div>
      </div>
      {bests.length > 1 ? (
        <ol className="yp-bests" aria-label="Your bests so far">
          {bests.map((b) => (
            <li key={b.osuScoreId}>
              <GradeLetter grade={b.grade ?? "Pass"} size="sm" />
              <b>{b.missCount === 1 ? "1 miss" : b.missCount + " misses"}</b>
              <span>{timeAgo(b.playedAt)}</span>
            </li>
          ))}
        </ol>
      ) : null}
      <ol className="yp-list">
        {rows.slice(0, SHOWN).map((r) => (
          <li key={r.osuScoreId} data-failed={r.passed ? undefined : true}>
            {r.passed ? <GradeLetter grade={r.grade ?? "Pass"} size="sm" /> : <span className="yp-fail">Fail</span>}
            <b>{r.missCount === 1 ? "1 miss" : r.missCount + " misses"}</b>
            <span className="num">{r.accuracy != null ? r.accuracy.toFixed(2) + "%" : "·"}</span>
            <span className="yp-note">
              {!r.passed && r.completion != null
                ? "Failed " + Math.floor(r.completion) + "% in"
                : best.has(r.osuScoreId) && bests.length > 1
                  ? "New best"
                  : null}
            </span>
            <span className="small">{timeAgo(r.playedAt)}</span>
          </li>
        ))}
      </ol>
    </section>
  );
}
