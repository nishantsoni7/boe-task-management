// CIE Lab, CIEDE2000 and the fabric's main colour groups.
import { type Img, blur, toLinear } from './pixels'

export type Lab = [number, number, number]

const bend = (t: number) => (t > 216 / 24389 ? Math.cbrt(t) : ((24389 / 27) * t + 16) / 116)
export function rgbToLab(r: number, g: number, b: number): Lab {
  const R = toLinear(r), G = toLinear(g), B = toLinear(b)
  const x = bend((0.4124564 * R + 0.3575761 * G + 0.1804375 * B) / 0.95047)
  const y = bend(0.2126729 * R + 0.7151522 * G + 0.072175 * B)
  const z = bend((0.0193339 * R + 0.119192 * G + 0.9503041 * B) / 1.08883)
  return [116 * y - 16, 500 * (x - y), 200 * (y - z)]
}

export function deltaE2000(p: Lab, q: Lab): number {
  const rad = Math.PI / 180, mean = (Math.hypot(p[1], p[2]) + Math.hypot(q[1], q[2])) / 2
  const G = 0.5 * (1 - Math.sqrt(mean ** 7 / (mean ** 7 + 25 ** 7)))
  const a1 = p[1] * (1 + G), a2 = q[1] * (1 + G), c1 = Math.hypot(a1, p[2]), c2 = Math.hypot(a2, q[2])
  const hue = (b: number, a: number) => (Math.atan2(b, a) / rad + 360) % 360
  const h1 = hue(p[2], a1), h2 = hue(q[2], a2)
  let dh = 0, h = h1 + h2
  if (c1 * c2 !== 0) {
    dh = h2 - h1
    if (dh > 180) dh -= 360
    if (dh < -180) dh += 360
    h = Math.abs(h1 - h2) <= 180 ? (h1 + h2) / 2 : ((h1 + h2 + 360) / 2) % 360
  }
  const dH = 2 * Math.sqrt(c1 * c2) * Math.sin((dh * rad) / 2), L = (p[0] + q[0]) / 2, C = (c1 + c2) / 2
  const T = 1 - 0.17 * Math.cos((h - 30) * rad) + 0.24 * Math.cos(2 * h * rad) + 0.32 * Math.cos((3 * h + 6) * rad) - 0.2 * Math.cos((4 * h - 63) * rad)
  const sL = 1 + (0.015 * (L - 50) ** 2) / Math.sqrt(20 + (L - 50) ** 2), sC = 1 + 0.045 * C, sH = 1 + 0.015 * C * T
  const rT = -2 * Math.sqrt(C ** 7 / (C ** 7 + 25 ** 7)) * Math.sin(60 * rad * Math.exp(-(((h - 275) / 25) ** 2)))
  const x = (q[0] - p[0]) / sL, y = (c2 - c1) / sC, z = dH / sH
  return Math.sqrt(x * x + y * y + z * z + rT * y * z)
}

export type ColourGroup = { lab: Lab; share: number }
/** Mean colour and share of the area for the whole image ([0]) and for each centre. */
export function groupColours(a: Img, centres: Lab[], skip?: Uint8Array): ColourGroup[] {
  const sum = Array.from({ length: centres.length + 1 }, () => [0, 0, 0, 0]), soft = blur(a, 1)
  for (let i = 0; i < a.w * a.h; i += 3) {
    if (skip?.[i]) continue
    const s = rgbToLab(soft.d[i * 3], soft.d[i * 3 + 1], soft.d[i * 3 + 2]), v = rgbToLab(a.d[i * 3], a.d[i * 3 + 1], a.d[i * 3 + 2])
    for (const g of centres.length ? [0, nearest(s, centres) + 1] : [0]) { for (let k = 0; k < 3; k++) sum[g][k] += v[k]; sum[g][3]++ }
  }
  return sum.map(s => ({ lab: [s[0] / (s[3] || 1), s[1] / (s[3] || 1), s[2] / (s[3] || 1)] as Lab, share: s[3] / sum[0][3] }))
}

const dist = (p: Lab, q: Lab) => (p[0] - q[0]) ** 2 + (p[1] - q[1]) ** 2 + (p[2] - q[2]) ** 2
function nearest(p: Lab, centres: Lab[]) {
  let at = 0
  for (let i = 1; i < centres.length; i++) if (dist(p, centres[i]) < dist(p, centres[at])) at = i
  return at
}

/** Up to three colour centres (k-means, started from the most different pixels). */
export function mainColours(a: Img): Lab[] {
  const soft = blur(a, 1), px: Lab[] = [], step = Math.max(1, Math.floor((a.w * a.h) / 6000))
  for (let i = 0; i < a.w * a.h; i += step) px.push(rgbToLab(soft.d[i * 3], soft.d[i * 3 + 1], soft.d[i * 3 + 2]))
  const c: Lab[] = [px[0]]
  while (c.length < 3) c.push(px.reduce((best, p) => (Math.min(...c.map(q => dist(p, q))) > Math.min(...c.map(q => dist(best, q))) ? p : best), px[0]))
  let out = c
  for (let it = 0; it < 12; it++) {
    const s = out.map(() => [0, 0, 0, 0])
    for (const p of px) { const g = s[nearest(p, out)]; for (let k = 0; k < 3; k++) g[k] += p[k]; g[3]++ }
    out = s.map((g, i) => (g[3] ? [g[0] / g[3], g[1] / g[3], g[2] / g[3]] : out[i]) as Lab)
  }
  return out
}
