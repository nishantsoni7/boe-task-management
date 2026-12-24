// Made-up swatches with a known answer, photographed badly on purpose: on white
// paper, slightly turned, darker towards one corner. No real fabric photo is
// committed (the repository is public).
import { type Img, type Point, makeImg, random } from './pixels'
import type { Quad } from './straighten'

export type Rgb = [number, number, number]
export const RUST: Rgb = [170, 70, 40], SAND: Rgb = [200, 190, 170], NAVY: Rgb = [40, 55, 95]

/** Woven cloth: yarns 6 px apart in a plain weave, each yarn and each crossing a little different. */
export function cloth(w: number, h: number, colour: (x: number, y: number) => Rgb, seed = 3): Img {
  const o = makeImg(w, h, 3), rnd = random(seed), nx = Math.ceil(w / 6) + 1, ny = Math.ceil(h / 6) + 1
  const knots = Float32Array.from({ length: nx * ny }, () => 0.88 + 0.24 * rnd())
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = Math.floor(x / 6), j = Math.floor(y / 6), over = (i + j) % 2 === 0
    const round = Math.sin(((over ? x % 6 : y % 6) + 0.5) * (Math.PI / 6)), light = knots[j * nx + i] * (0.62 + 0.42 * round) * (over ? 1 : 0.92)
    const c = colour(x, y)
    for (let k = 0; k < 3; k++) o.d[(y * w + x) * 3 + k] = Math.min(255, c[k] * light)
  }
  return o
}

/** The cloth on paper, turned by a few pixels and unevenly lit. Returns the corners to mark. */
export function photograph(a: Img, turn = 5, falloff = 0.2): { photo: Img; quad: Quad } {
  const m = 24, photo = makeImg(a.w + 2 * m, a.h + 2 * m, 3)
  const back = (x: number, y: number): Point => ({ x: x - m - turn * ((y - m) / a.h - 0.5), y: y - m - turn * ((x - m) / a.w - 0.5) })
  for (let y = 0; y < photo.h; y++) for (let x = 0; x < photo.w; x++) {
    const p = back(x, y), i = Math.floor(p.x), j = Math.floor(p.y), u = p.x - i, v = p.y - j, inside = i >= 0 && j >= 0 && i < a.w - 1 && j < a.h - 1
    const light = 1 + falloff * (0.5 - y / photo.h)
    for (let k = 0; k < 3; k++) {
      const q = (j * a.w + i) * 3 + k
      photo.d[(y * photo.w + x) * 3 + k] = light * (inside ? (a.d[q] * (1 - u) + a.d[q + 3] * u) * (1 - v) + (a.d[q + a.w * 3] * (1 - u) + a.d[q + a.w * 3 + 3] * u) * v : 225)
    }
  }
  const at = (x: number, y: number): Point => ({ x: x + m + turn * (y / a.h - 0.5), y: y + m + turn * (x / a.w - 0.5) }), e = 4
  return { photo, quad: [at(e, e), at(a.w - e, e), at(a.w - e, a.h - e), at(e, a.h - e)] }
}

export const stripeAt = (x: number): Rgb => { const p = ((x % 96) + 96) % 96; return p < 30 ? RUST : p < 48 ? SAND : p < 60 ? NAVY : SAND }
export const swatches: Record<string, () => Img> = {
  stripesUp: () => cloth(420, 170, x => stripeAt(x)),
  stripesAcross: () => cloth(200, 400, (_, y) => stripeAt(y)),
  plain: () => cloth(420, 200, () => NAVY),
  check: () => cloth(420, 240, (x, y) => { const a = x % 84 < 36, b = y % 84 < 36; return a && b ? NAVY : a || b ? [120, 122, 132] : SAND }),
  diamond: () => cloth(420, 260, (x, y) => (Math.abs((x % 96) / 96 - 0.5) + Math.abs((y % 120) / 120 - 0.5) < 0.3 ? RUST : SAND)),
  /** A big motif, half-dropped, on a piece hardly larger than one repeat. */
  motif: () => cloth(330, 270, (x, y) => {
    const inside = (cx: number, cy: number) => { const u = ((x - cx + 120 + 480) % 240) - 120, v = ((y - cy + 100 + 400) % 200) - 100; return Math.hypot(u, v * 1.3) < 38 ? RUST : Math.hypot(u - 34, v + 40) < 17 ? NAVY : null }
    return inside(80, 70) ?? inside(200, 170) ?? SAND
  }),
  /** A print that drops 15 px with every repeat sideways, as real ones do. */
  drop: () => cloth(330, 270, (x, y) => {
    const n = Math.floor(x / 240), u = x - n * 240, v = (((y - n * 15) % 200) + 200) % 200
    return Math.hypot(u - 70, (v - 70) * 1.3) < 38 ? RUST : Math.hypot(u - 30, v - 150) < 17 ? NAVY : Math.hypot(u - 170, (v - 120) * 1.5) < 30 ? NAVY : SAND
  }),
  print: () => cloth(420, 260, (x, y) => (Math.hypot(x - 110, y - 120) < 70 || Math.hypot((x - 310) / 1.8, y - 90) < 40 || Math.hypot(x - 250, y - 220) < 30 ? RUST : SAND)),
}
