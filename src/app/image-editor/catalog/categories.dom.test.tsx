// Hotel Catalog (owner, 26 Dec 2026): categories, and choosing the edition of a new collection. The real dialogs, driven.

import '@/lib/testing/cssModuleStub'
import { mount } from '@/lib/testing/domHarness'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { act, createElement } from 'react'
import { categoryNameProblem, cleanCategoryName, HUNG_BED_INSTRUCTION, idList, plainBedId, type CatalogCollectionCard } from '@/lib/hotelCatalog/catalog'
import { ManageCategoriesModal, SortModal } from './CategoryModals'
import { NewCollectionModal } from './NewCollectionModal'

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
const CANE = { id: id(1), name: 'Cane' }, WOOD = { id: id(2), name: 'Wood' }, UPHOLSTERY = { id: id(3), name: 'Upholstery' }
const card = (n: number, name: string, categoryIds: string[] = []): CatalogCollectionCard => ({
  id: id(n), name, categoryIds, createdAt: '', lockedPictureId: id(90), lockedAt: null, lockedByName: null, designTheme: null,
  edition: 'resort', pairOf: null, catalogue: null, coverUrl: null, pending: [], rooms: 0,
})
const nothing = () => {}
type Sent = { path: string; method?: string; body: unknown }
const server = (answer: (sent: Sent) => [number, unknown] = () => [200, { ok: true }]) => {
  const sent: Sent[] = []
  const call = async (path: string, init?: RequestInit) => {
    const one = { path, method: init?.method, body: init?.body ? JSON.parse(init.body as string) : null }
    sent.push(one)
    const [status, body] = answer(one)
    return new Response(JSON.stringify(body), { status })
  }
  return { sent, call }
}
const settle = () => act(async () => { await new Promise(r => setTimeout(r, 0)) })
const box = (ui: ReturnType<typeof mount>, label: string) =>
  ui.all<HTMLLabelElement>('label').find(l => l.textContent?.startsWith(label))!.querySelector('input')!

test('many beds at once: a box is half ticked when only some are in it, and only what was pressed is sent', async () => {
  const { sent, call } = server()
  let saved = 0
  const ui = mount(createElement(SortModal, {
    collections: [card(10, 'Fern', [CANE.id, WOOD.id]), card(11, 'Cabana', [WOOD.id])], categories: [CANE, UPHOLSTERY, WOOD],
    call, onClose: nothing, onChanged: nothing, onSaved: () => { saved++ },
  }))
  assert.equal(box(ui, 'Cane').indeterminate, true)
  assert.equal(box(ui, 'Wood').checked, true)
  assert.equal(ui.button('Save').disabled, true, 'nothing to save yet')
  ui.click(box(ui, 'Upholstery')); ui.click(box(ui, 'Wood'))
  ui.click(ui.button('Save')); await settle()
  assert.deepEqual(sent, [{ path: '/api/image-editor/catalog/categories', method: 'PUT', body: { collectionIds: [id(10), id(11)], add: [UPHOLSTERY.id], remove: [WOOD.id] } }], 'Cane was not touched')
  assert.equal(saved, 1)
  ui.unmount()
})

test('a category added while sorting is ticked at once; a refused save says why and keeps the dialog', async () => {
  const { sent, call } = server(s => s.method === 'POST' ? [200, { category: { id: id(4), name: 'Rattan' } }] : [409, { error: 'A category or collection was deleted meanwhile. Reload the page.' }])
  let saved = 0
  const ui = mount(createElement(SortModal, { collections: [card(10, 'Fern')], categories: [CANE], call, onClose: nothing, onChanged: nothing, onSaved: () => { saved++ } }))
  ui.type(ui.one<HTMLInputElement>('input[aria-label="New category"]'), 'Rattan')
  ui.click(ui.button('Add')); await settle()
  assert.equal(box(ui, 'Rattan').checked, true)
  ui.click(ui.button('Save')); await settle()
  assert.deepEqual((sent[1].body as { add: string[] }).add, [id(4)])
  assert.match(ui.text(), /deleted meanwhile/)
  assert.equal(saved, 0)
  ui.unmount()
})

test('deleting a category asks first and says the collections stay', async () => {
  const { sent, call } = server()
  const ui = mount(createElement(ManageCategoriesModal, { categories: [CANE], countOf: () => 4, call, onClose: nothing, onChanged: async () => {} }))
  ui.click(ui.one('button[aria-label="Delete Cane"]'))
  assert.equal(sent.length, 0)
  assert.match(ui.text(), /The 4 collections in it will stay/)
  ui.click(ui.button('Delete category')); await settle()
  assert.deepEqual(sent, [{ path: `/api/image-editor/catalog/categories?id=${CANE.id}`, method: 'DELETE', body: null }])
  ui.unmount()
})

test('a new collection asks for its edition: Resort, Business from a locked bed, or Business from photographs', async () => {
  const { sent, call } = server(() => [200, { collection: { id: id(50) } }])
  const created: string[] = []
  const open = (beds: CatalogCollectionCard[]) => mount(createElement(NewCollectionModal, { beds, call, onClose: nothing, onCreated: c => { created.push(c) } }))
  let ui = open([card(10, 'Fern')])
  ui.click(box(ui, 'Business hotel'))
  assert.equal(ui.button('Make the Business hotel edition').disabled, true, 'a bed is chosen first')
  ui.click(box(ui, 'No pictureFern')); ui.click(ui.button('Make the Business hotel edition')); await settle()
  assert.deepEqual(sent.at(-1)!.body, { businessOf: id(10) })
  assert.deepEqual(created, [id(50)])
  ui.unmount()

  ui = open([])
  ui.click(box(ui, 'Business hotel'))
  assert.match(ui.text(), /No bed is free/)
  ui.type(ui.one<HTMLInputElement>('input.boe-input'), 'City Oak')
  ui.click(ui.button('Create collection')); await settle()
  assert.deepEqual(sent.at(-1)!.body, { name: 'City Oak', edition: 'business' })
  ui.unmount()
})

test('names and ids from the browser are checked', () => {
  assert.equal(cleanCategoryName('  Solid   wood '), 'Solid wood')
  assert.ok(categoryNameProblem('  ') && categoryNameProblem(5) && categoryNameProblem('x'.repeat(41)))
  assert.equal(categoryNameProblem('Cane'), null)
  assert.deepEqual(idList([id(1), id(1), id(2)], 3), [id(1), id(2)])
  assert.equal(idList([id(1), 'x'], 3), null)
  assert.equal(idList([id(1), id(2)], 1), null)
  assert.equal(idList(undefined, 3), null)
})

test('the pieces of a Business collection are made from the bed as it was before the wall-hung bedsides', () => {
  const bed = (key: string, parent_id: string | null = null, instruction: string | null = null) => ({ id: key, parent_id, instruction })
  const beds = [bed('first'), bed('fresh'), bed('changed', 'first', 'Darker wood.'), bed('hung', 'changed', HUNG_BED_INSTRUCTION), bed('hung2', 'hung', 'Taller headboard.')]
  assert.equal(plainBedId(beds, 'fresh'), 'fresh', 'its own second bed, not the oldest one')
  assert.equal(plainBedId(beds, 'changed'), 'changed')
  assert.equal(plainBedId(beds, 'hung'), 'changed')
  assert.equal(plainBedId(beds, 'hung2'), 'changed')
})

test('every category request needs the grant to make pictures, and the two editions of a bed share one row', () => {
  const route = readFileSync('src/app/api/image-editor/catalog/categories/route.ts', 'utf8')
  for (const method of ['POST', 'PATCH', 'DELETE', 'PUT']) {
    assert.match(route.split(`export async function ${method}`)[1].split('\n')[1], /authorizeCatalogCaller\(req, 'create'\)/, method)
  }
  assert.match(route, /r\.pair_of \?\? r\.id/)
  assert.match(readFileSync('src/app/api/image-editor/catalog/collections/route.ts', 'utf8'), /l\.collection_id === \(row\.pair_of \?\? row\.id\)/)
})
