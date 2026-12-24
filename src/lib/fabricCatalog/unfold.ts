// Cloth that is folded or draped: every repeat bends its own way, so the photo cannot be flattened as one piece.
// Start from one repeat the person marked, follow the pattern from repeat to repeat across the cloth, straighten
// each on its own, keep the sharpest and lay them side by side. Real pixels only, never a drawn check.
import { type Img, type Point, LeastSquares, blur, clamp, makeImg, mapImg, random, sampleInto, toLinear, toSrgb } from './pixels'
import { tone } from './structure'
import { cut } from './quilt'
import type { Quad } from './straighten'

type Tile = { i: number; j: number; q: Quad; match: number }
export type Unfolded = {
  /** The flat sheet, sRGB. */ img: Img
  /** The chosen repeats side by side, colours untouched, sRGB. */ raw: Img
  /** Side lengths of one repeat in the sheet. */ across: number; up: number
  /** Clean repeats used, and how many pieces were laid. */ used: number; pieces: number
  /** 1 where two pieces meet. */ seam: Uint8Array
}

/** How much each node counts at (u, v): 4 corners give a flat piece, 9 nodes (3 x 3, row by row) a gently bent one. */
function shares(nodes: number, u: number, v: number): number[] {
  if (nodes === 4) return [(1 - u) * (1 - v), u * (1 - v), u * v, (1 - u) * v]
  const a = [(1 - u) * (1 - 2 * u), 4 * u * (1 - u), u * (2 * u - 1)], b = [(1 - v) * (1 - 2 * v), 4 * v * (1 - v), v * (2 * v - 1)]
  return b.flatMap(q => a.map(p => p * q))
}
const at = (q: readonly Point[], u: number, v: number): Point => {
  const s = shares(q.length, u, v), p = { x: 0, y: 0 }
  for (let i = 0; i < s.length; i++) { p.x += s[i] * q[i].x; p.y += s[i] * q[i].y }
  return p
}
const nine = (q: Quad) => [0, 0.5, 1].flatMap(v => [0, 0.5, 1].map(u => at(q, u, v)))
const span = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y)
const minus = (a: Point, b: Point): Point => ({ x: a.x - b.x, y: a.y - b.y }), plus = (a: Point, b: Point): Point => ({ x: a.x + b.x, y: a.y + b.y })

/** One repeat with a margin around it, flattened. */
function flatTile(a: Img, q: readonly Point[], w: number, h: number, m: number): Img {
  const o = makeImg(w + 2 * m, h + 2 * m, a.c)
  for (let y = 0; y < o.h; y++) for (let x = 0; x < o.w; x++) { const p = at(q, (x - m) / w, (y - m) / h); sampleInto(a, p.x, p.y, o.d, (y * o.w + x) * a.c) }
  return o
}
/** Same average and same contrast, so shade and sheen do not steer the fit. */
function evened(a: Img): Img {
  const n = a.w * a.h, mean = [0, 0, 0]
  for (let i = 0; i < n * 3; i++) mean[i % 3] += a.d[i] / n
  let s = 0
  for (let i = 0; i < n * 3; i++) s += (a.d[i] - mean[i % 3]) ** 2
  s = Math.sqrt(s / n) || 1
  return { ...a, d: a.d.map((v, i) => (v - mean[i % 3]) / s) }
}
const likeness = (a: Img, b: Img) => { let s = 0; for (let i = 0; i < a.d.length; i++) s += a.d[i] * b.d[i]; return s / (a.w * a.h) }

const steepness = (a: Img): [Img, Img] => {
  const gx = makeImg(a.w, a.h, 3), gy = makeImg(a.w, a.h, 3)
  for (let y = 1; y < a.h - 1; y++) for (let x = 1; x < a.w - 1; x++) for (let k = 0; k < 3; k++) {
    const i = (y * a.w + x) * 3 + k
    gx.d[i] = (a.d[i + 3] - a.d[i - 3]) / 2; gy.d[i] = (a.d[i + a.w * 3] - a.d[i - a.w * 3]) / 2
  }
  return [gx, gy]
}

/** Move the nodes until the flattened repeat looks like `ref`. */
function settle<T extends readonly Point[]>(g: Img, [gx, gy]: [Img, Img], ref: Img, start: T, w: number, h: number, m: number, rounds: number): { q: T; match: number } {
  const N = start.length
  const step = Math.max(2, Math.round(Math.min(w, h) / 30))
  let q = start, match = -1, best = start
  for (let r = 0; r <= rounds; r++) {
    const raw = flatTile(g, q, w, h, m), now = evened(raw), score = likeness(now, ref)
    const gain = score - match
    if (gain > 0) { match = score; best = q }
    if (r === rounds || (r > 2 && gain < 1e-3)) break
    let s = 0
    const mean = [0, 0, 0], n = raw.w * raw.h
    for (let i = 0; i < n * 3; i++) mean[i % 3] += raw.d[i] / n
    for (let i = 0; i < n * 3; i++) s += (raw.d[i] - mean[i % 3]) ** 2
    s = Math.sqrt(s / n) || 1
    const X = flatTile(gx, q, w, h, m), Y = flatTile(gy, q, w, h, m), ls = new LeastSquares(2 * N, 1), row = new Float64Array(2 * N)
    for (let y = 0; y < raw.h; y += step) for (let x = 0; x < raw.w; x += step) {
      const u = (x - m) / w, v = (y - m) / h, share = shares(N, u, v), p = (y * raw.w + x) * 3
      for (let k = 0; k < 3; k++) {
        const e = ref.d[p + k] - now.d[p + k]
        for (let c = 0; c < N; c++) { row[c] = (share[c] * X.d[p + k]) / s; row[c + N] = (share[c] * Y.d[p + k]) / s }
        ls.add(row, [e], 1 / (1 + e * e))
      }
    }
    // A repeat is a rigid piece of cloth: hold the corners back a little from drifting apart.
    for (let c = 0; c < 2 * N; c++) { const one = new Float64Array(2 * N); one[c] = 1; ls.add(one, [0], n * 2e-4) }
    const d = ls.solve()[0]
    q = q.map((p, c) => ({ x: p.x + clamp(d[c], -3, 3), y: p.y + clamp(d[c + N], -3, 3) })) as unknown as T
  }
  return { q: best, match }
}

/** Likeness (1 = the same) a repeat needs before its pixels may be used. */
const GOOD = 0.8

const area = (q: Quad) => Math.abs(q.reduce((s, p, i) => { const n = q[(i + 1) % 4]; return s + p.x * n.y - n.x * p.y }, 0)) / 2

export function unfold(photo: Img, first: Quad, square: boolean, W: number, H: number, seed = 7): Unfolded {
  const even = (v: number) => 2 * Math.round(v / 2), side = [span(first[0], first[1]), span(first[1], first[2]), span(first[2], first[3]), span(first[3], first[0])]
  const w = even(square ? Math.max(...side) : Math.max(side[0], side[2])), h = square ? w : even(Math.max(side[1], side[3]))
  if (Math.min(w, h) < 24) throw new Error('The marked repeat is too small in this photo. Take the photo closer.')
  const m = Math.round(Math.min(w, h) * 0.16)
  const soft = tone(photo, Math.max(1.5, w / 24)), fine = tone(photo, 1), softG = steepness(soft), fineG = steepness(fine)
  const inside = (q: Quad) => q.every(p => p.x > 2 && p.y > 2 && p.x < photo.w - 3 && p.y < photo.h - 3)

  let q0 = first, tiles: Tile[] = []
  // Twice: the first walk corrects the hand-marked corners, the second starts from the corrected ones.
  for (let pass = 0; pass < 2; pass++) {
    const refSoft = evened(flatTile(soft, q0, w, h, m)), refFine = evened(flatTile(fine, q0, w, h, m))
    const known = new Map<string, Tile>([['0,0', { i: 0, j: 0, q: q0, match: 1 }]]), queue = ['0,0'], tried = new Set(['0,0'])
    while (queue.length && known.size < 80) {
      // Always go on from the best match: the walk reaches a fold from its easiest side.
      queue.sort((a, b) => known.get(b)!.match - known.get(a)!.match)
      const t = known.get(queue.shift()!)!, [a, b, c, d] = t.q
      for (const [di, dj, guess] of [[1, 0, [b, plus(b, minus(b, a)), plus(c, minus(c, d)), c]], [-1, 0, [plus(a, minus(a, b)), a, d, plus(d, minus(d, c))]], [0, 1, [d, c, plus(c, minus(c, b)), plus(d, minus(d, a))]], [0, -1, [plus(a, minus(a, d)), plus(b, minus(b, c)), b, a]]] as [number, number, Quad][]) {
        const key = `${t.i + di},${t.j + dj}`
        if (tried.has(key) || !inside(guess)) continue
        const rough = settle(soft, softG, refSoft, guess, w, h, m, 8)
        if (rough.match < 0.6 || !inside(rough.q)) continue
        const { q, match } = settle(fine, fineG, refFine, rough.q, w, h, m, 6)
        const sides = [0, 1, 2, 3].map(k => span(q[k], q[(k + 1) % 4])), top = Math.max(w, h)
        if (match < 0.5 || Math.min(...sides) < top * 0.35 || Math.max(...sides) > top * 1.4) continue
        // The same check reached twice, round a crease.
        const c0 = at(q, 0.5, 0.5)
        if ([...known.values()].some(k => span(at(k.q, 0.5, 0.5), c0) < top * 0.3)) continue
        tried.add(key); known.set(key, { i: t.i + di, j: t.j + dj, q, match }); queue.push(key)
      }
    }
    tiles = [...known.values()]
    // Neighbours share their corners: take the average where up to four repeats meet.
    const node = (i: number, j: number, own: Point) => {
      const p = ([[i, j, 0], [i - 1, j, 1], [i - 1, j - 1, 2], [i, j - 1, 3]] as const).map(([a, b, k]) => known.get(`${a},${b}`)?.q[k]).filter((v): v is Point => !!v && span(v, own) < 3)
      return { x: p.reduce((s, v) => s + v.x, 0) / p.length, y: p.reduce((s, v) => s + v.y, 0) / p.length }
    }
    tiles = tiles.map(t => ({ ...t, q: [node(t.i, t.j, t.q[0]), node(t.i + 1, t.j, t.q[1]), node(t.i + 1, t.j + 1, t.q[2]), node(t.i, t.j + 1, t.q[3])] as Quad }))
    q0 = tiles.find(t => t.i === 0 && t.j === 0)!.q
  }

  // Creased or hidden repeats helped the walk along; only close matches are good enough to use.
  let good = tiles.filter(t => t.match >= GOOD)
  if (good.length < 2) throw new Error('Too few clean repeats were found on this fabric. Mark one full repeat on the flattest, sharpest part.')
  // Every repeat bends differently, so their average is the straight one. Bring each to it.
  let bent = good.map(t => nine(t.q))
  for (let round = 0; round < 3; round++) {
    const mean = makeImg(w + 2 * m, h + 2 * m, 3)
    for (const q of bent) { const e = evened(flatTile(fine, q, w, h, m)); for (let i = 0; i < e.d.length; i++) mean.d[i] += e.d[i] / bent.length }
    const fits = bent.map(q => settle(fine, fineG, evened(mean), q, w, h, m, 6)), keep = fits.map(f => f.match >= GOOD)
    if (keep.filter(Boolean).length < 2) break
    good = good.filter((_, i) => keep[i]).map((t, i) => ({ ...t, match: fits.filter((_, k) => keep[k])[i].match })); bent = fits.filter((_, i) => keep[i]).map(f => f.q)
  }

  const lin = mapImg(photo, toLinear), detail = (a: Img) => { let s = 0; for (let i = 3; i < a.d.length; i++) s += Math.abs(a.d[i] - a.d[i - 3]); return s }
  const rated = good.map((t, i) => { const p = flatTile(lin, bent[i], w, h, m); return { ...t, p, worth: t.match * Math.min(1, area(t.q) / (w * h)) * detail(evened(mapImg(p, toSrgb))) } }).sort((a, b) => b.worth - a.worth)
  const chosen = rated.filter(t => t.worth > rated[0].worth * 0.7).slice(0, 8)

  // Folds shade each repeat differently: give all of them the same soft light, that of their average.
  const light = (p: Img, x: number, y: number) => { const i = (y * p.w + x) * 3; return 0.2126 * p.d[i] + 0.7152 * p.d[i + 1] + 0.0722 * p.d[i + 2] }
  const mean = makeImg(w + 2 * m, h + 2 * m, 1)
  for (const t of chosen) for (let y = 0; y < mean.h; y++) for (let x = 0; x < mean.w; x++) mean.d[y * mean.w + x] += light(t.p, x, y) / chosen.length
  const goal = blur(mean, w / 6)
  const pieces = chosen.map(t => {
    const own = blur({ ...mean, d: mean.d.map((_, i) => light(t.p, i % mean.w, Math.floor(i / mean.w))) }, w / 6)
    return mapImg({ ...t.p, d: t.p.d.map((v, i) => { const k = Math.floor(i / 3); return (v * goal.d[k]) / Math.max(1e-4, own.d[k]) }) }, toSrgb)
  })

  // Lay them out. Each piece brings a margin; the join runs along the cheapest line through it.
  const img = makeImg(W, H, 3), filled = new Uint8Array(W * H), seam = new Uint8Array(W * H), rnd = random(seed), cols = Math.ceil(W / w) + 1, laid: number[] = [], o = 2 * m, pw = w + o, ph = h + o
  for (let j = 0; j * h < H; j++) for (let i = 0; i * w < W; i++) {
    const near = new Set([laid[(j * cols + i) - 1], laid[(j - 1) * cols + i], laid[(j - 1) * cols + i - 1], laid[(j - 1) * cols + i + 1]]), free = pieces.map((_, k) => k).filter(k => !near.has(k))
    const k = free.length ? free[Math.floor(rnd() * free.length)] : Math.floor(rnd() * pieces.length), p = pieces[k], X = i * w - m, Y = j * h - m
    laid[j * cols + i] = k
    const diff = (x: number, y: number) => {
      const c = (Y + y) * W + X + x
      if (X + x < 0 || Y + y < 0 || X + x >= W || Y + y >= H || !filled[c]) return 0
      let s = 0
      for (let q = 0; q < 3; q++) s += (img.d[c * 3 + q] - p.d[(y * pw + x) * 3 + q]) ** 2
      return s
    }
    const mask = makeImg(pw, ph, 1)
    mask.d.fill(1)
    if (i) cut(diff, o, ph).forEach((c, y) => { for (let x = 0; x < c; x++) mask.d[y * pw + x] = 0 })
    if (j) cut((y, x) => diff(x, y), o, pw).forEach((c, x) => { for (let y = 0; y < c; y++) mask.d[y * pw + x] = 0 })
    const edge = blur(mask, 0.6)
    for (let y = Math.max(0, -Y); y < ph && Y + y < H; y++) for (let x = Math.max(0, -X); x < pw && X + x < W; x++) {
      const c = (Y + y) * W + X + x, a = filled[c] ? edge.d[y * pw + x] : 1
      for (let q = 0; q < 3; q++) img.d[c * 3 + q] = img.d[c * 3 + q] * (1 - a) + p.d[(y * pw + x) * 3 + q] * a
      seam[c] = filled[c] && a > 0.02 && a < 0.98 ? 1 : a >= 0.98 ? 0 : seam[c]
      filled[c] = 1
    }
  }
  const raw = makeImg(w * chosen.length, h, 3)
  chosen.forEach((t, k) => { const p = mapImg(t.p, toSrgb); for (let y = 0; y < h; y++) raw.d.set(p.d.subarray(((y + m) * pw + m) * 3, ((y + m) * pw + m + w) * 3), (y * raw.w + k * w) * 3) })
  return { img, raw, across: w, up: h, used: chosen.length, pieces: laid.length, seam }
}
