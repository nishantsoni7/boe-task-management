// A powder coat shade on a chair (owner, 25 Dec 2026). The chair is our own 3D picture, split into its background and its light, so a shade is
// put on by arithmetic: the colour of the swatch times the light on the metal, plus the shine its finish type has. Any shade works, new ones too.
import type { FinishType } from './finishApprovals'

export const CHAIR_W = 1000, CHAIR_H = 1250
/** The light picture is four grey pictures in one: diffuse, sharp shine, soft shine, metal shine. Each is stored as sqrt(value / 2). */
export type ChairLayers = { background: Uint8ClampedArray; light: Uint8ClampedArray }

const toLinear = Float32Array.from({ length: 256 }, (_, v) => { const c = v / 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4 })
const toByte = Uint8ClampedArray.from({ length: 4097 }, (_, v) => { const l = v / 4096; return 255 * (l <= 0.0031308 ? l * 12.92 : 1.055 * l ** (1 / 2.4) - 0.055) })
const toLight = Float32Array.from({ length: 256 }, (_, v) => 2 * (v / 255) ** 2)
/** Very bright spots roll off instead of burning out. */
const soft = (x: number) => (x < 0.6 ? x : 0.6 + 0.4 * (1 - Math.exp((0.6 - x) / 0.4)))

/** How much of each shine a finish type has: sharp, soft, metal. */
const SHINE: Record<FinishType, readonly [number, number, number]> = {
  gloss: [0.5, 0.05, 0], satin: [0.06, 0.45, 0], matt: [0, 0.15, 0], texture: [0.03, 0.35, 0], structure: [0, 0.3, 0], metallic: [0.12, 0.45, 0.42],
}

/** The swatch's average colour, in linear light. */
export function swatchColour(data: Uint8ClampedArray): [number, number, number] {
  let r = 0, g = 0, b = 0
  const n = data.length / 4
  for (let i = 0; i < data.length; i += 4) { r += toLinear[data[i]]; g += toLinear[data[i + 1]]; b += toLinear[data[i + 2]] }
  return [r / n, g / n, b / n]
}

/** How wide the whole swatch is drawn on the chair, in its pixels. The owner chose this size from three (25 Dec 2026). 0: a smooth finish. */
export const GRAIN: Record<FinishType, number> = { gloss: 0, satin: 0, matt: 0, texture: 48, structure: 74, metallic: 54 }
export type Swatch = { data: Uint8ClampedArray; size: number }
export const swatchSize = (type: FinishType | null) => (type && GRAIN[type]) || 48
/** Each swatch pixel against the average: above 1 is a lit bump or a speckle, below 1 a hollow. A power above 1 brings back the relief that making the swatch small has softened; metal flakes need none. */
export function grainOf(data: Uint8ClampedArray, power: number): Float32Array {
  const mean = swatchColour(data), out = new Float32Array((data.length / 4) * 3)
  for (let i = 0, o = 0; i < data.length; i += 4) for (let c = 0; c < 3; c++) out[o++] = Math.min(8, ((toLinear[data[i + c]] + 0.002) / (mean[c] + 0.002)) ** power)
  return out
}

export function paintChair({ background, light }: ChairLayers, { data, size }: Swatch, type: FinishType | null, w = CHAIR_W, h = CHAIR_H): Uint8ClampedArray<ArrayBuffer> {
  const out = new Uint8ClampedArray(w * h * 4)
  const rgb = swatchColour(data)
  const [sharp, softly, metal] = SHINE[type ?? 'satin']
  const bumps = type && GRAIN[type] ? grainOf(data, type === 'metallic' ? 0.85 : 1.9).map(Math.log) : null
  // The grain is patches of the swatch, each from another place in it and faded into the next, so no mark repeats down a leg.
  const cell = Math.max(1, Math.floor(size / 3)), room = Math.max(1, size - 2 * cell)
  const pick = (a: number, b: number) => { const n = Math.sin(a * 127.1 + b * 311.7) * 43758.5453; return Math.floor((n - Math.floor(n)) * room) }
  const grainAt = (logs: Float32Array, x: number, y: number, c: number) => {
    const X = Math.floor(x / cell), Y = Math.floor(y / cell), u = x / cell - X, v = y / cell - Y
    let sum = 0, squares = 0
    for (let j = 0; j < 2; j++) for (let i = 0; i < 2; i++) {
      const weight = (i ? u : 1 - u) * (j ? v : 1 - v), a = X + i, b = Y + j
      sum += weight * logs[((y - (b - 1) * cell + pick(b, a + 57)) * size + x - (a - 1) * cell + pick(a, b)) * 3 + c]; squares += weight * weight
    }
    return Math.exp(sum / Math.sqrt(squares)) // the square root keeps the relief as strong where patches overlap
  }
  const at = (x: number, y: number) => toLight[light[(y * w * 2 + x) * 4]]
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = (y * w + x) * 4
    const d = at(x, y), s = sharp * at(x + w, y) + softly * at(x, y + h), m = metal * at(x + w, y + h)
    for (let c = 0; c < 3; c++) {
      const b = bumps && d > 0 ? grainAt(bumps, x, y, c) : 1
      const v = toLinear[background[i + c]] + soft(rgb[c] * b * (d * (metal ? 0.72 : 1) + m) + s * Math.min(b, 2.5))
      out[i + c] = toByte[Math.min(4096, Math.round(v * 4096))]
    }
    out[i + 3] = 255
  }
  return out
}

// ── Rope (owner, 27 Dec 2026) ─────────────────────────────────────────────────
// A second chair, woven in 8 mm rope. Its picture is four in one: the chair without its rope colour, the light on the rope (sqrt(value / 2)),
// where the rope is, and where it is in focus. A plain rope takes one colour from its swatch; a two-shade rope wears the swatch itself, turned
// so its plaits run along the rope.
export const ROPE_TILE = 178
/** Two yarns, by its name: "Dark Brown - Ivory", "Lt. Jute/Silver", "Olive SF Black". shortcut: a name, not a field; add one if a two-shade rope is named otherwise. */
export const isTwoShade = (name: string) => / [-–] |\/|\S\s.*black$/i.test(name.trim())
const ropeSoft = (x: number) => (x < 0.7 ? 1 : (0.7 + 0.3 * (1 - Math.exp((0.7 - x) / 0.3))) / x)
const luma = (r: number, g: number, b: number) => 0.2126 * r + 0.7152 * g + 0.0722 * b

/** The colour of a plain rope in linear light: its lit plaits, without the dark gaps and the fluff. */
export function ropeColour(swatch: Uint8ClampedArray): [number, number, number] {
  const px = Array.from({ length: swatch.length / 4 }, (_, i) => [toLinear[swatch[i * 4]], toLinear[swatch[i * 4 + 1]], toLinear[swatch[i * 4 + 2]]] as const)
    .sort((a, b) => luma(...a) - luma(...b))
  const lit = px.slice(Math.floor(px.length * 0.45), Math.max(1, Math.ceil(px.length * 0.93)))
  const [r, g, b] = [0, 1, 2].map(c => (0.9 * lit.reduce((sum, p) => sum + p[c], 0)) / lit.length)
  // A pure red glows on a screen (owner, 27 Dec 2026: "still bright"); True Red BR is matched to his card in the shade.
  const calm = r > 10 * Math.max(g, b) ? 0.84 : 1
  return [r * calm, g * calm, b * calm]
}

/** The swatch as a repeating pattern of yarn colours, in and out of focus. The gaps between plaits are lifted: the chair has its own shadows. */
function ropePattern(swatch: Uint8ClampedArray, n: number) {
  const seam = Math.floor(n / 8), rows = n - seam, sharp = new Float32Array(n * rows * 3)
  const at = (x: number, y: number, c: number) => toLinear[swatch[(x * n + n - 1 - y) * 4 + c]] // a quarter turn
  const lumas = Float32Array.from({ length: n * n }, (_, i) => luma(toLinear[swatch[i * 4]], toLinear[swatch[i * 4 + 1]], toLinear[swatch[i * 4 + 2]])).sort()
  const dark = lumas[Math.floor(lumas.length * 0.3)], mean = swatchColour(swatch)
  for (let y = 0; y < rows; y++) for (let x = 0; x < n; x++) {
    const k = y < seam ? y / seam : 1, p = [0, 1, 2].map(c => at(x, y, c) * k + (k < 1 ? at(x, y + rows, c) * (1 - k) : 0))
    const lift = Math.max(1, dark / Math.max(1e-4, luma(p[0], p[1], p[2]))) ** 0.8
    for (let c = 0; c < 3; c++) sharp[(y * n + x) * 3 + c] = 1.12 * (0.82 * p[c] * lift + 0.18 * mean[c])
  }
  const blurred = new Float32Array(sharp.length), r = 3
  for (let y = 0; y < rows; y++) for (let x = 0; x < n; x++) for (let c = 0; c < 3; c++) {
    let sum = 0
    for (let j = -r; j <= r; j++) for (let i = -r; i <= r; i++) sum += sharp[(((y + j + rows) % rows) * n + Math.min(n - 1, Math.abs(x + i))) * 3 + c]
    blurred[(y * n + x) * 3 + c] = sum / (2 * r + 1) ** 2
  }
  return { sharp, blurred, rows }
}

export function paintRopeChair(sheet: Uint8ClampedArray, { data, size }: Swatch, twoShade: boolean, w = CHAIR_W, h = CHAIR_H): Uint8ClampedArray<ArrayBuffer> {
  const out = new Uint8ClampedArray(w * h * 4)
  const plain = ropeColour(data), pattern = twoShade ? ropePattern(data, size) : null
  // A dark rope keeps the relief of its plaits, a pale one loses some.
  const l = luma(...plain), power = twoShade ? 1.05 : l < 0.1 ? 0.8 + (0.2 * Math.max(0, l - 0.01)) / 0.09 : l < 0.5 ? 1 - (0.1 * (l - 0.1)) / 0.4 : Math.max(0.7, 0.9 - (0.2 * (l - 0.5)) / 0.35)
  const light = toLight.map(v => Math.max(v, 1e-4) ** power), cos = Math.cos(0.14), sin = Math.sin(0.14)
  const rgb = [0, 0, 0]
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = (y * w + x) * 4, at = (y * w * 2 + x) * 4, below = at + w * 2 * h * 4, rope = sheet[below] / 255
    if (rope > 0.02) {
      const v = sheet[at + w * 4], focus = sheet[below + w * 4] / 255
      if (pattern) {
        const { sharp, blurred, rows } = pattern, u = x * cos - y * sin, t = x * sin + y * cos, u0 = Math.floor(u), t0 = Math.floor(t)
        rgb.fill(0)
        for (let b = 0; b < 2; b++) for (let a = 0; a < 2; a++) {
          const m = (((u0 + a) % (2 * size)) + 2 * size) % (2 * size), p = ((((t0 + b) % rows) + rows) % rows * size + (m < size ? m : 2 * size - 1 - m)) * 3
          const weight = (a ? u - u0 : 1 - u + u0) * (b ? t - t0 : 1 - t + t0)
          for (let c = 0; c < 3; c++) rgb[c] += weight * (sharp[p + c] * focus + blurred[p + c] * (1 - focus))
        }
      } else for (let c = 0; c < 3; c++) rgb[c] = plain[c]
      for (let c = 0; c < 3; c++) rgb[c] = rgb[c] * light[v] + 0.003 * toLight[v]
      const keep = ropeSoft(Math.max(rgb[0], rgb[1], rgb[2])) // one factor for all three, so a bright spot keeps its hue
      for (let c = 0; c < 3; c++) rgb[c] *= keep
    }
    for (let c = 0; c < 3; c++) {
      const v = rope > 0.02 ? toLinear[sheet[at + c]] * (1 - rope) + rgb[c] * rope : toLinear[sheet[at + c]]
      out[i + c] = toByte[Math.min(4096, Math.round(v * 4096))]
    }
    out[i + 3] = 255
  }
  return out
}
