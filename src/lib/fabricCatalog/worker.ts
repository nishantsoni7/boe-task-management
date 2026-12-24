// Runs the engine beside the page, so the page stays usable while it works.
import { type Quad, type Report, type Spot, fromBytes, makeCatalogImage } from './engine'

export type WorkerJob = { bytes: Uint8ClampedArray; w: number; h: number; quad: Quad; spots: Spot[]; folded?: { square: boolean }; width: number; height: number }
export type WorkerReply =
  | { step: string; done: number }
  | { bytes: Uint8ClampedArray<ArrayBuffer>; w: number; h: number; report: Report }
  | { error: string }

const port = self as unknown as { onmessage: (e: MessageEvent<WorkerJob>) => void; postMessage: (m: WorkerReply, move?: Transferable[]) => void }

port.onmessage = ({ data: { bytes, w, h, ...job } }) => {
  try {
    const { image, report } = makeCatalogImage({ ...job, photo: fromBytes(bytes, w, h, 4), onProgress: (step, done) => port.postMessage({ step, done }) })
    const out = new Uint8ClampedArray(image.w * image.h * 4).fill(255)
    for (let i = 0; i < image.w * image.h; i++) for (let k = 0; k < 3; k++) out[i * 4 + k] = image.d[i * 3 + k]
    port.postMessage({ bytes: out, w: image.w, h: image.h, report }, [out.buffer])
  } catch (e) {
    port.postMessage({ error: e instanceof RangeError ? 'This size is too big for this computer. Choose a smaller size.' : (e as Error).message })
  }
}
