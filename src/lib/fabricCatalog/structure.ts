// What kind of fabric is this, and how does its pattern repeat?
import { type Img, type Point, LeastSquares, blur, clamp, makeImg, resize } from './pixels'
import { rgbToLab } from './colour'

export type FabricKind = 'stripes' | 'repeat' | 'plain' | 'print'

/** What the eye compares: lightness, and colour weighted up, so a brown motif never matches an olive one. */
export function tone(a: Img, sigma: number): Img {
  const s = blur(a, sigma), o = makeImg(a.w, a.h, 3)
  for (let i = 0; i < a.w * a.h; i++) {
    const [L, p, q] = rgbToLab(s.d[i * 3], s.d[i * 3 + 1], s.d[i * 3 + 2])
    o.d[i * 3] = L; o.d[i * 3 + 1] = 1.5 * p; o.d[i * 3 + 2] = 1.5 * q
  }
  return o
}

/** Uneven light is not a pattern: take out the smooth slope across the whole swatch, and the average. */
function withoutSlope(g: Img): Img {
  const basis = (x: number, y: number) => { const u = (2 * x) / g.w - 1, v = (2 * y) / g.h - 1; return [1, u, v, u * u, u * v, v * v] }
  const ls = new LeastSquares(6, 3), o = makeImg(g.w, g.h, 3), st = Math.max(3, Math.floor(Math.min(g.w, g.h) / 100))
  for (let y = 0; y < g.h; y += st) for (let x = 0; x < g.w; x += st) { const p = (y * g.w + x) * 3; ls.add(basis(x, y), [g.d[p], g.d[p + 1], g.d[p + 2]]) }
  const c = ls.solve()
  for (let y = 0; y < g.h; y++) for (let x = 0; x < g.w; x++) {
    const b = basis(x, y), p = (y * g.w + x) * 3
    for (let k = 0; k < 3; k++) { let s = 0; for (let i = 0; i < 6; i++) s += b[i] * c[k][i]; o.d[p + k] = g.d[p + k] - s }
  }
  return o
}

/** Average of every column (or row), spread back over the picture; with `parts`, taken separately in that many bands. */
function bars(g: Img, columns: boolean, parts = 1): Img {
  const size = columns ? g.w : g.h, long = columns ? g.h : g.w, n = size * parts, m = new Float64Array(n * 3), count = new Float64Array(n), o = makeImg(g.w, g.h, 3)
  const each = (f: (i: number, p: number) => void) => { for (let y = 0; y < g.h; y++) for (let x = 0; x < g.w; x++) f((columns ? x : y) + size * Math.floor(((columns ? y : x) * parts) / long), (y * g.w + x) * 3) }
  each((i, p) => { count[i]++; for (let k = 0; k < 3; k++) m[i * 3 + k] += g.d[p + k] })
  each((i, p) => { for (let k = 0; k < 3; k++) o.d[p + k] = m[i * 3 + k] / count[i] })
  return o
}
const minus = (a: Img, b: Img): Img => ({ ...a, d: a.d.map((v, i) => v - b.d[i]) })
export const energy = (a: Img) => { let s = 0; for (const v of a.d) s += v * v; return s / (a.w * a.h) }

/** Colour spread (in Lab steps) that is left once the yarns are blurred away: shapes, not texture. */
function shapes(g: Img): number {
  const f = Math.max(1, Math.floor(Math.min(g.w, g.h) / 200)), small = resize(g, Math.round(g.w / f), Math.round(g.h / f))
  return Math.sqrt(energy(blur(small, Math.max(2, Math.min(small.w, small.h) * 0.014))))
}

/** Large shapes in light and shade on a cloth of one colour, such as a damask. Limits set on 23 photos (24 Dec 2026): plain cloths reach a share of 0.13, the damask 0.24. */
export function faintShapes(look: Img): boolean {
  const f = Math.min(1, 1300 / Math.max(look.w, look.h)), a = f < 1 ? resize(look, Math.round(look.w * f), Math.round(look.h * f)) : look, g = makeImg(a.w, a.h, 1)
  for (let i = 0; i < g.d.length; i++) g.d[i] = 0.3 * a.d[i * 3] + 0.59 * a.d[i * 3 + 1] + 0.11 * a.d[i * 3 + 2]
  const wide = blur(g, 60), large = Math.sqrt(energy(minus(blur(g, 10), wide)))
  return large > 3 && large > 0.2 * Math.sqrt(energy(minus(g, wide)))
}

function fft(re: Float64Array, im: Float64Array, at: number, step: number, n: number) {
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1
    for (; j & bit; bit >>= 1) j ^= bit
    j ^= bit
    if (i < j) { const p = at + i * step, q = at + j * step; let t = re[p]; re[p] = re[q]; re[q] = t; t = im[p]; im[p] = im[q]; im[q] = t }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const a = (-2 * Math.PI) / len, half = len >> 1
    for (let k = 0; k < half; k++) {
      const c = Math.cos(a * k), s = Math.sin(a * k)
      for (let i = k; i < n; i += len) {
        const p = at + i * step, q = p + half * step, xr = re[q] * c - im[q] * s, xi = re[q] * s + im[q] * c
        re[q] = re[p] - xr; im[q] = im[p] - xi; re[p] += xr; im[p] += xi
      }
    }
  }
}

type Candidate = Point & { score: number }
/** Shifts at which `g` looks like itself, strongest first. */
function repeatCandidates(g: Img, wanted: (x: number, y: number) => boolean): Candidate[] {
  const w = g.w, h = g.h, N = 2 ** Math.ceil(Math.log2(Math.max(w, h) * 1.88))
  const power = new Float64Array(N * N)
  const cr = new Float64Array(N), ci = new Float64Array(N)
  const both = (re: Float64Array, im: Float64Array) => {
    for (let i = 0; i < N; i++) fft(re, im, i * N, 1, N)
    for (let i = 0; i < N; i++) {
      for (let j = 0; j < N; j++) { cr[j] = re[j * N + i]; ci[j] = im[j * N + i] }
      fft(cr, ci, 0, 1, N)
      for (let j = 0; j < N; j++) { re[j * N + i] = cr[j]; im[j * N + i] = ci[j] }
    }
  }
  // Two channels travel together as one complex picture: its self-match is the sum of theirs.
  for (const [a, b] of [[0, 1], [2, -1]]) {
    const re = new Float64Array(N * N), im = new Float64Array(N * N)
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { re[y * N + x] = g.d[(y * w + x) * 3 + a]; if (b > 0) im[y * N + x] = g.d[(y * w + x) * 3 + b] }
    both(re, im)
    for (let i = 0; i < re.length; i++) power[i] += re[i] * re[i] + im[i] * im[i]
  }
  both(power, new Float64Array(N * N))
  const r0 = power[0] / (w * h), X = Math.floor(w * 0.85), Y = Math.floor(h * 0.85), least = Math.max(8, Math.min(w, h) * 0.07)
  const at = (x: number, y: number) => power[((y + N) % N) * N + ((x + N) % N)] / ((w - Math.abs(x)) * (h - Math.abs(y))) / r0
  const found: Candidate[] = []
  for (let y = 0; y <= Y; y++) for (let x = -X; x <= X; x++) {
    if ((y === 0 && x <= 0) || Math.hypot(x, y) < least || !wanted(x, y) || (w - Math.abs(x)) * (h - y) < 0.12 * w * h) continue
    const s = at(x, y)
    if (s < 0.1) continue
    let top = true
    for (let j = -4; j <= 4 && top; j++) for (let i = -4; i <= 4; i++) if ((i || j) && at(x + i, y + j) > s) { top = false; break }
    if (top) found.push({ x, y, score: s })
  }
  return found.sort((a, b) => b.score - a.score).slice(0, 8)
}

export type LocalMatch = Point & { dx: number; dy: number; score: number; ok: boolean; /** How much pattern the busier of the two places holds. */ busy: number }
/** For windows across `a`: where exactly does the same patch sit near shift `t`? Normalised colour correlation, sub-pixel. */
export function localMatches(a: Img, t: Point, reach: number, wish: number): LocalMatch[] {
  const x0 = Math.max(0, -t.x) + reach, x1 = a.w - Math.max(0, t.x) - reach, y0 = Math.max(0, -t.y) + reach, y1 = a.h - Math.max(0, t.y) - reach
  const win = Math.min(wish, Math.floor(0.8 * Math.min(x1 - x0, y1 - y0))), st = Math.max(2, Math.floor(win / 42))
  if (win < 20) return []
  const w = Math.floor((x1 - x0) / st), h = Math.floor((y1 - y0) / st), n = Math.floor(win / st), hop = Math.max(3, Math.round(n / 5))
  const nx = Math.floor((w - n) / hop) + 1, ny = Math.floor((h - n) / hop) + 1, side = 2 * reach + 1, W = w + 1, cells = nx * ny
  const sat = () => new Float64Array(W * (h + 1)), A = [sat(), sat(), sat()], B = [sat(), sat(), sat()], AA = sat(), BB = sat(), AB = sat(), all = new Float32Array(side * side * cells), busy = new Float32Array(cells)
  const box = (s: Float64Array, i: number, j: number) => s[(j + n) * W + i + n] - s[j * W + i + n] - s[(j + n) * W + i] + s[j * W + i]
  /** Running sums over the grid of one picture moved by `move`: each channel, its square, and its product with the unmoved one. */
  const fill = (S: Float64Array[], SS: Float64Array, move: number, SP: Float64Array | null) => {
    const d = a.d, s0 = S[0], s1 = S[1], s2 = S[2]
    for (let j = 0; j < h; j++) {
      let p = ((y0 + j * st) * a.w + x0) * 3, o = (j + 1) * W + 1, u0 = 0, u1 = 0, u2 = 0, sq = 0, pr = 0
      for (let i = 0; i < w; i++, p += st * 3, o++) {
        const e = d[p + move], f = d[p + move + 1], g = d[p + move + 2]
        u0 += e; u1 += f; u2 += g; sq += e * e + f * f + g * g
        s0[o] = s0[o - W] + u0; s1[o] = s1[o - W] + u1; s2[o] = s2[o - W] + u2; SS[o] = SS[o - W] + sq
        if (SP) { pr += e * d[p] + f * d[p + 1] + g * d[p + 2]; SP[o] = SP[o - W] + pr }
      }
    }
  }
  fill(A, AA, 0, null)
  for (let q = 0; q < side * side; q++) {
    fill(B, BB, ((t.y + Math.floor(q / side) - reach) * a.w + t.x + (q % side) - reach) * 3, AB)
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
      const X = i * hop, Y = j * hop, m = n * n
      let ab = box(AB, X, Y), aa = box(AA, X, Y), bb = box(BB, X, Y)
      for (let k = 0; k < 3; k++) { const u = box(A[k], X, Y), v = box(B[k], X, Y); ab -= (u * v) / m; aa -= (u * u) / m; bb -= (v * v) / m }
      busy[j * nx + i] = Math.max(busy[j * nx + i], aa / m, bb / m)
      all[q * cells + j * nx + i] = ab / Math.sqrt(Math.max(aa * bb, 1e-9))
    }
  }
  const out: LocalMatch[] = []
  const peak = (p: number, v: number, s: number) => { const d = p - 2 * v + s; return Math.abs(d) < 1e-9 ? 0 : clamp((0.5 * (p - s)) / d, -0.5, 0.5) }
  for (let g = 0; g < cells; g++) {
    let q = 0
    for (let i = 1; i < side * side; i++) if (all[i * cells + g] > all[q * cells + g]) q = i
    const iy = Math.floor(q / side), ix = q % side, v = (j: number, i: number) => all[(j * side + i) * cells + g]
    const ok = iy > 0 && ix > 0 && iy < side - 1 && ix < side - 1
    out.push({
      x: x0 + ((g % nx) * hop + n / 2) * st, y: y0 + (Math.floor(g / nx) * hop + n / 2) * st, ok, score: v(iy, ix), busy: busy[g],
      dx: ix - reach + (ok ? peak(v(iy, ix - 1), v(iy, ix), v(iy, ix + 1)) : 0), dy: iy - reach + (ok ? peak(v(iy - 1, ix), v(iy, ix), v(iy + 1, ix)) : 0),
    })
  }
  return out
}

export type Repeat = {
  /** One full repeat, in pixels; 0 when the photo does not show one in that direction. */ across: number; up: number
  /** The steps that build the pattern: two, or one when it repeats in one direction only. */ basis: Point[]
  /** Every step used to straighten and to check. */ steps: Point[]
}

export const matchWindow = (w: number, h: number) => Math.round(clamp(Math.min(w, h) * 0.26, 24, 160))

/** Share of the picture's own variation a place needs before it can prove anything about the pattern. */
export const BUSY = 0.25

/** The shortest shifts of one family that match EVERYWHERE, not just on average. */
function trueRepeats(g: Img, least: number, wanted: (x: number, y: number) => boolean): Point[] {
  // Bare ground between motifs can neither confirm nor deny a repeat, so only busy places are judged.
  const win = matchWindow(g.w, g.h), some = BUSY * energy(g)
  const worst = (t: Point, reach: number) => { const m = localMatches(g, t, reach, win).filter(q => q.busy > some).map(q => q.score).sort((p, q) => p - q); return m.length >= 2 ? m[Math.floor(m.length * 0.1)] : null }
  const rated = repeatCandidates(g, wanted).map(c => {
    // A slanted yarn line, or half a pattern, matches in places; judge the worst tenth.
    // And a real repeat still matches when taken twice.
    const one = worst(c, 7), two = one !== null && one >= least ? worst({ x: 2 * c.x, y: 2 * c.y }, 11) : null
    return { ...c, worst: one !== null && (two === null || two > 0.72 * one) ? one : -1 }
  })
  const best = Math.max(-1, ...rated.map(r => r.worst))
  return best < least ? [] : rated.filter(r => r.worst >= best * 0.88).sort((p, q) => Math.hypot(p.x, p.y) - Math.hypot(q.x, q.y))
}

const isUp = (x: number, y: number) => Math.abs(x) < 0.12 * Math.abs(y), isAcross = (x: number, y: number) => Math.abs(y) < 0.12 * Math.abs(x)

function findRepeat(g: Img, noColumns: Img, noRows: Img, least: number): Repeat | null {
  // Lines that run straight up match at EVERY upward shift, so take them out before asking for the upward repeat; same across.
  const ups = trueRepeats(noColumns, least, isUp), acrosses = trueRepeats(noRows, least, isAcross), slanted = trueRepeats(g, least, (x, y) => !isUp(x, y) && !isAcross(x, y))
  const cross = (p: Point, q: Point) => Math.abs(p.x * q.y - p.y * q.x), even = (v: number) => 2 * Math.round(Math.abs(v) / 2)
  const s = slanted[0], other = s && slanted.find(q => cross(s, q) > 0.45 * Math.hypot(s.x, s.y) * Math.hypot(q.x, q.y))
  let H = acrosses[0] ? even(acrosses[0].x) : 0, V = ups[0] ? even(ups[0].y) : 0
  if (s && other) {
    // Half-drop patterns: the two slanted steps add up to one across and one up.
    const sums = [{ x: s.x + other.x, y: s.y + other.y }, { x: s.x - other.x, y: s.y - other.y }]
    H ||= even(sums.find(p => isAcross(p.x, p.y))?.x ?? 0)
    V ||= even(sums.find(p => isUp(p.x, p.y))?.y ?? 0)
    if (!H || !V) return { across: Math.max(Math.abs(s.x), Math.abs(other.x)), up: Math.max(Math.abs(s.y), Math.abs(other.y)), basis: [s, other], steps: [s, other] }
  }
  if (s && (H || V)) {
    // Looms and printing screens work at right angles, so a half-drop sits exactly half-way.
    if (!H && Math.abs(2 * Math.abs(s.y) - V) < 0.06 * V) H = even(2 * s.x)
    if (!V && Math.abs(2 * Math.abs(s.x) - H) < 0.06 * H) V = even(2 * s.y)
    if (H && V && Math.abs(2 * Math.abs(s.x) - H) < 0.06 * H && Math.abs(2 * Math.abs(s.y) - V) < 0.06 * V) {
      const p = { x: H / 2, y: V / 2 }, q = { x: -H / 2, y: V / 2 }
      return { across: H, up: V, basis: [p, q], steps: [{ x: H, y: 0 }, p, q] }
    }
  }
  // A print can drop a little with every step sideways: keep that, or whatever is added sits too high.
  const a = acrosses[0], u = ups[0]
  const basis = [...(H ? [{ x: H, y: a ? Math.sign(a.x) * a.y : 0 }] : []), ...(V ? [{ x: u ? Math.sign(u.y) * u.x : 0, y: V }] : [])]
  return basis.length ? { across: H, up: V, basis, steps: basis } : null
}

/** The repeat at full size, measured there rather than multiplied up. */
function enlarge(r: Repeat, photo: Img, f: number): Repeat {
  const g = tone(photo, 1.2), reach = Math.ceil(1.5 / f) + 2, win = matchWindow(photo.w, photo.h)
  const onAxis = r.steps.every(s => isUp(s.x, s.y) || isAcross(s.x, s.y)) && r.steps.length === r.basis.length
  const exact = (across: boolean, size: number): number => {
    if (!size) return 0
    const step = r.steps.filter(s => !onAxis || (across ? isAcross : isUp)(s.x, s.y)).map(s => ({ x: Math.round(s.x / f), y: Math.round(s.y / f) })).filter(s => (across ? s.x : s.y) !== 0)
    const sizes = step.flatMap(s => localMatches(g, s, reach, win).filter(m => m.ok).map(m => (across ? Math.abs(s.x + m.dx) * (size / Math.abs(s.x * f)) : Math.abs(s.y + m.dy) * (size / Math.abs(s.y * f))))).sort((a, b) => a - b)
    return 2 * Math.round((sizes[sizes.length >> 1] ?? size / f) / 2)
  }
  const H = exact(true, r.across), V = exact(false, r.up)
  const to = (s: Point): Point => {
    if (!onAxis) return { x: Math.round(r.across ? (s.x * H) / r.across : s.x / f), y: Math.round(r.up ? (s.y * V) / r.up : s.y / f) }
    const t = { x: Math.round(s.x / f), y: Math.round(s.y / f) }, up = isUp(s.x, s.y), off = localMatches(g, t, reach, win).filter(m => m.ok).map(m => (up ? t.x + m.dx : t.y + m.dy)).sort((p, q) => p - q)
    const drift = Math.round(off[off.length >> 1] ?? (up ? t.x : t.y))
    return up ? { x: drift, y: V } : { x: H, y: drift }
  }
  return { across: H, up: V, basis: r.basis.map(to), steps: r.steps.map(to) }
}

/** A few pixels off square is how the photo was taken, and straightening takes it out. More than it can reach is the print itself. */
const squared = (r: Repeat): Repeat => {
  const to = (s: Point): Point => (isUp(s.x, s.y) && Math.abs(s.x) < 8 ? { x: 0, y: s.y } : isAcross(s.x, s.y) && Math.abs(s.y) < 8 ? { x: s.x, y: 0 } : s)
  return { ...r, basis: r.basis.map(to), steps: r.steps.map(to) }
}

export type Structure = { kind: FabricKind; across: boolean; repeat: Repeat | null; measures: { columns: number; rows: number; shapes: number; left: number; /** The part of `shapes` that is a change of colour, not of light and shade. */ hues: number } }
/** Working size for recognition: small enough to be quick and to forgive a crumpled photo, big enough to keep the weave. */
const LOOK = 480

export function classify(photo: Img): Structure {
  const f = Math.min(1, LOOK / Math.max(photo.w, photo.h)), look = f < 1 ? resize(photo, Math.round(photo.w * f), Math.round(photo.h * f)) : photo
  const g = withoutSlope(tone(look, 1)), columns = bars(g, true), rows = bars(g, false), all = energy(g), noColumns = minus(g, columns), noRows = minus(g, rows)
  const up = energy(columns) / all, sideways = energy(rows) / all, across = sideways > up
  // Stripes only when nothing but yarn is left once the stripes are taken away.
  // Corners marked a little askew slant the stripes; with nothing at all running the other way, judge them band by band.
  const askew = Math.min(up, sideways) < 0.04 && Math.max(up, sideways) > 0.3
  const left = shapes(askew ? minus(g, bars(g, !across, 8)) : across ? noRows : noColumns), any = shapes(g), hues = shapes({ ...g, d: g.d.map((v, i) => (i % 3 ? v : 0)) }), measures = { columns: up, rows: sideways, shapes: any, left, hues }
  if (Math.max(up, sideways) > 0.3 && left < Math.max(1.5, 0.3 * any)) return { kind: 'stripes', across, repeat: null, measures }
  const small = findRepeat(g, noColumns, noRows, any > PLAIN_LIMIT ? 0.55 : 0.85), repeat = small && squared(f < 1 ? enlarge(small, photo, f) : small)
  return { kind: repeat ? 'repeat' : isPrint(measures) ? 'print' : 'plain', across: false, repeat, measures }
}
// Real repeats scored 0.62-0.98 on 13 fabrics (24 Dec 2026), chance matches under 0.5. A nearly plain cloth
// matches itself everywhere through its yarns alone, so there only a near-perfect match counts.
/** Lab steps of blurred colour spread above which a fabric has shapes on it. */
const PLAIN_LIMIT = 2.2
/** Shapes that differ in colour by more than this are a print. Thick yarns, slubs and curls on a cloth of one colour stay under it (0.2-2.5). */
const HUE_LIMIT = 3
/** Too big or too coloured to extend without its repeat: motifs in other colours, or soft checks (lines both ways, 0.86 together; plain cloths reach 0.18). */
export const isPrint = (m: Structure['measures']) => m.shapes > PLAIN_LIMIT && (m.hues > HUE_LIMIT || m.columns + m.rows > 0.3)
