// Every finish picture that reaches a browser is made here (owner, 27 Dec 2026): small, and with the watermark part of the pixels.
// The clean shade photos and the chair photos never leave the server. SERVER ONLY.

import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { openSync } from 'fontkit'
import sharp, { type Sharp } from 'sharp'
import { CHAIR_H, CHAIR_W, ROPE_TILE, isTwoShade, paintChair, paintRopeChair, swatchSize, type ChairLayers } from '@/lib/orders/chairPreview'
import type { FinishType, Material } from '@/lib/orders/finishApprovals'

/** The owner's two samples: B, staff see their own name and the day; D, the copy a client gets. */
const MARKS = {
  staff: { size: 14, gx: 260, gy: 105, opacity: 0.3 },
  client: { size: 18, gx: 120, gy: 90, opacity: 0.3 },
}
export type Mark = { staff: string } | 'client'
/** thumb: a list card. close: beside the chair. copy: kept on an Order, so the client page, PDF and Excel carry the mark. */
// No view crops: a shade is shown whole.
export const VIEWS = { thumb: 400, close: 700, copy: 700 } as const

// Letters are drawn as outlines from a font the app ships: a server has no fonts for sharp to write with.
let font: ReturnType<typeof openSync> | null = null
function letters(text: string, size: number): { width: number; paths: string } {
  font ??= openSync(path.join(process.cwd(), 'assets', 'hotel-catalogue', 'OpenSans-Semibold.ttf'))
  const run = font.layout(text), k = size / font.unitsPerEm
  let x = 0
  const paths = run.glyphs.map((g, i) => { const d = `<path transform="translate(${x} 0)" d="${g.path.toSVG()}"/>`; x += run.positions[i].xAdvance; return d }).join('')
  return { width: x * k, paths: `<g transform="scale(${k} ${-k})" stroke-width="${0.8 / k}">${paths}</g>` }
}

async function overlay(width: number, height: number, mark: Mark, scale: number): Promise<Buffer> {
  const m = mark === 'client' ? MARKS.client : MARKS.staff
  const size = m.size * scale, gy = m.gy * scale, word = letters(mark === 'client' ? 'BOE' : mark.staff, size)
  const tw = Math.round(Math.max(m.gx * scale, word.width + size * 2)), th = Math.round(gy * 2)
  const at = (x: number, y: number) => `<g transform="translate(${x} ${y})">${word.paths}</g>`
  const tile = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${tw}" height="${th}"><g fill="#fff" fill-opacity="${m.opacity}" stroke="#000" stroke-opacity="${m.opacity / 2}">${at(0, size)}${at(tw / 2, size + gy)}${at(-tw / 2, size + gy)}</g></svg>`)
  // A flat sheet of tiles, turned, and the middle of it cut out.
  const side = Math.ceil(Math.hypot(width, height)) + tw
  const sheet = await sharp({ create: { width: side, height: side, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } }).composite([{ input: tile, tile: true }]).png().toBuffer()
  const turned = await sharp(sheet).rotate(-28, { background: { r: 0, g: 0, b: 0, alpha: 0 } }).png().toBuffer({ resolveWithObject: true })
  return sharp(turned.data).extract({ left: Math.floor((turned.info.width - width) / 2), top: Math.floor((turned.info.height - height) / 2), width, height }).png().toBuffer()
}

async function stamp(picture: Sharp, mark: Mark | null): Promise<Buffer> {
  if (!mark) return picture.removeAlpha().jpeg({ quality: 82 }).toBuffer()
  const { data, info } = await picture.removeAlpha().png().toBuffer({ resolveWithObject: true })
  return sharp(data).composite([{ input: await overlay(info.width, info.height, mark, Math.max(info.width, info.height) / 560) }]).jpeg({ quality: 82 }).toBuffer()
}

/** A metal swatch is a plain colour and carries no mark (owner, 27 Dec 2026); its chair does. */
export function shadePicture(original: Buffer, view: keyof typeof VIEWS, material: Material, mark: Mark): Promise<Buffer> {
  return stamp(sharp(original).resize(VIEWS[view], VIEWS[view], { fit: 'inside', withoutEnlargement: true }), material === 'metal' ? null : mark)
}

const pixels = async (input: Buffer | string, width: number, height: number) =>
  new Uint8ClampedArray(await sharp(input).resize(width, height, { fit: 'fill' }).ensureAlpha().raw().toBuffer())
const asset = (name: string) => path.join(process.cwd(), 'assets', 'finishes', name)
let layers: Promise<ChairLayers> | null = null
const readLayers = () => (layers ??= Promise.all([readFile(asset('chair.jpg')).then(b => pixels(b, CHAIR_W, CHAIR_H)), readFile(asset('chair-light.jpg')).then(b => pixels(b, CHAIR_W * 2, CHAIR_H * 2))])
  .then(([background, light]) => ({ background, light })).catch(e => { layers = null; throw e }))
let woven: Promise<Uint8ClampedArray> | null = null
const readWoven = () => (woven ??= readFile(asset('rope-chair.jpg')).then(b => pixels(b, CHAIR_W * 2, CHAIR_H * 2)).catch(e => { woven = null; throw e }))

export async function chairPicture(shade: Buffer, name: string, material: Material, type: FinishType | null, mark: Mark): Promise<Buffer> {
  const size = material === 'rope' ? ROPE_TILE : swatchSize(type)
  const data = await pixels(shade, size, size)
  const painted = material === 'rope' ? paintRopeChair(await readWoven(), { data, size }, isTwoShade(name)) : paintChair(await readLayers(), { data, size }, type)
  return stamp(sharp(Buffer.from(painted.buffer), { raw: { width: CHAIR_W, height: CHAIR_H, channels: 4 } }).resize(560, 700), mark)
}

export const jpegResponse = (body: Buffer) => new Response(new Uint8Array(body), { headers: { 'Content-Type': 'image/jpeg', 'Cache-Control': 'private, max-age=43200' } })
