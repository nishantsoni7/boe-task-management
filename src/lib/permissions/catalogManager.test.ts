/**
 * Catalog Manager sections, and the Hotel Catalog's access after its move from the Image Editor (30 Dec 2026).
 *
 * Run:
 *   npm run test:file -- src/lib/permissions/catalogManager.test.ts
 */

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { CATALOG_MANAGER_MODULE_KEY, deriveHotelCatalogCapabilities, HOTEL_CATALOG_NEEDS } from './catalogManager'
import { firstPage, mayOpenPage } from './sections'
import type { EffectivePermission } from './types'

const grants = (spec: Record<string, boolean>): EffectivePermission[] =>
  Object.entries(spec).map(([actionKey, allowed]) => ({ actionKey, allowed, source: 'employee_override' }))
const read = (path: string) => readFileSync(path, 'utf8').replace(/\r\n/g, '\n')

test('Hotel Catalog: each ability needs the door, the section and its own grant', () => {
  const all = grants({ view: true, use_hotel_catalog: true, make_catalog_pictures: true, approve: true })
  assert.deepEqual(deriveHotelCatalogCapabilities('member', all), { canMakeCatalog: true, canApprove: true })
  // Dormant without the door, and without the section.
  assert.deepEqual(deriveHotelCatalogCapabilities('member', grants({ view: false, use_hotel_catalog: true, make_catalog_pictures: true, approve: true })), { canMakeCatalog: false, canApprove: false })
  assert.deepEqual(deriveHotelCatalogCapabilities('member', grants({ view: true, make_catalog_pictures: true, approve: true })), { canMakeCatalog: false, canApprove: false })
  // The product catalogue's ticks open nothing here.
  assert.deepEqual(deriveHotelCatalogCapabilities('member', grants({ view: true, use_product_catalogues: true, create: true, edit: true })), { canMakeCatalog: false, canApprove: false })
  assert.deepEqual(deriveHotelCatalogCapabilities('admin', []), { canMakeCatalog: true, canApprove: true })
  assert.deepEqual(deriveHotelCatalogCapabilities(null, all), { canMakeCatalog: false, canApprove: false })
})

test('a page belongs to its section, and the module opens on the first section a person holds', () => {
  const products = grants({ view: true, use_product_catalogues: true })
  const hotel = grants({ view: true, use_hotel_catalog: true })
  assert.equal(mayOpenPage(CATALOG_MANAGER_MODULE_KEY, '/catalog-manager/arrange', 'member', products), true)
  assert.equal(mayOpenPage(CATALOG_MANAGER_MODULE_KEY, '/catalog-manager/hotel/abc', 'member', products), false)
  assert.equal(mayOpenPage(CATALOG_MANAGER_MODULE_KEY, '/catalog-manager/hotel/master', 'member', hotel), true)
  assert.equal(mayOpenPage(CATALOG_MANAGER_MODULE_KEY, '/catalog-manager', 'member', hotel), false)
  assert.equal(firstPage(CATALOG_MANAGER_MODULE_KEY, 'member', hotel), '/catalog-manager/hotel')
  assert.equal(firstPage(CATALOG_MANAGER_MODULE_KEY, 'member', products), '/catalog-manager')
  assert.equal(firstPage(CATALOG_MANAGER_MODULE_KEY, 'member', grants({ view: true })), null)
  assert.ok(read('src/app/catalog-manager/layout.tsx').includes('<ModuleSectionGuard'))
})

test('the routes ask the Catalog Manager, with the whole list, and old addresses still arrive', () => {
  const server = read('src/lib/hotelCatalog/server.ts')
  assert.match(server, /authorizeHistoryCaller\(req, HOTEL_CATALOG_NEEDS\.open, CATALOG_MANAGER_MODULE_KEY\)/)
  assert.match(server, /holdsImageEditor\(auth\.svc, auth\.userId, needs, CATALOG_MANAGER_MODULE_KEY\)/)
  assert.deepEqual(HOTEL_CATALOG_NEEDS.make, ['view', 'use_hotel_catalog', 'make_catalog_pictures'])
  assert.deepEqual(HOTEL_CATALOG_NEEDS.approve, ['view', 'use_hotel_catalog', 'approve'])
  assert.match(read('next.config.ts'), /source: '\/image-editor\/catalog\/:path\*', destination: '\/catalog-manager\/hotel\/:path\*'/)
})

test('the migration copies what people hold, narrows the product door and proves nobody gained or lost', () => {
  const sql = read('supabase/migrations/20271092000000_hotel_catalog_in_catalog_manager.sql')
  assert.match(sql, /resolve_permission\(u\.id, 'image_editor', 'view'\)\s+and public\.resolve_permission\(u\.id, 'image_editor', 'use_hotel_catalog'\) as hotel/)
  assert.match(sql, /and public\.resolve_permission\(u\.id, 'catalog_manager', 'use_product_catalogues'\)\s+and public\.resolve_permission\(u\.id, 'catalog_manager', p_action\)/)
  assert.match(sql, /people would gain or lose access/)
  // Nothing is removed: the only "drop" is the temporary table's own "on commit drop".
  assert.doesNotMatch(sql.replace(/^--.*$/gm, '').replace(/on commit drop/g, ''), /\bdelete\b|\bdrop\b|\btruncate\b/i)
})
