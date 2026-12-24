// Photo -> flat, straight, evenly lit swatch, resampled ONCE from the real pixels.
import { type Img, type Point, LeastSquares, blur, clamp, crop, makeImg, mapImg, sampleInto, toSrgb } from './pixels'
import { type FabricKind, type Repeat, localMatches, matchWindow, tone } from './structure'

/** Fabric corners in the photo: top-left, top-right, bottom-right, bottom-left. */
export type Quad = [Point, Point, Point, Point]
export type Spot = Point & { r: number }

const len = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y)
export const flatSize = (q: Quad) => ({ w: Math.round((len(q[0], q[1]) + len(q[3], q[2])) / 2), h: Math.round((len(q[0], q[3]) + len(q[1], q[2])) / 2) })
/** The cloth one swatch shows across when it alone sets the size, in photo pixels. */
export function ownSpan(quad: Quad, ratio: number): number {
  const { w, h } = flatSize(quad)
  return Math.max(w, h * ratio)
}

/**
 * Map from the flat w x h rectangle to the photo.
 *
 * A side that looks taller is either further round (tilt: its widths are squeezed
 * twice as much) or simply nearer / cut taller (widths as they are in the photo).
 * The corners cannot tell which, so `tilt` 0-1 blends the two; see cameraTilt.
 */
function perspective(q: Quad, w: number, h: number, tilt: number) {
  const [a, b, c, d] = q, sx = a.x - b.x + c.x - d.x, sy = a.y - b.y + c.y - d.y
  const x1 = b.x - c.x, x2 = d.x - c.x, y1 = b.y - c.y, y2 = d.y - c.y, det = x1 * y2 - x2 * y1
  const g = (sx * y2 - x2 * sy) / det, i = (x1 * sy - sx * y1) / det
  const m = [b.x - a.x + g * b.x, d.x - a.x + i * d.x, a.x, b.y - a.y + g * b.y, d.y - a.y + i * d.y, a.y]
  return (x: number, y: number): Point => {
    const u = x / (w - 1), v = y / (h - 1), z = g * u + i * v + 1
    const px = (a.x * (1 - u) + b.x * u) * (1 - v) + (d.x * (1 - u) + c.x * u) * v, py = (a.y * (1 - u) + b.y * u) * (1 - v) + (d.y * (1 - u) + c.y * u) * v
    return { x: (tilt * (m[0] * u + m[1] * v + m[2])) / z + (1 - tilt) * px, y: (tilt * (m[3] * u + m[4] * v + m[5])) / z + (1 - tilt) * py }
  }
}

/**
 * Stripes that come round again must come round at the same width. Try each tilt
 * and keep the one where the sequence matches itself best; with no visible
 * repeat, take the middle.
 */
export function cameraTilt(photoLinear: Img, quad: Quad): { tilt: number; repeats: boolean } {
  const { w, h } = flatSize(quad), rows = Math.max(8, Math.round(h / 7)), top = Math.round((h - rows) / 2)
  let best = { tilt: 0.5, score: 0 }
  for (let tilt = 0; tilt <= 1; tilt += 0.125) {
    const map = perspective(quad, w, h, tilt), strip = mapImg(warp(photoLinear, (x, y) => map(x, y + top), () => [0, 0], w, rows), toSrgb)
    const p = blur(bandProfiles(strip, rows, rows)[0].p, 1.5)
    for (let lag = Math.round(w * 0.15); lag < w * 0.75; lag++) {
      const n = w - lag, s = [0, 0, 0, 0, 0, 0, 0, 0, 0]
      let ab = 0, aa = 0, bb = 0
      for (let i = 0; i < n * 3; i++) { const u = p.d[i], v = p.d[i + lag * 3], k = i % 3; ab += u * v; aa += u * u; bb += v * v; s[k] += u; s[k + 3] += v }
      for (let k = 0; k < 3; k++) { ab -= (s[k] * s[k + 3]) / n; aa -= s[k] ** 2 / n; bb -= s[k + 3] ** 2 / n }
      const score = ab / Math.sqrt(Math.max(aa * bb, 1e-9))
      if (score > best.score) best = { tilt, score }
    }
  }
  return best.score > 0.8 ? { tilt: best.tilt, repeats: true } : { tilt: 0.5, repeats: false }
}

/** Sideways and up-down correction, in flat pixels, on top of the perspective. */
type Shift = (x: number, y: number) => [number, number]

export type Flat = {
  /** Straightened and evenly lit, sRGB. */ img: Img
  /** The same area of the untouched photo colours, sRGB. */ raw: Img
  /** 1 where a marked stain or loose thread is. */ bad: Uint8Array
  /** Leftover misalignment of the original itself, in flat pixels (typical). */ residual: number
}

function warp(photo: Img, map: (x: number, y: number) => Point, shift: Shift, w: number, h: number): Img {
  const o = makeImg(w, h, 3)
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const [dx, dy] = shift(x, y), p = map(x + dx, y + dy)
    sampleInto(photo, p.x, p.y, o.d, (y * w + x) * 3)
  }
  return o
}

/** Column colours averaged over horizontal bands of `band` rows. */
export function bandProfiles(a: Img, band: number, hop: number): { y: number; p: Img }[] {
  const out: { y: number; p: Img }[] = []
  for (let y = 0; y + band <= a.h; y += hop) {
    const p = makeImg(a.w, 1, a.c)
    for (let j = y; j < y + band; j++) for (let i = 0; i < a.w * a.c; i++) p.d[i] += a.d[j * a.w * a.c + i] / band
    out.push({ y: y + (band - 1) / 2, p })
  }
  return out
}

function straightenStripes(photo: Img, map: (x: number, y: number) => Point, w: number, h: number): { shift: Shift; residual: number } {
  const band = Math.round(clamp(h / 7, 16, 120)), knot = Math.max(45, w / 38), nk = Math.ceil(w / knot) + 3, mid = (h - 1) / 2, sigma = knot / 2
  const spline = (x: number, k: number) => { const t = Math.abs(x / knot - (k - 1)); return t < 1 ? 2 / 3 - t * t + t ** 3 / 2 : t < 2 ? (2 - t) ** 3 / 6 : 0 }
  const coef = new Float64Array(3 * nk)
  const table = Array.from({ length: w }, (_, x) => Array.from({ length: nk }, (_, k) => spline(x, k)))
  const field = (): Shift => {
    const cols = [0, 1, 2].map(d => table.map(row => row.reduce((s, v, k) => s + v * coef[d * nk + k], 0)))
    return (x, y) => { const v = (y - mid) / mid; return [v * (cols[0][x] + v * (cols[1][x] + v * cols[2][x])), 0] }
  }
  let residual = 0
  for (let it = 0; it < 6; it++) {
    // Every third row is plenty for band averages, and three times quicker.
    const f = field(), flat = mapImg(warp(photo, map, (x, y) => { const [dx] = f(x, y * 3); return [dx, y * 2] }, w, Math.floor(h / 3)), toSrgb), thin = Math.round(band / 3)
    const bands = bandProfiles(flat, thin, Math.max(2, Math.round(thin / 4))).map(b => ({ v: (b.y * 3 + 1 - mid) / mid, p: smoothRow(b.p) }))
    const m = bands.reduce((best, b, i) => (Math.abs(b.v) < Math.abs(bands[best].v) ? i : best), 0)
    const near = bands.slice(Math.max(0, m - 1), m + 2), ref = near[0].p.d.map((_, i) => near.reduce((s, b) => s + b.p.d[i], 0) / near.length)
    // A darker row is not a shifted row: bring every band to the reference's brightness first.
    const level = (p: Float32Array) => { const s = new Float64Array(w + 1), n = Math.round(w / 5); for (let x = 0; x < w; x++) s[x + 1] = s[x] + p[x * 3] + p[x * 3 + 1] + p[x * 3 + 2]; return Array.from({ length: w }, (_, x) => { const l = Math.max(0, x - n), r = Math.min(w, x + n + 1); return (s[r] - s[l]) / (r - l) }) }
    const goal = level(ref)
    for (const b of bands) { const own = level(b.p.d); b.p = { ...b.p, d: b.p.d.map((v, i) => (v * goal[Math.floor(i / 3)]) / Math.max(1, own[Math.floor(i / 3)])) } }
    const stations: number[] = []
    for (let x = sigma / 2; x < w - sigma / 2; x += knot / 3) stations.push(x)
    const found: { v: number; x: number; s: number; sure: number }[] = []
    let sure: number[] = []
    for (const dir of [1, -1]) {
      const s = stations.map(() => 0)
      for (let k = dir === 1 ? m : m - 1; k >= 0 && k < bands.length; k += dir) {
        for (let r = 0; r < 6; r++) sure = trackShift(ref, bands[k].p.d, stations, s, sigma, w)
        stations.forEach((x, i) => found.push({ v: bands[k].v, x, s: s[i], sure: sure[i] }))
      }
    }
    residual = Math.sqrt(found.map(f => f.s * f.s).sort((a, b) => a - b).slice(0, Math.ceil(found.length * 0.95)).reduce((p, q) => p + q, 0) / (found.length * 0.95))
    if (it === 5) break
    // Smooth, outlier-proof fit: never follow a single thick yarn.
    let fit = new Float64Array(3 * nk)
    const row = new Float64Array(3 * nk)
    for (let r = 0; r < 5; r++) {
      const ls = new LeastSquares(3 * nk, 1)
      for (const f of found) {
        row.fill(0)
        let e = f.s
        for (let k = 0; k < nk; k++) { const b = spline(f.x, k); if (b) for (let d = 0; d < 3; d++) { row[d * nk + k] = b * f.v ** (d + 1); e -= row[d * nk + k] * fit[d * nk + k] } }
        ls.add(row, [f.s], r ? f.sure / (1 + e * e) : f.sure)
      }
      for (let d = 0; d < 3; d++) for (let k = 0; k < nk; k++) {
        row.fill(0)
        if (k > 0 && k < nk - 1) { row[d * nk + k - 1] = 1; row[d * nk + k] = -2; row[d * nk + k + 1] = 1; ls.add(row, [0], 1.5 * 2 ** d) }
        row.fill(0); row[d * nk + k] = 1; ls.add(row, [0], [0.05, 3, 6][d])
      }
      fit = ls.solve()[0] as Float64Array<ArrayBuffer>
    }
    for (let i = 0; i < coef.length; i++) coef[i] += fit[i]
  }
  return { shift: field(), residual }
}

const smoothRow = (p: Img) => blur(p, 2.5)

/** One Gauss-Newton step per station: move `s` so the band's colours line up with the reference. */
function trackShift(ref: Float32Array, band: Float32Array, stations: number[], s: number[], sigma: number, w: number): number[] {
  const num = new Float64Array(w), den = new Float64Array(w), gap = stations[1] - stations[0]
  // Only true stripe edges count. Yarn-to-yarn brightness is a weaker step and would bend straight stripes.
  const step = new Float64Array(w)
  for (let x = 1; x < w - 1; x++) step[x] = Math.hypot(ref[x * 3 + 3] - ref[x * 3 - 3], ref[x * 3 + 4] - ref[x * 3 - 2], ref[x * 3 + 5] - ref[x * 3 - 1])
  const strong = 0.35 * Float64Array.from(step).sort()[Math.floor(w * 0.97)]
  for (let x = 1; x < w - 1; x++) {
    if (step[x] < strong) continue
    const t = clamp((x - stations[0]) / gap, 0, stations.length - 1.001), i = Math.floor(t), at = clamp(x + s[i] * (1 - t + i) + s[i + 1] * (t - i), 0, w - 1.001), j = Math.floor(at), u = at - j
    for (let k = 0; k < 3; k++) {
      const g = (ref[(x + 1) * 3 + k] - ref[(x - 1) * 3 + k]) / 2
      num[x] += (ref[x * 3 + k] - band[j * 3 + k] * (1 - u) - band[(j + 1) * 3 + k] * u) * g
      den[x] += g * g
    }
  }
  const typical = den.reduce((p, v) => p + v, 0) / w, sure: number[] = []
  stations.forEach((c, i) => {
    let a = 0, b = 0, q0 = 0
    for (let x = Math.max(1, Math.floor(c - 3 * sigma)); x < Math.min(w - 1, c + 3 * sigma); x++) { const q = Math.exp(-0.5 * ((x - c) / sigma) ** 2); a += q * num[x]; b += q * den[x]; q0 += q }
    // Between stripes there is only yarn texture; it must not steer the correction.
    const floor = 0.15 * typical * q0 + 1e-6
    s[i] += clamp(a / (b + floor), -3, 3)
    sure[i] = b / (b + 2 * floor)
  })
  return sure
}

function straightenRepeat(photo: Img, map: (x: number, y: number) => Point, w: number, h: number, repeat: Repeat): { shift: Shift; residual: number } {
  const cx = w / 2, cy = h / 2, cf = [new Float64Array(9), new Float64Array(9)], win = matchWindow(w, h)
  const terms = (x: number, y: number) => { const u = (x - cx) / cx, v = (y - cy) / cy; return [u, v, u * u, u * v, v * v, u * u * u, u * u * v, u * v * v, v * v * v] }
  const shift: Shift = (x, y) => { const t = terms(x, y); let a = 0, b = 0; for (let i = 0; i < 9; i++) { a += t[i] * cf[0][i]; b += t[i] * cf[1][i] } return [a, b] }
  let residual = 0
  for (let it = 0; it < 4; it++) {
    const g = tone(mapImg(warp(photo, map, shift, w, h), toSrgb), 1.2), rows: { t: number[]; m: [number, number]; c: number }[] = []
    for (const s of repeat.steps) for (const m of localMatches(g, s, it ? 5 : 9, win)) {
      if (!m.ok || m.score < 0.2) continue
      const p = terms(m.x + s.x, m.y + s.y), q = terms(m.x, m.y)
      rows.push({ t: p.map((v, i) => v - q[i]), m: [m.dx, m.dy], c: m.score })
    }
    residual = Math.sqrt(rows.reduce((p, r) => p + r.m[0] ** 2 + r.m[1] ** 2, 0) / Math.max(1, rows.length))
    if (it === 3 || rows.length < 6) break
    let fit = [new Float64Array(9), new Float64Array(9)]
    for (let r = 0; r < 5; r++) {
      const ls = new LeastSquares(9, 2)
      for (const q of rows) {
        const e = [0, 1].map(k => q.m[k] - q.t.reduce((s, v, i) => s + v * fit[k][i], 0))
        ls.add(q.t, q.m, r ? q.c / (1 + e[0] ** 2 + e[1] ** 2) : q.c)
      }
      for (let i = 0; i < 9; i++) { const one = new Float64Array(9); one[i] = 1; ls.add(one, [0, 0], i > 1 ? 0.1 : 1e-4) }
      fit = ls.solve() as Float64Array<ArrayBuffer>[]
    }
    for (const k of [0, 1]) for (let i = 0; i < 9; i++) cf[k][i] += fit[k][i]
  }
  return { shift, residual }
}

/** Smooth lighting falloff in one colour channel, in linear light: window light is bluer on one side of a swatch than the other. Stripes are compared only with themselves. */
function lightGain(lin: Img, channel: number, stripes: boolean, steps: Point[]): Float32Array {
  const { w, h } = lin, y1 = makeImg(w, h, 1), basis = (x: number, y: number) => { const u = (2 * x) / w - 1, v = (2 * y) / h - 1; return stripes ? [v, v * v - 1 / 3, u * v] : [u, v, u * u - 1 / 3, u * v, v * v - 1 / 3] }
  for (let i = 0; i < w * h; i++) y1.d[i] = lin.d[i * 3 + channel]
  const s = blur(y1, Math.max(4, h / 40)), n = stripes ? 3 : 5, ls = new LeastSquares(n, 1), st = 4
  const log = (x: number, y: number) => Math.log(Math.max(s.d[y * w + x], 1e-4))
  let all = 0, count = 0
  // A big motif is not a shadow: compare each place only with the same place some repeats away, up to half the swatch, as a slow change hardly shows from one small repeat to the next.
  const far = steps.map(t => { const k = Math.max(1, Math.floor(Math.min(w / 2 / Math.max(1, Math.abs(t.x)), h / 2 / Math.max(1, Math.abs(t.y))))); return { x: t.x * k, y: t.y * k } })
  for (const t of far) for (let y = Math.max(0, -t.y); y < h - Math.max(0, t.y); y += st) for (let x = Math.max(0, -t.x); x < w - Math.max(0, t.x); x += st) {
    const a = basis(x, y), b = basis(x + t.x, y + t.y)
    ls.add(b.map((v, i) => v - a[i]), [log(x + t.x, y + t.y) - log(x, y)])
  }
  if (steps.length) for (let i = 0; i < n; i++) { const one = new Float64Array(n); one[i] = 1; ls.add(one, [0], (0.02 * w * h) / st ** 2) }
  else if (!stripes) for (let y = 0; y < h; y += st) for (let x = 0; x < w; x += st) { all += log(x, y); count++ }
  if (!steps.length) for (let x = 0; x < w; x += st) {
    let m = all / Math.max(1, count)
    if (stripes) { m = 0; let c = 0; for (let y = 0; y < h; y += st) { m += log(x, y); c++ } m /= c }
    for (let y = 0; y < h; y += st) ls.add(basis(x, y), [log(x, y) - m])
  }
  const c = ls.solve()[0], g = new Float32Array(w * h)
  let before = 0, after = 0
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x, b = basis(x, y)
    g[i] = Math.exp(-b.reduce((p, v, k) => p + v * c[k], 0)); before += y1.d[i]; after += y1.d[i] * g[i]
  }
  return g.map(v => (v * before) / after)
}

/** First flat view, before any straightening: what the fabric is judged from. */
export function firstLook(photoLinear: Img, quad: Quad): Img {
  const { w, h } = flatSize(quad)
  return mapImg(warp(photoLinear, perspective(quad, w, h, 0.5), () => [0, 0], w, h), toSrgb)
}

export function straighten(photoLinear: Img, quad: Quad, spots: Spot[], kind: FabricKind, repeat: Repeat | null, tilt = 0.5): Flat {
  const { w, h } = flatSize(quad), map = perspective(quad, w, h, tilt)
  const { shift, residual } = kind === 'stripes' ? straightenStripes(photoLinear, map, w, h) : repeat ? straightenRepeat(photoLinear, map, w, h, repeat) : { shift: (() => [0, 0]) as Shift, residual: 0 }
  const lin = warp(photoLinear, map, shift, w, h), outside = new Uint8Array(w * h), bad = new Uint8Array(w * h)
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const [dx, dy] = shift(x, y), fx = x + dx, fy = y + dy, p = map(fx, fy)
    if (fx < -1 || fy < -1 || fx > w || fy > h) outside[y * w + x] = 1
    if (spots.some(s => Math.hypot(p.x - s.x, p.y - s.y) < s.r)) bad[y * w + x] = 1
  }
  // Trim whatever straightening pulled in from beyond the marked fabric.
  let l = 0, t = 0, r = w, b = h
  for (;;) {
    let left = 0, right = 0, top = 0, bottom = 0
    for (let y = t; y < b; y++) { left += outside[y * w + l]; right += outside[y * w + r - 1] }
    for (let x = l; x < r; x++) { top += outside[t * w + x]; bottom += outside[(b - 1) * w + x] }
    const worst = Math.max(left / (b - t), right / (b - t), top / (r - l), bottom / (r - l))
    if (!worst || r - l < w / 2 || b - t < h / 2) break
    if (worst === left / (b - t)) l++; else if (worst === right / (b - t)) r--; else if (worst === top / (r - l)) t++; else b--
  }
  const cut = crop(lin, l, t, r - l, b - t), gains = kind === 'print' ? null : [0, 1, 2].map(k => lightGain(cut, k, kind === 'stripes', repeat?.steps ?? [])), lit = makeImg(cut.w, cut.h, 3), flags = new Uint8Array(cut.w * cut.h)
  for (let i = 0; i < cut.w * cut.h; i++) for (let k = 0; k < 3; k++) lit.d[i * 3 + k] = cut.d[i * 3 + k] * (gains ? gains[k][i] : 1)
  for (let y = 0; y < cut.h; y++) for (let x = 0; x < cut.w; x++) flags[y * cut.w + x] = bad[(y + t) * w + x + l]
  return { img: mapImg(lit, toSrgb), raw: mapImg(cut, toSrgb), bad: flags, residual }
}
