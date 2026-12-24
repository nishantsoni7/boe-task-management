// A private page made of blocks: the shape check, the comparison of two copies, and that the senior rule set is never
// sent with one. Every figure and name below is made up.
import { describe, test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { isBlocksPage, parseBlocksPage } from './blocks'
import { offerChanges, offerModel } from './offerView'

const read = (p: string) => readFileSync(join(process.cwd(), p), 'utf8').replace(/\r/g, '')
const PAGE = {
  layout: 'blocks',
  header: { title: 'Example' },
  cards: [{ label: 'Salary', value: '₹10' }],
  sections: [
    { id: 'role', label: 'Role', title: 'Your role', blocks: [{ type: 'rows', rows: [{ k: 'Calls', text: 'Every day' }, { k: 'Notes', text: 'Every call' }] }] },
    { id: 'pay', label: 'Pay', title: 'Pay', blocks: [{ type: 'table', title: 'Rates', heads: ['Type', 'Rate'], rows: [['A', '3%']], mark: 1 }] },
  ],
}
const copy = (payload: object) => ({ title: 'T', payload, figures: null, rules: null })
const withBlock = (b: object) => ({ ...PAGE, sections: [{ id: 'x', label: 'X', title: 'X', blocks: [b] }] })

describe('a page of blocks', () => {
  test('is drawn without any rule set', () => {
    const m = offerModel(copy(PAGE))
    assert.ok(m && 'layout' in m)
    assert.equal(isBlocksPage({ months: [] }), false)
  })
  test('a page that does not fit is refused, never half drawn', () => {
    assert.equal(offerModel(copy({ ...PAGE, cards: [] })), null)
    assert.throws(() => parseBlocksPage(withBlock({ type: 'video' })), /kind of block/)
    assert.throws(() => parseBlocksPage(withBlock({ type: 'table', title: 'T', heads: ['A', 'B'], rows: [['1']] })), /one cell for each heading/)
    assert.throws(() => parseBlocksPage({ ...PAGE, sections: [PAGE.sections[0], PAGE.sections[0]] }), /same id/)
  })
})

describe('what changed between two copies', () => {
  test('the same copy changes nothing', () => assert.deepEqual(offerChanges(copy(PAGE), copy(PAGE)), []))
  test('a card, a rule and a table are each named', () => {
    const after = structuredClone(PAGE)
    after.cards[0].value = '₹12'
    after.sections[0] = { ...PAGE.sections[0], blocks: [{ type: 'rows', rows: [{ k: 'Calls', text: 'Twice a day' }, { k: 'Report', text: 'Weekly' }] }] }
    after.sections[1] = { ...PAGE.sections[1], blocks: [{ type: 'table', title: 'Rates', heads: ['Type', 'Rate'], rows: [['A', '4%']], mark: 1 }] }
    assert.deepEqual(offerChanges(copy(PAGE), copy(after)), [
      { label: 'Salary', from: '₹10', to: '₹12' },
      { label: 'Role: Calls', from: 'Every day', to: 'Twice a day' },
      { label: 'Role: Report', from: 'Not in the earlier offer', to: 'Weekly' },
      { label: 'Pay: Rates', from: 'The earlier table', to: 'A new table' },
      { label: 'Role: Notes', from: 'Every call', to: 'Taken out' },
    ])
  })
  test('the list never passes what the database keeps', () => {
    const many = (t: string) => ({ ...PAGE, sections: ['a', 'b', 'c', 'd'].map(id => ({ id, label: id, title: id, blocks: [{ type: 'rows', rows: Array.from({ length: 20 }, (_, i) => ({ k: `r${i}`, text: t })) }] })) })
    const out = offerChanges(copy(many('x')), copy(many('y')))
    assert.equal(out.length, 60)
    assert.equal(out[59].from, '21 more')
  })
})

describe('the senior rule set stays with the seniors', () => {
  const sql = read('supabase/migrations/20271063000000_incentive_offer_blocks_no_rules.sql')
  test('neither door sends it with a page of blocks', () => {
    assert.equal((sql.match(/->> 'layout' = 'blocks' then null else/g) ?? []).length, 3)
    assert.ok(!/'rules', (v_ver\.rules|public\.incentive_offer_rules\(\))/.test(sql))
  })
  test('nothing else in the two functions changed', () => {
    const old = read('supabase/migrations/20271060000000_incentive_final_offer.sql')
    const fns = sql.slice(sql.indexOf('create or replace'), sql.indexOf('do $check$'))
      .replace(/case when v_(?:ver|doc)\.payload ->> 'layout' = 'blocks' then null else (.+?) end([,)])/g, '$1$2')
    for (const f of fns.split(/(?=create or replace)/)) assert.ok(old.includes(f.trim()), f.slice(0, 80))
  })
})
