// Redraws the approved Wingback Channel sample with the app's own code and compares it with the approved file.
//   npx tsx scripts/dev/compare-hotel-catalogue.mts <reference folder> <output folder> <pdftoppm.exe>
// Local only: the sample's pictures are BOE products and are never in git (public repository).
import { execFile } from 'node:child_process'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { promisify } from 'node:util'
import sharp from 'sharp'
import { buildBook, type BookCollection } from '../../src/lib/hotelCatalog/masterPdf'

const [ref, out, pdftoppm] = process.argv.slice(2)
const run = promisify(execFile)
mkdirSync(out, { recursive: true })
const KEYS: Record<string, string> = { 'King bed': 'bed_king', 'Twin beds': 'bed_twin', 'Bedside table': 'bedside', 'Lounge chair': 'lounge_chair', 'Coffee table': 'coffee_table', Sofa: 'sofa', Wardrobe: 'wardrobe', 'Study table': 'study_table', 'TV unit': 'tv_unit', 'Study chair': 'study_chair', 'Pantry unit': 'pantry_unit', 'Luggage rack': 'luggage_rack' }
const fixture = JSON.parse(readFileSync(path.join(ref, 'collection-fixture.json'), 'utf8'))
type Item = { name: string; display_dimensions: string; image_file: string }
type Swatch = { name: string; source_crop_px_xywh: number[] }
const asset = (f: string) => readFileSync(path.join(ref, 'assets', f))
const sample: BookCollection = {
  kind: 'collection', title: fixture.collection_name, edition: fixture.edition, construction: fixture.materials.construction,
  // Shuffled on purpose: the pages place a piece by what it is, not by the order it arrives in.
  pieces: (fixture.products as Item[]).map(p => ({ key: KEYS[p.name], name: p.name, size: p.display_dimensions })).reverse(),
  rooms: [{ key: 'room_hero', caption: fixture.room_images[0].caption }, { key: 'room_entrance', caption: fixture.room_images[1].caption }],
  finishes: (fixture.materials.finishes as Swatch[]).map((f, i) => ({ name: f.name, piece: ['wardrobe', 'bed_king'][i], x: f.source_crop_px_xywh[0] / 1800, y: f.source_crop_px_xywh[1] / 1344 })),
  pictures: async () => new Map([
    ...(fixture.products as Item[]).map(p => [KEYS[p.name], asset(p.image_file)] as const),
    ['room_hero', asset(fixture.room_images[0].file)], ['room_entrance', asset(fixture.room_images[1].file)],
  ]),
}
const mine = path.join(out, 'wingback.pdf')
writeFileSync(mine, await buildBook([sample], 'BOE | Wingback Channel - Hotel Furniture Collection'))
const approved = path.join(ref, 'reference', 'Approved_BOE_Wingback_Channel.pdf')
await Promise.all([[mine, 'mine'], [approved, 'approved']].map(([pdf, name]) => run(pdftoppm, ['-r', '144', '-png', pdf, path.join(out, name)])))
const raw = (f: string) => sharp(f).removeAlpha().raw().toBuffer({ resolveWithObject: true })
for (let n = 1; n <= 3; n++) {
  const [a, b, png] = await Promise.all([raw(path.join(out, `approved-${n}.png`)), raw(path.join(out, `mine-${n}.png`)), raw(path.join(ref, 'reference', `page-${n}.png`))])
  const diff = (p: Buffer, q: Buffer) => {
    let count = 0, max = 0
    for (let i = 0; i < p.length; i += 3) { const d = Math.max(Math.abs(p[i] - q[i]), Math.abs(p[i + 1] - q[i + 1]), Math.abs(p[i + 2] - q[i + 2])); if (d) count++; max = Math.max(max, d) }
    return `${count} of ${p.length / 3} pixels differ, largest ${max} of 255`
  }
  console.log(`page ${n} (${b.info.width} x ${b.info.height}): against the approved PDF: ${diff(a.data, b.data)}; against the supplied PNG: ${diff(png.data, b.data)}`)
}
