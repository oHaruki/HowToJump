/** Banners drawn from two colours and a seed, as SVG markup. */

export type BannerInput = { c1: string; c2: string; seed: number };

type Pt = [number, number];

const rng = (s: number) => () => (s = (s * 16807) % 2147483647) / 2147483647;
const f = (n: number) => n.toFixed(1);
const clamp = (v: number) => Math.max(0, Math.min(1, v));

/** Blends two "#rrggbb" colours. */
export function mix(a: string, b: string, t: number): string {
  const A = [1, 3, 5].map((i) => parseInt(a.slice(i, i + 2), 16));
  const B = [1, 3, 5].map((i) => parseInt(b.slice(i, i + 2), 16));
  return "#" + A.map((v, i) => Math.round(v + (B[i] - v) * t).toString(16).padStart(2, "0")).join("");
}

/** Smooth 2D noise, about -1 to 1, with three octaves. */
function noise2(seed: number) {
  const r = rng(seed * 7919 + 13);
  const p = [...Array(256).keys()];
  for (let i = 255; i > 0; i--) {
    const j = Math.floor(r() * (i + 1));
    [p[i], p[j]] = [p[j], p[i]];
  }
  const P = p.concat(p);
  const G = Array.from({ length: 256 }, () => {
    const a = r() * Math.PI * 2;
    return [Math.cos(a), Math.sin(a)];
  });
  const fade = (t: number) => t * t * t * (t * (t * 6 - 15) + 10);
  const dot = (h: number, x: number, y: number) => G[h][0] * x + G[h][1] * y;
  const n = (x: number, y: number) => {
    const X = Math.floor(x) & 255, Y = Math.floor(y) & 255;
    x -= Math.floor(x);
    y -= Math.floor(y);
    const u = fade(x), v = fade(y);
    const a = P[P[X] + Y], b = P[P[X + 1] + Y], c = P[P[X] + Y + 1], d = P[P[X + 1] + Y + 1];
    const l1 = dot(a, x, y) + (dot(b, x - 1, y) - dot(a, x, y)) * u;
    const l2 = dot(c, x, y - 1) + (dot(d, x - 1, y - 1) - dot(c, x, y - 1)) * u;
    return l1 + (l2 - l1) * v;
  };
  return (x: number, y: number) => {
    let s = 0, a = 1, fr = 1, t = 0;
    for (let i = 0; i < 3; i++) {
      s += a * n(x * fr, y * fr);
      t += a;
      a *= 0.5;
      fr *= 2;
    }
    return s / t;
  };
}

const SV = (body: string) =>
  `<svg viewBox="0 0 800 200" preserveAspectRatio="xMidYMid slice" aria-hidden="true">${body}</svg>`;

const grain = (p: string, a: number) =>
  `<filter id="${p}gr"><feTurbulence type="fractalNoise" baseFrequency=".8" numOctaves="2" seed="4" stitchTiles="stitch"/><feColorMatrix type="saturate" values="0"/></filter><rect width="800" height="200" filter="url(#${p}gr)" opacity="${a}" style="mix-blend-mode:overlay"/>`;

const dpath = (pts: Pt[]) => pts.map(([x, y], i) => `${i ? "L" : "M"}${f(x)} ${f(y)}`).join("");

function mesh(p: string, S: BannerInput, cols: string[], move: boolean): string {
  const r = rng(S.seed * 31 + 1);
  let o = `<rect width="800" height="200" fill="${mix(cols[1], "#000000", 0.5)}"/><defs>`;
  const bl = cols.map((c, i) => ({ c, x: r() * 800, y: r() * 200, rx: 230 + r() * 220, ry: 130 + r() * 90, i }));
  o += bl
    .map((b) => `<radialGradient id="${p}m${b.i}"><stop offset="0" stop-color="${b.c}"/><stop offset=".5" stop-color="${b.c}" stop-opacity=".55"/><stop offset="1" stop-color="${b.c}" stop-opacity="0"/></radialGradient>`)
    .join("") + "</defs>";
  o += bl
    .map((b) => {
      const dx = 110 + b.i * 25, dy = 30 + b.i * 6, d = 8 + b.i * 3;
      const anim = move
        ? `<animateTransform attributeName="transform" type="translate" values="${-dx} ${-dy};${dx} ${dy};${-dx} ${-dy}" dur="${d}s" begin="-${b.i * 2}s" repeatCount="indefinite" calcMode="spline" keyTimes="0;.5;1" keySplines=".45 0 .55 1;.45 0 .55 1"/>`
        : "";
      return `<g><ellipse cx="${f(b.x)}" cy="${f(b.y)}" rx="${f(b.rx)}" ry="${f(b.ry)}" fill="url(#${p}m${b.i})"/>${anim}</g>`;
    })
    .join("");
  return SV(o + grain(p, 0.22));
}

type Line = { pts: Pt[]; r1: number; r2: number; r3: number; r4: number };

function flowLines(S: BannerInput, n: number, steps: number, len: number): Line[] {
  const N = noise2(S.seed), r = rng(S.seed * 13 + 7), out: Line[] = [];
  for (let i = 0; i < n; i++) {
    let x = r() * 840 - 20, y = r() * 240 - 20;
    const pts: Pt[] = [[x, y]];
    for (let s = 0; s < steps; s++) {
      const a = N(x * 0.0032, y * 0.0032) * Math.PI * 3;
      x += Math.cos(a) * len;
      y += Math.sin(a) * len;
      pts.push([x, y]);
    }
    out.push({ pts, r1: r(), r2: r(), r3: r(), r4: r() });
  }
  return out;
}

function flow(S: BannerInput, cols: string[], bg: string): string {
  let o = `<rect width="800" height="200" fill="${bg}"/>`;
  for (const l of flowLines(S, 460, 34, 4)) {
    const c = cols[l.r1 < 0.45 ? 0 : l.r2 < 0.8 ? 1 : 2];
    o += `<path d="${dpath(l.pts)}" fill="none" stroke="${c}" stroke-width="${f(0.6 + l.r3 * 1.3)}" stroke-opacity="${f(0.35 + l.r4 * 0.5)}" stroke-linecap="round"/>`;
  }
  return SV(o);
}

function current(S: BannerInput, cols: string[], bg: string): string {
  let o = `<rect width="800" height="200" fill="${bg}"/>`, base = "", run = "";
  for (const l of flowLines(S, 300, 40, 4)) {
    const d = dpath(l.pts), c = cols[l.r1 < 0.45 ? 0 : l.r2 < 0.8 ? 1 : 2];
    base += `<path d="${d}" fill="none" stroke="${c}" stroke-width="${f(0.6 + l.r3)}" stroke-opacity=".18"/>`;
    run += `<path class="cu" pathLength="100" style="animation-duration:${f(3 + l.r4 * 5)}s;animation-delay:-${f(l.r3 * 8)}s" d="${d}" fill="none" stroke="${c}" stroke-width="${f(0.8 + l.r3 * 1.2)}" stroke-linecap="round"/>`;
  }
  return SV(o + base + run);
}

function lowpoly(p: string, S: BannerInput): string {
  const r = rng(S.seed * 17 + 5), C = 20, R = 6, cw = 800 / (C - 1), ch = 200 / (R - 1);
  const pt: Pt[][] = [];
  for (let j = 0; j < R; j++) {
    pt[j] = [];
    for (let i = 0; i < C; i++) {
      pt[j][i] = [
        i * cw + (i && i < C - 1 ? (r() - 0.5) * cw * 0.7 : 0),
        j * ch + (j && j < R - 1 ? (r() - 0.5) * ch * 0.7 : 0),
      ];
    }
  }
  let o = "";
  const tri = (A: Pt, B: Pt, D: Pt) => {
    const cx = (A[0] + B[0] + D[0]) / 3, cy = (A[1] + B[1] + D[1]) / 3;
    let c = mix(S.c1, S.c2, clamp((cx / 800) * 0.75 + (cy / 200) * 0.25 + (r() - 0.5) * 0.14));
    const s = (r() - 0.5) * 0.24;
    c = s > 0 ? mix(c, "#ffffff", s) : mix(c, "#000000", -s);
    c = mix(c, "#000000", 0.25);
    o += `<path d="M${f(A[0])} ${f(A[1])}L${f(B[0])} ${f(B[1])}L${f(D[0])} ${f(D[1])}Z" fill="${c}" stroke="${c}" stroke-width=".8" stroke-linejoin="round"/>`;
  };
  for (let j = 0; j < R - 1; j++) {
    for (let i = 0; i < C - 1; i++) {
      const a = pt[j][i], b = pt[j][i + 1], c = pt[j + 1][i + 1], d = pt[j + 1][i];
      if ((i + j) % 2) {
        tri(a, b, c);
        tri(a, c, d);
      } else {
        tri(a, b, d);
        tri(b, c, d);
      }
    }
  }
  return SV(o + grain(p, 0.14));
}

/** Cuts a polygon down to the side of the line between s and q that s is on. */
function clipHalf(poly: Pt[], s: Pt, q: Pt): Pt[] {
  const nx = q[0] - s[0], ny = q[1] - s[1], mx = (s[0] + q[0]) / 2, my = (s[1] + q[1]) / 2;
  const side = ([x, y]: Pt) => (x - mx) * nx + (y - my) * ny;
  const out: Pt[] = [];
  for (let i = 0; i < poly.length; i++) {
    const A = poly[i], B = poly[(i + 1) % poly.length], a = side(A), b = side(B);
    if (a <= 0) out.push(A);
    if ((a <= 0) !== (b <= 0)) {
      const t = a / (a - b);
      out.push([A[0] + (B[0] - A[0]) * t, A[1] + (B[1] - A[1]) * t]);
    }
  }
  return out;
}

function glass(p: string, S: BannerInput): string {
  const r = rng(S.seed * 23 + 9), N = noise2(S.seed + 5), C = 17, R = 5, sites: Pt[] = [];
  for (let j = 0; j < R; j++) {
    for (let i = 0; i < C; i++) {
      sites.push([
        ((i + 0.5) * 800) / C + (r() - 0.5) * (800 / C) * 0.85,
        ((j + 0.5) * 200) / R + (r() - 0.5) * (200 / R) * 0.85,
      ]);
    }
  }
  let o = `<rect width="800" height="200" fill="#0b0b0b"/><defs><radialGradient id="${p}lt" cx=".2" cy="0" r="1"><stop offset="0" stop-color="#ffffff" stop-opacity=".28"/><stop offset="1" stop-color="#ffffff" stop-opacity="0"/></radialGradient></defs>`;
  sites.forEach((s, k) => {
    let poly: Pt[] = [[-20, -20], [820, -20], [820, 220], [-20, 220]];
    for (let m = 0; m < sites.length && poly.length; m++) {
      if (m === k) continue;
      const q = sites[m];
      if (Math.abs(q[0] - s[0]) < 160 && Math.abs(q[1] - s[1]) < 140) poly = clipHalf(poly, s, q);
    }
    if (poly.length < 3) return;
    let c = mix(S.c1, S.c2, clamp((s[0] / 800) * 0.7 + (s[1] / 200) * 0.3 + N(s[0] * 0.006, s[1] * 0.006) * 0.5));
    const v = (r() - 0.5) * 0.3;
    c = v > 0 ? mix(c, "#ffffff", v) : mix(c, "#000000", -v);
    o += `<path d="${dpath(poly)}Z" fill="${c}" stroke="#0b0b0b" stroke-width="3.2" stroke-linejoin="round"/>`;
  });
  return SV(o + `<rect width="800" height="200" fill="url(#${p}lt)"/>` + grain(p, 0.2));
}

function ribbons(p: string, S: BannerInput): string {
  const r = rng(S.seed * 5 + 11), bg = mix(S.c2, "#000000", 0.86);
  const cols = [S.c1, S.c2, mix(S.c1, S.c2, 0.5), mix(S.c1, "#ffffff", 0.5)];
  let o = `<rect width="800" height="200" fill="${bg}"/>`;
  for (const l of flowLines(S, 70, 46, 5)) {
    const W = 4 + r() * 9, P = l.pts, L: Pt[] = [], Rt: Pt[] = [];
    for (let i = 0; i < P.length; i++) {
      const A = P[Math.max(0, i - 1)], B = P[Math.min(P.length - 1, i + 1)];
      const dx = B[0] - A[0], dy = B[1] - A[1], m = Math.hypot(dx, dy) || 1;
      const w = W * Math.sin((Math.PI * (i + 0.5)) / P.length) ** 0.6, nx = (-dy / m) * w, ny = (dx / m) * w;
      L.push([P[i][0] + nx, P[i][1] + ny]);
      Rt.push([P[i][0] - nx, P[i][1] - ny]);
    }
    const c = cols[Math.floor(l.r1 * cols.length)];
    o += `<path d="${dpath(L.concat(Rt.reverse()))}Z" fill="${c}" stroke="${bg}" stroke-width="1.6" stroke-linejoin="round"/>`;
  }
  return SV(o + grain(p, 0.16));
}

type Stop = [offset: number, colour: string, opacity?: number];

const vGrad = (id: string, stops: Stop[], dir = 'x1="0" y1="0" x2="0" y2="1"') =>
  `<linearGradient id="${id}" ${dir}>${stops.map(([o, c, a]) => `<stop offset="${o}" stop-color="${c}"${a == null ? "" : ` stop-opacity="${a}"`}/>`).join("")}</linearGradient>`;

const K = "#000000", W = "#ffffff";

const rect = (fill: string) => `<rect width="800" height="200" fill="${fill}"/>`;

/** `n` stars in the top `h` of the banner, one in five of them larger. */
function stars(r: () => number, n: number, h: number): string {
  let small = "", large = "";
  for (let i = 0; i < n; i++) {
    const d = `M${f(r() * 800)} ${f(r() * h)}h0`;
    if (r() < 0.8) small += d;
    else large += d;
  }
  return `<g stroke="#fff" stroke-linecap="round"><path d="${small}" stroke-width="1" stroke-opacity=".55"/><path d="${large}" stroke-width="1.9" stroke-opacity=".9"/></g>`;
}

/** The outline of hills around height `y`, closed along the bottom. */
function ridge(N: (x: number, y: number) => number, y: number, amp: number, fr: number, k: number): string {
  const pts: Pt[] = [];
  for (let x = -10; x <= 810; x += 5) pts.push([x, y - (N(x * fr + k * 9.7, k * 3.3) * 1.5 + 0.25 * N(x * fr * 6 + k, k * 5.1)) * amp]);
  return dpath(pts) + "L810 210L-10 210Z";
}

/** Height lines through the noise, a heavier one every fifth. */
function contours(p: string, S: BannerInput): string {
  const N = noise2(S.seed + 33), g = 6.25, C = 128, R = 32, levels = 21;
  const v = Array.from({ length: R + 1 }, (_, j) => Array.from({ length: C + 1 }, (_, i) => N(i * g * 0.0058, j * g * 0.0058)));
  let o = `<rect width="800" height="200" fill="${mix(S.c2, "#000000", 0.84)}"/>`;
  for (let l = 0; l < levels; l++) {
    const t = l / (levels - 1), h = t - 0.5, big = l % 5 === 0;
    let d = "";
    for (let j = 0; j < R; j++) {
      for (let i = 0; i < C; i++) {
        const c = [[i, j, v[j][i]], [i + 1, j, v[j][i + 1]], [i + 1, j + 1, v[j + 1][i + 1]], [i, j + 1, v[j + 1][i]]];
        const cut: Pt[] = [];
        for (let k = 0; k < 4; k++) {
          const A = c[k], B = c[(k + 1) % 4];
          if (A[2] > h === B[2] > h) continue;
          const u = (h - A[2]) / (B[2] - A[2]);
          cut.push([(A[0] + (B[0] - A[0]) * u) * g, (A[1] + (B[1] - A[1]) * u) * g]);
        }
        for (let k = 0; k + 1 < cut.length; k += 2) d += dpath([cut[k], cut[k + 1]]);
      }
    }
    if (d) o += `<path d="${d}" fill="none" stroke="${mix(S.c2, S.c1, clamp(t * 1.8 - 0.4))}" stroke-width="${big ? 2 : 0.9}" stroke-opacity="${big ? 1 : 0.7}" stroke-linecap="round"/>`;
  }
  return SV(o + grain(p, 0.12));
}

/** Curtains of light over a dark ridge, each swaying at its own pace. */
function aurora(p: string, S: BannerInput): string {
  const r = rng(S.seed * 71 + 3), N = noise2(S.seed + 91), cols = [S.c1, S.c2, mix(S.c1, S.c2, 0.5)];
  let o = `<defs>${vGrad(p + "sky", [[0, mix(S.c2, "#000000", 0.93)], [1, mix(S.c1, "#000000", 0.72)]])}`;
  cols.forEach((c, i) => {
    const top = cols[(i + 1) % 3];
    o += vGrad(p + "au" + i, [[0, top, 0], [0.5, top, 0.35], [0.88, mix(c, "#ffffff", 0.15), 0.95], [1, c, 0]]);
  });
  o += `<filter id="${p}bl" x="-5%" y="-20%" width="110%" height="140%"><feGaussianBlur stdDeviation="5 2.5"/></filter></defs><rect width="800" height="200" fill="url(#${p}sky)"/>`;
  o += stars(r, 130, 170);
  for (let k = 0; k < 3; k++) {
    let rays = "";
    for (let x = -120; x < 920; x += 9) {
      const base = 118 + k * 12 + N(x * 0.0042 + k * 7, k * 4.1) * 95, h = 95 + N(x * 0.02, k * 3 + 9) * 70;
      const a = clamp(0.5 + N(x * 0.011 + 40, k * 6.3) * 1.5);
      rays += `<rect x="${x}" y="${f(base - h)}" width="10" height="${f(h)}" fill="url(#${p}au${k})" opacity="${a.toFixed(2)}"/>`;
    }
    o += `<g class="au" style="animation-duration:${9 + k * 4}s;animation-delay:-${k * 5}s"><g filter="url(#${p}bl)">${rays}</g></g>`;
  }
  return SV(o + `<path d="${ridge(N, 172, 34, 0.007, 5)}" fill="${mix(S.c2, K, 0.95)}"/>`);
}

/** Star arcs turning around one point, over a line of trees. */
function trails(p: string, S: BannerInput): string {
  const r = rng(S.seed * 101 + 3), N = noise2(S.seed + 5), cx = 230 + r() * 340, cy = 128;
  let o = `<defs>${vGrad(p + "s", [[0, mix(S.c2, K, 0.9)], [0.6, mix(S.c2, K, 0.68)], [1, mix(mix(S.c1, S.c2, 0.4), K, 0.25)]])}</defs>` + rect(`url(#${p}s)`), g = "";
  for (let R = 5; R < 620; R += 1.7 + r() * 2.2) {
    const m = 1 + Math.floor(r() * 2.4);
    for (let q = 0; q < m; q++) {
      const a = r() * 6.283, l = 0.35 + r() * 0.75, b = a + l, t = r();
      const c = t < 0.4 ? mix(S.c1, W, 0.35) : t < 0.7 ? mix(S.c2, W, 0.4) : W;
      g += `<path d="M${f(cx + Math.cos(a) * R)} ${f(cy + Math.sin(a) * R)}A${f(R)} ${f(R)} 0 0 1 ${f(cx + Math.cos(b) * R)} ${f(cy + Math.sin(b) * R)}" stroke="${c}" stroke-width="${(0.5 + r() ** 3 * 1.5).toFixed(2)}" stroke-opacity="${(0.25 + r() * 0.65).toFixed(2)}"/>`;
    }
  }
  o += `<g class="tr" style="transform-origin:${f(cx)}px ${cy}px" fill="none" stroke-linecap="round">${g}</g>`;
  const dk = mix(S.c2, K, 0.93); let t = "";
  for (let x = -6; x < 806; x += 4 + r() * 7) {
    const y = 176 - (N(x * 0.006 + 9.7, 3.3) * 1.5) * 26 + 6, h = 12 + r() * 20, w = h * 0.23;
    t += `M${f(x)} ${f(y - h)}l${f(w * 0.55)} ${f(h * 0.4)}h${f(-w * 0.2)}l${f(w * 0.55)} ${f(h * 0.4)}h${f(-w * 0.2)}l${f(w * 0.5)} ${f(h * 0.4)}h${f(-w * 2.4)}l${f(w * 0.5)} ${f(-h * 0.4)}h${f(-w * 0.2)}l${f(w * 0.55)} ${f(-h * 0.4)}h${f(-w * 0.2)}Z`;
  }
  return SV(o + `<path d="${ridge(N, 176, 26, 0.006, 1)}" fill="${dk}"/><path d="${t}" fill="${dk}"/>`);
}

/** A bright disk around a dark centre, with light streaming along the front. */
function blackHole(p: string, S: BannerInput): string {
  const r = rng(S.seed * 113 + 3), hot = mix(S.c1, W, 0.8), tilt = -14 + r() * 10, cx = 400, cy = 92;
  let o = `<defs><radialGradient id="${p}h" gradientUnits="userSpaceOnUse" cx="0" cy="0" r="92"><stop offset=".46" stop-color="${hot}" stop-opacity="0"/><stop offset=".52" stop-color="${hot}"/><stop offset=".6" stop-color="${S.c1}" stop-opacity=".85"/><stop offset=".78" stop-color="${S.c2}" stop-opacity=".4"/><stop offset="1" stop-color="${S.c2}" stop-opacity="0"/></radialGradient><radialGradient id="${p}a"><stop offset="0" stop-color="${S.c1}" stop-opacity=".5"/><stop offset=".4" stop-color="${S.c2}" stop-opacity=".22"/><stop offset="1" stop-color="${S.c2}" stop-opacity="0"/></radialGradient><radialGradient id="${p}d"><stop offset="0" stop-color="${K}" stop-opacity=".5"/><stop offset="1" stop-color="${K}" stop-opacity="0"/></radialGradient><filter id="${p}b" x="-20%" y="-60%" width="140%" height="220%"><feGaussianBlur stdDeviation="3"/></filter></defs>`;
  o += rect(mix(S.c2, K, 0.95)) + stars(r, 230, 200) + `<g transform="translate(${cx} ${cy}) rotate(${f(tilt)})"><ellipse rx="380" ry="110" fill="url(#${p}a)"/>`;
  let back = "", front = "", run = "";
  for (let i = 0; i < 46; i++) {
    const t = i / 45, R = 62 + t * 250, y = R * 0.115, c = t < 0.25 ? mix(hot, S.c1, t * 4) : mix(S.c1, S.c2, (t - 0.25) / 0.75), al = (0.95 * (1 - t) ** 1.25 * (0.55 + r() * 0.45) + 0.03).toFixed(2), w = (1.2 + r() * 2.2).toFixed(1);
    back += `<path d="M${-R} 0A${R} ${f(y)} 0 0 1 ${R} 0" stroke="${c}" stroke-opacity="${al}" stroke-width="${w}"/>`;
    front += `<path d="M${-R} 0A${R} ${f(y)} 0 0 0 ${R} 0" stroke="${c}" stroke-opacity="${al}" stroke-width="${w}"/>`;
    if (i % 2) run += `<path class="dk" pathLength="100" style="animation-duration:${f(3 + t * 9)}s;animation-delay:-${f(r() * 12)}s" d="M${-R} 0A${R} ${f(y)} 0 0 0 ${R} 0" stroke="${mix(c, W, 0.55)}" stroke-width="1.3" stroke-opacity="${(0.95 - t * 0.55).toFixed(2)}"/>`;
  }
  o += `<g fill="none"><g filter="url(#${p}b)">${back}</g>${back}</g><circle r="92" fill="url(#${p}h)"/><circle r="45" fill="#000"/><circle r="46.5" fill="none" stroke="${mix(hot, W, 0.5)}" stroke-width="1.6"/><g fill="none"><g filter="url(#${p}b)" opacity=".9">${front}</g>${front}${run}</g><ellipse cx="215" rx="190" ry="70" fill="url(#${p}d)"/></g>`;
  return SV(o);
}

/** Threads drawn between pairs of waves, so each sheet seems to fold. */
function silk(p: string, S: BannerInput): string {
  const r = rng(S.seed * 107 + 3), cs: Array<[string, string]> = [[S.c2, S.c1], [S.c1, mix(S.c1, W, 0.6)], [mix(S.c1, S.c2, 0.5), S.c2]];
  let o = `<defs>${vGrad(p + "b", [[0, mix(S.c2, K, 0.93)], [0.5, mix(S.c2, K, 0.8)], [1, mix(S.c1, K, 0.9)]], `x1="0" y1="0" x2="1" y2="1"`)}</defs>` + rect(`url(#${p}b)`);
  const wave = (y: number, A: number) => { const a = r() * 6.28, b = r() * 6.28, k = 0.7 + r() * 0.7, k2 = 1.6 + r() * 1.1; return (x: number) => y + Math.sin((x / 800) * 6.28 * k + a) * A + Math.sin((x / 800) * 6.28 * k2 + b) * A * 0.42; };
  cs.forEach(([a, b], q) => {
    const A = wave(75 + r() * 50, 62), B = wave(80 + r() * 50, 72), C = wave(100, 34), n = 58;
    o += `<g fill="none" stroke-width=".9" style="mix-blend-mode:screen">`;
    for (let i = 0; i < n; i++) {
      const t = i / (n - 1), pts: string[] = [];
      let px = 0, py = 0;
      for (let x = -40; x <= 840; x += 22) {
        const y = A(x) * (1 - t) + B(x) * t + (C(x) - 100) * Math.sin(t * 3.14) * 0.9;
        pts.push(pts.length ? `Q${px} ${f(py)} ${(px + x) / 2} ${f((py + y) / 2)}` : `M${x} ${f(y)}`); px = x; py = y;
      }
      const e = Math.abs(t - 0.5) * 2;
      o += `<path d="${pts.join("")}" stroke="${mix(a, b, t)}" stroke-opacity="${(0.24 + e ** 5 * 0.6).toFixed(2)}"/>`;
    }
    o += "</g>";
  });
  return SV(o);
}

const GOAT = ["#9fe2d0", "#c7b8f0", "#ffd8e4"];

/** A banner's SVG. `p` keeps its ids apart from other banners on the page. */
export function bannerSvg(id: string, S: BannerInput, p: string, still = false): string {
  switch (id) {
    case "mesh": return mesh(p, S, [S.c1, S.c2, mix(S.c1, S.c2, 0.5), mix(S.c1, "#ffffff", 0.3)], false);
    case "drift": return mesh(p, S, [S.c1, S.c2, mix(S.c1, S.c2, 0.5), mix(S.c2, "#ffffff", 0.3)], !still);
    case "lowpoly": return lowpoly(p, S);
    case "glass": return glass(p, S);
    case "flow": return flow(S, [S.c1, S.c2, mix(S.c1, "#ffffff", 0.55)], mix(S.c2, "#000000", 0.87));
    case "ribbons": return ribbons(p, S);
    case "current": return current(S, [S.c1, S.c2, mix(S.c1, "#ffffff", 0.55)], mix(S.c2, "#000000", 0.88));
    case "contours": return contours(p, S);
    case "aurora": return aurora(p, S);
    case "trails": return trails(p, S);
    case "hole": return blackHole(p, S);
    case "silk": return silk(p, S);
    case "goat": return current(S, GOAT, "#0e1717");
    default: return "";
  }
}

/** The leaderboard icons, as paths in a 24 by 24 box. */
export const FLAIR: Record<string, string> = {
  note: `<path d="M9 17.5V4.5l11-2.5v12" fill="none" stroke="#ff4fa3" stroke-width="2.4" stroke-linejoin="round"/><ellipse cx="6.3" cy="17.8" rx="3.3" ry="2.6" fill="#ff4fa3"/><ellipse cx="17.3" cy="14.3" rx="3.3" ry="2.6" fill="#ff4fa3"/>`,
  star: `<path d="M12 1.5l3.1 7 7.4.7-5.6 4.9 1.7 7.4L12 17.7l-6.6 3.8 1.7-7.4L1.5 9.2l7.4-.7z" fill="#f0d959"/>`,
  bolt: `<path d="M13.5 1.5L3.5 14h7l-1.5 8.5L20.5 10h-7z" fill="#5fa6ff"/>`,
  heart: `<path d="M12 21s-9-5.6-9-11.6A5 5 0 0 1 12 6.6a5 5 0 0 1 9 2.8C21 15.4 12 21 12 21z" fill="#e0304f"/>`,
  flame: `<path d="M12 1.5c1.2 4.3 6.5 6.4 6.5 12.6a6.5 6.5 0 0 1-13 0c0-3.2 2.1-5.3 3.2-6.4 0 2.1 1 3.2 2.1 3.2 0-3.2-1-6.4 1.2-9.4z" fill="#ff6a3d"/>`,
  gem: `<path d="M6 3h12l4.5 6L12 21.5 1.5 9z" fill="#7fe0f2"/><path d="M6 3l3 6h6l3-6zM9 9h6l-3 12.5z" fill="#c9f7ff"/>`,
  crown: `<path d="M2.5 18.5h19l-1.7-11-4.9 4.4L12 5l-2.9 6.9-4.9-4.4z" fill="#f0d959"/>`,
};
