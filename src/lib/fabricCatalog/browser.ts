// The browser's half of the tool: open a photo, run the engine in a worker, write the JPG.
import { type Quad, type Report, type Spot, fromBytes } from './engine'
import { findFabric } from './findFabric'
import { withSrgbProfile } from './files'
import type { WorkerJob, WorkerReply } from './worker'

export type Photo = { url: string; bitmap: ImageBitmap; w: number; h: number; /** Where the fabric seems to be. */ guess: Quad }
/** What the person marked on a photo, in photo pixels. */
export type Marks = { quad: Quad; spots: Spot[]; folded: boolean; /** Folded cloth only: the repeat is square. */ square: boolean }
export type Made = { blob: Blob; w: number; h: number; report: Report }

/** Longest side read from the photo. shortcut: a 48-megapixel photo is halved, raise it if MAX_SIDE ever grows. */
const READ_LIMIT = 6000

export const flatMarks = (quad: Quad): Marks => ({ quad, spots: [], folded: false, square: true })

function draw(photo: Pick<Photo, 'bitmap' | 'w' | 'h'>, limit: number) {
  const f = Math.min(1, limit / Math.max(photo.w, photo.h)), w = Math.round(photo.w * f), h = Math.round(photo.h * f)
  const c = document.createElement('canvas')
  c.width = w; c.height = h
  // A plain canvas is sRGB, so an iPhone's wider colours are converted here.
  const ctx = c.getContext('2d', { willReadFrequently: true })!
  ctx.fillStyle = '#FFFFFF'; ctx.fillRect(0, 0, w, h)
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(photo.bitmap, 0, 0, w, h)
  return { canvas: c, data: ctx.getImageData(0, 0, w, h).data, w, h, f }
}

const jpgOf = async (c: HTMLCanvasElement, quality: number): Promise<Blob> => {
  const blob = await new Promise<Blob | null>(done => c.toBlob(done, 'image/jpeg', quality))
  if (!blob) throw new Error('The picture could not be saved as a JPG.')
  return blob
}

export async function openPhoto(file: File): Promise<Photo> {
  let bitmap: ImageBitmap
  try { bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' }) } catch { throw new Error(`${file.name} could not be opened. Use a JPG, PNG or WebP photo.`) }
  const size = { bitmap, w: bitmap.width, h: bitmap.height }, small = draw(size, 240)
  const guess = findFabric(fromBytes(small.data, small.w, small.h, 4)).map(p => ({ x: p.x / small.f, y: p.y / small.f })) as Quad
  return { ...size, url: URL.createObjectURL(file), guess }
}

export const closePhoto = (p: Photo) => { URL.revokeObjectURL(p.url); p.bitmap.close() }

/** A small copy for a list, so fifty phone photos are not all held at full size. */
export const thumbnail = (p: Photo) => jpgOf(draw(p, 360).canvas, 0.85)

/** Makes one catalogue picture beside the page. `stop` ends it at once and `made` fails. */
export function makePicture(photo: Photo, marks: Marks, width: number, height: number, onStep: (s: { step: string; done: number }) => void): { made: Promise<Made>; stop: () => void } {
  const w = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' })
  let stop = () => {}
  const made = new Promise<Made>((resolve, reject) => {
    const fail = (message: string) => { w.terminate(); reject(new Error(message)) }
    stop = () => fail('Stopped.')
    w.onerror = () => fail('The picture could not be made on this computer. Try a smaller size.')
    w.onmessage = async ({ data }: MessageEvent<WorkerReply>) => {
      if ('step' in data) { onStep(data); return }
      if ('error' in data) { fail(data.error); return }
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
      const { data, w: pw, h: ph, f } = draw(photo, READ_LIMIT)
      const job: WorkerJob = {
        bytes: data, w: pw, h: ph, width, height, folded: marks.folded ? { square: marks.square } : undefined,
        quad: marks.quad.map(p => ({ x: p.x * f, y: p.y * f })) as Quad, spots: marks.spots.map(s => ({ x: s.x * f, y: s.y * f, r: s.r * f })),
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
