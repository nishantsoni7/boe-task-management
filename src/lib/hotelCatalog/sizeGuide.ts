// The size guide: a grey block model drawn from width x depth x height in inches. Pure, so the test and the route
// share it. The picture model is given this drawing so the bed keeps its true proportions instead of
// guessing them from a photograph.
//
// A box is [x, y, z, width, depth, height]: x runs left to right, y front to back, z up from the floor.
// The camera stands front-right at eye level, so the front, the right side and the top of every block show.

import { DEFAULT_SIZES, type Sizes } from './sizes'

/** A block; `round` draws it as an upright cylinder (or disc) filling the same footprint. */
export type Box = readonly [x: number, y: number, z: number, w: number, d: number, h: number, round?: true]

/** 'wide' = the headboard runs behind both bedside tables; 'bed' = the headboard is only as wide as the bed. */
export type Headboard = 'wide' | 'bed'
export const HEADBOARDS: readonly Headboard[] = ['wide', 'bed']

/**
 * King bed set from the standard sizes (sizes.ts). At the owner's sizes: mattress 72 x 78 x 10 on a 76 x 82 x 12
 * base; headboard 44 high; an 18 x 18 x 20 bedside each side, 3 inches from the base.
 */
export const bedKingBoxes = (headboard: Headboard, sizes: Sizes = DEFAULT_SIZES): Box[] => {
  const { w: mw, l: ml } = sizes.bed_king
  const { w: bw, d: bd, h: bh } = sizes.bedside
  const baseW = mw + 4, baseD = ml + 4, x = bw + 4, right = x + baseW + 3
  return [
    headboard === 'wide' ? [0, baseD, 0, right + bw + 1, 3, 44] : [x, baseD, 0, baseW, 3, 44],
    [x, 0, 0, baseW, baseD, 12],
    [x + 2, 2, 12, mw, ml, 10],
    [1, baseD - bd, 0, bw, bd, bh],
    [right, baseD - bd, 0, bw, bd, bh],
  ]
}

// A REAL CAMERA, NOT A FLAT DRAWING (tested 3 Dec 2026): drawn without perspective the model answered with a
// picture that read as a 3D render; drawn as a standing photographer sees the set (eye level, lines that
// converge) the same beds came back looking like studio photographs.
/** Where the photographer stands: angles in degrees, distance in inches, and the point looked at. */
export type Camera = { yaw: number; pitch: number; distance: number; lookAt: readonly [number, number, number] }

/** The bed set: the middle of the king set, a little above the floor. The tested values; do not round them. */
export const BED_CAMERA: Camera = { yaw: 34, pitch: 13, distance: 230, lookAt: [60, 42, 15] }

/** The king bed's camera: BED_CAMERA aimed at the middle of the set (the tested [60, 42, 15] at the owner's sizes). */
export const bedCamera = (sizes: Sizes): Camera =>
  ({ ...BED_CAMERA, lookAt: [outerSize(bedKingBoxes('wide', sizes))[0] / 2, 42, 15] })

/** The overall width, depth and height of a block model, in inches. */
export const outerSize = (boxes: readonly Box[]): [w: number, d: number, h: number] => {
  const max = (i: 0 | 1 | 2) => Math.max(...boxes.map(b => b[i] + b[(i + 3) as 3 | 4 | 5]))
  return [max(0), max(1), max(2)]
}

/**
 * One room piece alone: the same angle for every piece (so a catalog page of pieces reads as one shoot), aimed at
 * the middle of the piece, and far enough back that a small piece is not distorted.
 */
export function pieceCamera(boxes: readonly Box[]): Camera {
  const [w, d, h] = outerSize(boxes)
  // Three diagonals back: closer than that, a tall cabinet is drawn tapering and the model builds it tapered.
  return { yaw: 32, pitch: 18, distance: 3 * Math.hypot(w, d, h) + 100, lookAt: [w / 2, d / 2, h * 0.4] }
}

const project = (camera: Camera) => {
  const yaw = (camera.yaw * Math.PI) / 180
  const pitch = (camera.pitch * Math.PI) / 180
  return ([x, y, z]: readonly number[]): [number, number] => {
    x -= camera.lookAt[0]; y -= camera.lookAt[1]; z -= camera.lookAt[2]
    const depth = -x * Math.sin(yaw) + y * Math.cos(yaw)
    const near = camera.distance / (camera.distance + depth * Math.cos(pitch) + z * Math.sin(pitch))
    return [(x * Math.cos(yaw) + y * Math.sin(yaw)) * near, (-z * Math.cos(pitch) - depth * Math.sin(pitch)) * near]
  }
}

/** A block is drawn before another when it is wholly behind it, left of it or below it. */
const behind = (a: Box, b: Box) => a[1] >= b[1] + b[4] || a[0] + a[3] <= b[0] || a[2] + a[5] <= b[2]

/** Convex hull of screen points (monotone chain). */
const hull = (pts: Array<[number, number]>): Array<[number, number]> => {
  const s = [...pts].sort((a, b) => a[0] - b[0] || a[1] - b[1])
  const cross = (o: number[], a: number[], b: number[]) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0])
  const half = (list: Array<[number, number]>) => {
    const out: Array<[number, number]> = []
    for (const p of list) {
      while (out.length >= 2 && cross(out[out.length - 2], out[out.length - 1], p) <= 0) out.pop()
      out.push(p)
    }
    return out.slice(0, -1)
  }
  return [...half(s), ...half([...s].reverse())]
}

export function guideSvg(boxes: readonly Box[], camera: Camera = BED_CAMERA, width = 1024, height = 768): string {
  const toScreen = project(camera)
  const rest = [...boxes]
  const ordered: Box[] = []
  while (rest.length) {
    let i = rest.findIndex(a => rest.every(b => b === a || !(behind(b, a) && !behind(a, b))))
    if (i < 0) i = 0
    ordered.push(rest.splice(i, 1)[0])
  }

  const polys: Array<[fill: string, points: Array<[number, number]>]> = []
  for (const [x, y, z, w, d, h, round] of ordered) {
    if (round) {
      // A cylinder: its outline is the hull of the top and bottom circles, then the top circle over it.
      const circle = (cz: number) => Array.from({ length: 48 }, (_, i) =>
        toScreen([x + w / 2 + (w / 2) * Math.cos((i * Math.PI) / 24), y + d / 2 + (d / 2) * Math.sin((i * Math.PI) / 24), cz]))
      polys.push(['#d6d6d6', hull([...circle(z), ...circle(z + h)])], ['#eeeeee', circle(z + h)])
      continue
    }
    polys.push(
      ['#eeeeee', [[x, y, z + h], [x + w, y, z + h], [x + w, y + d, z + h], [x, y + d, z + h]].map(toScreen)], // top
      ['#d6d6d6', [[x, y, z], [x + w, y, z], [x + w, y, z + h], [x, y, z + h]].map(toScreen)], // front
      ['#bdbdbd', [[x + w, y, z], [x + w, y + d, z], [x + w, y + d, z + h], [x + w, y, z + h]].map(toScreen)], // right side
    )
  }

  const xs = polys.flatMap(p => p[1].map(pt => pt[0]))
  const ys = polys.flatMap(p => p[1].map(pt => pt[1]))
  const minX = Math.min(...xs), minY = Math.min(...ys)
  const spanX = Math.max(...xs) - minX, spanY = Math.max(...ys) - minY
  const margin = 90
  const scale = Math.min((width - 2 * margin) / spanX, (height - 2 * margin) / spanY)
  const ox = (width - spanX * scale) / 2 - minX * scale
  const oy = (height - spanY * scale) / 2 - minY * scale

  const shapes = polys.map(([fill, points]) =>
    `<polygon points="${points.map(([px, py]) => `${(px * scale + ox).toFixed(1)},${(py * scale + oy).toFixed(1)}`).join(' ')}" fill="${fill}" stroke="#555555" stroke-width="2" stroke-linejoin="round"/>`)
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><rect width="100%" height="100%" fill="#ffffff"/>${shapes.join('')}</svg>`
}
