import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { renderToStaticMarkup } from 'react-dom/server'
import '@/lib/testing/cssModuleStub'
import { TaughtPrice } from './TaughtPrice'
import type { Library, TaughtCase } from '@/lib/pricing/training/match'

const CHAIR: TaughtCase = { id: 'a', case_no: 12, name: 'Arm chair, cane back', variant: null, image_path: 'u/p.jpg', total: 5500, wood: 'Sheesham', wood_amount: 2300, in_wood: { teak: 7800 } }
const lib = (c: TaughtCase): Library => ({ cases: [c], woods: ['Sheesham', 'Teak'] })
const html = (o: { note?: string; editable?: boolean; material?: string; c?: TaughtCase; price?: number | null }) => renderToStaticMarkup(
  <TaughtPrice library={lib(o.c ?? CHAIR)} photo={p => `https://img.example/${p}`} line={{ name: 'Chair C - 1', material: o.material }} note={o.note ?? ''}
    price={o.price ?? null} editable={o.editable ?? true} onNote={() => {}} onUse={() => {}} />)

describe('taught price on a quotation line', () => {
  it('offers the pick while nothing is picked, and nothing at all on a line that cannot be edited', () => {
    assert.ok(html({}).includes('Pick a taught product'))
    assert.equal(html({ editable: false }), '')
  })

  it('shows the picked case with its photo and price, in the line wood when there is one', () => {
    const h = html({ note: 'x [Taught case #12]', material: 'Teak wood' })
    assert.ok(h.includes('https://img.example/u/p.jpg') && h.includes('#12 Arm chair, cane back'))
    assert.ok(h.includes('7,800') && h.includes('in Teak') && h.includes('taught at') && h.includes('5,500'))
    assert.ok(h.includes('>Use<') && h.includes('>Change<') && h.includes('>Remove<'))
    assert.ok(!html({ note: '[Taught case #12]', price: 5500 }).includes('>Use<'), 'no Use when the line already has that price')
  })

  it('warns when the line has fewer pieces than the taught price is for', () => {
    const at = (qty: number | undefined, moq: number | null) => renderToStaticMarkup(
      <TaughtPrice library={lib({ ...CHAIR, moq })} photo={p => p} line={{ name: 'Chair C - 1' }} note="[Taught case #12]" price={null} qty={qty} editable onNote={() => {}} onUse={() => {}} />)
    assert.ok(at(12, 50).includes('This price is for 50 pieces or more.') && at(12, 50).includes('This line has 12.'))
    for (const h of [at(50, 50), at(80, 50), at(12, null), at(undefined, 50), at(0, 50)]) assert.ok(!h.includes('pieces or more.'))
  })

  it('shows a figure that is not a per-piece selling price, but never offers Use for it', () => {
    const at = (c: Partial<TaughtCase>) => renderToStaticMarkup(
      <TaughtPrice library={lib({ ...CHAIR, ...c })} photo={p => p} line={{ name: 'Chair C - 1' }} note="[Taught case #12]" price={null} editable onNote={() => {}} onUse={() => {}} />)
    const set = at({ per_set: 2 })
    assert.ok(set.includes('5,500'), 'the figure is still shown: reading it helps')
    assert.ok(set.includes('the price of a set of 2'), 'and it says what the figure is')
    assert.ok(!set.includes('>Use<'), 'a set price must never fill a line')
    const cost = at({ price_level: 'cost' })
    assert.ok(!cost.includes('>Use<') && cost.includes('a factory cost'))
    assert.ok(!at({ price_level: 'mrp' }).includes('>Use<'))
    // An ordinary per-piece selling price is untouched, and so is an older library that sends neither key.
    for (const c of [{ per_set: null, price_level: 'selling' }, { per_set: 1 }, {}]) assert.ok(at(c).includes('>Use<'), JSON.stringify(c))
  })

  it('passes the server\'s warnings about size and uncounted parts on to whoever is quoting', () => {
    const at = (warn: string[] | undefined) => renderToStaticMarkup(
      <TaughtPrice library={lib(CHAIR)} photo={p => p} line={{ name: 'Chair C - 1' }} note="[Taught case #12]" price={null} editable onNote={() => {}} onUse={() => {}}
        rework={{ key: 'k', caseNo: 12, taught: 5500, price: 5900, sized: false, wood: 'Sheesham', warn }} />)
    assert.ok(at(['Priced at the size it was taught (20 × 21 × 33 in), not at this line: no part of this product is priced by area.']).includes('not at this line'))
    assert.ok(at(['Back weaving could not be worked out, so it adds nothing to this price.']).includes('adds nothing'))
    assert.ok(!at([]).includes('adds nothing'))
    assert.ok(!at(undefined).includes('adds nothing'), 'a tab open across the deploy gets no warnings and must still render')
  })

  it('shows what the price is made of only when the database sent the elements', () => {
    assert.ok(!html({ note: '[Taught case #12]' }).includes('What it is made of'))
    const withLines = { ...CHAIR, lines: [{ element: 'Margin', kind: 'margin', amount: 900, material: null }] }
    assert.ok(html({ note: '[Taught case #12]', c: withLines }).includes('What it is made of'))
  })

  it('offers Edit only when the builder gives a way to open the case, on a line that can be edited, for a case that is submitted', () => {
    const at = (o: { note: string; editable?: boolean; onEdit?: (id: string) => void }) => renderToStaticMarkup(
      <TaughtPrice library={lib(CHAIR)} photo={p => p} line={{ name: 'Chair C - 1' }} note={o.note} price={null} editable={o.editable ?? true} onNote={() => {}} onUse={() => {}} onEdit={o.onEdit} />)
    assert.ok(at({ note: '[Taught case #12]', onEdit: () => {} }).includes('>Edit<'))
    assert.ok(!html({ note: '[Taught case #12]' }).includes('>Edit<'), 'people who may not teach')
    assert.ok(!at({ note: '[Taught case #12]', editable: false, onEdit: () => {} }).includes('>Edit<'), 'a quotation that cannot be edited')
    assert.ok(!at({ note: '[Taught case #99]', onEdit: () => {} }).includes('>Edit<'), 'a case that is not submitted right now')
    assert.ok(!at({ note: '', onEdit: () => {} }).includes('>Edit<'), 'nothing picked')
  })

  it('shows an adjusted price and what is different, and offers "This one is different" only once the elements arrive', () => {
    assert.ok(!html({ note: '[Taught case #12]' }).includes('This one is different'))
    const parts = { ...CHAIR, parts: [{ element: 'Back weaving', kind: 'material', amount: 1000 }] }
    const h = html({ note: '[Taught case #12; without Back weaving; without Cane seat]', c: parts })
    assert.ok(h.includes('Taught price, adjusted') && h.includes('4,500') && h.includes('without Back weaving'))
    assert.ok(h.includes('no longer taught, so not counted: Cane seat') && h.includes('This one is different'))
    assert.ok(!html({ note: '[Taught case #12]', c: parts, editable: false }).includes('This one is different'))
  })

  it('asks why when the price typed is more than 5% from the taught price, and shows the reason once given', () => {
    assert.ok(!html({ note: '[Taught case #12]', price: 5400 }).includes('the taught price.'), 'close enough: no question')
    const ask = html({ note: '[Taught case #12]', price: 4840 })
    assert.ok(ask.includes('660') && ask.includes('(12%) below the taught price.') && ask.includes('Why?') && ask.includes('Quantity discount'))
    const told = html({ note: '[Taught case #12; why Client relationship]', price: 4840 })
    assert.ok(told.includes('Reason: <b>Client relationship</b>') && told.includes('Change reason') && !told.includes('Why?'))
    assert.ok(html({ note: '[Taught case #12]', price: 6050, editable: false }).includes('(10%) above the taught price. No reason given.'))
  })

  it('says so when the picked case is no longer submitted', () => {
    assert.ok(html({ note: '[Taught case #99]' }).includes('Taught product #99 has no submitted price right now'))
  })
})
