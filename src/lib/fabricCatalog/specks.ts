// Dust, hairs and small stains on a swatch, found without anyone marking them.
import { rgbToLab } from './colour'
import { type Img, blur, makeImg, resize } from './pixels'

export type Speck = { x: number; y: number; r: number; /** Perhaps only an odd yarn. */ doubtful?: true }

/** How far the average colour of each small place is from the usual, in spreads of this cloth (Mahalanobis). */
function strangeness(lab: Img): Float32Array {
  const near = blur(lab, 3), wide = blur(lab, 14), n = lab.w * lab.h, v = near.d.map((p, i) => p - wide.d[i]), out = new Float32Array(n)
  for (let round = 0; round < 4; round++) {
    // The spread is measured without the strange places themselves.
    const m = [0, 0, 0], s = new Float64Array(9)
    let c = 0
    for (let i = 0; i < n; i++) if (out[i] < 4) { c++; for (let k = 0; k < 3; k++) { m[k] += v[i * 3 + k]; for (let j = 0; j < 3; j++) s[k * 3 + j] += v[i * 3 + k] * v[i * 3 + j] } }
    const S = Array.from(s, (q, i) => q / c - (m[Math.floor(i / 3)] / c) * (m[i % 3] / c) + (i % 4 ? 0 : 1e-3))
    const minor = (r: number, q: number) => { const [a, b] = [0, 1, 2].filter(i => i !== r), [d, e] = [0, 1, 2].filter(i => i !== q); return (S[a * 3 + d] * S[b * 3 + e] - S[a * 3 + e] * S[b * 3 + d]) * ((r + q) % 2 ? -1 : 1) }
    const det = S[0] * minor(0, 0) + S[1] * minor(0, 1) + S[2] * minor(0, 2), I = Array.from({ length: 9 }, (_, i) => minor(i % 3, Math.floor(i / 3)) / det)
    for (let i = 0; i < n; i++) {
      const d = [0, 1, 2].map(k => v[i * 3 + k] - m[k] / c)
      out[i] = Math.sqrt(Math.max(0, d[0] * (I[0] * d[0] + I[1] * d[1] + I[2] * d[2]) + d[1] * (I[3] * d[0] + I[4] * d[1] + I[5] * d[2]) + d[2] * (I[6] * d[0] + I[7] * d[1] + I[8] * d[2])))
    }
  }
  return out
}

/** How much greyer and darker each place is than yarns of the same brightness close by: a short hair, a faint smudge. */
function dullness(lab: Img): Float32Array {
  const { w, h } = lab, n = w * h, K = 12, z = 4, sw = Math.ceil(w / z), sh = Math.ceil(h / z), out = makeImg(w, h, 1)
  const sorted = Float32Array.from({ length: n }, (_, i) => lab.d[i * 3]).sort(), lo = sorted[Math.floor(n * 0.005)], hi = Math.max(lo + 1, sorted[Math.floor(n * 0.995)])
  const level = Float32Array.from({ length: n }, (_, i) => Math.min(1, Math.max(0, (lab.d[i * 3] - lo) / (hi - lo))) * (K - 1)), cell = (i: number) => Math.floor(Math.floor(i / w) / z) * sw + Math.floor((i % w) / z)
  // The usual colour here for each brightness, on a grid four times coarser: it changes slowly.
  const usual = new Float32Array(n * 2)
  for (let k = 0; k < K; k++) {
    const sum = makeImg(sw, sh, 3), share = (i: number) => Math.max(0, 1 - Math.abs(level[i] - k))
    for (let i = 0; i < n; i++) { const q = share(i), j = cell(i) * 3; if (q) { sum.d[j] += q; sum.d[j + 1] += q * lab.d[i * 3 + 1]; sum.d[j + 2] += q * lab.d[i * 3 + 2] } }
    const near = blur(sum, 12 / z).d
    for (let i = 0; i < n; i++) { const q = share(i), j = cell(i) * 3; if (q) for (let c = 0; c < 2; c++) usual[i * 2 + c] += (q * near[j + 1 + c]) / (near[j] + 1e-4) }
  }
  const grey = Float32Array.from({ length: n }, (_, i) => Math.hypot(usual[i * 2], usual[i * 2 + 1]) - Math.hypot(lab.d[i * 3 + 1], lab.d[i * 3 + 2])), spread = new Float64Array(K), many = new Float64Array(K)
  for (let i = 0; i < n; i++) if (grey[i] > 0) { const k = Math.round(level[i]); spread[k] += grey[i] ** 2; many[k]++ }
  const light = makeImg(w, h, 1), off = makeImg(w, h, 1)
  for (let i = 0; i < n; i++) light.d[i] = lab.d[i * 3]
  const mid = blur(light, 12).d
  for (let i = 0; i < n; i++) off.d[i] = (light.d[i] - mid[i]) ** 2
  const sd = blur(off, 12).d
  for (let i = 0; i < n; i++) { const k = Math.round(level[i]); out.d[i] = Math.max(-1, grey[i] / (Math.sqrt(spread[k] / Math.max(1, many[k])) + 0.4)) + (0.5 * (mid[i] - light.d[i])) / Math.sqrt(sd[i] + 4) }
  return blur(out, 1.5).d
}

/**
 * A speck has a colour that none of the cloth's own yarns has: grey on red and white, blue on cream. So look for small
 * places crowded with the rarest colours of the swatch, or, for faint marks, whose average colour is far from the usual.
 * The weave itself is too uneven to compare thread with thread. Marks too big or too many are part of a design: none then.
 */
export function findSpecks(src: Img): Speck[] {
  const f = Math.min(1, 600 / Math.max(src.w, src.h)), sharp = f < 1 ? resize(src, Math.round(src.w * f), Math.round(src.h * f)) : src, { w, h } = sharp, n = w * h
  const toLab = (a: Img) => { const o = makeImg(w, h, 3); for (let i = 0; i < n; i++) o.d.set(rgbToLab(a.d[i * 3], a.d[i * 3 + 1], a.d[i * 3 + 2]), i * 3); return o }
  const lab = toLab(blur(sharp, 1)), strange = strangeness(toLab(sharp))
  const slow = blur(lab, 40), size = [4, 3, 3], bin = new Int32Array(n * 3), lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9]
  for (let i = 0; i < n * 3; i++) { const k = i % 3, b = Math.round((lab.d[i] - slow.d[i]) / size[k]); bin[i] = b; lo[k] = Math.min(lo[k], b); hi[k] = Math.max(hi[k], b) }
  // How common each colour is, neighbouring colours counted in.
  const [A, C, D] = [0, 1, 2].map(k => hi[k] - lo[k] + 7), at = (i: number) => ((bin[i * 3] - lo[0] + 3) * C + bin[i * 3 + 1] - lo[1] + 3) * D + bin[i * 3 + 2] - lo[2] + 3
  let count = new Float32Array(A * C * D)
  for (let i = 0; i < n; i++) count[at(i)]++
  for (const step of [1, D, C * D]) {
    const next = new Float32Array(count.length)
    for (let i = 0; i < count.length; i++) if (count[i]) for (let j = -3; j <= 3; j++) if (i + j * step >= 0 && i + j * step < next.length) next[i + j * step] += count[i] * Math.exp(-0.5 * j * j)
    count = next
  }
  const common = Float32Array.from({ length: n }, (_, i) => count[at(i)]), limit = common.slice().sort()[Math.floor(n * 0.01)], rare = makeImg(w, h, 1)
  for (let i = 0; i < n; i++) rare.d[i] = common[i] < limit ? 1 : 0
  const crowd = blur(rare, 3).d, part = (i: number) => crowd[i] > 0.12 || strange[i] > 5, seen = new Uint8Array(n), found: Speck[] = []
  for (let i = 0; i < n; i++) {
    if (seen[i] || !part(i)) continue
    const all = [i]
    let sure = false, peak = 0
    seen[i] = 1
    for (let a = 0; a < all.length; a++) {
      const p = all[a], x = p % w, y = (p - x) / w
      peak = Math.max(peak, strange[p]); sure ||= crowd[p] > 0.33 || strange[p] > 8
      for (const [X, Y] of [[x - 1, y], [x + 1, y], [x, y - 1], [x, y + 1]]) if (X >= 0 && Y >= 0 && X < w && Y < h && !seen[Y * w + X] && part(Y * w + X)) { seen[Y * w + X] = 1; all.push(Y * w + X) }
    }
    // The limits: on 13 woven swatches (24 Dec 2026) real marks were above one of them, ordinary yarns mostly below both.
    if (!sure) continue
    // On very even cloth the blur around a speck is strange too: leave out what is faint beside its middle.
    const core = all.filter(p => crowd[p] > 0.12 || strange[p] > Math.max(5, 0.15 * peak)), xs = core.map(p => p % w), ys = core.map(p => Math.floor(p / w))
    const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys)
    found.push({ x: (x0 + x1 + 1) / 2 / f, y: (y0 + y1 + 1) / 2 / f, r: (Math.max(x1 - x0, y1 - y0) / 2 + 2) / f })
  }
  if (found.length > 12 || found.some(s => s.r * f > 22)) return []
  // The dullest few as well. An odd yarn may be among them: no harm, the same swatch fills its place.
  const dull = dullness(toLab(blur(sharp, 0.6)))
  for (let k = 0; k < 8; k++) {
    let p = 0
    for (let i = 1; i < n; i++) if (dull[i] > dull[p]) p = i
    if (dull[p] < 1.9) break
    const X = p % w, Y = Math.floor(p / w), peak = dull[p]
    let x0 = X, x1 = X, y0 = Y, y1 = Y
    for (let y = Math.max(0, Y - 10); y <= Math.min(h - 1, Y + 10); y++) for (let x = Math.max(0, X - 10); x <= Math.min(w - 1, X + 10); x++) {
      if (dull[y * w + x] > 0.5 * peak && Math.hypot(x - X, y - Y) < 9) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y) }
      dull[y * w + x] = 0
    }
    const s = { x: (x0 + x1 + 1) / 2 / f, y: (y0 + y1 + 1) / 2 / f, r: (Math.max(x1 - x0, y1 - y0) / 2 + 2) / f, doubtful: true as const }
    if (!found.some(o => Math.hypot(o.x - s.x, o.y - s.y) < o.r)) found.push(s)
  }
  return found
}
