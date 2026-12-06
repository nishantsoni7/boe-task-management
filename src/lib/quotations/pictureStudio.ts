// Phase 4, Image studio: what the picture route asks the image model to do with a quotation product picture.
// "Clean up" redraws an unclear client picture (WhatsApp photo, screenshot, blurred PDF image) as a sharp catalogue
// picture of the SAME design, photographed again from the catalogue hero angle (a camera guide picture goes with it);
// "Change it" applies a typed change, reusing Edit PI's tested prompt. Pure, so the route's rules are pinned by tests.

import { guideSvg, pieceCamera, type Box } from '@/lib/hotelCatalog/sizeGuide'
import { buildEditPrompt } from '@/lib/orders/customizationImage'
import { sizeWithUnit, type DimensionUnit } from './math'

export type StudioMode = 'clean' | 'change'

/** The same shape the database accepts for a quotation picture (20270614000000). */
export const QUOTATION_PICTURE_PATH = /^[0-9a-f-]{36}\/[0-9a-f-]{36}\.jpg$/

export const MAX_INSTRUCTION = 400
export const MAX_REFERENCE_BYTES = 2 * 1024 * 1024

// THE CAMERA (owner, 5-6 Dec 2026). Words alone do not move it: "a slight three-quarter front view if the original
// allows it" kept the client's angle, an ordered "45 degree front corner" came back as the same picture MIRRORED, and
// the camera paragraph below sent alone changed nothing (paid test 1). What turned the product, on 5 of 5 paid tests
// (two chairs and a table), is a second picture: a grey block seen from the wanted camera (cleanUpGuideSvg), named
// here as IMAGE 2. These sentences are the tested ones; change them only with new paid pictures.
export const CLEAN_UP_PROMPT = [
  "IMAGE 1 is a client's picture of one furniture product; it may be blurred, dark, cropped or taken from an awkward angle. Use it only to learn the design of the product.",
  'Create a NEW studio catalogue photograph of exactly the same product, as if the real product were placed in a photo studio and photographed again from a different camera position. This is a new photograph, not a retouch: do not reuse the composition, the camera position or the perspective of IMAGE 1, and do not mirror or flip it.',
  'THE CAMERA, always the same whatever IMAGE 1 looks like: the standard hero angle of a furniture catalogue. The product stands upright on a level floor. It is turned about 45 degrees so that its FRONT and ONE SIDE are both fully seen, the front facing the lower right of the picture. The photographer stands well back with an 85 mm lens, the camera at about the height of the top of the product and tilted down only slightly (about 15 degrees). So: every vertical part (legs, posts, side panels) is upright and parallel in the picture with no wide-angle distortion; the feet stand on almost one level line; a seat or table top is seen from just above as a flattened shape, not from high above.',
  'Keep the design exactly: the same shape, proportions, number of parts, legs, arms, cushions, materials, colours and patterns. Do not redesign, simplify or add anything. Parts IMAGE 1 does not show are completed plainly to match the visible design.',
  'Plain white studio background, soft natural contact shadow, the whole product sharp, centred and fully inside the frame with a little space around it. No text, logo, watermark, measurements, people, room or other objects.',
  'IMAGE 2 is a plain grey block seen from exactly the camera wanted: the same turn, the same camera height and the same perspective. Photograph the product from that camera. The camera is low: the top of the block is seen as a thin strip, so a seat or a table top is seen as a thin flattened shape too, and the legs stand upright. IMAGE 2 shows the camera only: ignore the shape, size and colour of the block and never show a grey block.',
  'The result: one clean photograph of the same product from the catalogue hero angle described above.',
].join(' ')

const GUIDE_BLOCK: readonly Box[] = [[0, 0, 0, 22, 22, 32]]
/** The guide's camera looks down by this much. Tested: 18 left one chair seen from high up, 8 and 12 gave the catalogue view. */
export const CLEAN_UP_GUIDE_PITCH = 12

/** IMAGE 2 of a Clean up: the grey block, drawn in the shape of the source picture (longer side 1024) so the result keeps that shape. */
export function cleanUpGuideSvg(width: number, height: number): string {
  const k = 1024 / Math.max(width, height)
  return guideSvg(GUIDE_BLOCK, { ...pieceCamera(GUIDE_BLOCK), pitch: CLEAN_UP_GUIDE_PITCH }, Math.round(width * k), Math.round(height * k))
}

/** The product's details (name, size, material) from the quotation line, as the studio box starts out (owner, 23 Nov 2026). */
export const MAX_DETAILS = 300

/** "Product: Dining chair. Size: 47 × 52 × 80 in. Material: Ash wood": what the line already says, blanks left out. */
export function lineDetails(line: { name: string; size_text: string; material: string }, unit: DimensionUnit): string {
  const one = (label: string, v: string) => { const t = v.replace(/\s+/g, ' ').trim(); return t ? `${label}: ${t}` : '' }
  return [one('Product', line.name), one('Size', sizeWithUnit(line.size_text, unit)), one('Material', line.material)]
    .filter(Boolean).join('. ').slice(0, MAX_DETAILS)
}

/** The details as one prompt sentence; they guide proportions and materials, they are never drawn. Empty for none. */
function detailsSentence(mode: StudioMode, details: string): string {
  const t = details.replace(/\s+/g, ' ').trim()
  if (!t) return ''
  // Clean up: sizes only. "Material: Acacia Wood & MS" turned the C-1 chair's leather cushion into wood (owner, 6 Dec 2026).
  if (mode === 'clean') return `Product details from the quotation: ${t}. Use them only as a guide to the true proportions; the materials and colours come from IMAGE 1 exactly as it shows them. Never write these words or numbers on the picture.`
  return `Product details from the quotation: ${t}. Use them only as a guide to the true proportions and materials; never write these words or numbers on the picture. If they differ from the required change, follow the change.`
}

export function studioPrompt(mode: StudioMode, instruction: string, hasReference: boolean, details = ''): string {
  return [mode === 'clean' ? CLEAN_UP_PROMPT : buildEditPrompt(instruction, hasReference ? 1 : 0), detailsSentence(mode, details)].filter(Boolean).join(' ')
}

/** The details a request carries: '' for none, false when unusable (not text, or over MAX_DETAILS). Checked before paying. */
export function readDetails(value: unknown): string | false {
  if (value === undefined || value === null) return ''
  if (typeof value !== 'string') return false
  const t = value.trim()
  return t.length > MAX_DETAILS ? false : t
}

/** Why a request cannot be sent; null when it can. Checked before anything is paid for. */
export function studioProblem(mode: unknown, sourcePath: unknown, instruction: unknown): string | null {
  if (mode !== 'clean' && mode !== 'change') return 'Choose Clean up or Change it.'
  if (typeof sourcePath !== 'string' || !QUOTATION_PICTURE_PATH.test(sourcePath)) return 'Pick a saved product picture first.'
  if (mode === 'change') {
    const t = typeof instruction === 'string' ? instruction.trim() : ''
    if (t.length < 3) return 'Say what to change, for example "walnut finish" or "add arms".'
    if (t.length > MAX_INSTRUCTION) return `Keep the change under ${MAX_INSTRUCTION} characters.`
  }
  return null
}

/** A reference picture sent as a JPEG/PNG/WebP data URL, or null for none; false when it is unusable. */
export function readReference(value: unknown): { mime: string; base64: string } | null | false {
  if (value === undefined || value === null || value === '') return null
  if (typeof value !== 'string') return false
  const m = /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/.exec(value)
  if (!m) return false
  if (Math.floor((m[2].length * 3) / 4) > MAX_REFERENCE_BYTES) return false
  return { mime: m[1], base64: m[2] }
}
