// Hotel Catalog: drawing BOE's own five pages (boePages.ts). SERVER ONLY.
//
// EVERY NUMBER HERE IS THE OWNER'S DESIGN of 25 Dec 2026 (points, from the top left; a text's y is its baseline). Do not tidy
// them. scripts/dev/compare-hotel-catalogue-boe-pages.mts redraws the pages and compares them with the supplied ones.

import { BOE_MARGIN as M, BOE_PHOTOS, type BoePageKey } from './boePages'

const W = 841.889764, R = W - M
const BLACK = '#252421', GREY = '#665F57', LINE = '#C8C0B5', ORANGE = '#B94A36'
const WHITE = '#F8F6F2', LIGHT = '#D4C9BD', DARKLINE = '#645F59'

export type BoeInk = {
  doc: PDFKit.PDFDocument
  text: (s: string, x: number, y: number, size: number, font: 'Editorial' | 'Sans', color: string, align?: 'left' | 'center' | 'right', characterSpacing?: number) => { x: number; w: number }
  window: (x: number, y: number, w: number, h: number, draw: () => void) => void
  /** The logo with its top at y, its left (or right) edge at x. */
  logo: (x: number, y: number, w: number, align: 'left' | 'right') => void
  /** `replaced`: cut to its frame already. */
  photo: (key: string) => { image: PDFKit.Mixins.ImageSrc; w: number; h: number; replaced: boolean }
  footer: () => void
}

export function drawBoePage(key: BoePageKey, { doc, text, window, logo, photo, footer }: BoeInk) {
  const display = (s: string, x: number, y: number, size: number, color = BLACK) => text(s, x, y, size, 'Editorial', color)
  const body = (s: string, x: number, y: number, size: number, color = GREY) => text(s, x, y, size, 'Sans', color)
  const lines = (all: string[], x: number, y: number, size: number, leading: number, color = GREY) => all.forEach((s, i) => body(s, x, y + i * leading, size, color))
  const spaced = (s: string, x: number, y: number, size: number, color: string, space: number) => text(s, x, y, size, 'Sans', color, 'left', space)
  const rule = (x: number, y: number, x2: number, color = LINE) => doc.lineWidth(0.45).strokeColor(color).moveTo(x, y).lineTo(x2, y).stroke()
  const external = (s: string, x: number, y: number, url: string, size: number) => { const at = body(s, x, y, size, BLACK); doc.link(at.x, y - size - 3, at.w, size + 7, url) }

  // A few edges sit exactly on a pixel line, and the design's own rounding fell just short of it.
  const HAIR = 0.0005
  /** A photo in its frame. A first photo is placed as the design places it; a replaced one was cut to the frame already. */
  const place = (name: string, x: number, y: number, focal?: number) => {
    const slot = BOE_PHOTOS.find(p => p.key === name)!, p = photo(name), { w, h } = slot
    const draw = (dx: number, dy: number, dw: number, dh: number) => doc.image(p.image, dx, dy, { width: dw, height: dh })
    if (p.replaced) window(x, y, w, h, () => draw(x, y, w, h))
    else if (slot.part) {
      const dw = w / slot.part.w, dh = dw * p.h / p.w
      window(x, y, w, h, () => draw(x - slot.part!.x * dw - HAIR, y - slot.part!.y * dh, dw, dh))
    } else if (focal !== undefined) {
      const s = Math.max(w / p.w, h / p.h), dw = p.w * s, dh = p.h * s
      window(x, y, w, h, () => draw(x - (dw - w) * 0.5, y - (dh - h) * focal, dw, dh))
    } else {
      const s = Math.min(w / p.w, h / p.h), dw = p.w * s, dh = p.h * s
      draw(x + (w - dw) / 2, y + (h - dh) / 2, dw, dh)
    }
    return slot
  }

  if (key === 'cover') {
    display('Hotel furniture collections', M, 80, 48)
    logo(R, 36, 123, 'right')
    const x = M + place('cover-room', M, 110 - HAIR).w + 12
    place('cover-detail', x, 110 - HAIR)
    body('Guest room collection visualization', M, 525, 8.7)
    body('Bed detail', x, 525, 8.7)
    rule(M, 548, R)
    external('bestofexports.com', M, 572, 'https://bestofexports.com', 10)
    const at = text('View collections', R - 17, 572, 10.2, 'Sans', ORANGE, 'right')
    doc.lineWidth(0.8).strokeColor(ORANGE).moveTo(R - 11, 568).lineTo(R, 568).stroke()
    doc.moveTo(R, 568).lineTo(R - 4, 565).stroke()
    doc.moveTo(R, 568).lineTo(R - 4, 571).stroke()
    doc.goTo(at.x, 558, R - at.x, 19, 'contents')
  } else if (key === 'about') {
    place('about-chair', M, 86)
    display('Lounge chair', M, 433, 14.7)
    body('Collection visualization', M, 449, 8.7)
    const x = 510
    spaced('ABOUT BEST OF EXPORTS', x, 46, 8.4, ORANGE, 1)
    display('One partner', x, 103, 43)
    display('for every room.', x, 145, 43)
    lines(['Founded in Jodhpur in 2016, Best of Exports', 'manufactures and exports furniture for hotels,', 'resorts and other hospitality projects.'], x, 183, 11, 17, BLACK)
    lines(['We work with architects, hotel operators and', 'procurement teams to translate design concepts', 'into project-ready furniture selections.'], x, 257, 10.7, 16.5)
    rule(x, 321, R)
    spaced('TWO WAYS TO SPECIFY', x, 344, 8.1, ORANGE, 0.9)
    display('Coordinated collections', x, 371, 16)
    lines(['Beds, storage, desks and seating with', 'a consistent design direction.'], x, 390, 10.1, 14.5)
    display('Custom furniture', x, 438, 16)
    lines(['Dimensions, materials and finishes', 'developed to suit project requirements.'], x, 457, 10.1, 14.5)
    footer()
  } else if (key === 'manufacturing') {
    doc.rect(0, 0, W, 548).fill(BLACK)
    spaced('IN-HOUSE MANUFACTURING', M, 46, 8.4, LIGHT, 1.2)
    display('Made in', M, 106, 45, WHITE)
    display('Jodhpur.', M, 150, 45, WHITE)
    for (const [y, title, words] of [
      [209, 'Project development', ['Drawings, material selections', 'and prototype development.']],
      [309, 'Furniture manufacturing', ['Woodcraft, metal fabrication,', 'upholstery and finishing.']],
      [409, 'Quality & preparation', ['Assembly, quality control,', 'packing and warehousing.']],
    ] as const) {
      rule(M, y, 291, DARKLINE)
      display(title, M, y + 23, 17.1, WHITE)
      lines([...words], M, y + 42, 10.4, 16, LIGHT)
    }
    const x = 320
    place('factory', x, 44, 0.48)
    body('BOE manufacturing facility', x, 336, 8.7, LIGHT)
    const x2 = x + place('woodworking', x, 359, 0.5).w + 12
    place('upholstery', x2, 359, 0.5)
    body('Woodworking', x, 530, 8.7, LIGHT)
    body('Upholstery', x2, 530, 8.7, LIGHT)
    footer()
  } else if (key === 'projects') {
    spaced('PROJECT PORTFOLIO', M, 46, 8.4, ORANGE, 1.3)
    display('Hospitality, in practice.', M, 101, 43)
    for (const [i, [name, project, where]] of ([
      ['project-royal-orchid', 'Royal Orchid Metropole', 'Mysore, Karnataka'],
      ['project-darza', 'Darza Resort', 'Coimbatore, Tamil Nadu'],
      ['project-mavi', 'Mavi Retreat', 'Karnataka'],
    ] as const).entries()) {
      const { w, h } = BOE_PHOTOS.find(p => p.key === name)!, x = M + i * (w + 14)
      place(name, x, 125)
      display(project, x, 125 + h + 23, 16)
      body(where, x, 125 + h + 40, 9.5)
    }
    rule(M, 395, R)
    spaced('OTHER PROJECT REFERENCES', M, 416, 8.2, ORANGE, 1)
    const w = (R - M - 48) / 4
    for (const [i, [project, where]] of ([
      ['Margosa Resort', 'Sangareddy, Telangana'], ['Evershine Resort', 'Maharashtra'], ['Java Rain Resorts', 'Karnataka'], ['Rasa Resort', 'Chikmagalur'],
    ] as const).entries()) {
      display(project, M + i * (w + 16), 450, 16)
      body(where, M + i * (w + 16), 470, 9.4)
    }
    footer()
  } else {
    place('enquiries-wardrobe', 0, 0)
    const x = 337
    logo(R, 43, 117, 'right')
    spaced('PROJECT ENQUIRIES', x, 172, 8.4, ORANGE, 1.3)
    display('Let’s discuss', x, 222, 46)
    display('your next project.', x, 267, 46)
    lines(['Share your preferred collections, room plans or', 'project requirements with our team.'], x, 307, 11.2, 17)
    rule(x, 361, R)
    external('info@bestofexports.com', x, 394, 'mailto:info@bestofexports.com', 13)
    external('+91 80030 34966', x, 420, 'tel:+918003034966', 13)
    external('bestofexports.com', x, 446, 'https://bestofexports.com', 13)
    body('Jodhpur, Rajasthan, India', x, 550, 9.7)
    const at = text('Collection index', R, 550, 9.7, 'Sans', ORANGE, 'right')
    doc.goTo(at.x, 537, at.w, 19, 'contents')
  }
}

/** The footer of the three pages inside: the design's, with the page of the whole catalogue in place of its sample number. */
export function drawBoeFooter({ doc, text, logo }: Pick<BoeInk, 'doc' | 'text' | 'logo'>, folio: string, contents: boolean, logoShape: number) {
  const left = 32, right = W - left
  doc.lineWidth(0.45).strokeColor(LINE).moveTo(left, 548).lineTo(right, 548).stroke()
  text(folio, left, 572, 9, 'Sans', GREY)
  if (contents) { const at = text('Contents', left + 66, 572, 8.7, 'Sans', GREY); doc.goTo(at.x, 558, at.w + 10, 19, 'contents') }
  const at = text('bestofexports.com', W / 2, 572, 8.7, 'Sans', GREY, 'center')
  doc.link(at.x, 560, at.w, 16, 'https://bestofexports.com')
  const w = Math.min(112, 25 / logoShape)
  logo(right, 568 - w * logoShape / 2, w, 'right')
}
