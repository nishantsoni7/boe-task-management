/**
 * The access catalogue: what the Access page OFFERS, pinned to what the app really reads, and what each switch and
 * tick WRITES. Repository only: the registry (modules.ts) and the pure helpers. No DB.
 */

import { test, describe } from 'node:test'
import assert from 'node:assert/strict'
import './modules'
import { getRegisteredModule, getRegisteredModules } from './registry'
import { isActionEnforced } from './enforcement'
import { actionDependencyChain, entryActionForModule } from './levels'
import { IMAGE_EDITOR_SECTIONS } from './imageEditor'
import {
  MODULE_WORDS, accessSummary, desiredEverything, desiredOff, desiredWithSection, desiredWithTick, isModuleOfferedTo,
  joinWords, openSections, resultSentence, sectionsFor, takenAway, ticksOf,
} from './accessCatalog'

const keysOf = (moduleKey: string) => {
  const mod = getRegisteredModule(moduleKey)
  assert.ok(mod, `${moduleKey} must be registered`)
  return mod.actions.map(a => a.actionKey)
}
const of = (moduleKey: string) => ({ keys: keysOf(moduleKey), sections: sectionsFor(moduleKey, moduleKey, keysOf(moduleKey)) })
const on = (map: Record<string, boolean>) => Object.keys(map).filter(k => map[k]).sort()

describe('what is offered is what the app reads', () => {
  // Registered and enforced, but deliberately given outside this page.
  const NOT_OFFERED = new Set(['incentives.owner_tools'])

  test('every enforced action of every module is a switch or a tick, exactly once', () => {
    for (const mod of getRegisteredModules()) {
      if (!MODULE_WORDS[mod.moduleKey]) continue // self-service modules carry no words on purpose
      const { keys, sections } = of(mod.moduleKey)
      const offered = [...sections.map(s => s.key), ...ticksOf(sections).map(t => t.actionKey)]
      assert.equal(new Set(offered).size, offered.length, `${mod.moduleKey} offers something twice`)
      for (const a of keys) {
        if (a === entryActionForModule(keys) || !isActionEnforced(mod.moduleKey, a) || NOT_OFFERED.has(`${mod.moduleKey}.${a}`)) continue
        assert.ok(offered.includes(a), `${mod.moduleKey}.${a} is read by the app but nobody can switch it on`)
      }
    }
  })

  test('no words name an action that is not registered and read, and none is thin', () => {
    for (const [moduleKey, words] of Object.entries(MODULE_WORDS)) {
      const keys = keysOf(moduleKey)
      assert.ok(words.open.length > 10, `${moduleKey} must say what opening it gives`)
      for (const [actionKey, w] of Object.entries(words.ticks)) {
        assert.ok(keys.includes(actionKey), `${moduleKey}.${actionKey} is not registered`)
        assert.ok(isActionEnforced(moduleKey, actionKey), `${moduleKey}.${actionKey} is read by nothing`)
        assert.ok(w.label.length > 3 && w.meaning.length > 10, `${moduleKey}.${actionKey} words are too thin`)
      }
    }
  })

  test('Attendance and Payroll are never offered; Employee Records only on an Administrator', () => {
    assert.equal('attendance' in MODULE_WORDS || 'payroll' in MODULE_WORDS, false)
    assert.equal(isModuleOfferedTo('attendance', 'member'), false)
    assert.equal(isModuleOfferedTo('payroll', 'admin'), false)
    assert.equal(isModuleOfferedTo('employee_records', 'member'), false)
    assert.equal(isModuleOfferedTo('employee_records', 'admin'), true)
    assert.equal(isModuleOfferedTo('orders', 'member'), true)
  })

  test('Assets & Access is the one module that is on by default', () => {
    assert.deepEqual(Object.entries(MODULE_WORDS).filter(([, w]) => w.defaultOn).map(([k]) => k), ['assets_access'])
  })

  test('the Image Editor switches are the sections the app itself draws, in the same order and words', () => {
    assert.deepEqual(of('image_editor').sections.map(s => [s.key, s.label]), IMAGE_EDITOR_SECTIONS.map(s => [s.key, s.label]))
  })

  test('a section or tick the database does not know yet is not offered', () => {
    assert.deepEqual(sectionsFor('image_editor', 'Image Editor', ['view', 'create', 'approve']), [])
  })

  test('PI approval is granted per person, Administrators included, and nothing else is', () => {
    const all = Object.keys(MODULE_WORDS).flatMap(m => ticksOf(of(m).sections).filter(t => t.perPerson).map(t => `${m}.${t.actionKey}`))
    assert.deepEqual(all, ['orders.approve_order'])
  })
})

describe('switches', () => {
  const { keys, sections } = of('image_editor')

  test('one section alone opens the module and nothing else: the case this page was built for', () => {
    const next = desiredWithSection(sections, keys, 'use_fabric_images', true, {})
    assert.deepEqual(on(next), ['use_fabric_images', 'view'])
    assert.equal(accessSummary(sections, keys, next), 'Only Fabric Catalog Images')
    assert.equal(resultSentence('Rakesh', 'Image Editor', sections, keys, next), 'Rakesh will open Image Editor and see only Fabric Catalog Images.')
  })

  test('a section going off takes its ticks with it and leaves the others alone', () => {
    const next = desiredWithSection(sections, keys, 'use_hotel_catalog', false, desiredEverything(sections, keys, {}))
    assert.deepEqual(on(next), ['create', 'use_fabric_images', 'use_studio', 'view'])
  })

  test('the last section off closes the module and leaves nothing behind', () => {
    const next = desiredWithSection(sections, keys, 'use_studio', false, { view: true, use_studio: true, create: true })
    assert.deepEqual(next, desiredOff(keys))
    assert.equal(resultSentence('Rakesh', 'Image Editor', sections, keys, next), 'Rakesh will not see Image Editor at all.')
  })

  test('opening a closed module does not wake an old grant', () => {
    const finance = of('finance')
    assert.deepEqual(on(desiredWithSection(finance.sections, finance.keys, 'use_payments', true, { view: false, allocate: true })), ['use_payments', 'view'])
  })

  test('Review Workflow opens through `use`, and writes that key', () => {
    const r = of('customer_review_requests')
    assert.deepEqual(r.sections.map(s => s.key), ['use'])
    assert.deepEqual(on(desiredWithSection(r.sections, r.keys, 'use', true, {})), ['use'])
  })

  test('off states every registered action, the unoffered ones included', () => {
    assert.deepEqual(Object.keys(desiredOff(of('finance').keys)).sort(), [...of('finance').keys].sort())
  })
})

describe('ticks', () => {
  const { keys, sections } = of('finance')

  test('a tick brings what it needs, the module included', () => {
    assert.deepEqual(on(desiredWithTick(sections, keys, 'verify_own_payment', true, {})), ['approve', 'use_payments', 'verify_own_payment', 'view'])
  })

  test('a section built on another one brings it, and goes with it', () => {
    const bank = desiredWithSection(sections, keys, 'reconcile', true, {})
    assert.deepEqual(on(bank), ['reconcile', 'use_payments', 'view', 'view_all'])
    const both = desiredWithSection(sections, keys, 'reimburse', true, bank)
    assert.deepEqual(on(both), ['reconcile', 'reimburse', 'use_expenses', 'use_payments', 'view', 'view_all', 'view_all_expenses'])
    assert.deepEqual(on(desiredWithSection(sections, keys, 'use_payments', false, both)), ['reimburse', 'use_expenses', 'view', 'view_all_expenses'])
  })

  test('unticking takes what was built on it, and nothing else', () => {
    const next = desiredWithTick(sections, keys, 'view_all', false, { view: true, use_payments: true, view_all: true, reconcile: true, reimburse: true, allocate: true })
    assert.deepEqual(on(next), ['allocate', 'reimburse', 'use_payments', 'view'])
  })

  test('a tick brings its own section', () => {
    const catalog = of('catalog_manager')
    assert.deepEqual(on(desiredWithTick(catalog.sections, catalog.keys, 'approve', true, {})), ['approve', 'use_hotel_catalog', 'view'])
    assert.deepEqual(on(desiredWithTick(catalog.sections, catalog.keys, 'edit', true, {})), ['edit', 'use_product_catalogues', 'view'])
  })

  test('"everything" gives every tick, in every module, with its needs met', () => {
    for (const moduleKey of Object.keys(MODULE_WORDS)) {
      const m = of(moduleKey)
      const all = desiredEverything(m.sections, m.keys, {})
      for (const t of ticksOf(m.sections)) assert.equal(all[t.actionKey], true, `${moduleKey}.${t.actionKey}`)
      for (const a of on(all)) {
        for (const dep of actionDependencyChain(a)) if (m.keys.includes(dep)) assert.equal(all[dep], true, `${moduleKey}.${a} needs ${dep}`)
      }
      assert.match(accessSummary(m.sections, m.keys, all), /^(Everything|Can open)$/, moduleKey)
    }
  })

  test('a stored action nobody is offered is carried through a tick untouched', () => {
    assert.equal(desiredWithTick(sections, keys, 'allocate', true, { view: true, edit: true }).edit, true)
  })
})

describe('in words', () => {
  const { keys, sections } = of('finance')
  test('a grant under a closed module is no access', () => {
    assert.deepEqual(openSections(sections, keys, { view: false, allocate: true }), [])
    assert.equal(accessSummary(sections, keys, { view: false, allocate: true }), 'No access')
  })
  test('a person’s access reads in a few words', () => {
    assert.equal(accessSummary(sections, keys, { view: true }), 'No access')
    assert.equal(accessSummary(sections, keys, { view: true, use_payments: true, create: true, use_expenses: true }), 'Only Payments and Expenses')
    const m = of('meetings') // one switch, with ticks
    assert.equal(accessSummary(m.sections, m.keys, { view: true }), 'Can open, nothing more')
    assert.equal(accessSummary(m.sections, m.keys, { view: true, create: true }), 'Create meetings')
    assert.equal(accessSummary(m.sections, m.keys, { view: true, create: true, edit: true, manage: true }), 'Create meetings and 2 more')
  })
  test('what would be taken away is named', () => {
    assert.deepEqual(takenAway(sections, { view: true, allocate: true }, { view: true }), ['Allocate payments'])
    assert.equal(joinWords(['A', 'B', 'C']), 'A, B and C')
    assert.equal(joinWords([]), '')
  })
})
