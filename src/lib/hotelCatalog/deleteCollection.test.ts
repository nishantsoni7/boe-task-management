// Deleting a Hotel Catalog collection, against a small stand-in for the database and the bucket.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import type { SupabaseClient } from '@supabase/supabase-js'
import { HAS_BUSINESS } from './catalog'
import { deleteCollection } from './deleteCollection'

const ID = '11111111-1111-4111-8111-111111111111'
const OTHER = '22222222-2222-4222-8222-222222222222'

function fake(options: { business?: boolean; refuse?: string } = {}) {
  const files = new Set([`${ID}/a.jpg`, `${ID}/b.jpg`, `${ID}/final/a.jpg`, `${OTHER}/c.jpg`, `${OTHER}/final/c.jpg`])
  for (let i = 0; i < 1100; i++) files.add(`${ID}/many-${i}.jpg`)
  const log: string[] = []
  const refused = (step: string) => (options.refuse === step ? { message: 'refused' } : null)
  const svc = {
    storage: { from: () => ({
      list: async (folder: string, { limit }: { limit: number }) => {
        const inside = [...files].filter(f => f.startsWith(`${folder}/`)).map(f => f.slice(folder.length + 1))
        const names = inside.filter(n => !n.includes('/')).map(name => ({ name, id: name as string | null }))
        const folders = [...new Set(inside.filter(n => n.includes('/')).map(n => n.split('/')[0]))].map(name => ({ name, id: null }))
        return { data: [...folders, ...names].slice(0, limit), error: refused('list') }
      },
      remove: async (paths: string[]) => {
        if (refused('remove')) return { data: null, error: refused('remove') }
        log.push('files')
        paths.forEach(p => files.delete(p))
        return { data: paths, error: null }
      },
    }) },
    from: (table: string) => ({
      select: () => ({ eq: () => ({ limit: async () => ({ data: options.business ? [{ id: OTHER }] : [], error: refused('pair') }) }) }),
      delete: () => ({ eq: async (column: string, value: string) => {
        if (!refused(table)) log.push(`${table}.${column}=${value}`)
        return { error: refused(table) }
      } }),
    }),
  }
  return { svc: svc as unknown as SupabaseClient, files, log }
}

test('every file of the collection goes, 4K pictures and more than one page included, then its rows; other collections stay', async () => {
  const { svc, files, log } = fake()
  assert.equal(await deleteCollection(svc, ID), null)
  assert.deepEqual([...files], [`${OTHER}/c.jpg`, `${OTHER}/final/c.jpg`])
  assert.deepEqual(log.filter(l => l !== 'files'), [`hotel_catalog_pictures.collection_id=${ID}`, `hotel_catalog_collections.id=${ID}`])
  assert.ok(log.lastIndexOf('files') < log.indexOf(`hotel_catalog_pictures.collection_id=${ID}`))
})

test('a Resort collection with a Business hotel edition is refused before anything is removed', async () => {
  const { svc, files, log } = fake({ business: true })
  const before = files.size
  assert.deepEqual(await deleteCollection(svc, ID), { status: 409, error: HAS_BUSINESS })
  assert.equal(files.size, before)
  assert.deepEqual(log, [])
})

test('a failure half way is reported and leaves the collection, so Delete can be pressed again', async () => {
  for (const refuse of ['pair', 'list', 'remove', 'hotel_catalog_pictures', 'hotel_catalog_collections']) {
    const { svc, log } = fake({ refuse })
    assert.equal((await deleteCollection(svc, ID))?.status, 500, refuse)
    assert.ok(!log.includes(`hotel_catalog_collections.id=${ID}`), refuse)
    if (['pair', 'list', 'remove'].includes(refuse)) assert.deepEqual(log, [], refuse)
  }
})

test('the bin shows only to people who can lock designs, and sits beside the card link', () => {
  const page = readFileSync('src/app/catalog-manager/hotel/page.tsx', 'utf8')
  assert.match(page, /\{canApprove && \(\s+<button type=\"button\" title=\"Delete collection\"/)
  const card = page.slice(page.indexOf('<article'), page.indexOf('</article>'))
  assert.ok(card.indexOf('Delete collection') > card.indexOf('</Link>'), 'never inside the link')
})
