// Fabric Catalog Images: one swatch photo in, one catalogue picture out.
//
// Real pixels only. Nothing here calls an AI model, a server or a paid service.
// The method is the one proven on Solara Shades 23 and 24 (24 Dec 2026): flatten,
// straighten, even the light, extend with real patches along the weave, measure.
import { type Img, clamp, crop, makeImg, mapImg, resize, toLinear, transpose } from './pixels'
import { deltaE2000, groupColours, mainColours } from './colour'
import { BUSY, energy, type FabricKind, type Repeat, classify, faintShapes, isPrint, localMatches, matchWindow, tone } from './structure'
import { type Quad, type Spot, bandProfiles, cameraTilt, firstLook, flatSize, ownSpan, straighten } from './straighten'
import { unfold } from './unfold'
import { type Quilt, type QuiltPlan, quilt } from './quilt'
import { findSpecks } from './specks'

export type { Img, Quad, Spot, FabricKind }
export type Status = 'PASS' | 'NEEDS REVIEW' | 'LOW RESOLUTION'

export type CatalogRequest = {
  /** The photo, sRGB, three channels. */ photo: Img
  quad: Quad
  /** Stains and loose threads, in photo pixels. */ spots?: Spot[]
  /** The cloth is folded or draped: `quad` marks ONE full repeat of the pattern on it. */ folded?: { square: boolean }
  width: number
  height: number
  /** How much cloth the picture should show across, in photo pixels: the same for every shade of one card, so their weaves match. */ span?: number
  /** How many versions to make and compare. */ versions?: number
  onProgress?: (step: string, done: number) => void
}

export type Report = {
  kind: FabricKind
  stripesRun: 'up' | 'across' | null
  repeat: { across: number; up: number } | null
  /** Colour difference from the untouched photo, CIEDE2000: whole picture, then each main colour. */
  colour: { overall: number; groups: { share: number; difference: number }[] }
  /** Pattern position error in output pixels; `original` is the straightened swatch's own. */
  alignment: { typical: number; p95: number; worst: number; original: number; points: number; /** Stripe edges that could not be found again. */ lost: number } | null
  /** Contrast on the joins against everywhere else: 1 = invisible. */
  seams: number
  /** Fine detail of the extension against the original: 1 = the same. */
  sharpness: number
  reuse: number
  /** Output pixels per photo pixel; above 1 means enlarged. */
  enlarged: number
  patches: number
  status: Status
  notes: string[]
}

const gradient = (a: Img, keep: (x: number, y: number) => boolean) => {
  let s = 0, n = 0
  for (let y = 1; y < a.h; y++) for (let x = 1; x < a.w; x++) {
    if (!keep(x, y)) continue
    const p = (y * a.w + x) * 3
    for (let k = 0; k < 3; k++) s += Math.abs(a.d[p + k] - a.d[p + k - 3]) + Math.abs(a.d[p + k] - a.d[p + k - a.w * 3])
    n++
  }
  return n ? s / n : 0
}

/** Where each strong stripe edge crosses its half-way colour, band by band, against the swatch. */
function stripeErrors(a: Img, ref: Img, band: number): number[] {
  const mean = bandProfiles(ref, ref.h, ref.h)[0].p, contrast = (x: number) => { let s = 0; for (let k = 0; k < 3; k++) s += (mean.d[(x + 3) * 3 + k] - mean.d[(x - 3) * 3 + k]) ** 2; return Math.sqrt(s) }
  const c = Array.from({ length: ref.w }, (_, x) => (x > 12 && x < ref.w - 12 ? contrast(x) : 0)), top = Math.max(...c)
  const edges = c.map((v, x) => (v > top * 0.35 && v === Math.max(...c.slice(Math.max(0, x - 7), x + 8)) ? x : -1)).filter(x => x > 0)
  const find = (p: Img, x: number) => {
    const lo = [0, 1, 2].map(k => mean.d[(x - 5) * 3 + k]), hi = [0, 1, 2].map(k => mean.d[(x + 5) * 3 + k]), n = hi.reduce((s, v, k) => s + (v - lo[k]) ** 2, 0)
    const at = (i: number) => lo.reduce((s, v, k) => { let m = 0; for (let j = -2; j <= 2; j++) m += p.d[(i + j) * 3 + k] / 5; return s + (m - v) * (hi[k] - v) }, 0) / n - 0.5
    let best = NaN
    for (let i = x - 9; i < x + 9; i++) { const u = at(i), v = at(i + 1); if (u <= 0 && v > 0) { const z = i - u / (v - u); if (Number.isNaN(best) || Math.abs(z - x) < Math.abs(best - x)) best = z } }
    return best
  }
  const own = edges.map(x => find(mean, x))
  return bandProfiles(a, band, band).flatMap(b => edges.map((x, i) => Math.abs(find(b.p, x) - own[i])))
}

function repeatErrors(a: Img, repeat: Repeat): number[] {
  const g = tone(a, 1.2), win = matchWindow(a.w, a.h), some = BUSY * energy(g)
  // A busy place that finds no partner is a miss, not something to leave out.
  return repeat.steps.flatMap(s => localMatches(g, s, 5, win).filter(m => m.score > 0.2 || m.busy > some).map(m => (m.score > 0.2 ? Math.hypot(m.dx, m.dy) : NaN)))
}

/** Sides of the swatch where paper, a cut edge or a deep shadow shows: there the cloth does not look like the same place elsewhere. */
function dirtySides(ref: Img, kind: FabricKind, repeat: Repeat | null): ('top' | 'right' | 'bottom' | 'left')[] {
  const { w, h } = ref, g = tone(ref, 2), t = Math.max(4, Math.round(Math.min(w, h) * 0.015)), columns = new Float64Array(w * 3), all = [0, 0, 0], y0 = Math.floor(h / 4), rows = Math.floor(h / 2)
  for (let y = y0; y < y0 + rows; y++) for (let x = 0; x < w; x++) for (let k = 0; k < 3; k++) { const v = g.d[(y * w + x) * 3 + k]; columns[x * 3 + k] += v / rows; all[k] += v / rows / w }
  /** Average difference from what should be there, over one block; null when nothing can be compared. */
  const odd = (X: number, Y: number, bw: number, bh: number): number | null => {
    const shifts = kind === 'stripes' || !repeat ? [{ x: 0, y: 0 }] : repeat.steps.flatMap(s => [s, { x: -s.x, y: -s.y }]).filter(s => X + s.x >= t && Y + s.y >= t && X + bw + s.x <= w - t && Y + bh + s.y <= h - t)
    let least: number | null = null
    // A print may sit a few pixels off from one repeat to the next; paper stays different wherever it is compared.
    const near = kind === 'stripes' || !repeat ? [0] : [-3, 0, 3]
    for (const base of shifts) for (const jx of near) for (const jy of near) {
      const s = { x: base.x + jx, y: base.y + jy }
      if (repeat && (X + s.x < 0 || Y + s.y < 0 || X + bw + s.x > w || Y + bh + s.y > h)) continue
      let sum = 0
      for (let y = Y; y < Y + bh; y++) for (let x = X; x < X + bw; x++) {
        let e = 0
        for (let k = 0; k < 3; k++) e += (g.d[(y * w + x) * 3 + k] - (kind === 'stripes' ? columns[x * 3 + k] : repeat ? g.d[((y + s.y) * w + x + s.x) * 3 + k] : all[k])) ** 2
        sum += Math.sqrt(e) / (bw * bh)
      }
      if (least === null || sum < least) least = sum
    }
    return least
  }
  const block = Math.max(16, Math.round(Math.min(w, h) / 8)), inner: number[] = []
  for (let y = 2 * t; y + block <= h - 2 * t; y += block) for (let x = 2 * t; x + block <= w - 2 * t; x += block) { const o = odd(x, y, block, t); if (o !== null) inner.push(o) }
  inner.sort((a, b) => a - b)
  const usual = inner[inner.length >> 1] ?? 0
  const side = (n: number, at: (i: number) => [number, number, number, number]) => {
    const v = Array.from({ length: Math.floor(n / block) }, (_, i) => odd(...at(i * block))).filter((o): o is number => o !== null).sort((a, b) => a - b)
    return v.length > 0 && v[v.length >> 1] > 1.6 * usual + 4
  }
  return [
    ...(side(w, i => [i, 0, block, t]) ? ['top' as const] : []), ...(side(h, i => [w - t, i, t, block]) ? ['right' as const] : []),
    ...(side(w, i => [i, h - t, block, t]) ? ['bottom' as const] : []), ...(side(h, i => [0, i, t, block]) ? ['left' as const] : []),
  ]
}

const summary = (v: number[]) => {
  const s = v.filter(x => !Number.isNaN(x)).sort((a, b) => a - b)
  return { lost: v.length - s.length, typical: Math.sqrt(s.reduce((p, q) => p + q * q, 0) / Math.max(1, s.length)), p95: s[Math.floor(s.length * 0.95)] ?? 0, worst: s[s.length - 1] ?? 0 }
}

function plans(kind: FabricKind, basis: QuiltPlan['basis'], w: number, h: number, n: number): QuiltPlan[] {
  return Array.from({ length: n }, (_, i) => {
    const size = [0.36, 0.42, 0.33, 0.46][i % 4], short = Math.min(w, h)
    const patchW = Math.round(kind === 'stripes' ? Math.min(w, Math.max(48, w * 0.19)) : Math.max(24, short * size)), patchH = Math.round(kind === 'stripes' ? h * (size + 0.08) : Math.max(24, short * size))
    return { kind, basis, patchW, patchH, overlapX: Math.round(patchW * 0.27), overlapY: Math.round(patchH * (kind === 'stripes' ? 0.42 : 0.28)), seed: 7 + i * 101 }
  })
}

/** Give marked stains the fabric's average colour, so they sway no measurement. The weaving step then replaces them. */
function hideSpots(lin: Img, q: Quad, spots: Spot[]) {
  const inSpot = (x: number, y: number) => spots.some(s => Math.hypot(x - s.x, y - s.y) < s.r), sum = [0, 0, 0, 0]
  for (let i = 1; i < 40; i++) for (let j = 1; j < 40; j++) {
    const u = i / 40, v = j / 40, at = (k: 'x' | 'y') => Math.round((q[0][k] * (1 - u) + q[1][k] * u) * (1 - v) + (q[3][k] * (1 - u) + q[2][k] * u) * v)
    const x = at('x'), y = at('y')
    if (inSpot(x, y)) continue
    for (let k = 0; k < 3; k++) sum[k] += lin.d[(y * lin.w + x) * 3 + k]
    sum[3]++
  }
  for (const s of spots) for (let y = Math.max(0, Math.floor(s.y - s.r)); y <= Math.min(lin.h - 1, s.y + s.r); y++) for (let x = Math.max(0, Math.floor(s.x - s.r)); x <= Math.min(lin.w - 1, s.x + s.r); x++) {
    if (inSpot(x, y)) for (let k = 0; k < 3; k++) lin.d[(y * lin.w + x) * 3 + k] = sum[k] / Math.max(1, sum[3])
  }
}

/** Contrast on the joins against everywhere else. */
function seamsOf(a: Img, seam: Uint8Array) {
  const on = gradient(a, (x, y) => !!seam[y * a.w + x])
  return on ? on / gradient(a, (x, y) => !seam[y * a.w + x]) : 1
}

/** Largest repeat, in pixels, that is followed across folded cloth for a 1000 px picture. shortcut: a bigger one is made smaller first, raise it if the picture shows too many repeats. */
const FOLD_REPEAT = 120

function fromFolded({ photo, quad, folded, width, height, onProgress }: CatalogRequest): { image: Img; report: Report } {
  onProgress?.('Following the pattern across the folds', 0.1)
  const size = flatSize(quad), f = Math.min(1, (FOLD_REPEAT * Math.max(1, Math.max(width, height) / 1000)) / Math.max(size.w, size.h))
  if (f < 1) photo = resize(photo, Math.round(photo.w * f), Math.round(photo.h * f))
  const u = unfold(photo, quad.map(p => ({ x: p.x * f, y: p.y * f })) as Quad, folded!.square, width, height)
  onProgress?.('Checking', 0.9)
  const steps = [{ x: u.across, y: 0 }, { x: 0, y: u.up }], errors = repeatErrors(u.img, { across: u.across, up: u.up, basis: steps, steps }), { typical, p95, worst } = summary(errors)
  const centres = mainColours(u.img), before = groupColours(u.raw, centres), after = groupColours(u.img, centres)
  const colour = { overall: deltaE2000(before[0].lab, after[0].lab), groups: centres.map((_, k) => ({ share: after[k + 1].share, difference: deltaE2000(before[k + 1].lab, after[k + 1].lab) })).filter(g => g.share > 0.03) }
  // Joins run where the checks cross, the busiest part of the pattern: compare them with that same part of the untouched repeats.
  const like = makeImg(u.across, u.up, 1), step = (a: Img, x: number, y: number) => { const p = (y * a.w + x) * 3; let s = 0; for (let k = 0; k < 3; k++) s += Math.abs(a.d[p + k] - a.d[p + k - 3]) + Math.abs(a.d[p + k] - a.d[p + k - a.w * 3]); return s }
  for (let y = 1; y < u.up; y++) for (let x = 0; x < u.raw.w; x++) if (x % u.across) like.d[y * u.across + (x % u.across)] += step(u.raw, x, y) / u.used
  let on = 0, due = 0
  for (let y = 1; y < height; y++) for (let x = 1; x < width; x++) if (u.seam[y * width + x] && x % u.across && y % u.up) { on += step(u.img, x, y); due += like.d[(y % u.up) * u.across + (x % u.across)] }
  const seams = due ? on / due : 1, notes = [`Straightened from ${u.used} clean repeats on folded cloth. Compare it with the real fabric before you use it.`]
  if (folded!.square) notes.push('The repeat was taken as square, as you marked. A folded photo cannot prove its true shape.')
  if (Math.max(colour.overall, ...colour.groups.map(g => g.difference)) > 2) notes.push('A colour moved more than allowed from the photo.')
  if (p95 > 2.5) notes.push('The pattern does not line up closely enough.')
  if (seams > 1.12) notes.push('Joins may be visible.')
  return {
    image: u.img,
    report: { kind: 'repeat', stripesRun: null, repeat: { across: u.across, up: u.up }, colour, alignment: { typical, p95, worst, original: typical, points: errors.length, lost: 0 }, seams, sharpness: 1, reuse: u.pieces / u.used, enlarged: f, patches: u.pieces, status: 'NEEDS REVIEW', notes },
  }
}

/** Most a swatch may grow to match its card. shortcut: beyond this the same yarns come back too often, raise it if a card ever needs more. */
const MOST = 3

export function makeCatalogImage(req: CatalogRequest): { image: Img; report: Report } {
  if (req.folded) return fromFolded(req)
  const say = req.onProgress ?? (() => {}), notes: string[] = []
  let { photo, quad, width, height } = req, spots = req.spots ?? []
  // Work close to the size that will be delivered: a 12-megapixel photo gains nothing for a 1000 px picture.
  const pad = 12, xs = quad.map(p => p.x), ys = quad.map(p => p.y)
  const x0 = Math.max(0, Math.floor(Math.min(...xs) - pad)), y0 = Math.max(0, Math.floor(Math.min(...ys) - pad)), x1 = Math.min(photo.w, Math.ceil(Math.max(...xs) + pad)), y1 = Math.min(photo.h, Math.ceil(Math.max(...ys) + pad))
  if (x1 - x0 < 60 || y1 - y0 < 60) throw new Error('The marked fabric is too small. Mark a bigger area.')
  photo = crop(photo, x0, y0, x1 - x0, y1 - y0)
  const size = flatSize(quad), alone = ownSpan(quad, width / height)
  // A card a little too small for this size is extended rather than enlarged, every shade alike.
  const card = req.span && req.span < width && width <= 1.25 * req.span ? width : req.span, wanted = card && card > 1.05 * alone ? Math.min(card, MOST * alone) : 0
  // Matching a card means weaving up to four times the area, so that is done nearer to the final size.
  const f = Math.min(1, Math.max((1.7 * width) / size.w, (1.7 * height) / size.h), wanted ? (1.25 * width) / wanted : 1)
  if (f < 1) photo = resize(photo, Math.round(photo.w * f), Math.round(photo.h * f))
  const fx = photo.w / (x1 - x0), fy = photo.h / (y1 - y0)
  quad = quad.map(p => ({ x: (p.x - x0) * fx, y: (p.y - y0) * fy })) as Quad
  spots = spots.map(s => ({ x: (s.x - x0) * fx, y: (s.y - y0) * fy, r: s.r * fx }))
  let lin = mapImg(photo, toLinear)
  hideSpots(lin, quad, spots)

  say('Reading the weave', 0.05)
  let look = firstLook(lin, quad), found = classify(look)
  if (found.kind === 'stripes') {
    // A strip of paper along one side of plain cloth looks like a stripe: without the outer tenth it is gone.
    const x = Math.round(look.w / 10), y = Math.round(look.h / 10), inside = classify(crop(look, x, y, look.w - 2 * x, look.h - 2 * y))
    if (inside.kind === 'plain') found = inside
  }
  const across = found.kind === 'stripes' && found.across
  if (across) {
    // Sideways stripes: turn the picture on its side, do the same work, turn it back.
    lin = transpose(lin); quad = [quad[0], quad[3], quad[2], quad[1]].map(p => ({ x: p.y, y: p.x })) as Quad
    spots = spots.map(s => ({ x: s.y, y: s.x, r: s.r })); [width, height] = [height, width]
    look = transpose(look); found = { ...found, across: false }
  }
  // A one-colour cloth whose pattern comes round only along its long side is extended as cloth: cropping it would enlarge the weave.
  const oneWay = found.repeat?.basis.length === 1 && !isPrint(found.measures) && (found.repeat.up ? look.w / look.h < width / height : look.w / look.h > width / height)
  // The same when it must grow both ways to match its card.
  const partly = oneWay || (found.repeat?.basis.length === 1 && !isPrint(found.measures) && wanted > 0)
  if (partly) found = { ...found, kind: 'plain', repeat: null }
  const { kind, repeat } = found
  say('Straightening', 0.15)
  const camera = kind === 'stripes' ? cameraTilt(lin, quad) : null
  const flat = straighten(lin, quad, spots, kind, repeat, camera?.tilt), ref = flat.img

  // Specks the person did not mark are cleaned like those they did, or they would be copied over and over. Only on plain
  // cloth and full repeats, where the clean copy shows the same place of the design: on a print or stripes, a rare colour is part of it.
  const copies = kind === 'plain' || (repeat?.basis.length === 2 && repeat.basis.every(s => Math.max(Math.abs(s.x), Math.abs(s.y)) < 0.85 * Math.min(ref.w, ref.h))), marked = flat.bad.slice()
  // The doubtful ones only on a repeat: plain cloth is grown in long strips, and each spot rules out all it touches.
  let specks = copies ? findSpecks(ref).filter(s => !s.doubtful || repeat) : []
  const clean = () => { flat.bad.set(marked); for (const s of specks) for (let y = Math.max(0, Math.floor(s.y - s.r)); y <= Math.min(ref.h - 1, s.y + s.r); y++) for (let x = Math.max(0, Math.floor(s.x - s.r)); x <= Math.min(ref.w - 1, s.x + s.r); x++) if (Math.hypot(x - s.x, y - s.y) <= s.r) flat.bad[y * ref.w + x] = 1 }
  clean()

  // The canvas: extend the shorter side, or both to match the card.
  const ratio = width / height
  // Stripes keep every column, so a narrow striped swatch cannot be widened to match its card.
  const span = wanted * f * (across ? ratio : 1)
  let cw = kind === 'stripes' ? ref.w : Math.max(Math.round(span), ref.w / ref.h >= ratio ? ref.w : Math.round(ref.h * ratio)), ch = Math.round(cw / ratio)
  let cropped = kind === 'print'
  const plainCrop = () => { cw = Math.min(ref.w, Math.floor(ref.h * ratio)); ch = Math.min(ref.h, Math.round(cw / ratio)) } // a real crop, never a guess
  if (repeat?.basis.length === 1) {
    // The photo shows the pattern coming round in one direction only: grow that way, crop the other.
    if (repeat.up) { cw = ref.w; ch = Math.round(cw / ratio) } else { ch = ref.h; cw = Math.round(ch * ratio) }
    notes.push(`The photo shows a full repeat ${repeat.up ? 'up and down' : 'across'} only, so the picture was extended only that way.`)
  } else if (cropped) plainCrop()
  else if (!wanted && kind !== 'stripes' && width > cw && width <= cw * (repeat ? 2 : 1.25)) { cw = width; ch = height }
  const centres = mainColours(ref)
  const band = Math.max(16, Math.round(Math.min(ref.h, ch) / 4)), own = kind === 'stripes' ? summary(stripeErrors(ref, ref, band)) : repeat ? summary(repeatErrors(ref, repeat)) : null

  let best: { q: Quilt; score: number; part: Pick<Report, 'colour' | 'alignment' | 'seams' | 'sharpness'> } | null = null
  const weave = (n: number) => plans(kind, repeat?.basis ?? null, ref.w, ref.h, n).forEach((plan, i) => {
    const enlarged = width / cw
    say(`Weaving version ${i + 1} of ${n}`, 0.3 + (0.6 * i) / n)
    const q = quilt(ref, flat.bad, cw, ch, plan), after = groupColours(q.img, centres)
    const errors = kind === 'stripes' ? stripeErrors(q.img, ref, band) : repeat ? repeatErrors(q.img, repeat) : null, s = errors && summary(errors)
    const colour = { overall: deltaE2000(before[0].lab, after[0].lab), groups: centres.map((_, k) => ({ share: after[k + 1].share, difference: deltaE2000(before[k + 1].lab, after[k + 1].lab) })).filter(g => g.share > 0.03) }
    const part = {
      colour, seams: seamsOf(q.img, q.seam), sharpness: q.sharpness,
      alignment: s && own && { typical: s.typical * enlarged, p95: s.p95 * enlarged, worst: s.worst * enlarged, original: own.typical * enlarged, points: errors!.length, lost: s.lost },
    }
    const score = (s ? s.typical + 0.3 * s.p95 : 0) + 6 * Math.max(0, part.seams - 1) + 4 * Math.abs(part.sharpness - 1) + 0.25 * q.reuse + 50 * q.gaps + Math.max(colour.overall, ...colour.groups.map(g => g.difference)) * 0.5 + 5 * q.unhealed
    if (!best || score < best.score) best = { q, score, part }
  })
  // A crop shows only part of the pattern, so its colours are compared with that same part.
  const share = () => (cw <= ref.w && ch <= ref.h ? groupColours(crop(flat.raw, 0, 0, cw, ch), centres) : groupColours(flat.raw, centres, flat.bad))
  let before = share()
  weave(cropped ? 1 : req.versions ?? (wanted ? 2 : 4))
  // Too little clean cloth left without the doubtful specks: then only the sure ones go.
  if ((best!.q.gaps || best!.q.unhealed) && specks.some(s => s.doubtful)) { specks = specks.filter(s => !s.doubtful); clean(); before = share(); best = null; weave(req.versions ?? (wanted ? 2 : 4)) }
  if (best!.q.gaps) { cropped = true; plainCrop(); before = share(); best = null; weave(1) }
  const enlarged = width / cw
  const { q, part } = best!, motifs = kind === 'plain' && (partly || faintShapes(look)), hints = notes.length + (kind === 'plain' && !motifs ? 1 : 0)

  say('Finishing', 0.95)
  const worstColour = Math.max(part.colour.overall, ...part.colour.groups.map(g => g.difference))
  if (cropped) notes.push(repeat ? 'The photo does not show every part of the repeat, so this is a plain crop of the photo and the fabric looks bigger than it is. Photograph a bigger piece.' : 'Large shapes were found but no full repeat, or the fabric is not lying flat, so this is a plain crop of the photo and the fabric looks bigger than it is. Photograph a bigger, flat piece.')
  if (kind === 'plain') notes.push(motifs ? 'Faint large shapes were seen but no full repeat, so a motif may be broken. Compare closely, or photograph a bigger piece.' : 'No repeating pattern was found. If this fabric has one, check the picture closely.')
  if (worstColour > 2) notes.push('A colour moved more than allowed from the photo.')
  if (part.alignment && (part.alignment.p95 > clamp(2.5 * part.alignment.original, 2.5, 4) || part.alignment.lost > part.alignment.points * 0.02)) notes.push('The pattern does not line up closely enough.')
  // `squared` leaves a step off its axis only when it is too far off to be straightened away.
  const slope = Math.max(0, ...(repeat?.steps ?? []).map(s => Math.min(Math.abs(s.x), Math.abs(s.y)) / Math.max(Math.abs(s.x), Math.abs(s.y))).filter(v => v < 0.12))
  if (slope) notes.push(`The pattern runs ${(100 * slope).toFixed(1)}% off level, as in the photo. If the real fabric is level, line the corners up with the pattern and make it again.`)
  if (part.seams > 1.12) notes.push('Joins may be visible.')
  if (Math.abs(part.sharpness - 1) > 0.08) notes.push('The extension is not as sharp as the original.')
  if (q.unhealed) notes.push('A marked stain or part of the picture could not be filled with clean fabric.')
  if (kind !== 'print') {
    const turned = { top: 'left', left: 'top', right: 'bottom', bottom: 'right' } as const, sides = dirtySides(ref, kind, repeat).map(s => (across ? turned[s] : s))
    if (sides.length) notes.push(`Paper, a cut edge or a shadow may show along the ${sides.join(' and ')}. Move those corners inwards and make it again.`)
  }
  const failed = notes.length > hints
  if (specks.length) notes.push('Small spots that looked like marks were cleaned with fabric from the same swatch. Some may have been ordinary threads. Compare with the photo.')
  if (camera && !camera.repeats) notes.push('The stripe sequence does not come round again in this photo, so the picture may not show all of it.')
  const bigger = (Math.max(req.span ?? 0, card ?? 0) * f * (across ? ratio : 1)) / cw
  if (bigger > 1.05) notes.push(`This swatch could not be extended enough to match its card: the weave looks ${bigger.toFixed(1)} times bigger than on the widest swatch.`)
  if (enlarged > 1.1) notes.push(`The photo is too small for this size: it was enlarged ${enlarged.toFixed(1)} times.`)
  let image = resize(q.img, width, height)
  if (across) image = transpose(image)
  return {
    image,
    report: {
      kind, stripesRun: kind === 'stripes' ? (across ? 'across' : 'up') : null, ...part, reuse: q.reuse, patches: q.patches, enlarged: enlarged * f, notes,
      repeat: repeat && { across: repeat.across, up: repeat.up },
      status: failed ? 'NEEDS REVIEW' : enlarged > 1.1 ? 'LOW RESOLUTION' : 'PASS',
    },
  }
}

/** Canvas or sharp bytes (RGB or RGBA) to an Img. */
export function fromBytes(data: ArrayLike<number>, w: number, h: number, channels: 3 | 4): Img {
  const o = makeImg(w, h, 3)
  for (let i = 0; i < w * h; i++) for (let k = 0; k < 3; k++) o.d[i * 3 + k] = data[i * channels + k]
  return o
}
