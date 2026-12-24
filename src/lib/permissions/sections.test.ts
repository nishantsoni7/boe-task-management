import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, test } from 'node:test'
import type { EffectivePermission } from './types'
import { MODULE_WORDS } from './accessCatalog'
import { firstPage, mayOpenPage, MODULE_PAGES } from './sections'

const held = (...keys: string[]) => keys.map(actionKey => ({ actionKey, allowed: true })) as unknown as EffectivePermission[]
const read = (f: string) => readFileSync(join(process.cwd(), f), 'utf8')

describe('which page a person may open', () => {
  test('one section opens its own pages and no others', () => {
    const fabrics = held('view', 'use_fabric_library')
    assert.equal(mayOpenPage('inventory', '/inventory/fabrics', 'member', fabrics), true)
    assert.equal(mayOpenPage('inventory', '/inventory/fabrics/abc', 'member', fabrics), true)
    for (const path of ['/inventory', '/inventory/new', '/inventory/abc/edit', '/inventory/requests', '/inventory/fabric-stock']) {
      assert.equal(mayOpenPage('inventory', path, 'member', fabrics), false, path)
    }
  })

  test('the module opens on the first section they hold', () => {
    assert.equal(firstPage('inventory', 'member', held('view', 'use_fabric_stock')), '/inventory/fabric-stock')
    assert.equal(firstPage('quotations', 'member', held('view', 'use_quotations', 'use_fabric_stock')), '/quotations')
    assert.equal(firstPage('quotations', 'member', held('view')), null)
  })

  test('Reports needs its own tick and the Quotations section', () => {
    assert.equal(mayOpenPage('quotations', '/quotations/reports', 'member', held('view', 'use_quotations')), false)
    assert.equal(mayOpenPage('quotations', '/quotations/reports', 'member', held('view', 'view_reports')), false)
    assert.equal(mayOpenPage('quotations', '/quotations/reports', 'member', held('view', 'use_quotations', 'view_reports')), true)
  })

  test('a section without the module itself opens nothing, an unknown role nothing, an administrator everything', () => {
    assert.equal(mayOpenPage('inventory', '/inventory', 'member', held('use_stock')), false)
    assert.equal(mayOpenPage('inventory', '/inventory', null, held('view', 'use_stock')), false)
    assert.equal(mayOpenPage('quotations', '/quotations/reports', 'admin', []), true)
  })
})

test('every section on the Access page has a page, and every module with sections guards its pages', () => {
  const withSections = Object.entries(MODULE_WORDS).filter(([, w]) => w.sections)
  assert.deepEqual(withSections.map(([k]) => k).sort(), Object.keys(MODULE_PAGES).sort())
  for (const [key, words] of withSections) {
    const firstNeeds = MODULE_PAGES[key].map(p => p.needs[0])
    for (const s of words.sections!) assert.ok(firstNeeds.includes(s.key), `${key}.${s.key} opens no page`)
    assert.match(read(`src/app/${key.replace('_', '-')}/layout.tsx`), /<ModuleSectionGuard moduleKey=/)
  }
})
