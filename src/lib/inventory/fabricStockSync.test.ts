/**
 * Fabric Stock (owner, 16 Dec 2026; migration 20271024000000): reading the Base44 ERP and what a pull changes.
 *
 * Run: npm run test:file -- src/lib/inventory/fabricStockSync.test.ts
 */
import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { base44Config, fetchAllRecords, mapRecord, planSync } from './fabricStockSync'
import { quantityText, syncLine, type StockSync } from './fabricStock'

const CFG = { appId: 'app1', token: 'secret-token', entity: 'Fabric' }

describe('base44Config', () => {
  it('needs all three variables', () => {
    assert.equal(base44Config({ BASE44_APP_ID: 'a', BASE44_API_TOKEN: 't' }), null)
    assert.deepEqual(base44Config({ BASE44_APP_ID: ' a ', BASE44_API_TOKEN: 't', BASE44_FABRIC_ENTITY: 'Fabric' }),
      { appId: 'a', token: 't', entity: 'Fabric' })
  })
})

describe('mapRecord', () => {
  it('reads the common field names, numbers given as text, and the first photo', () => {
    const r = mapRecord({ id: 'r1', fabric_code: ' F18 ', name: 'Velvet  Royal', color: 'Emerald', price: '₹1,250.50',
      quantity_available: '42.5', unit: 'm', images: ['https://cdn.example/f18.jpg'], updated_date: '2026-12-01T09:23:41.481000' })!
    assert.equal(r.erp_id, 'r1')
    assert.equal(r.code, 'F18')
    assert.equal(r.name, 'Velvet Royal')
    assert.equal(r.colour, 'Emerald')
    assert.equal(r.rate, 1250.5)
    assert.equal(r.quantity, 42.5)
    assert.equal(r.unit, 'm')
    assert.equal(r.photo_url, 'https://cdn.example/f18.jpg')
    assert.equal(r.erp_updated_at, '2026-12-01T09:23:41.481Z')
    assert.match(r.raw_hash, /^[0-9a-f]{64}$/)
  })
  it('skips a record with no id, and keeps only https photos and non-negative rates', () => {
    assert.equal(mapRecord({ code: 'X' }), null)
    const r = mapRecord({ id: 2, photo: 'http://insecure/x.jpg', rate: -5, qty: 'lots' })!
    assert.equal(r.erp_id, '2')
    assert.equal(r.photo_url, null)
    assert.equal(r.rate, null)
    assert.equal(r.quantity, null)
  })
  it('the same record always hashes the same, a change hashes differently', () => {
    assert.equal(mapRecord({ id: 'a', qty: 1 })!.raw_hash, mapRecord({ id: 'a', qty: 1 })!.raw_hash)
    assert.notEqual(mapRecord({ id: 'a', qty: 1 })!.raw_hash, mapRecord({ id: 'a', qty: 2 })!.raw_hash)
  })
})

describe('planSync', () => {
  const row = (id: string, q: number) => mapRecord({ id, qty: q })!
  it('counts new, changed and back-in-ERP rows, and lists what is gone', () => {
    const seen = [row('new', 1), row('same', 1), row('changed', 2), row('back', 1)]
    const existing = [
      { erp_id: 'same', raw_hash: row('same', 1).raw_hash, in_erp: true },
      { erp_id: 'changed', raw_hash: row('changed', 1).raw_hash, in_erp: true },
      { erp_id: 'back', raw_hash: row('back', 1).raw_hash, in_erp: false },
      { erp_id: 'gone', raw_hash: 'x', in_erp: true },
      { erp_id: 'gone-before', raw_hash: 'x', in_erp: false },
    ]
    assert.deepEqual(planSync(seen, existing), { added: 1, changed: 2, gone: ['gone'] })
  })
})

describe('fetchAllRecords', () => {
  it('pages with the cursor, sends the token as Bearer, and never puts it in the URL', async () => {
    const calls: { url: string; auth: string }[] = []
    const pages = [
      { items: [{ id: '1' }, { id: '2' }], next_cursor: 'c2', has_more: true },
      { items: [{ id: '3' }], next_cursor: null, has_more: false },
    ]
    const fake = (async (url: string, init: RequestInit) => {
      calls.push({ url, auth: (init.headers as Record<string, string>).Authorization })
      return new Response(JSON.stringify(pages[calls.length - 1]), { status: 200 })
    }) as typeof fetch
    const all = await fetchAllRecords(CFG, fake)
    assert.deepEqual(all.map(r => r.id), ['1', '2', '3'])
    assert.equal(calls[0].url, 'https://app.base44.com/api/apps/app1/entities/Fabric/v2/list?limit=5000')
    assert.equal(calls[1].url, 'https://app.base44.com/api/apps/app1/entities/Fabric/v2/list?limit=5000&cursor=c2')
    assert.ok(calls.every(c => c.auth === 'Bearer secret-token' && !c.url.includes('secret-token')))
  })
  it('says plainly when the token is refused, without the token', async () => {
    const fake = (async () => new Response('{}', { status: 401 })) as typeof fetch
    await assert.rejects(fetchAllRecords(CFG, fake), (e: Error) => /refused the token/.test(e.message) && !e.message.includes('secret-token'))
  })
  it('refuses an answer without items', async () => {
    const fake = (async () => new Response('[]', { status: 200 })) as typeof fetch
    await assert.rejects(fetchAllRecords(CFG, fake), /could not be read/)
  })
})

describe('syncLine and quantityText', () => {
  const base: StockSync = { id: 'x', trigger: 'nightly', started_at: '2026-12-16T20:30:00Z', finished_at: '2026-12-16T20:30:20Z',
    status: 'ok', seen: 120, added: 3, changed: 0, gone: 1, error: null }
  it('says what the last pull did', () => {
    assert.equal(syncLine(null), 'Not synced yet')
    assert.match(syncLine(base), /^Synced 17 Dec.* · 120 fabrics · 3 new, 1 no longer in the ERP$/)
    assert.match(syncLine({ ...base, status: 'failed', error: 'the ERP answered 500' }), /Last sync failed .*the ERP answered 500/)
    assert.equal(syncLine({ ...base, status: 'running' }, Date.parse(base.started_at) + 60_000), 'Syncing with the ERP…')
    assert.match(syncLine({ ...base, status: 'running' }, Date.parse(base.started_at) + 3_600_000), /did not finish/)
  })
  it('shows a quantity with its unit', () => {
    assert.equal(quantityText(null, 'm'), '—')
    assert.equal(quantityText(1250.5, 'm'), '1,250.5 m')
  })
})

describe('migration 20271024000000 and the nightly run', () => {
  const sql = readFileSync('supabase/migrations/20271024000000_fabric_stock.sql', 'utf8')
  it('clients only read; row security is forced', () => {
    assert.match(sql, /revoke all on public\.fabric_stock_items, public\.fabric_stock_syncs from anon, authenticated, public;/)
    assert.match(sql, /grant select on public\.fabric_stock_items, public\.fabric_stock_syncs to authenticated;/)
    assert.match(sql, /force row level security/)
    assert.doesNotMatch(sql, /grant (insert|update|delete)/i)
  })
  it('runs once a night from vercel.json', () => {
    const crons = JSON.parse(readFileSync('vercel.json', 'utf8')).crons as { path: string; schedule: string }[]
    assert.deepEqual(crons.filter(c => c.path === '/api/inventory/fabric-stock/sync'), [{ path: '/api/inventory/fabric-stock/sync', schedule: '30 20 * * *' }])
  })
})
