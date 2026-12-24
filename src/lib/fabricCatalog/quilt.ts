// Grow the straightened swatch into the full picture with real patches of itself.
import { type Img, type Point, blur, makeImg, random } from './pixels'
import type { FabricKind } from './structure'

export type QuiltPlan = { kind: FabricKind; basis: Point[] | null; patchW: number; patchH: number; overlapX: number; overlapY: number; seed: number }
export type Quilt = {
  img: Img; seam: Uint8Array; patches: number
  /** Stained places no clean copy could be found for. */ unhealed: number
  /** Places left empty: the photo never shows that part of the pattern. */ gaps: number
  /** How often the busiest parts of the swatch were used, against an even spread. */ reuse: number
  /** Detail of the new area against the pixels it was made from. */ sharpness: number
}

/** Cheapest top-to-bottom path through an n-wide, m-tall error map: one column per row. */
export function cut(e: (x: number, y: number) => number, n: number, m: number): Int32Array {
  const c = new Float64Array(n * m), path = new Int32Array(m)
  for (let y = 0; y < m; y++) for (let x = 0; x < n; x++) {
    let best = 0
    if (y) { best = c[(y - 1) * n + x]; if (x) best = Math.min(best, c[(y - 1) * n + x - 1]); if (x < n - 1) best = Math.min(best, c[(y - 1) * n + x + 1]) }
    c[y * n + x] = best + e(x, y)
  }
  for (let y = m - 1; y >= 0; y--) {
    const lo = y === m - 1 ? 0 : Math.max(0, path[y + 1] - 1), hi = y === m - 1 ? n - 1 : Math.min(n - 1, path[y + 1] + 1)
    path[y] = lo
    for (let x = lo; x <= hi; x++) if (c[y * n + x] < c[y * n + path[y]]) path[y] = x
  }
  return path
}

/**
 * Clear specks on plain cloth. Left where they are, but not copied into added cloth.
 * shortcut: a speck on a pattern, or a faint one, is not seen; the person marks it. Tried on 5 shades (24 Dec 2026): looser rules flagged ordinary yarns.
 */
function specks(src: Img): Uint8Array {
  const { w, h } = src, fine = blur(src, 2.5), wide = blur(src, 25), off = new Float32Array(w * h), out = new Uint8Array(w * h)
  for (let i = 0; i < w * h; i++) for (let k = 0; k < 3; k++) off[i] += Math.abs(fine.d[i * 3 + k] - wide.d[i * 3 + k])
  const usual = off.slice().sort()[Math.floor(w * h * 0.99)]
  for (let i = 0; i < w * h; i++) if (off[i] > 1.6 * usual + 6) out[i] = 1
  return out
}

/** Running sums of a mask, to ask at once whether a rectangle holds any of it. */
function anyIn(m: Uint8Array, w: number, h: number) {
  const s = new Int32Array((w + 1) * (h + 1))
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) s[(y + 1) * (w + 1) + x + 1] = m[y * w + x] + s[y * (w + 1) + x + 1] + s[(y + 1) * (w + 1) + x] - s[y * (w + 1) + x]
  return (x: number, y: number, pw: number, ph: number) => s[(y + ph) * (w + 1) + x + pw] - s[y * (w + 1) + x + pw] - s[(y + ph) * (w + 1) + x] + s[y * (w + 1) + x] > 0
}

export function quilt(src: Img, bad: Uint8Array, W: number, H: number, plan: QuiltPlan): Quilt {
  if (W > src.w && H > src.h && plan.kind !== 'stripes' && !plan.basis?.some(s => Math.max(Math.abs(s.x), Math.abs(s.y)) > src.h / 3)) {
    // Growing both ways at once sets looser and tighter weave side by side as blocks. So first sideways in full-height
    // pieces, then downwards with every column kept: such differences then run along the yarns, as they do in the cloth.
    const wide = quilt(src, bad, W, src.h, { ...plan, patchH: src.h }), all = quilt(wide.img, new Uint8Array(W * src.h), W, H, plan)
    for (let i = 0; i < wide.seam.length; i++) all.seam[i] |= wide.seam[i]
    return { ...all, patches: wide.patches + all.patches, unhealed: wide.unhealed, gaps: wide.gaps + all.gaps, reuse: wide.reuse * all.reuse, sharpness: wide.sharpness * all.sharpness }
  }
  const { w, h } = src, rnd = random(plan.seed), soft = blur(src, 1)
  // The canvas is never smaller than the swatch while working; it is trimmed at the end.
  const cw = Math.max(W, w), ch = Math.max(H, h), out = makeImg(cw, ch, 3), low = makeImg(cw, ch, 3)
  const filled = new Uint8Array(cw * ch), seam = new Uint8Array(cw * ch), ox = new Int32Array(cw * ch).fill(1e6), oy = new Int32Array(cw * ch).fill(1e6), used = new Float32Array(w * h).fill(1)
  for (let y = 0; y < h; y++) {
    out.d.set(src.d.subarray(y * w * 3, (y + 1) * w * 3), y * cw * 3); low.d.set(soft.d.subarray(y * w * 3, (y + 1) * w * 3), y * cw * 3)
    filled.fill(1, y * cw, y * cw + w); ox.fill(0, y * cw, y * cw + w); oy.fill(0, y * cw, y * cw + w)
  }
  const stained = anyIn(bad, w, h), specked = plan.kind === 'plain' ? anyIn(specks(src), w, h) : null
  const clean = (x: number, y: number, pw: number, ph: number) => x >= 0 && y >= 0 && x + pw <= w && y + ph <= h && !stained(x, y, pw, ph)
  let patches = 0, unhealed = 0, gaps = 0

  const put = (X: number, Y: number, pw: number, ph: number, ov: { l?: number; r?: number; t?: number; b?: number }): boolean => {
    const l = ov.l ?? 0, r = ov.r ?? 0, t = ov.t ?? 0, b = ov.b ?? 0, probe: number[] = []
    for (let y = 0; y < ph; y += 2) for (let x = 0; x < pw; x += 2) if ((x < l || x >= pw - r || y < t || y >= ph - b) && filled[(Y + y) * cw + X + x]) probe.push(x, y)
    const error = (sx: number, sy: number, skip = 1) => {
      let e = 0, n = 0
      for (let i = 0; i < probe.length; i += 2 * skip) {
        const p = ((sy + probe[i + 1]) * w + sx + probe[i]) * 3, q = ((Y + probe[i + 1]) * cw + X + probe[i]) * 3
        e += (soft.d[p] - low.d[q]) ** 2 + (soft.d[p + 1] - low.d[q + 1]) ** 2 + (soft.d[p + 2] - low.d[q + 2]) ** 2; n++
      }
      return e / Math.max(1, n)
    }
    const options: { x: number; y: number; e: number }[] = []
    const refine = (x0: number, y0: number, reach: number) => {
      let best: { x: number; y: number; e: number } | null = null
      for (let j = -reach; j <= reach; j++) for (let i = -reach; i <= reach; i++) if (clean(x0 + i, y0 + j, pw, ph)) { const e = error(x0 + i, y0 + j); if (!best || e < best.e) best = { x: x0 + i, y: y0 + j, e } }
      if (best) options.push(best)
    }
    // Yarns run straight through: cloth grown downwards comes from the same columns, cloth grown sideways from the same rows.
    // Below cloth that was itself added, the columns are those of the piece above.
    const beside = Y + ph <= h, columns = !beside || cw === w, rows = beside && (X + pw > w || ch === h), slack = Math.round(Math.min(w, h) * 0.05)
    const above = X + pw <= w ? X : X - ox[(Y + (t >> 1)) * cw + X + (pw >> 1)]
    if (plan.kind === 'stripes') {
      // Stripes never move sideways: same column in, same column out.
      const tries: { y: number; e: number }[] = []
      for (let y = 0; y + ph <= h; y++) if (clean(X, y, pw, ph)) tries.push({ y, e: error(X, y, 5) })
      tries.sort((a, b2) => a.e - b2.e).slice(0, 30).forEach(s => options.push({ x: X, y: s.y, e: error(X, s.y) }))
    } else if (plan.basis) {
      const [p, q = { x: 0, y: 0 }] = plan.basis, n = Math.ceil((cw + ch) / Math.min(...plan.basis.map(s => Math.hypot(s.x, s.y)))) + 1, m = plan.basis.length > 1 ? n : 0
      let seen: Point[] = []
      for (let i = -n; i <= n; i++) for (let j = -m; j <= m; j++) { const x = X - i * p.x - j * q.x, y = Y - i * p.y - j * q.y; if (x >= -1 && y >= -1 && x + pw <= w + 1 && y + ph <= h + 1) seen.push({ x, y }) }
      const straight = seen.filter(p => (!columns || Math.abs(p.x - above) <= slack) && (!rows || Math.abs(p.y - Y) <= slack))
      if (straight.length >= 4) seen = straight
      // A pattern of small repeats offers hundreds of equal places; a fair sample is enough.
      while (seen.length > 60) seen.splice(Math.floor(rnd() * seen.length), 1)
      for (const s of seen) refine(s.x, s.y, 1)
    } else {
      const tries: { x: number; y: number; e: number }[] = []
      const pick = (at: number, room: number, locked: boolean) => {
        const lo = locked ? Math.min(room, Math.max(0, at - slack)) : 0, hi = locked ? Math.max(lo, Math.min(room, at + slack)) : room
        return lo + Math.floor(rnd() * (hi - lo + 1))
      }
      for (let i = 0; i < 260; i++) { const x = pick(above, w - pw, columns), y = pick(Y, h - ph, rows); if (clean(x, y, pw, ph)) tries.push({ x, y, e: error(x, y, 4) }) }
      const tidy = tries.filter(p => !specked!(p.x, p.y, pw, ph))
      ;(tidy.length >= 10 ? tidy : tries).sort((a, b2) => a.e - b2.e).slice(0, 10).forEach(s => refine(s.x, s.y, 4))
    }
    if (!options.length) return false
    // Prefer places not used much, and never the piece that already sits next door.
    const rated = options.map(o => {
      let same = 0, near = 0, use = 0, n = 0
      for (let y = Math.max(0, Y - ph); y < Math.min(ch, Y + ph); y += 8) for (let x = Math.max(0, X - 40); x < Math.min(cw, X + pw + 40); x += 8) { near++; if (Math.abs(ox[y * cw + x] - X + o.x) < 8 && Math.abs(oy[y * cw + x] - Y + o.y) < 8) same++ }
      for (let y = o.y; y < o.y + ph; y += 8) for (let x = o.x; x < o.x + pw; x += 8) { use += used[y * w + x]; n++ }
      return { ...o, cost: o.e * (1 + same / near + 0.12 * (use / n)) }
    })
    const least = Math.min(...rated.map(o => o.cost)), good = rated.filter(o => o.cost <= least * 1.1), pick = good[Math.floor(rnd() * good.length)]
    const diff = (x: number, y: number) => { const p = ((pick.y + y) * w + pick.x + x) * 3, q = ((Y + y) * cw + X + x) * 3; return (soft.d[p] - low.d[q]) ** 2 + (soft.d[p + 1] - low.d[q + 1]) ** 2 + (soft.d[p + 2] - low.d[q + 2]) ** 2 }
    const mask = makeImg(pw, ph, 1)
    mask.d.fill(1)
    if (l) cut(diff, l, ph).forEach((c, y) => { for (let x = 0; x < c; x++) mask.d[y * pw + x] = 0 })
    if (r) cut((x, y) => diff(pw - r + x, y), r, ph).forEach((c, y) => { for (let x = pw - r + c + 1; x < pw; x++) mask.d[y * pw + x] = 0 })
    if (t) cut((y, x) => diff(x, y), t, pw).forEach((c, x) => { for (let y = 0; y < c; y++) mask.d[y * pw + x] = 0 })
    if (b) cut((y, x) => diff(x, ph - b + y), b, pw).forEach((c, x) => { for (let y = ph - b + c + 1; y < ph; y++) mask.d[y * pw + x] = 0 })
    for (let y = 0; y < ph; y++) for (let x = 0; x < pw; x++) if (!filled[(Y + y) * cw + X + x]) mask.d[y * pw + x] = 1
    const edge = blur(mask, 0.7)
    for (let y = 0; y < ph; y++) for (let x = 0; x < pw; x++) {
      const q = (Y + y) * cw + X + x, p = (pick.y + y) * w + pick.x + x, a = filled[q] ? edge.d[y * pw + x] : 1
      if (a <= 0.001) continue
      for (let k = 0; k < 3; k++) { out.d[q * 3 + k] = out.d[q * 3 + k] * (1 - a) + src.d[p * 3 + k] * a; low.d[q * 3 + k] = low.d[q * 3 + k] * (1 - a) + soft.d[p * 3 + k] * a }
      if (a > 0.5) { ox[q] = X - pick.x; oy[q] = Y - pick.y; used[p]++; seam[q] = 0 }
      if (filled[q] && a > 0.02 && a < 0.98) seam[q] = 1
      filled[q] = 1
    }
    patches++
    return true
  }

  /** Lay a patch; where no single piece of the swatch covers it, lay two smaller ones. */
  const lay = (X: number, Y: number, pw: number, ph: number, l: number, t: number) => {
    if (put(X, Y, pw, ph, { l: Math.min(l, pw), t: Math.min(t, ph) })) return
    if (Math.max(pw, ph) < 24) { gaps++; return }
    const wide = pw >= ph, size = wide ? pw : ph, o = Math.min(wide ? l || t : t || l, Math.floor(size / 3)), a = Math.ceil((size + o) / 2)
    if (wide) { lay(X, Y, a, ph, l, t); lay(X + a - o, Y, pw - a + o, ph, o, t) } else { lay(X, Y, pw, a, l, t); lay(X, Y + a - o, pw, ph - a + o, l, o) }
  }

  // 1. Stains: each marked place is replaced by the same place of a clean copy.
  const seen = new Uint8Array(w * h)
  for (let i = 0; i < w * h; i++) {
    if (!bad[i] || seen[i]) continue
    let x0 = w, x1 = 0, y0 = h, y1 = 0
    const stack = [i]
    seen[i] = 1
    while (stack.length) {
      const p = stack.pop()!, x = p % w, y = (p - x) / w
      x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y)
      for (const [nx, ny] of [[x - 1, y], [x + 1, y], [x, y - 1], [x, y + 1]]) if (nx >= 0 && ny >= 0 && nx < w && ny < h && bad[ny * w + nx] && !seen[ny * w + nx]) { seen[ny * w + nx] = 1; stack.push(ny * w + nx) }
    }
    const m = 14, l = Math.max(0, x0 - m), t = Math.max(0, y0 - m), r = Math.min(w, x1 + 1 + m), b = Math.min(h, y1 + 1 + m)
    if (!put(l, t, r - l, b - t, { l: x0 >= m ? m : 0, t: y0 >= m ? m : 0, r: x1 + 1 + m <= w ? m : 0, b: y1 + 1 + m <= h ? m : 0 })) unhealed++
  }
  const healed = patches
  // 2. The strip to the right of the swatch, 3. then whole rows downwards, each row staggered.
  const { patchW: pw, patchH: ph, overlapX: vx, overlapY: vy } = plan
  for (let x = w - vx; x + vx < cw; x += pw - vx) for (let y = 0; y < h; y += ph - vy) {
    const hh = Math.min(ph, h - y)
    if (y && hh <= vy) break
    lay(x, y, Math.min(pw, cw - x), hh, vx, y ? vy : 0)
  }
  for (let y = h - vy, row = 0; y + vy < ch; y += ph - vy, row++) {
    const hh = Math.min(ph, ch - y)
    let first = true
    for (let x = -Math.floor(((row * 0.43) % 1) * (pw - vx)); x + vx < cw; x += pw - vx) {
      let a = Math.max(0, x), b = Math.min(cw, x + pw)
      const least = Math.min(vx + 30, pw)
      if (b - a < least) { if (a > 0) a = b - least; else b = least }
      lay(a, y, b - a, hh, first ? 0 : vx, vy)
      first = false
    }
  }
  // How sharp the new area should be: the detail of exactly the pixels it was made from.
  const step = (a: Img, i: number) => { let s = 0; for (let k = 0; k < 3; k++) s += Math.abs(a.d[i * 3 + k] - a.d[(i - 1) * 3 + k]) + Math.abs(a.d[i * 3 + k] - a.d[(i - a.w) * 3 + k]); return s }
  let got = 0, due = 0
  for (let y = 1; y < H; y++) for (let x = 1; x < W; x++) {
    const i = y * cw + x, sx = x - ox[i], sy = y - oy[i]
    if ((x < w && y < h) || sx < 1 || sy < 1 || sx >= w || sy >= h) continue
    got += step(out, i); due += step(src, sy * w + sx)
  }
  const img = makeImg(W, H, 3), edge = new Uint8Array(W * H)
  for (let y = 0; y < H; y++) { img.d.set(out.d.subarray(y * cw * 3, (y * cw + W) * 3), y * W * 3); edge.set(seam.subarray(y * cw, y * cw + W), y * W) }
  const counts = Array.from(used).sort((p, q) => p - q), reuse = counts[Math.floor(counts.length * 0.98)] / Math.max(1, (W * H) / (w * h))
  return { img, seam: edge, patches: patches - healed, unhealed, gaps, reuse, sharpness: due ? got / due : 1 }
}
