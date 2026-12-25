// Hotel Catalog: BOE's own five pages in the client's catalogue (owner's design, 25 Dec 2026), and the photos on them.
// Four open the catalogue and one closes it. Drawn by boePagesPdf.ts; their photos are in the private bucket, never in git.
//
// Owner, 25 Dec 2026: every photo can be replaced. A new one is cut to its frame in the browser before it is stored, so what
// was seen on the screen is what is printed. The first photo is kept, and "Use original" is deleting the new one.

export type BoePageKey = 'cover' | 'about' | 'manufacturing' | 'projects' | 'enquiries'
export type BoePage = { id: string; key: BoePageKey; label: string; place: 'intro' | 'end' }
const page = (key: BoePageKey, label: string, place: BoePage['place'] = 'intro'): BoePage => ({ id: `boe-${key}`, key, label, place })
/** In the order they stand; "enquiries" is always the last page of the catalogue. */
export const BOE_PAGES: readonly BoePage[] = [
  page('cover', 'Cover'), page('about', 'About BOE'), page('manufacturing', 'Manufacturing'),
  page('projects', 'Project portfolio'), page('enquiries', 'Project enquiries', 'end'),
]
export const boePageOf = (id: unknown) => BOE_PAGES.find(p => p.id === id)
/** The pages with words that open the contents page, so it is made even for one collection. */
export const linksToContents = (key: BoePageKey) => key === 'cover' || key === 'enquiries'

export type BoePhoto = {
  key: string
  page: BoePageKey
  label: string
  /** Its frame on the page, in points. */
  w: number
  h: number
  /** The part of the first photo the design shows, as fractions; none = all of it. */
  part?: { x: number; y: number; w: number; h: number }
}
const A4_W = 841.889764, A4_H = 595.275591
/** The design's margin on these pages; their footer keeps the catalogue's 32. */
export const BOE_MARGIN = 38
const inner = A4_W - 2 * BOE_MARGIN
const heroW = 592, heroH = heroW * 1208 / 1800, detailW = inner - heroW - 12
const factoryW = A4_W - BOE_MARGIN - 320, shopW = (factoryW - 12) / 2
const projectW = (inner - 28) / 3, projectH = projectW * 768 / 931
const SOURCE = { w: 1800, h: 1344 }
const part = (x: number, y: number, w: number, h: number) => ({ x: x / SOURCE.w, y: y / SOURCE.h, w: w / SOURCE.w, h: h / SOURCE.h })

export const BOE_PHOTOS: readonly BoePhoto[] = [
  { key: 'cover-room', page: 'cover', label: 'Guest room', w: heroW, h: heroH },
  { key: 'cover-detail', page: 'cover', label: 'Bed detail', w: detailW, h: heroH, part: part(744, 221, Math.round(900 * detailW / heroH), 900) },
  { key: 'about-chair', page: 'about', label: 'Lounge chair', w: 438, h: 327.04 },
  { key: 'factory', page: 'manufacturing', label: 'BOE manufacturing facility', w: factoryW, h: 277 },
  { key: 'woodworking', page: 'manufacturing', label: 'Woodworking', w: shopW, h: 156 },
  { key: 'upholstery', page: 'manufacturing', label: 'Upholstery', w: shopW, h: 156 },
  { key: 'project-royal-orchid', page: 'projects', label: 'Royal Orchid Metropole, Mysore', w: projectW, h: projectH },
  { key: 'project-darza', page: 'projects', label: 'Darza Resort, Coimbatore', w: projectW, h: projectH },
  { key: 'project-mavi', page: 'projects', label: 'Mavi Retreat, Karnataka', w: projectW, h: projectH },
  { key: 'enquiries-wardrobe', page: 'enquiries', label: 'Wardrobe detail', w: 294, h: A4_H, part: part(684, 219, 496, 1004) },
]
export const boePhotoOf = (key: unknown) => BOE_PHOTOS.find(p => p.key === key)
export const BOE_ORIGINALS = 'boe-pages/original', BOE_REPLACED = 'boe-pages/replaced'
export const originalPath = (key: string) => `${BOE_ORIGINALS}/${key}.jpg`
export const replacedPath = (key: string) => `${BOE_REPLACED}/${key}.jpg`

/** A photo narrower than this in its frame looks soft on paper: 200 dots per inch. */
export const printWidth = (p: BoePhoto) => Math.round(p.w / 72 * 200)

/** What the Create catalogue screen knows about a photo. */
export type BoePhotoNow = { key: string; url: string | null; replaced: boolean }

export type Crop = { x: number; y: number; w: number; h: number }
/** The part of a new photo in its frame, in the photo's own pixels. `zoom` 1 = as much as fits; `at` = where, 0 to 1 each way. */
export function cropFor(iw: number, ih: number, frame: { w: number; h: number }, zoom: number, at: { x: number; y: number }): Crop {
  const scale = Math.max(frame.w / iw, frame.h / ih) * Math.max(zoom, 1)
  const w = frame.w / scale, h = frame.h / scale
  const inside = (v: number) => Math.min(Math.max(v, 0), 1)
  return { x: Math.max(iw - w, 0) * inside(at.x), y: Math.max(ih - h, 0) * inside(at.y), w, h }
}
