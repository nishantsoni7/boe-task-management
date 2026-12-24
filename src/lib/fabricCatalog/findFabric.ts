// First guess of where the fabric lies in the photo. The person always sees it and can drag the corners.
import { type Img, type Point } from './pixels'
import type { Quad } from './straighten'

/** Brightness spread below which a spot counts as smooth paper. */
const SMOOTH = 7

/** Every corner in by the same distance both ways: a cut edge is as deep on a short side as on a long one. */
const inset = (q: Quad, by: number): Quad => {
  const cx = q.reduce((s, p) => s + p.x, 0) / 4, cy = q.reduce((s, p) => s + p.y, 0) / 4
  return q.map(p => ({ x: p.x + Math.sign(cx - p.x) * by, y: p.y + Math.sign(cy - p.y) * by })) as Quad
}

/** `a` is a small copy of the photo (about 240 px). Corners come back in its pixels. */
export function findFabric(a: Img): Quad {
  const { w, h, d } = a, n = w * h, whole = inset([{ x: 0, y: 0 }, { x: w - 1, y: 0 }, { x: w - 1, y: h - 1 }, { x: 0, y: h - 1 }], Math.min(w, h) * 0.015)
  // Paper is smooth, cloth is not: spread of brightness in the 5 x 5 pixels round each point.
  const rough = new Float32Array(n), grey = (i: number) => (d[i * 3] + d[i * 3 + 1] + d[i * 3 + 2]) / 3
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let s = 0, ss = 0, c = 0
    for (let j = Math.max(0, y - 2); j <= Math.min(h - 1, y + 2); j++) for (let i = Math.max(0, x - 2); i <= Math.min(w - 1, x + 2); i++) { const v = grey(j * w + i); s += v; ss += v * v; c++ }
    rough[y * w + x] = Math.sqrt(Math.max(0, ss / c - (s / c) ** 2))
  }
  const edge: number[] = []
  for (let x = 0; x < w; x++) edge.push(x, (h - 1) * w + x)
  for (let y = 1; y < h - 1; y++) edge.push(y * w, y * w + w - 1)
  const smooth = edge.filter(i => rough[i] < SMOOTH)
  if (smooth.length < edge.length * 0.3) return whole
  const middle = [0, 1, 2].map(k => smooth.map(i => d[i * 3 + k]).sort((p, q) => p - q)[smooth.length >> 1])
  const off = (i: number) => Math.hypot(d[i * 3] - middle[0], d[i * 3 + 1] - middle[1], d[i * 3 + 2] - middle[2])
  const around = (i: number) => { const x = i % w; return [x ? i - 1 : -1, x < w - 1 ? i + 1 : -1, i - w, i + w].filter(j => j >= 0 && j < n) }

  // Paper and table: everything smooth that is reached from the edge of the photo.
  const paper = new Uint8Array(n), stack = smooth.filter(i => off(i) < 60)
  stack.forEach(i => { paper[i] = 1 })
  while (stack.length) { const i = stack.pop()!; for (const j of around(i)) if (!paper[j] && rough[j] < SMOOTH && off(j) < 80) { paper[j] = 1; stack.push(j) } }
  // Pull the edge in by three pixels: that drops labels and thin lines, and frees swatches that nearly touch.
  for (let r = 0; r < 3; r++) { const was = paper.slice(); for (let i = 0; i < n; i++) if (!was[i] && around(i).some(j => was[j])) paper[i] = 1 }

  // The fabric is the largest piece left; labels and logos are small.
  const seen = new Uint8Array(n)
  let best: number[] = []
  for (let i = 0; i < n; i++) {
    if (paper[i] || seen[i]) continue
    const piece = [i]
    seen[i] = 1
    for (let k = 0; k < piece.length; k++) for (const j of around(piece[k])) if (!paper[j] && !seen[j]) { seen[j] = 1; piece.push(j) }
    if (piece.length > best.length) best = piece
  }
  const far = (f: (p: Point) => number) => best.reduce((top, i) => { const p = { x: i % w, y: Math.floor(i / w) }; return f(p) > f(top) ? p : top }, { x: best[0] % w, y: Math.floor(best[0] / w) })
  if (best.length < n * 0.08) return whole
  const quad: Quad = [far(p => -p.x - p.y), far(p => p.x - p.y), far(p => p.x + p.y), far(p => p.y - p.x)]
  const area = Math.abs(quad.reduce((s, p, i) => { const q = quad[(i + 1) % 4]; return s + p.x * q.y - q.x * p.y }, 0)) / 2
  // Shapes printed on a pale fabric are not a swatch: a swatch fills its own outline.
  return area && best.length / area > 0.85 && best.length / area < 1.25 ? inset(quad, Math.max(quad[1].x - quad[0].x, quad[3].y - quad[0].y) * 0.02) : whole
}
