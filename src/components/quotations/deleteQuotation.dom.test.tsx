// Deleting a quotation (owner, 20 Nov 2026; 20270817000000): the confirm, the top panel's Delete item and the list's bin, run for real.
// The database decides who may delete what (quotation_delete_blocker, proved in supabase/tests/quotations_pglite.mjs); these prove the
// screens ask it, show its answer, and leave the page the way the owner asked.
import { mount } from '@/lib/testing/domHarness'
import '@/lib/testing/cssModuleStub'
import { describe, test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createElement } from 'react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { DeleteQuotationDialog, goneOutNote, type DeleteTarget } from './DeleteQuotationDialog'
import { panel, quote, type PanelOver } from './topPanel.testkit'
import type { Quotation, QuotationStatus } from '@/lib/quotations/api'

const TARGET: DeleteTarget = { id: 'q-1', quote_no: 'QT-NS-01009', client_name: 'Hotel Aravali', project_name: 'Aravali Resort', status: 'draft' }

function open(target: DeleteTarget, answer: { error: { message: string } | null }) {
  const calls: { url: string; body: unknown }[] = []
  let closed = 0, deleted = 0
  // The dialog deletes through /api/quotations/delete (22 Dec 2026), which answers { message } with the database's words on a refusal.
  globalThis.fetch = (async (url: string, init: RequestInit) => {
    calls.push({ url, body: JSON.parse(String(init.body)) })
    return new Response(JSON.stringify(answer.error ? { message: answer.error.message } : { ok: true }), { status: answer.error ? 400 : 200 })
  }) as typeof fetch
  const qc = new QueryClient({ defaultOptions: { queries: { gcTime: Infinity, retry: false }, mutations: { gcTime: Infinity } } })
  const ui = mount(createElement(QueryClientProvider, { client: qc },
    createElement(DeleteQuotationDialog, { target, onClose: () => { closed++ }, onDeleted: () => { deleted++ } })))
  return { ui, calls, closed: () => closed, deleted: () => deleted }
}

describe('the delete confirm', () => {
  test('names the quotation, says what goes and that it cannot be undone; a draft gets no warning about a client link', () => {
    const { ui } = open(TARGET, { error: null })
    const text = ui.text()
    assert.match(text, /Delete QT-NS-01009\?/)
    assert.match(text, /Aravali Resort/)
    assert.match(text, /Hotel Aravali/)
    assert.match(text, /rooms, products and history\. It cannot be undone/)
    assert.ok(!/client link/.test(text))
    ui.unmount()
  })
  test('a quotation that has gone out (only an administrator reaches this) warns that its client link stops working', () => {
    assert.equal(goneOutNote('draft'), null)
    for (const st of ['sent', 'negotiating', 'confirmed', 'lost', 'archived'] as QuotationStatus[]) assert.match(goneOutNote(st) ?? '', /client link was shared, the link stops working/)
    const { ui } = open({ ...TARGET, status: 'sent' }, { error: null })
    assert.match(ui.text(), /It is marked Sent\./)
    ui.unmount()
  })
  test('Delete asks /api/quotations/delete with the id, then reports it deleted', async () => {
    const { ui, calls, closed, deleted } = open(TARGET, { error: null })
    ui.click(ui.button('Delete quotation'))
    await ui.settle(); await ui.settle()
    assert.deepEqual(calls, [{ url: '/api/quotations/delete', body: { id: 'q-1' } }])
    assert.equal(deleted(), 1)
    assert.equal(closed(), 0)
    ui.unmount()
  })
  test('a refusal (it was sent to a senior a moment ago) is shown in the database\'s words; nothing is reported deleted and the dialog stays', async () => {
    const { ui, deleted, closed } = open(TARGET, { error: { message: 'QUOTATION_LOCKED: This quotation was sent to a senior for prices or checking, so it can be changed but not deleted.' } })
    ui.click(ui.button('Delete quotation'))
    await ui.settle(); await ui.settle()
    assert.match(ui.text(), /sent to a senior for prices or checking, so it can be changed but not deleted/)
    assert.ok(!/QUOTATION_LOCKED/.test(ui.text()))
    assert.equal(deleted(), 0)
    assert.equal(closed(), 0)
    ui.unmount()
  })
  test('Keep it, × and Escape close it without deleting anything', () => {
    const { ui, calls, closed } = open(TARGET, { error: null })
    ui.click(ui.button('Keep it'))
    ui.click(ui.one('button[aria-label="Close"]'))
    ui.press('Escape')
    assert.equal(closed(), 3)
    assert.equal(calls.length, 0)
    ui.unmount()
  })
})

const MORE = 'button[aria-label="More actions"]'
/** What the ⋯ menu offers: open it as a person does and read the items (none when the panel has no ⋯ button at all). */
function menuItems(base: Quotation, over: PanelOver = {}): string[] {
  const ui = mount(panel(base, over))
  if (ui.all(MORE).length) ui.click(ui.one(MORE))
  const items = ui.all('[role="menuitem"]').map(b => (b.textContent ?? '').trim())
  ui.unmount()
  return items
}

describe('the top panel\'s Delete item (in the ⋯ menu)', () => {
  test('is there only when the database said the person may delete, and choosing it asks to confirm', () => {
    assert.ok(!menuItems(quote()).includes('Delete…'), 'no answer yet: no item')
    assert.ok(!menuItems(quote(), { canDelete: false, onDelete: () => {} }).includes('Delete…'), 'not allowed: no item')
    assert.ok(menuItems(quote(), { canDelete: true, onDelete: () => {} }).includes('Delete…'))
    let asked = 0
    const ui = mount(panel(quote(), { canDelete: true, onDelete: () => { asked++ } }))
    ui.click(ui.one(MORE))
    ui.click(ui.button('Delete…'))
    assert.equal(asked, 1)
    ui.unmount()
  })
  test('it shows on a locked quotation too, and is the menu\'s only item when the client link is off', () => {
    for (const status of ['confirmed', 'lost', 'archived'] as QuotationStatus[]) {
      assert.deepEqual(menuItems(quote({ status, may_edit: true }), { canDelete: true, onDelete: () => {} }), ['Delete…'], status)
    }
  })
})

describe('where the Delete is wired', () => {
  const read = (p: string) => readFileSync(p, 'utf8').replace(/\r/g, '')
  test('the list offers Delete only on a row the database marked may_delete, from the ⋯ menu', () => {
    const list = read('src/components/quotations/ListScreen.tsx')
    assert.match(list, /if \(r\.may_delete\) actions\.push\(\{ key: 'delete', label: 'Delete…', danger: true \}\)/)
    assert.match(list, /<DeleteQuotationDialog target=\{toDelete\}/)
  })
  test('the page asks quotation_delete_check, leaves for the list after a delete, and clears its unsaved-edits guard first', () => {
    const page = read('src/components/quotations/BuilderScreen.tsx')
    assert.match(page, /queryFn: \(\) => fetchDeleteCheck\(supabase, id\)/)
    assert.match(page, /canDelete=\{delQ\.data\?\.may === true\} onDelete=\{\(\) => setDeleting\(true\)\}/)
    assert.match(page, /onDeleted=\{\(\) => \{ dirtyRef\.current = false; router\.push\('\/quotations'\) \}\}/)
  })
  test('the api asks quotation_delete_check, deletes through the route (quotation_delete as the caller), and the list row type carries may_delete', () => {
    const api = read('src/lib/quotations/api.ts')
    assert.match(api, /s\.rpc\('quotation_delete_check', \{ p_id: id \}\)/)
    assert.match(api, /fetch\('\/api\/quotations\/delete'/)
    assert.match(api, /may_delete\?: boolean/)
    const route = read('src/app/api/quotations/delete/route.ts')
    assert.match(route, /await s\.rpc\('quotation_delete', \{ p_id: id \}\)/)
    // The files go only after the delete succeeded, and only those nothing else holds.
    assert.ok(route.indexOf("rpc('quotation_delete'") < route.indexOf("rpc('quotation_pictures_unused'"))
    assert.match(route, /\.remove\(unused as string\[\]\)/)
  })
  test('the confirm uses the shared dialog keyboard hook like every other quotation dialog', () => {
    const src = read('src/components/quotations/DeleteQuotationDialog.tsx')
    assert.match(src, /const dialogRef = useDialogFocus</)
    assert.match(src, /ref=\{dialogRef\} tabIndex=\{-1\} className=\{s\.modal\}/)
  })
})
