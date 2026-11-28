/**
 * The working guides' data: the registry, the content and the rule that no picture or PDF is committed.
 *
 *   npx tsx --test src/lib/guides/guides.test.ts
 */

import { test, describe } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { GUIDES, GUIDE_PAGE, guidePictures, guidePdfStoragePath, isGuideKey } from './guides'
import { activeOrdersNav, pendingModuleTitle } from '@/lib/navigation/moduleNav'

const root = process.cwd()
const read = (p: string) => readFileSync(join(root, p), 'utf8').replace(/\r\n/g, '\n')

// The pictures each guide needs in storage (guides/<key>/<file>). Adding or renaming one here is the reminder to upload it.
const EXPECTED_PICTURES = {
  lead: ['clickup-leads.png', 'lead-board.png', 'lead-master.png', 'lead-myday.png', 'lead-popup-new.png', 'lead-popup.png', 'lead-status-menu.png', 'lead-team.png'],
  order: ['clickup-orders.png', 'order-add-payment.png', 'order-dashboard.png', 'order-drafts.png', 'order-list.png', 'order-page-mid.png', 'order-page-top.png', 'order-pi-mid.png', 'order-pi-top.png', 'order-upload.png'],
} as const

describe('the registry', () => {
  test('two guides, each owned by the module it explains', () => {
    assert.deepEqual(Object.keys(GUIDES).sort(), ['lead', 'order'])
    assert.equal(GUIDES.lead.module, 'sales')
    assert.equal(GUIDES.order.module, 'orders')
    assert.deepEqual(GUIDE_PAGE, { lead: '/sales/guide', order: '/orders/guide' })
    assert.ok(isGuideKey('lead') && isGuideKey('order'))
    assert.ok(!isGuideKey('finance') && !isGuideKey('') && !isGuideKey('../lead'))
  })

  test('the PDF is saved under the name people already know it by', () => {
    assert.equal(GUIDES.lead.pdfName, 'BOE One Lead Management Guide.pdf')
    assert.equal(GUIDES.order.pdfName, 'BOE One Order Management Guide.pdf')
    assert.equal(guidePdfStoragePath('lead'), 'guides/lead/guide.pdf')
    assert.equal(guidePdfStoragePath('order'), 'guides/order/guide.pdf')
  })
})

describe('the content', () => {
  for (const guide of Object.values(GUIDES)) {
    test(`${guide.key}: sections are complete and have their own anchors`, () => {
      assert.ok(guide.sections.length >= 14)
      const ids = guide.sections.map(s => s.id)
      assert.equal(new Set(ids).size, ids.length, 'section ids are unique')
      for (const s of guide.sections) {
        assert.match(s.id, /^[a-z0-9-]+$/)
        assert.ok(s.eyebrow.trim() && s.title.trim() && s.blocks.length > 0, `${s.id} has a title and content`)
        for (const b of s.blocks) {
          if (b.kind === 'points') assert.ok(b.items.length > 0 && b.items.every(i => (i.lead ?? '').trim() || i.text.trim()))
          if (b.kind === 'cards') assert.ok(b.items.length > 0 && b.items.every(c => c.title.trim() && c.text.trim()))
          if (b.kind === 'table') assert.ok(b.rows.length > 0 && b.rows.every(r => r.length === b.head.length), `${s.id}: every table row fills every column`)
        }
      }
    })

    test(`${guide.key}: the pictures are the ones the upload list names`, () => {
      const pics = guidePictures(guide)
      assert.deepEqual(pics.map(p => p.file).sort(), [...EXPECTED_PICTURES[guide.key]])
      for (const p of pics) {
        assert.match(p.file, /^[a-z0-9-]+\.png$/, 'a plain file name: it becomes part of a storage key')
        assert.ok(p.w > 0 && p.h > 0 && p.alt.trim())
      }
    })

    test(`${guide.key}: a picture used twice has one size`, () => {
      const sizes = new Map<string, string>()
      const note = (file: string, w: number, h: number) => {
        const size = `${w}x${h}`
        assert.equal(sizes.get(file) ?? size, size, `${file} is described with one size`)
        sizes.set(file, size)
      }
      for (const s of guide.sections) {
        if (s.picture) note(s.picture.file, s.picture.w, s.picture.h)
        for (const b of s.blocks) if (b.kind === 'compare') {
          note(b.old.picture.file, b.old.picture.w, b.old.picture.h)
          note(b.now.picture.file, b.now.picture.w, b.now.picture.h)
        }
      }
    })
  }
})

describe('nothing is published from the public repository', () => {
  test('no guide picture or PDF is committed or served from public/', () => {
    assert.ok(!existsSync(join(root, 'public', 'guides')))
    const walk = (dir: string): string[] => readdirSync(join(root, dir)).flatMap(name => {
      const rel = `${dir}/${name}`
      return statSync(join(root, rel)).isDirectory() ? walk(rel) : [rel]
    })
    for (const dir of ['src/lib/guides', 'src/components/guides', 'src/app/api/guides']) {
      assert.deepEqual(walk(dir).filter(f => /\.(png|jpe?g|pdf|webp)$/i.test(f)), [], `${dir} holds code only`)
    }
  })
})

describe('where the guide is offered', () => {
  test('Orders: the page lights no destination, and says its own name while it loads', () => {
    assert.equal(activeOrdersNav('/orders/guide'), null, 'it is not an Order record')
    assert.equal(pendingModuleTitle('/orders/guide'), 'Working Guide')
  })

  test('Sales and Orders each link to their own guide from the left navigation', () => {
    const sales = read('src/components/layout/SalesLayout.tsx')
    const orders = read('src/components/layout/OrdersLayout.tsx')
    assert.ok(sales.includes('href={GUIDE_PAGE.lead}') && sales.includes('label="Working Guide"'))
    assert.ok(orders.includes('href={GUIDE_PAGE.order}') && orders.includes('label="Working Guide"'))
    assert.ok(!/NAV_ITEMS = \[[^\]]*guide/i.test(sales), 'not among the items of the phone bottom bar')
  })

  test('each guide has a page in its own module', () => {
    assert.match(read('src/app/sales/guide/page.tsx'), /guideKey="lead"/)
    assert.match(read('src/app/orders/guide/page.tsx'), /guideKey="order"/)
  })
})
