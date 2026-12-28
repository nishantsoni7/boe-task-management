// Pictures of an old-format .xls (BIFF8, also what WPS saves): exceljs reads only .xlsx. The stored pictures sit once in the
// workbook's drawing group; each sheet's drawing places them by number. Record layouts: [MS-XLS] and [MS-ODRAW].

import type * as XLSXType from 'xlsx'

export type SheetPicture = { row: number; col: number; blob: Blob }

const [BOF, EOF, BOUNDSHEET, CONTINUE, DRAWING_GROUP, DRAWING] = [0x809, 0x0a, 0x85, 0x3c, 0xeb, 0xec]
const [SHAPE, STORE_ENTRY, OPTIONS, ANCHOR, JPEG, PNG] = [0xf004, 0xf007, 0xf00b, 0xf010, 0xf01d, 0xf01e]

const u16 = (b: Uint8Array, o: number) => b[o] | (b[o + 1] << 8)
const u32 = (b: Uint8Array, o: number) => (u16(b, o) | (u16(b, o + 2) << 16)) >>> 0

function join(parts: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0))
  parts.reduce((at, p) => { out.set(p, at); return at + p.length }, 0)
  return out
}

/** Every drawing record in `b`, containers opened. */
function walk(b: Uint8Array, visit: (type: number, instance: number, body: Uint8Array) => void) {
  for (let o = 0; o + 8 <= b.length; ) {
    const head = u16(b, o), type = u16(b, o + 2), body = b.subarray(o + 8, o + 8 + u32(b, o + 4))
    visit(type, head >> 4, body)
    if ((head & 15) === 15) walk(body, visit)
    o += 8 + u32(b, o + 4)
  }
}

/** The records of one substream (the workbook's globals, or a sheet), with the drawing bytes of each kind rejoined. */
function substream(book: Uint8Array, start: number) {
  const group: Uint8Array[] = [], drawing: Uint8Array[] = [], sheets: number[] = []
  let depth = 0, last = 0
  for (let o = start; o + 4 <= book.length; ) {
    const id = u16(book, o), data = book.subarray(o + 4, o + 4 + u16(book, o + 2))
    o += 4 + data.length
    if (id === BOF) depth++
    if (id === EOF && --depth === 0) break
    if (depth > 1) continue // a chart inside the sheet
    const kind = id === CONTINUE ? last : id
    if (kind === DRAWING_GROUP) group.push(data)
    if (kind === DRAWING) drawing.push(data)
    if (id === BOUNDSHEET) sheets.push(u32(data, 0))
    last = kind
  }
  return { group: join(group), drawing: join(drawing), sheets }
}

/** Pictures placed in each sheet, keyed by sheet name, with the 1-based row they sit on; top to bottom, left to right. */
export function xlsPicturesBySheet(XLSX: typeof XLSXType, bytes: Uint8Array, sheetNames: readonly string[]): Map<string, SheetPicture[]> {
  const out = new Map<string, SheetPicture[]>()
  try {
    // Node loads the library's CommonJS build, which has CFB on the default export; the browser build names it.
    const { CFB } = (XLSX as unknown as { default?: typeof XLSXType }).default ?? XLSX
    const cfb = CFB.read(bytes, { type: 'array' })
    const entry = CFB.find(cfb, '/Workbook') ?? CFB.find(cfb, '/Book')
    if (!entry) return out
    const book = new Uint8Array(entry.content as unknown as ArrayLike<number>)
    const globals = substream(book, 0)

    // The stored pictures, numbered from 1. A kind a browser cannot show (EMF, WMF, BMP) keeps its number and stays empty.
    const store: (Blob | null)[] = []
    walk(globals.group, (type, _, body) => {
      if (type !== STORE_ENTRY) return
      let blob: Blob | null = null
      const pic = body.subarray(36 + (body[33] ?? 0))
      const kind = pic.length > 8 ? u16(pic, 2) : 0
      if (kind === JPEG || kind === PNG) {
        const skip = 8 + 16 * (1 + ((u16(pic, 0) >> 4) & 1)) + 1 // header, one or two ids, a tag byte
        blob = new Blob([pic.slice(skip, 8 + u32(pic, 4)) as BlobPart], { type: kind === PNG ? 'image/png' : 'image/jpeg' })
      }
      store.push(blob)
    })

    globals.sheets.forEach((at, i) => {
      const list: SheetPicture[] = []
      walk(substream(book, at).drawing, (type, _, shape) => {
        if (type !== SHAPE) return
        let number = 0, row = -1, col = 0
        walk(shape, (t, count, body) => {
          if (t === OPTIONS) for (let p = 0; p < count && p * 6 + 6 <= body.length; p++) if ((u16(body, p * 6) & 0x3fff) === 0x104) number = u32(body, p * 6 + 2)
          // flags, left column, dx, top row, dy (in 256ths of the row): a top edge low in a row belongs to the next one.
          if (t === ANCHOR) { col = u16(body, 2); row = u16(body, 6) + (u16(body, 8) > 128 ? 1 : 0) }
        })
        const blob = store[number - 1]
        if (blob && row >= 0) list.push({ row: row + 1, col, blob })
      })
      list.sort((a, b) => a.row - b.row || a.col - b.col)
      if (sheetNames[i] !== undefined) out.set(sheetNames[i], list)
    })
  } catch { /* pictures are a bonus: the rows still import */ }
  return out
}
