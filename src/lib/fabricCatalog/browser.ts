// The browser's half of the tool: open a photo, run the engine in a worker, write the JPG.
import type { Quad, Report, Spot } from './engine'
import { FIND_SIZE } from './findSwatches'
import { withSrgbProfile } from './files'
import { ownSpan } from './straighten'
import type { FindJob, WorkerJob, WorkerReply } from './worker'

export type Photo = { bitmap: ImageBitmap; w: number; h: number }
export type Box = { x: number; y: number; w: number; h: number }
/** What the person marked on a photo, in photo pixels. */
export type Marks = { quad: Quad; spots: Spot[]; folded: boolean; /** Folded cloth only: the repeat is square. */ square: boolean }
export type Made = { blob: Blob; w: number; h: number; report: Report }

/** Longest side read from the photo. shortcut: a 48-megapixel photo is halved, raise it if MAX_SIDE ever grows. */
const READ_LIMIT = 6000

export const flatMarks = (quad: Quad): Marks => ({ quad, spots: [], folded: false, square: true })

/** How much cloth every picture from one photo shows across: as much as its widest swatch, so all the weaves match. Nothing to match when a photo holds one swatch. */
export function cardSpan(marks: Marks[], ratio: number): number | undefined {
  const flat = marks.filter(m => !m.folded)
  return flat.length > 1 ? Math.max(...flat.map(m => ownSpan(m.quad, ratio))) : undefined
}

/** The part of the photo round one swatch, with a margin as a share of its longer side. */
export function boxOf(quad: Quad, photo: { w: number; h: number }, margin: number): Box {
  const xs = quad.map(p => p.x), ys = quad.map(p => p.y), m = Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys)) * margin
  const x = Math.max(0, Math.floor(Math.min(...xs) - m)), y = Math.max(0, Math.floor(Math.min(...ys) - m))
  return { x, y, w: Math.max(1, Math.min(photo.w, Math.ceil(Math.max(...xs) + m)) - x), h: Math.max(1, Math.min(photo.h, Math.ceil(Math.max(...ys) + m)) - y) }
}

function draw(photo: Photo, limit: number, box: Box = { x: 0, y: 0, w: photo.w, h: photo.h }) {
  const f = Math.min(1, limit / Math.max(box.w, box.h)), w = Math.max(1, Math.round(box.w * f)), h = Math.max(1, Math.round(box.h * f))
  const c = document.createElement('canvas')
  c.width = w; c.height = h
  // A plain canvas is sRGB, so an iPhone's wider colours are converted here.
  const ctx = c.getContext('2d', { willReadFrequently: true })!
  ctx.fillStyle = '#FFFFFF'; ctx.fillRect(0, 0, w, h)
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(photo.bitmap, box.x, box.y, box.w, box.h, 0, 0, w, h)
  return { canvas: c, data: ctx.getImageData(0, 0, w, h).data, w, h, f }
}

const jpgOf = async (c: HTMLCanvasElement, quality: number): Promise<Blob> => {
  const blob = await new Promise<Blob | null>(done => c.toBlob(done, 'image/jpeg', quality))
  if (!blob) throw new Error('The picture could not be saved as a JPG.')
  return blob
}

export async function openPhoto(file: File): Promise<Photo> {
  try {
    const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' })
    return { bitmap, w: bitmap.width, h: bitmap.height }
  } catch { throw new Error(`${file.name} could not be opened. Use a JPG, PNG or WebP photo.`) }
}

const startWorker = () => new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' })

/** Every swatch in the photo, or in one part of it, in reading order. */
export function findShades(photo: Photo, box?: Box): Promise<Quad[]> {
  const small = draw(photo, FIND_SIZE, box), w = startWorker()
  return new Promise<Quad[]>((resolve, reject) => {
    w.onerror = () => reject(new Error('The photo could not be searched on this computer.'))
    w.onmessage = ({ data }: MessageEvent<WorkerReply>) => {
      if ('found' in data) resolve(data.found.map(q => q.map(p => ({ x: p.x / small.f + (box?.x ?? 0), y: p.y / small.f + (box?.y ?? 0) })) as Quad))
      else if ('error' in data) reject(new Error(data.error))
    }
    w.postMessage({ find: true, bytes: small.data, w: small.w, h: small.h } satisfies FindJob, [small.data.buffer])
  }).finally(() => w.terminate())
}

/** A small copy for a list, of the photo or one part of it. */
export const thumbnail = (p: Photo, box?: Box, size = 360) => jpgOf(draw(p, size, box).canvas, 0.85)

/** Makes one catalogue picture beside the page. `stop` ends it at once and `made` fails. */
export function makePicture(photo: Photo, marks: Marks, width: number, height: number, span: number | undefined, onStep: (s: { step: string; done: number }) => void): { made: Promise<Made>; stop: () => void } {
  const w = startWorker()
  let stop = () => {}
  const made = new Promise<Made>((resolve, reject) => {
    const fail = (message: string) => { w.terminate(); reject(new Error(message)) }
    stop = () => fail('Stopped.')
    w.onerror = () => fail('The picture could not be made on this computer. Try a smaller size.')
    w.onmessage = async ({ data }: MessageEvent<WorkerReply>) => {
      if ('step' in data) { onStep(data); return }
      if ('error' in data) { fail(data.error); return }
      if ('found' in data) return
      w.terminate()
      try {
        const c = document.createElement('canvas')
        c.width = data.w; c.height = data.h
        c.getContext('2d')!.putImageData(new ImageData(data.bytes, data.w, data.h), 0, 0)
        const jpg = await jpgOf(c, 0.95)
        resolve({ blob: new Blob([withSrgbProfile(new Uint8Array(await jpg.arrayBuffer()))], { type: 'image/jpeg' }), w: data.w, h: data.h, report: data.report })
      } catch (e) { reject(e) }
    }
    try {
      // Only the swatch itself is read at full size; folded cloth is followed beyond the marked repeat, so it needs the whole photo.
      const box = marks.folded ? { x: 0, y: 0, w: photo.w, h: photo.h } : boxOf(marks.quad, photo, 0.02)
      const { data, w: pw, h: ph, f } = draw(photo, READ_LIMIT, box)
      const job: WorkerJob = {
        bytes: data, w: pw, h: ph, width, height, span: span && span * f, folded: marks.folded ? { square: marks.square } : undefined,
        quad: marks.quad.map(p => ({ x: (p.x - box.x) * f, y: (p.y - box.y) * f })) as Quad, spots: marks.spots.map(s => ({ x: (s.x - box.x) * f, y: (s.y - box.y) * f, r: s.r * f })),
      }
      w.postMessage(job, [data.buffer])
    } catch { fail('The photo is too big for this computer to read.') }
  })
  return { made, stop }
}

export function download(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob), a = document.createElement('a')
  a.href = url; a.download = name
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 60_000)
}
