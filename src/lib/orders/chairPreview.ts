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

/** The swatch's average colour, in linear light. Grain and speckles are too fine to see on a whole chair. */
export function swatchColour(data: Uint8ClampedArray): [number, number, number] {
  let r = 0, g = 0, b = 0
  const n = data.length / 4
  for (let i = 0; i < data.length; i += 4) { r += toLinear[data[i]]; g += toLinear[data[i + 1]]; b += toLinear[data[i + 2]] }
  return [r / n, g / n, b / n]
}

export function paintChair({ background, light }: ChairLayers, swatch: Uint8ClampedArray, type: FinishType | null, w = CHAIR_W, h = CHAIR_H): Uint8ClampedArray<ArrayBuffer> {
  const out = new Uint8ClampedArray(w * h * 4)
  const rgb = swatchColour(swatch)
  const [sharp, softly, metal] = SHINE[type ?? 'satin']
  const at = (x: number, y: number) => toLight[light[(y * w * 2 + x) * 4]]
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = (y * w + x) * 4
    const d = at(x, y), s = sharp * at(x + w, y) + softly * at(x, y + h), m = metal * at(x + w, y + h)
    for (let c = 0; c < 3; c++) {
      const v = toLinear[background[i + c]] + soft(rgb[c] * (d * (metal ? 0.72 : 1) + m) + s)
      out[i + c] = toByte[Math.min(4096, Math.round(v * 4096))]
    }
    out[i + 3] = 255
  }
  return out
}
