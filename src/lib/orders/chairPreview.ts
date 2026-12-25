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

/** How wide the whole swatch is drawn on the chair, in its pixels. Somewhat larger than life: at true size the grain would vanish on a whole chair. 0: a smooth finish. */
export const GRAIN: Record<FinishType, number> = { gloss: 0, satin: 0, matt: 0, texture: 150, structure: 230, metallic: 170 }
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
  const bumps = type && GRAIN[type] ? grainOf(data, type === 'metallic' ? 0.85 : 1.3) : null
  const mirror = (v: number) => { const m = v % (2 * size); return m < size ? m : 2 * size - 1 - m } // no seam where the swatch repeats
  const at = (x: number, y: number) => toLight[light[(y * w * 2 + x) * 4]]
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = (y * w + x) * 4
    const d = at(x, y), s = sharp * at(x + w, y) + softly * at(x, y + h), m = metal * at(x + w, y + h)
    const g = bumps && d > 0 ? (mirror(y) * size + mirror(x)) * 3 : -1
    for (let c = 0; c < 3; c++) {
      const b = g < 0 ? 1 : bumps![g + c]
      const v = toLinear[background[i + c]] + soft(rgb[c] * b * (d * (metal ? 0.72 : 1) + m) + s * Math.min(b, 2.5))
      out[i + c] = toByte[Math.min(4096, Math.round(v * 4096))]
    }
    out[i + 3] = 255
  }
  return out
}
