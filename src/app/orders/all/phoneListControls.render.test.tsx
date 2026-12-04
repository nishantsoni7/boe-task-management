// Confirmed Orders on a phone (owner, 2026-11-04, "Option A: compact list"):
// the status chips, the one Filter button and its sheet, and how the page wires
// them to the same URL state as the desktop controls. The pieces are the shared
// phone filter set (components/ui/PhoneFilters.tsx) with Orders' own names.

import { test, describe } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { renderToStaticMarkup } from 'react-dom/server'
import { PhoneChips, PhoneFilterSheet, showResultsLabel } from '@/components/ui/PhoneFilters'

const text = (html: string) => html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim()
const noop = () => {}

describe('the status chips', () => {
  const html = renderToStaticMarkup(
    <PhoneChips
      label="Order status"
      rowClassName="orders-phone-chips"
      active="running"
      onSelect={noop}
      chips={[
        { key: 'running', label: 'Running', tone: 'partial', count: 13 },
        { key: 'on_hold', label: 'On Hold', tone: 'zero', count: 0 },
        { key: 'all', label: 'All orders', tone: 'neutral', count: null },
      ]}
    />,
  )

  test('one button per status, in the order given, with its count', () => {
    assert.ok(html.startsWith('<div class="orders-phone-chips" role="group" aria-label="Order status">'))
    assert.equal(text(html), 'Running 13 On Hold 0 All orders —')
    assert.equal((html.match(/<button/g) ?? []).length, 3)
  })

  test('the pressed chip is the one shown, and a zero count is faded', () => {
    assert.equal((html.match(/aria-pressed="true"/g) ?? []).length, 1)
    assert.ok(html.indexOf('aria-pressed="true"') < html.indexOf('Running'))
    assert.equal((html.match(/is-zero/g) ?? []).length, 1, 'only On Hold 0; a count not read yet is not zero')
  })
})

const ORDERS = ['order', 'orders'] as const
const groups = [
  { id: 'person', label: 'Sales person', value: 'all', onChange: noop, options: [{ value: 'all', label: 'Anyone' }, { value: 'u1', label: 'Meera' }] },
  { id: 'sort', label: 'Sort', value: 'number_desc', onChange: noop, options: [{ value: 'number_desc', label: 'Project code high–low' }] },
]
const sheet = (activeCount: number, resultCount: number, initiallyOpen = false) => renderToStaticMarkup(
  <PhoneFilterSheet title="Filter and sort" activeCount={activeCount} applyLabel={showResultsLabel(resultCount, ORDERS)} onClearAll={noop} groups={groups} initiallyOpen={initiallyOpen} />,
)

describe('the Filter button and its sheet', () => {
  test('closed: one button, no badge when nothing is set', () => {
    const html = sheet(0, 13)
    assert.equal(text(html), 'Filter')
    assert.equal(html.includes('orders-phone-filter-badge'), false)
    assert.equal(html.includes('role="dialog"'), false)
  })

  test('a badge says how many filters are set', () => {
    const html = sheet(2, 4)
    assert.ok(html.includes('orders-phone-filter-badge'))
    assert.ok(html.includes('aria-label="Filter and sort, 2 set"'))
  })

  test('open: every group, the chosen option pressed, Clear all, and the live count', () => {
    const html = sheet(0, 13, true)
    assert.ok(html.includes('role="dialog"'))
    for (const word of ['Sales person', 'Anyone', 'Meera', 'Sort', 'Clear all', 'Show 13 orders']) assert.ok(text(html).includes(word), word)
    assert.equal((html.match(/aria-pressed="true"/g) ?? []).length, 2, 'one per group')
  })

  test('the count reads as words', () => {
    assert.equal(showResultsLabel(1, ORDERS), 'Show 1 order')
    assert.equal(showResultsLabel(0, ORDERS), 'Show 0 orders')
  })
})

describe('the page wires the phone controls to the desktop state', () => {
  const page = readFileSync('src/app/orders/all/page.tsx', 'utf8')
  const css = (readFileSync('src/app/globals.css', 'utf8') + readFileSync('src/app/orders/orders.css', 'utf8'))

  test('Running first and All orders last on a phone', () => {
    assert.ok(page.includes("const PHONE_STATUS_ORDER: StatusFilter[] = ['running', 'on_hold', 'ready_for_dispatch', 'dispatched', 'cancelled', 'all']"))
  })

  test('the chips and the cards select with the same setter and the same counts', () => {
    assert.equal((page.match(/onSelect=\{setStatusTab\}/g) ?? []).length, 2)
    assert.ok(page.includes('count: statusCount(c.key)'))
    assert.ok(page.includes('count: statusCount(key)'))
  })

  test('the sheet uses the desktop setters, and Clear all leaves the status and the search alone', () => {
    for (const setter of ['onChange: setAssignee', 'v => setDateFilter(v as DateFilter)', 'onChange: setSource', 'v => setSortKey(v as SortKey)']) {
      assert.ok(page.includes(setter), setter)
    }
    assert.ok(page.includes("onClearAll={() => setListState({ assignee: '', source: '', date: 'all', sort: 'number_desc' })}"))
  })

  test('the phone row is three lines and has no Sales person', () => {
    const cards = page.slice(page.indexOf('<ul className="orders-list-cards"'), page.indexOf('</ul>'))
    const card = cards.slice(cards.indexOf("className={`orders-list-card${"))
    const order = ['orders-list-card-top', 'orders-list-card-line', 'orders-list-card-status']
    order.reduce((at, cls) => { const next = card.indexOf(cls); assert.ok(next > at, cls); return next }, -1)
    assert.equal(card.includes('assigned_to_name'), false)
  })

  test('CSS shows one set of controls: the desktop set is hidden on a phone, the phone set everywhere else', () => {
    assert.ok(css.includes('.orders-desktop-controls, .orders-desktop-viewbar { display: none; }'))
    assert.ok(/\.orders-phone-chips,\r?\n\.orders-phone-tools,\r?\n\.orders-phone-summary \{ display: none; \}/.test(css))
  })

  test('the page names its own chips and sheet', () => {
    assert.ok(page.includes('label="Order status"') && page.includes('rowClassName="orders-phone-chips"'))
    assert.ok(page.includes('title="Filter and sort"'))
    assert.ok(page.includes("applyLabel={showResultsLabel(visible.length, ['order', 'orders'])}"))
  })

  test('only this page asks for the compact header', () => {
    assert.ok(page.includes('phoneSubtitle={phoneSubtitle}'))
  })
})
