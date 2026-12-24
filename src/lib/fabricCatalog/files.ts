// Names, sizes and the finished JPG file.
import { type Point } from './pixels'
import type { Quad } from './straighten'

export const MIN_SIDE = 200, MAX_SIDE = 3000
export const sideProblem = (n: number) => (Number.isInteger(n) && n >= MIN_SIDE && n <= MAX_SIDE ? null : `Use a whole number from ${MIN_SIDE} to ${MAX_SIDE}.`)

/** SOLARA-SHADE-024.jpg */
export function catalogFileName(fabric: string, shade: string): string {
  const clean = (s: string) => s.trim().toUpperCase().replace(/[^A-Z0-9]+/g, '-').replace(/^-|-$/g, '')
  return [clean(fabric), 'SHADE', clean(shade).replace(/^SHADE-/, '')].filter(Boolean).join('-') + '.jpg'
}

/** Four corners that go round once, in order. A crossed or folded-in shape cannot be flattened. */
export const isFourSided = (q: Quad) => q.every((p, i) => { const a = q[(i + 1) % 4], b: Point = q[(i + 2) % 4]; return (a.x - p.x) * (b.y - a.y) - (a.y - p.y) * (b.x - a.x) > 0 })

// The small public sRGB profile that sharp (libvips) embeds. Browsers write a JPG without one.
const SRGB = 'AAAB4GxjbXMEIAAAbW50clJHQiBYWVogB+IAAwAUAAkADgAdYWNzcE1TRlQAAAAAc2F3c2N0cmwAAAAAAAAAAAAAAAAAAPbWAAEAAAAA0y1oYW5keem/Vlo+AbaDI4VVRvdPqgAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAKZGVzYwAAAPwAAAAkY3BydAAAASAAAAAid3RwdAAAAUQAAAAUY2hhZAAAAVgAAAAsclhZWgAAAYQAAAAUZ1hZWgAAAZgAAAAUYlhZWgAAAawAAAAUclRSQwAAAcAAAAAgZ1RSQwAAAcAAAAAgYlRSQwAAAcAAAAAgbWx1YwAAAAAAAAABAAAADGVuVVMAAAAIAAAAHABzAFIARwBCbWx1YwAAAAAAAAABAAAADGVuVVMAAAAGAAAAHABDAEMAMAAAWFlaIAAAAAAAAPbWAAEAAAAA0y1zZjMyAAAAAAABDD8AAAXd///zJgAAB5AAAP2S///7of///aIAAAPcAADAcVhZWiAAAAAAAABvoAAAOPIAAAOPWFlaIAAAAAAAAGKWAAC3iQAAGNpYWVogAAAAAAAAJKAAAA+FAAC2xHBhcmEAAAAAAAMAAAACZmkAAPKnAAANWQAAE9AAAApb'

/** The same JPG with the sRGB profile written in, straight after the header. */
export function withSrgbProfile(jpg: Uint8Array<ArrayBuffer>): Uint8Array<ArrayBuffer> {
  const name = 'ICC_PROFILE\0\x01\x01', body = name + atob(SRGB)
  if (jpg[0] !== 0xff || jpg[1] !== 0xd8 || String.fromCharCode(...jpg.subarray(0, 4096)).includes('ICC_PROFILE')) return jpg
  // After the JFIF block when there is one: it must stay first.
  const at = jpg[2] === 0xff && jpg[3] === 0xe0 ? 4 + jpg[4] * 256 + jpg[5] : 2, size = body.length + 2
  const out = new Uint8Array(jpg.length + size + 2)
  out.set(jpg.subarray(0, at))
  out.set([0xff, 0xe2, size >> 8, size & 255, ...Array.from(body, c => c.charCodeAt(0))], at)
  out.set(jpg.subarray(at), at + size + 2)
  return out
}
