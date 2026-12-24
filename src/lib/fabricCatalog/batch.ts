// Many photos: the order of work, what is wrong with a code, and the names inside the ZIP. No DOM.
import { CODE_RE } from '@/lib/inventory/fabrics'
import { catalogFileName } from './files'

export type Status = 'reading' | 'waiting' | 'working' | 'done' | 'failed'

/** The photo to make next: one the person asked for again goes first. */
export const nextUp = <T extends { status: Status; urgent: boolean }>(items: readonly T[]): T | undefined =>
  items.find(x => x.status === 'waiting' && x.urgent) ?? items.find(x => x.status === 'waiting')

/** What is wrong with each code, by position; '' when it is fine. */
export function codeProblems(codes: readonly string[]): string[] {
  const upper = codes.map(c => c.trim().toUpperCase()), seen = new Map<string, number>()
  upper.forEach(c => seen.set(c, (seen.get(c) ?? 0) + 1))
  return upper.map(c => (!c ? 'Type the shade code.' : !CODE_RE.test(c) ? 'Letters, numbers, space, dot, dash or slash only.' : seen.get(c)! > 1 ? `${c} is in this list twice.` : ''))
}

/** Carries the numbering on: 007 then nothing becomes 007, 008, 009. Codes already typed stay. Null when there is nothing to fill. */
export function continueCodes(codes: readonly string[]): string[] | null {
  const taken = new Set(codes.map(c => c.trim().toUpperCase()).filter(Boolean)), out = [...codes]
  let filled = false
  for (let i = 1; i < out.length; i++) {
    const last = /^(.*?)(\d+)$/.exec(out[i - 1].trim())
    if (out[i].trim() || !last) continue
    let n = Number(last[2])
    do n++; while (taken.has(`${last[1]}${String(n).padStart(last[2].length, '0')}`.toUpperCase()))
    out[i] = `${last[1]}${String(n).padStart(last[2].length, '0')}`
    taken.add(out[i].toUpperCase()); filled = true
  }
  return filled ? out : null
}

/** File names for the ZIP. Two codes that end up with the same name ("7/B" and "7-B") must not overwrite each other. */
export function zipNames(fabric: string, codes: readonly string[]): string[] {
  const used = new Set<string>()
  return codes.map(code => {
    const name = catalogFileName(fabric, code)
    let out = name
    for (let n = 2; used.has(out); n++) out = name.replace(/\.jpg$/, `-${n}.jpg`)
    used.add(out)
    return out
  })
}

/** "about 4 min": how long the rest will take, from the ones already made. */
export function timeLeft(left: number, took: readonly number[]): string {
  const each = took.length ? took.reduce((a, b) => a + b, 0) / took.length : 30, s = left * each
  return s < 60 ? 'under a minute' : `about ${Math.round(s / 60)} min`
}
