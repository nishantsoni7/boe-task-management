// Pixel arithmetic for Fabric Catalog Images. No DOM, no sharp, no network: the
// same code runs in a browser worker and in the tests.

/** Interleaved image, `c` channels. RGB is sRGB 0-255 unless a name says `lin`. */
export type Img = { w: number; h: number; c: number; d: Float32Array }
export type Point = { x: number; y: number }

export const makeImg = (w: number, h: number, c: number): Img => ({ w, h, c, d: new Float32Array(w * h * c) })
export const clamp = (v: number, lo: number, hi: number) => (v < lo ? lo : v > hi ? hi : v)

export function mapImg(a: Img, f: (v: number) => number): Img {
  const o = makeImg(a.w, a.h, a.c)
  for (let i = 0; i < a.d.length; i++) o.d[i] = f(a.d[i])
  return o
}
export const toLinear = (v: number) => { const s = clamp(v, 0, 255) / 255; return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4 }
export const toSrgb = (v: number) => { const s = clamp(v, 0, 1); return 255 * (s <= 0.0031308 ? s * 12.92 : 1.055 * s ** (1 / 2.4) - 0.055) }

export function crop(a: Img, x: number, y: number, w: number, h: number): Img {
  const o = makeImg(w, h, a.c)
  for (let j = 0; j < h; j++) o.d.set(a.d.subarray(((y + j) * a.w + x) * a.c, ((y + j) * a.w + x + w) * a.c), j * w * a.c)
  return o
}

export function transpose(a: Img): Img {
  const o = makeImg(a.h, a.w, a.c)
  for (let y = 0; y < a.h; y++) for (let x = 0; x < a.w; x++) for (let k = 0; k < a.c; k++) o.d[(x * a.h + y) * a.c + k] = a.d[(y * a.w + x) * a.c + k]
  return o
}

/** One horizontal pass: output column x is a weighted sum of source columns. */
function horizontal(a: Img, outW: number, taps: (x: number) => { from: number; w: number[] }): Img {
  const o = makeImg(outW, a.h, a.c), plan = Array.from({ length: outW }, (_, x) => taps(x)), c = a.c
  // One row and one channel at a time, with the edge pixels repeated on both sides.
  const pad = Math.max(0, ...plan.map(t => Math.max(-t.from, t.from + t.w.length - a.w))), row = new Float64Array(a.w + 2 * pad)
  for (let y = 0; y < a.h; y++) for (let k = 0; k < c; k++) {
    for (let x = 0; x < row.length; x++) row[x] = a.d[(y * a.w + clamp(x - pad, 0, a.w - 1)) * c + k]
    for (let x = 0; x < outW; x++) {
      const w = plan[x].w, from = plan[x].from + pad
      let s = 0
      for (let n = 0; n < w.length; n++) s += w[n] * row[from + n]
      o.d[(y * outW + x) * c + k] = s
    }
  }
  return o
}

export function blur(a: Img, sigma: number): Img {
  const n = Math.ceil(3 * sigma), w = Array.from({ length: 2 * n + 1 }, (_, i) => Math.exp(-0.5 * ((i - n) / sigma) ** 2))
  const s = w.reduce((p, q) => p + q, 0), k = w.map(v => v / s)
  const pass = (b: Img) => horizontal(b, b.w, x => ({ from: x - n, w: k }))
  return transpose(pass(transpose(pass(a))))
}

/** Lanczos-3, widened when shrinking so nothing aliases. */
export function resize(a: Img, outW: number, outH: number): Img {
  const pass = (b: Img, size: number) => {
    if (size === b.w) return b
    const r = b.w / size, f = Math.max(1, r)
    return horizontal(b, size, x => {
      const c = (x + 0.5) * r - 0.5, from = Math.ceil(c - 3 * f), w: number[] = []
      for (let i = from; i <= c + 3 * f; i++) {
        const t = Math.abs(i - c) / f, p = Math.PI * t
        w.push(t < 1e-7 ? 1 : t >= 3 ? 0 : (3 * Math.sin(p) * Math.sin(p / 3)) / (p * p))
      }
      const s = w.reduce((q, v) => q + v, 0)
      return { from, w: w.map(v => v / s) }
    })
  }
  return transpose(pass(transpose(pass(a, outW)), outH))
}

const WX = new Float64Array(4), WY = new Float64Array(4)
/** Catmull-Rom sample of all channels at (x, y), written to out[at…]. */
export function sampleInto(a: Img, x: number, y: number, out: Float32Array, at: number) {
  const xi = Math.floor(x), yi = Math.floor(y), u = x - xi, v = y - yi
  WX[0] = -0.5 * u + u * u - 0.5 * u * u * u; WX[1] = 1 - 2.5 * u * u + 1.5 * u * u * u; WX[2] = 0.5 * u + 2 * u * u - 1.5 * u * u * u; WX[3] = -0.5 * u * u + 0.5 * u * u * u
  WY[0] = -0.5 * v + v * v - 0.5 * v * v * v; WY[1] = 1 - 2.5 * v * v + 1.5 * v * v * v; WY[2] = 0.5 * v + 2 * v * v - 1.5 * v * v * v; WY[3] = -0.5 * v * v + 0.5 * v * v * v
  for (let k = 0; k < a.c; k++) out[at + k] = 0
  for (let j = 0; j < 4; j++) {
    const row = clamp(yi + j - 1, 0, a.h - 1) * a.w
    for (let i = 0; i < 4; i++) {
      const p = (row + clamp(xi + i - 1, 0, a.w - 1)) * a.c, wt = WY[j] * WX[i]
      for (let k = 0; k < a.c; k++) out[at + k] += wt * a.d[p + k]
    }
  }
}

/** Normal equations of a weighted least-squares fit, solved by Cholesky. */
export class LeastSquares {
  private m: Float64Array
  private r: Float64Array[]
  constructor(private n: number, outputs: number) {
    this.m = new Float64Array(n * n)
    this.r = Array.from({ length: outputs }, () => new Float64Array(n))
  }
  add(row: ArrayLike<number>, y: number[], w = 1) {
    for (let i = 0; i < this.n; i++) {
      const a = row[i] * w
      if (a === 0) continue
      for (let j = 0; j <= i; j++) this.m[i * this.n + j] += a * row[j]
      for (let k = 0; k < y.length; k++) this.r[k][i] += a * y[k]
    }
  }
  solve(): Float64Array[] {
    const n = this.n, L = this.m.slice()
    for (let i = 0; i < n; i++) for (let j = 0; j <= i; j++) {
      let s = L[i * n + j]
      for (let k = 0; k < j; k++) s -= L[i * n + k] * L[j * n + k]
      L[i * n + j] = i === j ? Math.sqrt(Math.max(s, 1e-9)) : s / L[j * n + j]
    }
    return this.r.map(b => {
      const x = b.slice()
      for (let i = 0; i < n; i++) { for (let k = 0; k < i; k++) x[i] -= L[i * n + k] * x[k]; x[i] /= L[i * n + i] }
      for (let i = n - 1; i >= 0; i--) { for (let k = i + 1; k < n; k++) x[i] -= L[k * n + i] * x[k]; x[i] /= L[i * n + i] }
      return x
    })
  }
}

/** Repeatable random numbers, so the same photo always gives the same image. */
export function random(seed: number) {
  let s = seed >>> 0
  return () => {
    s = (s + 0x6d2b79f5) >>> 0
    let t = Math.imul(s ^ (s >>> 15), s | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}
