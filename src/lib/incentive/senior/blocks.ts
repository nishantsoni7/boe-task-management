/**
 * A private page made of plain blocks (rows, steps, cards, tables), for a person whose scheme is not the senior one: the
 * same store, sharing, lock and history as a structure page, but nothing is worked out here. Every word and figure is
 * in the stored page, already calculated, so this file only checks the shape and refuses one that does not fit.
 */
import type { SectionId } from './page'
import { SeniorRulesError } from './rules'

export const BLOCKS_LAYOUT = 'blocks'

export type BlockRow = { k: string; text: string }
export type BlockCard = { label: string; value: string; sub: string; gold: boolean }
export type Block =
  | { type: 'rows'; title: string; rows: BlockRow[] }
  | { type: 'steps'; steps: { title: string; text: string }[] }
  | { type: 'cards'; cards: BlockCard[] }
  | { type: 'box'; title: string; text: string; points: string[] }
  | { type: 'timeline'; parts: { label: string; text: string }[] }
  /** mark: the column to colour, or null. foot: a last line in bold, or null. */
  | { type: 'table'; title: string; note: string; heads: string[]; rows: string[][]; foot: string[] | null; mark: number | null }
export type BlockSection = { id: string; label: string; title: string; heart: string; art: SectionId | null; blocks: Block[] }
export type BlocksPage = {
  layout: typeof BLOCKS_LAYOUT
  header: { eyebrow: string; title: string; lead: string; sign: string }
  cards: BlockCard[]
  sections: BlockSection[]
  invite: { title: string; paras: string[]; sign: string } | null
  welcome: string | null
  footer: string
}

const ART: readonly string[] = ['works', 'earn', 'bonus', 'expect', 'pods', 'growth', 'changes'] satisfies SectionId[]

const fail = (m: string): never => { throw new SeniorRulesError(m) }
const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)
const obj = (v: unknown, where: string) => (isObj(v) ? v : fail(`${where} is missing`))
const list = <T>(v: unknown, where: string, max: number, each: (x: unknown, where: string) => T): T[] =>
  (Array.isArray(v) && v.length > 0 && v.length <= max ? v.map((x, i) => each(x, `${where} ${i + 1}`)) : fail(`${where} must be a list of 1 to ${max}`))
const word = (v: unknown, where: string): string => (typeof v === 'string' && v.trim() ? v.trim() : fail(`${where} must be some words`))
const opt = (v: unknown, where: string): string => (v == null ? '' : word(v, where))

const row = (v: unknown, w: string): BlockRow => { const r = obj(v, w); return { k: word(r.k, `${w} name`), text: word(r.text, `${w} text`) } }
const card = (v: unknown, w: string): BlockCard => { const c = obj(v, w); return { label: word(c.label, `${w} label`), value: word(c.value, `${w} value`), sub: opt(c.sub, `${w} note`), gold: c.gold === true } }

function block(v: unknown, w: string): Block {
  const b = obj(v, w)
  switch (b.type) {
    case 'rows': return { type: 'rows', title: opt(b.title, `${w} title`), rows: list(b.rows, `${w} row`, 20, row) }
    case 'steps': return { type: 'steps', steps: list(b.steps, `${w} step`, 8, (x, at) => { const s = obj(x, at); return { title: word(s.title, `${at} title`), text: word(s.text, `${at} text`) } }) }
    case 'cards': return { type: 'cards', cards: list(b.cards, `${w} card`, 8, card) }
    case 'box': return { type: 'box', title: word(b.title, `${w} title`), text: word(b.text, `${w} text`), points: b.points == null ? [] : list(b.points, `${w} point`, 10, word) }
    case 'timeline': return { type: 'timeline', parts: list(b.parts, `${w} part`, 5, (x, at) => { const s = obj(x, at); return { label: word(s.label, `${at} label`), text: word(s.text, `${at} text`) } }) }
    case 'table': {
      const heads = list(b.heads, `${w} heading`, 10, word)
      const cells = (x: unknown, at: string) => { const r = list(x, at, 10, word); return r.length === heads.length ? r : fail(`${at} does not have one cell for each heading`) }
      return {
        type: 'table', title: word(b.title, `${w} title`), note: opt(b.note, `${w} note`), heads, rows: list(b.rows, `${w} line`, 20, cells),
        foot: b.foot == null ? null : cells(b.foot, `${w} last line`),
        mark: typeof b.mark === 'number' && heads[b.mark] !== undefined ? b.mark : null,
      }
    }
    default: return fail(`${w} is a kind of block this page does not know`)
  }
}

export const isBlocksPage = (payload: unknown): boolean => isObj(payload) && payload.layout === BLOCKS_LAYOUT

/** Parse a stored page of blocks. Throws SeniorRulesError, with a sentence the owner can act on. */
export function parseBlocksPage(payload: unknown): BlocksPage {
  const p = obj(payload, 'The page')
  const h = obj(p.header, 'the header')
  const sections = list(p.sections, 'section', 15, (v, w): BlockSection => {
    const s = obj(v, w)
    const id = word(s.id, `${w} id`)
    if (!/^[a-z]{1,20}$/.test(id) || id === 'top') fail(`${w} id must be one small word`)
    return {
      id, label: word(s.label, `${w} label`), title: word(s.title, `${w} title`), heart: opt(s.heart, `${w} line`),
      art: ART.includes(s.art as string) ? s.art as SectionId : null, blocks: list(s.blocks, `${w} block`, 10, block),
    }
  })
  if (new Set(sections.map(s => s.id)).size !== sections.length) fail('two sections have the same id')
  const i = p.invite == null ? null : obj(p.invite, 'the invitation')
  return {
    layout: BLOCKS_LAYOUT,
    header: { eyebrow: opt(h.eyebrow, 'the eyebrow'), title: word(h.title, 'the title'), lead: opt(h.lead, 'the lead'), sign: opt(h.sign, 'the sign-off') },
    cards: list(p.cards, 'headline card', 8, card),
    sections,
    invite: i && { title: word(i.title, 'the invitation title'), paras: list(i.paras, 'invitation paragraph', 8, word), sign: opt(i.sign, 'the invitation sign-off') },
    welcome: p.welcome == null ? null : word(p.welcome, 'the welcome line'),
    footer: opt(p.footer, 'the footer'),
  }
}

/** Every headline figure and rule by name, and each table as one text, so two copies can be compared. */
export function blocksFacts(p: BlocksPage): Map<string, { text: string; table: boolean }> {
  const out = new Map<string, { text: string; table: boolean }>()
  const cards = (at: string, cs: BlockCard[]) => cs.forEach(c => out.set(`${at}${c.label}`, { text: c.sub ? `${c.value} (${c.sub})` : c.value, table: false }))
  cards('', p.cards)
  for (const s of p.sections) {
    for (const b of s.blocks) {
      const at = `${s.label}: `
      if (b.type === 'rows') b.rows.forEach(r => out.set(at + r.k, { text: r.text, table: false }))
      else if (b.type === 'steps') b.steps.forEach(x => out.set(at + x.title, { text: x.text, table: false }))
      else if (b.type === 'cards') cards(at, b.cards)
      else if (b.type === 'box') out.set(at + b.title, { text: [b.text, ...b.points].join(' '), table: false })
      else if (b.type === 'timeline') b.parts.forEach(x => out.set(at + x.label, { text: x.text, table: false }))
      else out.set(at + b.title, { text: JSON.stringify([b.note, b.heads, b.rows, b.foot]), table: true })
    }
  }
  return out
}
