// Finds every swatch in a photo of a shade card, with paper and zigzag edges left out. The person sees and can correct each one.
import { type Img, type Point } from './pixels'
import type { Quad } from './straighten'
import { findFabric } from './findFabric'

/** Longest side of the copy this works on. */
export const FIND_SIZE = 1000

const area = (q: Quad) => Math.abs(q.reduce((s, p, i) => { const r = q[(i + 1) % 4]; return s + p.x * r.y - r.x * p.y }, 0)) / 2

/** What is not paper, once for each large smooth sheet in the photo: the card, but also a wall or a table. That sheet's light may change slowly across it. */
function clothMasks(a: Img): Uint8Array[] {
  const { w, h, d } = a, cell = Math.max(6, Math.round(Math.max(w, h) / 84)), cw = Math.ceil(w / cell), ch = Math.ceil(h / cell)
  // Light, grey and smooth cells are paper. A sheet is a group of them that hangs together.
  const mean = new Float32Array(cw * ch * 3), good = new Uint8Array(cw * ch)
  for (let cy = 0; cy < ch; cy++) for (let cx = 0; cx < cw; cx++) {
    const v: number[][] = [[], [], []]
    for (let y = cy * cell; y < Math.min(h, (cy + 1) * cell); y++) for (let x = cx * cell; x < Math.min(w, (cx + 1) * cell); x++) for (let k = 0; k < 3; k++) v[k].push(d[(y * w + x) * 3 + k])
    const c = cy * cw + cx, m = v.map(s => s.sort((p, q) => p - q)[s.length >> 1])
    m.forEach((x, k) => { mean[c * 3 + k] = x })
    const g = v[1]
    good[c] = Number(g[Math.floor(g.length * 0.9)] - g[Math.floor(g.length * 0.1)] < 14 && Math.max(...m) - Math.min(...m) < 40 && m[1] > 90)
  }
  const near = (c: number) => { const x = c % cw; return [x ? c - 1 : -1, x < cw - 1 ? c + 1 : -1, c - cw, c + cw].filter(j => j >= 0 && j < cw * ch) }
  const step = (i: number, j: number) => Math.hypot(...[0, 1, 2].map(k => mean[i * 3 + k] - mean[j * 3 + k]))
  const seen = new Uint8Array(cw * ch)
  const sheets: number[][] = []
  for (let i = 0; i < cw * ch; i++) {
    if (!good[i] || seen[i]) continue
    const part = [i]
    seen[i] = 1
    for (let k = 0; k < part.length; k++) for (const j of near(part[k])) if (good[j] && !seen[j] && step(part[k], j) < 22) { seen[j] = 1; part.push(j) }
    if (part.length > cw * ch * 0.06) sheets.push(part)
  }
  return sheets.sort((p, q) => q.length - p.length).slice(0, 3).map(page => {
    const mask = new Uint8Array(w * h)
    // The paper's own light everywhere: carried outwards from the page, cell by cell.
    const light = new Float32Array(cw * ch * 3).fill(NaN)
    page.forEach(c => { for (let k = 0; k < 3; k++) light[c * 3 + k] = mean[c * 3 + k] })
    for (let left = true; left;) {
      left = false
      const was = light.slice()
      for (let c = 0; c < cw * ch; c++) if (Number.isNaN(was[c * 3])) {
        const from = near(c).filter(j => !Number.isNaN(was[j * 3]))
        if (from.length) for (let k = 0; k < 3; k++) light[c * 3 + k] = from.reduce((s, j) => s + was[j * 3 + k], 0) / from.length
        else left = true
      }
    }
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 3, fx = Math.min(cw - 1, Math.max(0, x / cell - 0.5)), fy = Math.min(ch - 1, Math.max(0, y / cell - 0.5))
      const x0 = Math.floor(fx), y0 = Math.floor(fy), x1 = Math.min(cw - 1, x0 + 1), y1 = Math.min(ch - 1, y0 + 1), tx = fx - x0, ty = fy - y0
      let e = 0
      for (let k = 0; k < 3; k++) {
        const at = (cx: number, cy: number) => light[(cy * cw + cx) * 3 + k]
        e += (d[i + k] - ((at(x0, y0) * (1 - tx) + at(x1, y0) * tx) * (1 - ty) + (at(x0, y1) * (1 - tx) + at(x1, y1) * tx) * ty)) ** 2
      }
      mask[y * w + x] = Number(e > 26 ** 2)
    }
    return mask
  })
}

/** Grow (or, on the opposite value, shrink) by r pixels, square shaped. */
function spread(m: Uint8Array, w: number, h: number, r: number, value: 0 | 1): Uint8Array {
  const pass = (a: Uint8Array, n: number, lines: number, step: number, jump: number) => {
    const o = a.slice()
    for (let l = 0; l < lines; l++) {
      let last = -Infinity
      for (let i = 0; i < n; i++) { if (a[l * jump + i * step] === value) last = i; if (i - last <= r) o[l * jump + i * step] = value }
      last = Infinity
      for (let i = n - 1; i >= 0; i--) { if (a[l * jump + i * step] === value) last = i; if (last - i <= r) o[l * jump + i * step] = value }
    }
    return o
  }
  return pass(pass(m, w, h, 1, w), h, w, w, 1)
}

/** The straight line that leaves the deepest cut teeth outside: `depth` is where cloth starts at each place along a side. */
function sideLine(places: number[], depth: number[]): { at: (p: number) => number } | null {
  if (places.length < 8) return null
  const mid = <T extends number>(v: T[]) => [...v].sort((a, b) => a - b)[v.length >> 1], slopes: number[] = [], half = places.length >> 1
  for (let i = 0; i < places.length - half; i++) slopes.push((depth[i + half] - depth[i]) / (places[i + half] - places[i]))
  const slope = mid(slopes), rest = depth.map((v, i) => v - slope * places[i]).sort((a, b) => a - b)
  const base = rest[Math.floor(rest.length * 0.98)]
  return { at: p => base + slope * p }
}

/** Corners just inside the cut edge of one swatch, or null when its sides cannot be followed. */
function fit(cloth: Uint8Array, w: number, box: { x0: number; y0: number; x1: number; y1: number }): Quad | null {
  const { x0, y0, x1, y1 } = box, bw = x1 - x0 + 1, bh = y1 - y0 + 1, need = Math.max(3, Math.round(Math.min(bw, bh) * 0.03))
  const scan = (along: number, across: number, at: (p: number, q: number) => number) => {
    const places: number[] = [], depth: number[] = []
    for (let p = Math.floor(along * 0.08); p < along * 0.92; p++) {
      let run = 0
      for (let q = 0; q < across * 0.35; q++) { run = at(p, q) ? run + 1 : 0; if (run === need) { places.push(p); depth.push(q - need + 1); break } }
    }
    return sideLine(places, depth)
  }
  const on = (x: number, y: number) => cloth[(y0 + y) * w + x0 + x]
  const top = scan(bw, bh, (p, q) => on(p, q)), bottom = scan(bw, bh, (p, q) => on(p, bh - 1 - q)), left = scan(bh, bw, (p, q) => on(q, p)), right = scan(bh, bw, (p, q) => on(bw - 1 - q, p))
  if (!top || !bottom || !left || !right) return null
  const gap = 1.5 + Math.min(bw, bh) * 0.025 // frayed yarns and the shadow of the edge
  const corner = (side: (y: number) => number, level: (x: number) => number): Point => {
    let x = side(bh / 2), y = level(x)
    for (let i = 0; i < 4; i++) { x = side(y); y = level(x) }
    return { x: x0 + x, y: y0 + y }
  }
  const t = (x: number) => top.at(x) + gap, b = (x: number) => bh - 1 - bottom.at(x) - gap, l = (y: number) => left.at(y) + gap, r = (y: number) => bw - 1 - right.at(y) - gap
  return [corner(l, t), corner(r, t), corner(r, b), corner(l, b)]
}

/** The straight-sided pieces of cloth in one mask. */
function pieces(raw: Uint8Array, w: number, h: number): { quad: Quad; cut: boolean }[] {
  const n = w * h, r = Math.max(1, Math.round(Math.max(w, h) / 1000))
  /** Pixels with this value, grouped; each group with its outline box. */
  const groups = (m: Uint8Array, value: 0 | 1) => {
    const seen = new Uint8Array(n), out: { part: number[]; x0: number; y0: number; x1: number; y1: number }[] = []
    for (let i = 0; i < n; i++) {
      if (m[i] !== value || seen[i]) continue
      const g = { part: [i], x0: w, y0: h, x1: 0, y1: 0 }
      seen[i] = 1
      for (let k = 0; k < g.part.length; k++) {
        const p = g.part[k], x = p % w, y = (p - x) / w
        if (x < g.x0) g.x0 = x
        if (x > g.x1) g.x1 = x
        if (y < g.y0) g.y0 = y
        if (y > g.y1) g.y1 = y
        if (x && m[p - 1] === value && !seen[p - 1]) { seen[p - 1] = 1; g.part.push(p - 1) }
        if (x < w - 1 && m[p + 1] === value && !seen[p + 1]) { seen[p + 1] = 1; g.part.push(p + 1) }
        if (y && m[p - w] === value && !seen[p - w]) { seen[p - w] = 1; g.part.push(p - w) }
        if (y < h - 1 && m[p + w] === value && !seen[p + w]) { seen[p + w] = 1; g.part.push(p + w) }
      }
      out.push(g)
    }
    return out
  }
  // Drop thin print first, so that it cannot join two swatches; close gaps between yarns; then drop thick print and loose threads.
  const solid = spread(spread(spread(spread(raw, w, h, r, 0), w, h, r, 1), w, h, 2 * r, 1), w, h, 2 * r, 0)
  for (const g of groups(solid, 0)) if (g.part.length < n * 0.0003) for (const p of g.part) solid[p] = 1
  const found: { quad: Quad; cut: boolean }[] = []
  // Swatches that hang together by a narrow bridge come apart when more is shaved off; those found already stay as they are.
  for (const by of [7, 14, 28]) {
    let joined = false
    for (const g of groups(spread(spread(solid, w, h, by * r, 0), w, h, by * r, 1), 1)) {
      const { part, x0, y0, x1, y1 } = g, cx = (x0 + x1) / 2, cy = (y0 + y1) / 2
      if (part.length < n * 0.008 || Math.min(x1 - x0, y1 - y0) < Math.max(w, h) * 0.05) continue
      if (found.some(({ quad: q }) => cx > q[0].x && cx < q[2].x && cy > q[0].y && cy < q[2].y)) continue
      const quad = fit(solid, w, g)
      // A table, a hand or a shadow does not fill a straight-sided shape.
      if (!quad || part.length < 0.8 * (x1 - x0 + 1) * (y1 - y0 + 1) || area(quad) < 0.6 * part.length || area(quad) > n * 0.9) { joined = true; continue }
      found.push({ quad, cut: x0 < 3 || y0 < 3 || x1 > w - 4 || y1 > h - 4 })
    }
    if (!joined) break
  }
  return found
}

/** `a` is a copy of the photo no longer than FIND_SIZE. Swatches come back in reading order, in its pixels. */
export function findSwatches(a: Img): Quad[] {
  // Shades of the next page, cut off by the edge of the photo, are left out when whole ones are there.
  const sets = clothMasks(a).map(m => { const all = pieces(m, a.w, a.h), whole = all.filter(f => !f.cut); return (whole.length ? whole : all).map(f => f.quad) })
  const use = sets.sort((p, q) => q.length - p.length)[0] ?? []
  if (!use.length) return [findFabric(a)]
  const middle = (q: Quad) => ({ x: (q[0].x + q[2].x) / 2, y: (q[0].y + q[2].y) / 2 }), tall = (q: Quad) => Math.abs(q[3].y - q[0].y)
  const rows: Quad[][] = []
  for (const q of use.sort((p, s) => middle(p).y - middle(s).y)) {
    const row = rows.at(-1)
    if (row && middle(q).y - middle(row[0]).y < 0.5 * Math.min(tall(q), tall(row[0]))) row.push(q); else rows.push([q])
  }
  return rows.flatMap(row => row.sort((p, s) => middle(p).x - middle(s).x))
}
