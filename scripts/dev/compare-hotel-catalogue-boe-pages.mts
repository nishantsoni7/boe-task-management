// Redraws BOE's own five pages with the app's code and compares them with the supplied design (Editorial V4).
//   npx tsx scripts/dev/compare-hotel-catalogue-boe-pages.mts <unpacked design folder> <output folder> <pdftoppm.exe>
// Local only: the photos are never in git (public repository). The page number and the word "Contents" in the footer are the
// catalogue's own, so that strip is counted apart.
import { execFile } from 'node:child_process'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { promisify } from 'node:util'
import sharp from 'sharp'
import { BOE_PAGES, BOE_PHOTOS } from '../../src/lib/hotelCatalog/boePages'
import { buildBook } from '../../src/lib/hotelCatalog/masterPdf'

const [ref, out, pdftoppm] = process.argv.slice(2)
mkdirSync(out, { recursive: true })
export const FILES: Record<string, string> = {
  'cover-room': 'cover-wingback', 'cover-detail': 'bed-detail', 'about-chair': 'lounge-chair', factory: 'profile-p03_0', woodworking: 'profile-p04_4',
  upholstery: 'profile-p05_3', 'project-royal-orchid': 'profile-p18_1', 'project-darza': 'profile-p14_0', 'project-mavi': 'profile-p17_2', 'enquiries-wardrobe': 'wardrobe-detail',
}
const mine = path.join(out, 'boe-pages.pdf')
writeFileSync(mine, await buildBook(BOE_PAGES.map(p => ({
  kind: 'boe' as const, page: p.key, label: p.label,
  photos: async () => new Map(BOE_PHOTOS.filter(x => x.page === p.key).map(x => [x.key, { bytes: readFileSync(path.join(ref, 'assets', `${FILES[x.key]}.jpeg`)), replaced: false }])),
})), 'BOE pages'))
await promisify(execFile)(pdftoppm, ['-r', '144', '-png', mine, path.join(out, 'mine')])
const raw = (f: string) => sharp(f).removeAlpha().raw().toBuffer({ resolveWithObject: true })
for (let n = 1; n <= 5; n++) {
  const [a, b] = await Promise.all([raw(path.join(ref, 'reference', `page-${n}.png`)), raw(path.join(out, `mine-${n}.png`))])
  let inside = 0, folio = 0, max = 0
  const box = [9999, 9999, 0, 0]
  for (let i = 0; i < a.data.length; i += 3) {
    const d = Math.max(...[0, 1, 2].map(k => Math.abs(a.data[i + k] - b.data[i + k])))
    if (!d) continue
    const x = (i / 3) % a.info.width, y = Math.floor(i / 3 / a.info.width)
    if (n > 1 && n < 5 && y > 1110 && x < 300) { folio++; continue }
    inside++; max = Math.max(max, d); box[0] = Math.min(box[0], x); box[1] = Math.min(box[1], y); box[2] = Math.max(box[2], x); box[3] = Math.max(box[3], y)
  }
  console.log(`page ${n}: ${inside} of ${a.data.length / 3} pixels differ, largest ${max} of 255${inside ? `, within ${box}` : ''}; page number strip ${folio}`)
}
