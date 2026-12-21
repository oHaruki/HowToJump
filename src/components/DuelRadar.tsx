import { TIERS } from "@/lib/tiers";

const CX = 235, CY = 165, R = 118;
const TOP = TIERS.length;
const RINGS = [4, 8, 12, 16];

/** Two players' skills as two shapes on one radar, `a` in front. */
export function DuelRadar({ skills }: { skills: Array<{ label: string; a: number; b: number }> }) {
  const angle = (i: number) => -Math.PI / 2 + (i * 2 * Math.PI) / skills.length;
  const at = (i: number, r: number) =>
    [CX + r * Math.cos(angle(i)), CY + r * Math.sin(angle(i))].map((v) => Number(v.toFixed(2)));
  const shape = (values: number[]) =>
    values.map((v, i) => at(i, (R * Math.max(0, Math.min(TOP, v))) / TOP).join(",")).join(" ");

  return (
    <svg className="radar" viewBox="0 0 470 330" aria-hidden="true">
      {RINGS.map((r) => (
        <polygon key={r} className="radar-ring" points={shape(skills.map(() => r))} />
      ))}
      {skills.map((s, i) => {
        const [x, y] = at(i, R);
        return <line key={s.label} className="radar-axis" x1={CX} y1={CY} x2={x} y2={y} />;
      })}
      <polygon className="rv-shape" data-them points={shape(skills.map((s) => s.b))} />
      <polygon className="rv-shape" points={shape(skills.map((s) => s.a))} />
      {skills.map((s, i) => {
        const [x, y] = at(i, R + 18);
        const side = Math.cos(angle(i));
        return (
          <text key={s.label} className="radar-label" x={x} y={y + 4} textAnchor={side > 0.3 ? "start" : side < -0.3 ? "end" : "middle"}>
            {s.label}
          </text>
        );
      })}
    </svg>
  );
}
