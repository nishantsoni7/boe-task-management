// Phase 4, Image studio: what the picture route asks the image model to do with a quotation product picture.
// "Clean up" redraws an unclear client picture (WhatsApp photo, screenshot, blurred PDF image) as a sharp catalogue
// picture of the SAME design, photographed again from the catalogue hero angle (a camera guide picture goes with it);
// "Change it" applies a typed change, reusing Edit PI's tested prompt. Pure, so the route's rules are pinned by tests.

import { guideSvg, pieceCamera, type Box } from '@/lib/hotelCatalog/sizeGuide'
import { buildEditPrompt, PI_IMAGE_EDIT_MODEL } from '@/lib/orders/customizationImage'
import { sizeWithUnit, type DimensionUnit } from './math'
import { tableCameraSvg, tableGuideSvg, tableSize } from './tableResize'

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

// ONE STUDIO, ONE TABLE CAMERA (owner, 29 Dec 2026): every picture stands in the same white studio whatever the
// product, and every table is photographed from the same three-quarter view. Change only with new paid pictures.
export const STUDIO_ROOM = 'THE STUDIO, the same for every picture, replacing whatever background IMAGE 1 has: a professional furniture photo studio with a seamless, bright, neutral near-white background (never beige or cream, never darker towards the corners), evenly lit, floor and wall one continuous surface with no horizon line and no floor texture, large soft daylight from the upper left and a natural soft shadow under and slightly behind the product. It must read as a real high-end catalogue photograph, never a flat cut-out or a 3D render: true wood grain, fabric weave and stitching. No room, no props.'

const TABLE_CAMERA = 'THE CAMERA, the same for every table: a three-quarter view. The long front side of the table faces the camera, turned about 20 degrees so that the LEFT short end is nearer and also seen, and the right end is a little further away. The camera is a little above the table and looks down about 16 degrees, so the top is seen as a flattened shape, and the legs or bases stand upright with no wide-angle distortion.'

/** Clean up of a table: the tested Clean up words, with the table camera in place of the 45 degree one. */
export const TABLE_CLEAN_UP_PROMPT = CLEAN_UP_PROMPT
  .replace(/THE CAMERA, always the same.*?(?= Keep the design exactly)/, () => TABLE_CAMERA)
  .replace('The camera is low: the top of the block is seen as a thin strip, so a seat or a table top is seen as a thin flattened shape too, and the legs stand upright. ', '')

const tableView = 'THE VIEW of this table, even where IMAGE 1 shows another one (unless the required change asks for a particular view): ' + TABLE_CAMERA + ' The LAST picture is a plain grey block seen from exactly that camera: copy its camera only, never its shape or colour, and never show a grey block.'

/** A line whose details name a table, or a Resize table press. */
export const isTablePicture = (instruction: string, details: string): boolean =>
  /\btables?\b/i.test(details) || /\bResize the table to \d/.test(instruction)

const TABLE_BLOCK: readonly Box[] = [[0, 0, 0, 60, 36, 30]]

/** The grey picture of the table camera, in the shape of the source picture; the block has the line's real proportions when its size can be read. */
export function tableViewGuideSvg(width: number, height: number, details = ''): string {
  const k = 1024 / Math.max(width, height)
  const t = tableSize('table', /Size: (.+?)(?:\. Material:|$)/.exec(details)?.[1] ?? '', 'in')
  const block: readonly Box[] = t ? [[0, 0, 0, t.length, t.width, t.height ?? 30]] : TABLE_BLOCK
  return tableCameraSvg(block, Math.round(width * k), Math.round(height * k))
}

/** Every quotation picture goes to Nano Banana 2 (owner, 29 Dec 2026: the cheaper models looked worse and needed redoing). */
export const QUOTATION_PICTURE_MODEL = { modelId: PI_IMAGE_EDIT_MODEL, usd: 0.08, extra: { aspect_ratio: 'auto', resolution: '1K', output_format: 'jpeg', limit_generations: true } }

/** The product's details (name, size, material) from the quotation line, as the studio box starts out (owner, 23 Nov 2026). */
export const MAX_DETAILS = 300

/** "Product: Dining chair. Size: 47 × 52 × 80 in. Material: Ash wood": what the line already says, blanks left out. */
export function lineDetails(line: { name: string; size_text: string; material: string }, unit: DimensionUnit): string {
  const one = (label: string, v: string) => { const t = v.replace(/\s+/g, ' ').trim(); return t ? `${label}: ${t}` : '' }
  return [one('Product', line.name), one('Size', sizeWithUnit(line.size_text, unit)), one('Material', line.material)]
    .filter(Boolean).join('. ').slice(0, MAX_DETAILS)
}

// Sizes are orders, not hints: a wrong proportion means a second paid picture (owner, 29 Dec 2026).
const SIZES = 'Any sizes given are the real measurements: the length, width, depth and heights of the product in the picture must be in exactly these proportions to each other, even where IMAGE 1 looks different.'

/** The details as one prompt sentence; they guide proportions and materials, they are never drawn. Empty for none. */
function detailsSentence(mode: StudioMode, details: string): string {
  const t = details.replace(/\s+/g, ' ').trim()
  if (!t) return ''
  // Clean up: sizes only. "Material: Acacia Wood & MS" turned the C-1 chair's leather cushion into wood (owner, 6 Dec 2026).
  if (mode === 'clean') return `Product details from the quotation: ${t}. ${SIZES} The materials and colours come from IMAGE 1 exactly as it shows them. Never write these words or numbers on the picture.`
  return `Product details from the quotation: ${t}. ${SIZES} Use the material named as a guide; never write these words or numbers on the picture. If they differ from the required change, follow the change.`
}

export function studioPrompt(mode: StudioMode, instruction: string, hasReference: boolean, details = ''): string {
  const table = isTablePicture(instruction, details)
  const base = mode === 'clean' ? (table ? TABLE_CLEAN_UP_PROMPT : CLEAN_UP_PROMPT)
    : buildEditPrompt(instruction, hasReference ? 1 : 0).replace('materials, colours, camera angle, lighting and plain studio background.', table ? 'materials and colours.' : 'materials, colours and camera angle.')
  // A two-base resize has its own grey model and words for the camera (tableGuidePrompt).
  const view = mode === 'change' && table && !tableGuideSvg(instruction) ? tableView : ''
  return [base, detailsSentence(mode, details), STUDIO_ROOM, view].filter(Boolean).join(' ')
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
