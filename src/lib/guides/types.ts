// A working guide is plain data: sections, each made of a few kinds of block. One component draws them all
// (src/components/guides/GuideView.tsx), so the Lead and Order guides cannot drift apart in look.
//
// The pictures and the PDF are NOT in this repository (it is public). They live in the private `order-files` bucket
// under `guides/<key>/` and are reached only through /api/guides/<key>, after the module-entry check.

export type GuideKey = 'lead' | 'order'

/** A screenshot. `w` and `h` are its real pixel size, so the page reserves the room before the file arrives. */
export type GuidePicture = { file: string; alt: string; w: number; h: number }

export type GuideTone = 'pending' | 'working' | 'waiting' | 'blocked' | 'completed'

export type GuideCard = {
  title: string
  text: string
  /** A small label under the text (a time of day, "Skipped at 40% or more"). */
  tag?: string
  /** Draws the title as a status pill in the app's own status colours. */
  tone?: GuideTone
  /** The card that carries the point of the slide. */
  highlight?: boolean
}

export type GuideCompareSide = { label: string; picture: GuidePicture; lines: string[] }

export type GuideBlock =
  | { kind: 'points'; items: { lead?: string; text: string }[]; numbered?: boolean; heading?: string }
  | { kind: 'cards'; items: GuideCard[]; numbered?: boolean }
  | { kind: 'table'; head: string[]; rows: string[][] }
  | { kind: 'compare'; old: GuideCompareSide; now: GuideCompareSide }
  | { kind: 'example'; good: string; poor: string }
  | { kind: 'text'; text: string }
  | { kind: 'callout'; text: string }
  | { kind: 'statement'; text: string; sub: string }
  | { kind: 'bignum'; value: string }

export type GuideSection = {
  id: string
  eyebrow: string
  title: string
  /** The screenshot of the section. Beside the blocks on a wide screen, above them on a phone, unless `top`. */
  picture?: GuidePicture & { note?: string; top?: boolean }
  blocks: GuideBlock[]
}

export type Guide = {
  key: GuideKey
  /** The Sales or Orders module that owns the guide: its entry rule is the guide's access rule. */
  module: 'sales' | 'orders'
  title: string
  tagline: string
  audience: string
  /** The file name the browser saves the PDF under. */
  pdfName: string
  sections: GuideSection[]
  /** The line under the last section. */
  closing: string
}
