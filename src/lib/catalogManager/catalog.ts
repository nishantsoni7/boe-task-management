// Catalog Manager: the shapes, the order of things and the plan of the pages. Access is the database's job (20271091000000).

import { cropFor } from '@/lib/hotelCatalog/boePages'

export const CATALOG_BUCKET = 'catalog-photos'
/** Longest side of the stored print file and of the small file the lists use. */
export const PRINT_EDGE = 2400
export const SMALL_EDGE = 800
export const smallPath = (path: string) => path.replace(/\.jpg$/, '-s.jpg')

/**
 * The frames a product photo is shown in, in page pixels. The page is 1123 x 794: A4 landscape at 96 per inch.
 * A chair uses card (its family page, the largest place) and tall (its highlight page); a table uses wide, on every page.
 */
export const FRAMES = { card: { w: 318, h: 420 }, tall: { w: 325, h: 549 }, wide: { w: 667, h: 400 } } as const
export type FrameKey = keyof typeof FRAMES
/** What a catalogue holds. It is chosen when the catalogue is created and decides the product form, the frames and the pages. */
export const KINDS = [['chairs', 'Chairs'], ['tables', 'Tables']] as const
export type Kind = (typeof KINDS)[number][0]
/**
 * The paper of a table page, and the colour a table photo is stored on, so a cut-out stands on the page with no box.
 * It is the chairs' beige (#ECE7DF) moved by one step of green: a JPEG cannot hold #ECE7DF and gives back #ECE8DF, which
 * would show as a faint box around every picture. #ECE8DF comes back from a JPEG unchanged.
 */
export const PAGE_COLOUR = '#ECE8DF'
export const mainFrame = (kind: Kind, hero = false): FrameKey => (kind === 'tables' ? 'wide' : hero ? 'tall' : 'card')
/** Under this many dots per inch a photo looks soft on paper. */
export const PRINT_MIN_DPI = 150

/** The part of a photo a frame shows, as fractions of the photo. */
export type Crop = { x: number; y: number; w: number; h: number }
/** One size a table is made in, in inches. A round or square top has d = w. A bench is listed with the sizes and has its own height. */
export const SHAPES = [['rect', 'Rectangle'], ['square', 'Square'], ['round', 'Round'], ['bench', 'Bench']] as const
export type Size = { id: string; shape: (typeof SHAPES)[number][0]; w: number; d: number; h: number | null; seats: number | null }
export type Photo = {
  id: string
  /** front and angle, or a table size's own photo: 'size-<the size's id>' */
  role: 'front' | 'angle' | `size-${string}`
  path: string
  width: number
  height: number
  crop: Partial<Record<FrameKey, Crop>>
}
export type Product = {
  id: string
  group_id: string | null
  position: number
  code: string
  name: string
  hero: boolean // shown as "Highlight": a full page of its own
  visible: boolean
  width_in: number | null
  depth_in: number | null
  height_in: number | null
  seat_height_in: number | null
  stackable: boolean | null
  frame: string
  material: string
  description: string
  extra_spec: string // "Label: value; Label: value"
  sizes: Size[] // a table's sizes; empty for a chair
  removed_at: string | null
  catalog_photos: Photo[]
}
export type Group = { id: string; section_id: string; name: string; position: number }
export const OPTIONS = [['frame', 'Frame colours'], ['weave', 'Frame and weave colours'], ['upholstery', 'Frame colours and upholstery']] as const
export type Section = {
  id: string
  name: string
  intro: string
  options: (typeof OPTIONS)[number][0]
  photo_path: string | null
  position: number
}

export type Pair = [string, string]
/** A group of swatches on the finishes pages (Wood, Stone, Terrazzo): each item is [name, stored photo]. */
export type Finish = { title: string; note: string; items: Pair[] }
export type Settings = {
  kind: Kind
  draft: boolean
  year: string
  title: string
  tagline: string
  cover_code: string
  whatsapp: string
  contacts: string[]
  address: string[]
  about: { photo: string; headline: string[]; paragraphs: string[]; stats: Pair[]; markets: string }
  frame_colours: Pair[] // [hex, name]
  weave_colours: Pair[]
  order_steps: Pair[] // [title, what happens]
  terms: Pair[] // [label, value]; an empty value prints as [TO CONFIRM] in a draft
  finishes: Finish[] // tables: the top materials
  guide_rules: Pair[] // tables: the rules of thumb on the seating guide, [what, how much]
}
export type Book = { id: string; name: string; settings: Partial<Settings> }

// No names, phone numbers or addresses here: the repository is public. They are typed on the Settings screen.
export const DEFAULT_SETTINGS: Settings = {
  kind: 'chairs', draft: true, year: '', title: '', tagline: '', cover_code: '', whatsapp: '', contacts: [], address: [],
  about: { photo: '', headline: [], paragraphs: [], stats: [], markets: '' },
  frame_colours: [['#1F1F1F', 'Matte Black'], ['#F4F3EF', 'White'], ['#B5472F', 'Terracotta'], ['#D6A21E', 'Mustard'], ['#7FB3D6', 'Sky Blue'], ['#C6A45A', 'Champagne Gold']],
  weave_colours: [['#CDB38F', 'Sand'], ['#E7E0D3', 'Ivory'], ['#8E8A84', 'Stone Grey'], ['#3A3A3A', 'Charcoal'], ['#2F4A3C', 'Forest']],
  order_steps: [
    ['Shortlist', 'Note the code of each product you like.'],
    ['Enquire', 'Send codes, quantities and your delivery city.'],
    ['Quote', 'We reply with pricing, finish options and a timeline.'],
    ['Approve', 'Confirm finishes and production begins.'],
  ],
  terms: [['Minimum order', ''], ['Lead time', ''], ['Packing', ''], ['Warranty', ''], ['Delivery', '']],
  finishes: [],
  guide_rules: [['Per guest', '24 in of table edge'], ['To a wall', '36 in clear'], ['Dining height', '30 in · 76 cm']],
}
export const settingsOf = (book: Pick<Book, 'settings'>): Settings =>
  ({ ...DEFAULT_SETTINGS, ...book.settings, about: { ...DEFAULT_SETTINGS.about, ...book.settings.about } })

// ── order ──

export const byPosition = <T extends { position: number }>(a: T, b: T) => a.position - b.position
const byPlace = (a: Product, b: Product) => a.position - b.position || a.code.localeCompare(b.code)

/** A position between two neighbours (either may be missing), so a move rewrites one row. */
export const between = (before?: number, after?: number) =>
  before === undefined ? (after === undefined ? 1 : after - 1) : after === undefined ? before + 1 : (before + after) / 2

export const inGroup = (products: Product[], groupId: string | null) =>
  products.filter(p => !p.removed_at && p.group_id === groupId).sort(byPlace)

/** The position that puts a product in `groupId` just before `beforeId` (or last). */
export function positionFor(products: Product[], movedId: string, groupId: string | null, beforeId?: string): number {
  const list = inGroup(products, groupId).filter(p => p.id !== movedId)
  const i = beforeId ? list.findIndex(p => p.id === beforeId) : -1
  return i < 0 ? between(list.at(-1)?.position) : between(list[i - 1]?.position, list[i].position)
}

/**
 * The rows to rewrite so a product sits in `groupId` just before `beforeId` (or last): its own row, or, when its new
 * neighbours share a position (products moved together do), the whole family with clean numbers.
 */
export function placeIn(products: Product[], id: string, groupId: string | null, beforeId?: string): { id: string; group_id?: string | null; position: number }[] {
  const list = inGroup(products, groupId).filter(p => p.id !== id)
  const found = beforeId ? list.findIndex(p => p.id === beforeId) : -1
  const at = found < 0 ? list.length : found
  const before = list[at - 1]?.position, after = list[at]?.position
  const position = between(before, after)
  if ((before === undefined || before < position) && (after === undefined || position < after)) return [{ id, group_id: groupId, position }]
  return [...list.slice(0, at).map(p => ({ id: p.id })), { id, group_id: groupId }, ...list.slice(at).map(p => ({ id: p.id }))]
    .map((row, n) => ({ ...row, position: n + 1 }))
}

/** The position that moves item `i` of an ordered list one place up (-1) or down (1); null at the end of the list. */
export const stepPosition = (list: { position: number }[], i: number, by: -1 | 1) =>
  by < 0 ? (i > 0 ? between(list[i - 2]?.position, list[i - 1].position) : null)
    : i < list.length - 1 ? between(list[i + 1].position, list[i + 2]?.position) : null

// ── photos ──

export const photoOf = (p: Pick<Product, 'catalog_photos'>, role: Photo['role']) => p.catalog_photos.find(x => x.role === role)
/** The photo a table page shows for one size: the size's own, or the main photo. */
export const sizePhoto = (p: Pick<Product, 'catalog_photos'>, size: Size) => photoOf(p, `size-${size.id}`) ?? photoOf(p, 'front')

/** zoom 1 = as much of the photo as fits the frame; at = where, 0 to 1 each way. */
export function cropAt(photo: Pick<Photo, 'width' | 'height'>, frame: FrameKey, zoom = 1, at = { x: 0.5, y: 0.5 }): Crop {
  const c = cropFor(photo.width, photo.height, FRAMES[frame], zoom, at)
  return { x: c.x / photo.width, y: c.y / photo.height, w: c.w / photo.width, h: c.h / photo.height }
}
/** The part of the photo a frame shows. A saved crop is cut to the frame's shape: one framed before 30 Dec 2026 was for a slightly wider card. */
export const cropOf = (photo: Photo, frame: FrameKey): Crop => {
  const saved = photo.crop[frame]
  return saved ? fitCrop(saved, photo, FRAMES[frame].w / FRAMES[frame].h) : cropAt(photo, frame)
}

/** The zoom and place a crop was made with, so the framing tool opens where it was left. */
export function cropState(photo: Photo, frame: FrameKey) {
  const c = cropOf(photo, frame)
  const place = (start: number, size: number) => (size > 0.999 ? 0.5 : start / (1 - size))
  return { zoom: cropAt(photo, frame).w / c.w, at: { x: place(c.x, c.w), y: place(c.y, c.h) } }
}

/** The middle of a crop, narrowed or shortened to a box of another shape (width / height), so the box never stretches the photo. */
export function fitCrop(c: Crop, photo: Pick<Photo, 'width' | 'height'>, ratio: number): Crop {
  const own = (c.w * photo.width) / (c.h * photo.height)
  if (ratio < own) { const w = (c.w * ratio) / own; return { ...c, x: c.x + (c.w - w) / 2, w } }
  const h = (c.h * own) / ratio
  return { ...c, y: c.y + (c.h - h) / 2, h }
}

/** The same height of the photo in a wider box (width / height), so the chair keeps its size and the backdrop fills the rest. */
export function widenCrop(c: Crop, photo: Pick<Photo, 'width' | 'height'>, ratio: number): Crop {
  const w = Math.min(1, (c.h * photo.height * ratio) / photo.width)
  return { ...c, x: Math.min(Math.max(c.x + c.w / 2 - w / 2, 0), 1 - w), w }
}
/** The widest box (width / height) the photo can fill at that height. */
export const widest = (c: Crop, photo: Pick<Photo, 'width' | 'height'>) => photo.width / (c.h * photo.height)

/** How to place an <img> in a frame (overflow hidden, position relative) so the frame shows exactly the crop. */
export const cropStyle = (c: Crop) =>
  ({ position: 'absolute', maxWidth: 'none', width: `${100 / c.w}%`, height: `${100 / c.h}%`, left: `${(-c.x / c.w) * 100}%`, top: `${(-c.y / c.h) * 100}%` }) as const

/** The page width, in px, a table size's own photo is printed at: small, beside the other sizes. */
export const SIZE_PHOTO_WIDTH = 104

/** Dots per inch the photo gives on paper: across its frame, or across the small width a size's own photo is printed at. */
export const printDpi = (photo: Photo, frame: FrameKey) =>
  Math.round((cropOf(photo, frame).w * photo.width) / ((photo.role.startsWith('size-') ? SIZE_PHOTO_WIDTH : FRAMES[frame].w) / 96))

/** What is wrong with a product's photos for the pages it is printed on. Empty: nothing. */
export function photoIssues(p: Product, kind: Kind = 'chairs'): string[] {
  const front = photoOf(p, 'front')
  if (kind === 'tables') {
    if (!front) return ['No main photo']
    return p.catalog_photos.some(x => printDpi(x, 'wide') < PRINT_MIN_DPI) ? ['A photo is too small to print'] : []
  }
  const out: string[] = []
  if (!front) out.push('No front photo')
  else if (printDpi(front, p.hero ? 'tall' : 'card') < PRINT_MIN_DPI) out.push(p.hero ? 'Front photo too small for a highlight page' : 'Front photo too small to print')
  if (p.hero && !photoOf(p, 'angle')) out.push('No three-quarter photo')
  return out
}

/** The details a page needs that are not filled in yet. */
export function missingDetails(p: Product, kind: Kind = 'chairs'): string[] {
  if (kind === 'tables') {
    const tops = tableSizes(p)
    return [...(tops.length ? [] : ['sizes']), ...(tops.some(s => !s.seats) ? ['seats'] : []), ...(p.height_in ? [] : ['height'])]
  }
  const out: string[] = []
  if (!dims(p)) out.push('size')
  if (p.hero) {
    if (!p.seat_height_in) out.push('seat height')
    if (!p.description) out.push('description')
  }
  return out
}

// ── words ──

export const dims = (p: Pick<Product, 'width_in' | 'depth_in' | 'height_in'>): [number, number, number] | null =>
  p.width_in && p.depth_in && p.height_in ? [Number(p.width_in), Number(p.depth_in), Number(p.height_in)] : null
export const cm = (inches: number) => Math.round(inches * 2.54)
export const sizeText = (p: Product) => dims(p)?.join(' × ') ?? ''

// ── tables: sizes ──

export const tableSizes = (p: Pick<Product, 'sizes'>) => p.sizes.filter(s => s.shape !== 'bench')
export const benchOf = (p: Pick<Product, 'sizes'>) => p.sizes.find(s => s.shape === 'bench')
/** A table with more than one size, or a bench, needs a page of its own; so does any product marked Highlight. */
export const fullPage = (p: Product, kind: Kind) => p.hero || (kind === 'tables' && p.sizes.length > 1)
/** A top's size in inches and in centimetres: "72 × 36 in", "183 × 91 cm"; a round one as "Ø 36 in". */
export const topText = (s: Size): [string, string] =>
  s.shape === 'round' ? [`Ø ${s.w} in`, `Ø ${cm(s.w)} cm`] : [`${s.w} × ${s.d} in`, `${cm(s.w)} × ${cm(s.d)} cm`]
/** A table's sizes in a few words, for a list: "72 × 36 in +4". */
export function sizesText(p: Pick<Product, 'sizes'>): string {
  const tops = tableSizes(p)
  return tops.length ? `${topText(tops[0])[0]}${tops.length > 1 ? ` +${tops.length - 1}` : ''}` : ''
}
export const newSizeId = () => crypto.randomUUID().replaceAll('-', '').slice(0, 8)
/** The sizes typed in the product form, cleaned: a size needs a shape and a width; a round or square top is as deep as it is wide. */
export function toSizes(json: string): Size[] {
  let list: unknown
  try { list = JSON.parse(json) } catch { return [] }
  if (!Array.isArray(list)) return []
  const num = (v: unknown) => (Number(v) > 0 ? Number(v) : null)
  return list.flatMap((r: Partial<Record<keyof Size, unknown>> | null): Size[] => {
    const shape = SHAPES.find(([k]) => k === r?.shape)?.[0]
    const w = num(r?.w)
    if (!r || !shape || !w || !/^[0-9a-f]{8}$/.test(String(r.id))) return []
    const seats = num(r.seats)
    return [{
      id: String(r.id), shape, w, d: shape === 'round' || shape === 'square' ? w : num(r.d) ?? w,
      h: shape === 'bench' ? num(r.h) : null, seats: seats && Math.round(seats),
    }]
  }).slice(0, 12)
}
export const pageNo = (n: number) => String(n).padStart(2, '0')
/** "Arm height: 26 in; Seat depth: 19 in" as rows. */
export const extraSpecs = (text: string): Pair[] =>
  text.split(';').filter(e => e.includes(':')).map(e => [e.slice(0, e.indexOf(':')).trim(), e.slice(e.indexOf(':') + 1).trim()])

/** The product form's strings as a row: empty text stays '', an empty number becomes null. */
export function toRow(form: FormData) {
  const text = (k: string) => String(form.get(k) ?? '').trim()
  const num = (k: string) => (Number(text(k)) > 0 ? Number(text(k)) : null)
  return {
    code: text('code'), name: text('name'), group_id: text('group_id') || null,
    hero: form.get('hero') === 'on', visible: form.get('hidden') !== 'on',
    width_in: num('width_in'), depth_in: num('depth_in'), height_in: num('height_in'),
    seat_height_in: num('seat_height_in'),
    stackable: text('stackable') ? text('stackable') === 'yes' : null,
    frame: text('frame'), material: text('material'), description: text('description'), extra_spec: text('extra_spec'),
    sizes: toSizes(text('sizes') || '[]'),
  }
}

export const STATUSES = [
  ['', 'All products'], ['hero', 'Highlights'], ['hidden', 'Hidden'], ['unplaced', 'Not placed in a family'],
  ['photos', 'Photo problems'], ['details', 'Missing details'], ['removed', 'Removed'],
] as const
export type ListFilters = { q: string; group: string; status: string }

export function filterProducts(products: Product[], f: ListFilters, kind: Kind = 'chairs'): Product[] {
  const q = f.q.trim().toLowerCase()
  return products.filter(p =>
    !!p.removed_at === (f.status === 'removed') &&
    (!q || [p.code, p.name, p.material, p.frame].some(v => v.toLowerCase().includes(q))) &&
    (!f.group || p.group_id === f.group) &&
    (f.status === 'hero' ? p.hero
      : f.status === 'hidden' ? !p.visible
      : f.status === 'unplaced' ? !p.group_id
      : f.status === 'photos' ? photoIssues(p, kind).length > 0
      : f.status === 'details' ? missingDetails(p, kind).length > 0
      : true))
}

// ── the plan of the pages ──

/** Full pages first, and a family never ends on a page with one lonely product. */
export function chunks<T>(list: T[], cap = 6): T[][] {
  const sizes = [...Array(Math.floor(list.length / cap)).fill(cap), ...(list.length % cap ? [list.length % cap] : [])]
  if (sizes.length > 1 && sizes.at(-1) === 1) sizes.splice(-2, 2, Math.max(cap - 2, 2), Math.min(3, cap - 1))
  let at = 0
  return sizes.map(n => list.slice(at, (at += n)))
}

export type GroupPlan = Group & { items: Product[]; page: number }
export type SectionPlan = Section & { num: string; count: number; page: number; last: number; groups: GroupPlan[] }
/** One group of swatches as a finishes page shows it; `more`: it began on the page before. */
export type FinishBlock = Finish & { more: boolean }
export type PagePlan =
  | { kind: 'cover' | 'about' | 'contents' | 'order' | 'back' | 'guide' }
  | { kind: 'design'; product: Product; section: SectionPlan; group: GroupPlan }
  | { kind: 'tiles'; items: Product[]; section: SectionPlan; group: GroupPlan; n: number; of: number }
  | { kind: 'finishes'; blocks: FinishBlock[]; n: number; of: number }
  | { kind: 'index'; items: Product[]; n: number; of: number }
  | { kind: 'opener'; section: SectionPlan }
  | { kind: 'hero'; product: Product; section: SectionPlan; group: GroupPlan }
  | { kind: 'range'; items: Product[]; section: SectionPlan; group: GroupPlan; n: number; of: number }
  | { kind: 'codes'; items: Product[] }
export type Plan = {
  pages: PagePlan[]
  sections: SectionPlan[]
  /** every printed product, in print order */
  ordered: Product[]
  /** product id -> the page it is on */
  pageOf: Record<string, number>
  /** page numbers; 0 when the catalogue has no such page */
  indexPage: number
  orderPage: number
  codesPage: number
  guidePage: number
  finishesPage: number
}

/** Four swatches to a row. A page holds nine rows, a group's heading counting as one; a long group runs on to the next page. */
export function finishPages(finishes: Finish[], room = 9): FinishBlock[][] {
  const pages: FinishBlock[][] = []
  let free = 0
  for (const f of finishes) {
    for (let at = 0; at < f.items.length;) {
      if (free < 2) { pages.push([]); free = room }
      const items = f.items.slice(at, at + (free - 1) * 4)
      pages.at(-1)!.push({ ...f, items, more: at > 0 })
      free -= 1 + Math.ceil(items.length / 4)
      at += items.length
    }
  }
  return pages
}

/**
 * Cover, about, contents, visual index, then per section its opener and per family the highlight pages and the range
 * pages, then how to order, the code index and the back cover. Hidden, removed and unplaced products are left out,
 * and so is a family or a section with nothing to print.
 *
 * A tables catalogue has a seating guide where the visual index is, a design page for every table with more than one
 * size (or marked Highlight), and its swatch pages before how to order.
 */
export function planBook(sections: Section[], groups: Group[], products: Product[], settings: Pick<Settings, 'kind' | 'finishes'> = DEFAULT_SETTINGS): Plan {
  const tables = settings.kind === 'tables'
  const pages: PagePlan[] = [{ kind: 'cover' }, { kind: 'about' }, { kind: 'contents' }]
  const pageOf: Record<string, number> = {}
  const plans: SectionPlan[] = []
  for (const s of [...sections].sort(byPosition)) {
    const mine = groups.filter(g => g.section_id === s.id).sort(byPosition)
      .map(g => ({ ...g, page: 0, items: inGroup(products, g.id).filter(p => p.visible) }))
      .filter(g => g.items.length)
    if (mine.length) plans.push({ ...s, num: pageNo(plans.length + 1), count: mine.reduce((n, g) => n + g.items.length, 0), page: 0, last: 0, groups: mine })
  }
  const ordered = plans.flatMap(s => s.groups.flatMap(g => g.items))
  const index = tables ? [] : chunks(ordered, 24)
  index.forEach((items, i) => pages.push({ kind: 'index', items, n: i + 1, of: index.length }))
  if (tables) pages.push({ kind: 'guide' })
  for (const section of plans) {
    pages.push({ kind: 'opener', section })
    section.page = pages.length
    for (const group of section.groups) {
      group.page = pages.length + 1
      for (const product of group.items.filter(p => fullPage(p, settings.kind))) {
        pages.push({ kind: tables ? 'design' : 'hero', product, section, group })
        pageOf[product.id] = pages.length
      }
      const range = chunks(group.items.filter(p => !fullPage(p, settings.kind)), tables ? 6 : 3)
      range.forEach((items, i) => {
        pages.push({ kind: tables ? 'tiles' : 'range', items, section, group, n: i + 1, of: range.length })
        for (const p of items) pageOf[p.id] = pages.length
      })
    }
    section.last = pages.length
  }
  const swatches = tables ? finishPages(settings.finishes) : []
  swatches.forEach((blocks, i) => pages.push({ kind: 'finishes', blocks, n: i + 1, of: swatches.length }))
  pages.push({ kind: 'order' })
  const orderPage = pages.length
  const byCode = [...ordered].sort((a, b) => a.code.localeCompare(b.code))
  for (let i = 0; i < byCode.length; i += 42) pages.push({ kind: 'codes', items: byCode.slice(i, i + 42) })
  pages.push({ kind: 'back' })
  const first = (kind: PagePlan['kind']) => pages.findIndex(p => p.kind === kind) + 1
  return { pages, sections: plans, ordered, pageOf, indexPage: first('index'), orderPage, codesPage: first('codes'), guidePage: first('guide'), finishesPage: first('finishes') }
}
