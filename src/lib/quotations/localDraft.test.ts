// Unsaved work on a quotation is kept in the browser and comes back (owner, 6 Dec 2026).
import { describe, test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { clearDraft, draftAction, draftKey, draftWhen, readDraft, writeDraft, type LocalDraft } from './localDraft'
import type { Header } from './api'
import type { QuoteLine } from './math'

function fakeStore(full = false) {
  const m = new Map<string, string>()
  return {
    m,
    getItem: (k: string) => m.get(k) ?? null,
    setItem: (k: string, v: string) => { if (full) throw new Error('QuotaExceededError'); m.set(k, v) },
    removeItem: (k: string) => { m.delete(k) },
  }
}

const line = { key: 'l1', area_key: 'a1', name: 'T-1 Table', unit_price: 5690, qty: 21 } as unknown as QuoteLine
const body = {
  at: '2026-12-06T10:12:00.000Z', base_updated_at: '2026-12-06T09:00:00.123456+00:00',
  header: { client_name: 'Hotel' } as unknown as Header, areas: [{ key: 'a1', name: 'Outdoors', style: '', multiplier: 1, unit_label: 'rooms' }], lines: [line],
}

describe('a quotation’s unsaved work kept in the browser', () => {
  test('what is written comes back whole, prices included', () => {
    const s = fakeStore()
    const key = draftKey('user-1', 'q-1')
    assert.equal(writeDraft(key, body, s), true)
    const d = readDraft(key, s)
    assert.deepEqual(d, { v: 1, ...body })
    assert.equal(d?.lines[0].unit_price, 5690)
  })

  test('one copy per person and per quotation', () => {
    const s = fakeStore()
    writeDraft(draftKey('user-1', 'q-1'), body, s)
    assert.equal(readDraft(draftKey('user-2', 'q-1'), s), null)
    assert.equal(readDraft(draftKey('user-1', 'q-2'), s), null)
  })

  test('cleared after a save: nothing comes back', () => {
    const s = fakeStore()
    const key = draftKey('user-1', 'q-1')
    writeDraft(key, body, s)
    clearDraft(key, s)
    assert.equal(readDraft(key, s), null)
  })

  test('a full or blocked store never breaks the page', () => {
    assert.equal(writeDraft('k', body, fakeStore(true)), false)
    assert.equal(writeDraft('k', body, null), false)
    assert.equal(readDraft('k', null), null)
    assert.doesNotThrow(() => clearDraft('k', null))
  })

  test('something that is not a kept copy is ignored', () => {
    const s = fakeStore()
    for (const bad of ['{', 'null', '"text"', JSON.stringify({ v: 2, ...body }), JSON.stringify({ v: 1, at: body.at, base_updated_at: body.base_updated_at, header: {}, areas: [] })]) {
      s.m.set('k', bad)
      assert.equal(readDraft('k', s), null, bad)
    }
  })

  test('typed over the copy the server still has: it is restored; saved again since: the person is asked', () => {
    const d: LocalDraft = { v: 1, ...body }
    assert.equal(draftAction(null, body.base_updated_at), null)
    assert.equal(draftAction(d, body.base_updated_at), 'restore')
    // The same instant written the other way the database writes it.
    assert.equal(draftAction(d, '2026-12-06T14:30:00.123456+05:30'), 'restore')
    assert.equal(draftAction(d, '2026-12-06T09:05:00+00:00'), 'ask')
  })

  test('the time is told in India’s time', () => {
    assert.match(draftWhen('2026-12-06T10:12:00.000Z'), /^6 Dec, 3:42 pm$/i)
  })
})

describe('the builder keeps and restores it', () => {
  const src = readFileSync('src/components/quotations/BuilderScreen.tsx', 'utf8')

  test('kept while typing and when the page goes; restored on open; cleared by Save', () => {
    assert.match(src, /setTimeout\(keepDraft, 400\)/)
    assert.match(src, /addEventListener\('pagehide', keepDraft\)/)
    // Leaving inside the app (Back, a link) takes the page down without a pagehide.
    assert.match(src, /removeEventListener\('pagehide', keepDraft\); keepDraft\(\)/)
    assert.match(src, /draftAction\(d, q\.updated_at\)/)
    assert.equal(src.match(/clearDraft\(dKey\)/g)?.length, 2) // Save and Discard
  })

  test('what is typed while a save is on its way stays unsaved', () => {
    assert.match(src, /if \(now\.h === h && now\.areas === areas && now\.lines === lines\) \{ setDirty\(false\); dirtyRef\.current = false; if \(dKey\) clearDraft\(dKey\) \} else kept\.current = null/)
  })

  test('only a quotation the person may change takes a kept copy', () => {
    assert.match(src, /dKey && q\.may_edit && !LOCKED\.includes\(q\.status\) \? readDraft\(dKey\) : null/)
  })

  test('the touchpad swipe that goes Back is off while there is unsaved work, and back on after', () => {
    const at = src.indexOf("el.style.overscrollBehaviorX = 'none'")
    assert.ok(at > 0)
    const effect = src.slice(src.lastIndexOf('useEffect(', at), src.indexOf('}, [dirty])', at))
    assert.match(effect, /if \(!dirty\) return/)
    assert.match(effect, /\[document\.documentElement, document\.body\]/)
    assert.match(effect, /return \(\) => els\.forEach\(\(el, i\) => \{ el\.style\.overscrollBehaviorX = was\[i\] \}\)/)
  })
})
