/**
 * Fabric Stock (owner, 16 Dec 2026; migration 20271024000000): reading Nitish's ERP stock feed (guide v2, 18 Dec 2026)
 * and what a pull changes.
 *
 * Run: npm run test:file -- src/lib/inventory/fabricStockSync.test.ts
 */
import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { feedConfig, fetchAllRecords, mapRecord, planSync } from './fabricStockSync'
import { quantityText, syncLine, type StockSync } from './fabricStock'

const FEED = 'https://boeapp.base44.app/functions/stockFabricFeed'
const CFG = { url: FEED, key: 'secret-key' }
const noWait = async () => {}

// A roll exactly as section 3 of the guide describes it.
const ROLL = {
  id: '6886b8d3', roll_id: '1402-3', received_as: 'Regular catalogue', fabric: 'Royal  Velvet', material: 'Fabric',
  meters: 42.5, unit: 'm', rack: 'R-07', swatch_photo: 'https://erp.example/roll.jpg', colour_family: 'Brown',
  shade_name: 'Chocolate', colour_code: '#7B5236', colour_tile: 'https://erp.example/tile?tile=7B5236',
  catalogue_name: 'Velvet Book 3', swatch_code: 'VB3-12', catalogue_swatch_photo: 'https://erp.example/cat.jpg',
  updated_date: '2026-12-17T08:10:00Z',
}

describe('feedConfig', () => {
  it('needs the link and the key, and only an https link', () => {
    assert.equal(feedConfig({ ERP_STOCK_FEED_URL: FEED }), null)
    assert.equal(feedConfig({ ERP_STOCK_FEED_URL: 'http://insecure/feed', ERP_STOCK_FEED_KEY: 'k' }), null)
    assert.deepEqual(feedConfig({ ERP_STOCK_FEED_URL: ` ${FEED} `, ERP_STOCK_FEED_KEY: ' k ' }), { url: FEED, key: 'k' })
  })
})

describe('mapRecord', () => {
  it('reads a roll: Roll id, fabric, shade, meters, catalogue picture first, no rate', () => {
    const r = mapRecord(ROLL)!
    assert.equal(r.erp_id, '6886b8d3')
    assert.equal(r.code, '1402-3')
    assert.equal(r.name, 'Royal Velvet')
    assert.equal(r.colour, 'Chocolate')
    assert.equal(r.quantity, 42.5)
    assert.equal(r.unit, 'm')
    assert.equal(r.rate, null)
    assert.equal(r.photo_url, 'https://erp.example/cat.jpg')
    assert.equal(r.erp_updated_at, '2026-12-17T08:10:00.000Z')
    assert.equal(r.raw.rack, 'R-07', 'every feed field stays in raw for the screen')
    assert.match(r.raw_hash, /^[0-9a-f]{64}$/)
  })
  it('an Other catalogue roll uses its own photo, then the colour tile; empty strings count as missing', () => {
    const other = { ...ROLL, received_as: 'Other catalogue', catalogue_name: '', swatch_code: '', catalogue_swatch_photo: '' }
    assert.equal(mapRecord(other)!.photo_url, 'https://erp.example/roll.jpg')
    assert.equal(mapRecord({ ...other, swatch_photo: '' })!.photo_url, 'https://erp.example/tile?tile=7B5236')
    assert.equal(mapRecord({ ...other, swatch_photo: '', colour_tile: '' })!.photo_url, null)
    assert.equal(mapRecord({ ...ROLL, shade_name: '' })!.colour, 'Brown')
    assert.equal(mapRecord({ ...ROLL, unit: '' })!.unit, 'm')
  })
  it('skips a roll with no id, and keeps only https photos', () => {
    assert.equal(mapRecord({ roll_id: '1-1' }), null)
    const r = mapRecord({ id: 2, swatch_photo: 'http://insecure/x.jpg', meters: 'lots' })!
    assert.equal(r.erp_id, '2')
    assert.equal(r.photo_url, null)
    assert.equal(r.quantity, null)
  })
  it('the same roll always hashes the same, a change hashes differently', () => {
    assert.equal(mapRecord({ id: 'a', meters: 1 })!.raw_hash, mapRecord({ id: 'a', meters: 1 })!.raw_hash)
    assert.notEqual(mapRecord({ id: 'a', meters: 1 })!.raw_hash, mapRecord({ id: 'a', meters: 2 })!.raw_hash)
  })
})

describe('planSync', () => {
  const row = (id: string, m: number) => mapRecord({ id, meters: m })!
  it('counts new, changed and back-in-stock rolls, and lists what is gone', () => {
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
  type Call = { url: string; auth: string; accept: string }
  const fakeFeed = (answers: (Response | (() => Response))[], calls: Call[] = []) => (async (url: string, init: RequestInit) => {
    const h = init.headers as Record<string, string>
    calls.push({ url, auth: h.Authorization, accept: h.Accept })
    const a = answers[calls.length - 1]
    return typeof a === 'function' ? a() : a
  }) as typeof fetch
  const ok = (body: unknown) => new Response(JSON.stringify(body), { status: 200 })

  it('pages with the cursor, sends the key as Bearer, and never puts it in the link', async () => {
    const calls: Call[] = []
    const all = await fetchAllRecords(CFG, fakeFeed([
      ok({ items: [{ id: '1' }, { id: '2' }], next_cursor: 'c2', has_more: true }),
      ok({ items: [{ id: '3' }], next_cursor: null, has_more: false }),
    ], calls), noWait)
    assert.deepEqual(all.map(r => r.id), ['1', '2', '3'])
    assert.equal(calls[0].url, `${FEED}?limit=5000`)
    assert.equal(calls[1].url, `${FEED}?limit=5000&cursor=c2`)
    assert.ok(calls.every(c => c.auth === 'Bearer secret-key' && c.accept === 'application/json' && !c.url.includes('secret-key')))
  })
  it('401: says the ERP refused the key, without the key', async () => {
    await assert.rejects(fetchAllRecords(CFG, fakeFeed([new Response('{}', { status: 401 })]), noWait),
      (e: Error) => /refused the key/.test(e.message) && !e.message.includes('secret-key'))
  })
  it('400 on a cursor: starts again from the first page, once', async () => {
    const calls: Call[] = []
    const all = await fetchAllRecords(CFG, fakeFeed([
      ok({ items: [{ id: '1' }], next_cursor: 'stale', has_more: true }),
      new Response('{}', { status: 400 }),
      ok({ items: [{ id: '1' }, { id: '2' }], next_cursor: null, has_more: false }),
    ], calls), noWait)
    assert.deepEqual(all.map(r => r.id), ['1', '2'], 'the first try is thrown away, not doubled')
    assert.equal(calls[2].url, `${FEED}?limit=5000`)
  })
  it('429 or 5xx: waits (Retry-After, else 1 minute) and tries once more, then gives up', async () => {
    const waits: number[] = []
    const wait = async (ms: number) => { waits.push(ms) }
    const all = await fetchAllRecords(CFG, fakeFeed([
      new Response('', { status: 429, headers: { 'retry-after': '7' } }),
      ok({ items: [{ id: '1' }], next_cursor: null, has_more: false }),
    ]), wait)
    assert.equal(all.length, 1)
    await assert.rejects(fetchAllRecords(CFG, fakeFeed([new Response('', { status: 503 }), new Response('', { status: 502 })]), wait),
      /busy or down .*502.*nothing was changed/)
    assert.deepEqual(waits, [7000, 60_000])
  })
  it('no answer at all: a plain message, nothing changed', async () => {
    const fail = (async () => { throw new Error('socket hang up secret-key') }) as typeof fetch
    await assert.rejects(fetchAllRecords(CFG, fail, noWait),
      (e: Error) => /could not be reached .*nothing was changed/.test(e.message) && !e.message.includes('secret-key'))
  })
  it('refuses an answer without items', async () => {
    await assert.rejects(fetchAllRecords(CFG, fakeFeed([new Response('[]', { status: 200 })]), noWait), /could not be read/)
  })
})

describe('syncLine and quantityText', () => {
  const base: StockSync = { id: 'x', trigger: 'nightly', started_at: '2026-12-16T20:30:00Z', finished_at: '2026-12-16T20:30:20Z',
    status: 'ok', seen: 430, added: 3, changed: 0, gone: 1, error: null }
  it('says what the last pull did', () => {
    assert.equal(syncLine(null), 'Not synced yet')
    assert.match(syncLine(base), /^Synced 17 Dec.* · 430 rolls · 3 new, 1 no longer in stock$/)
    assert.match(syncLine({ ...base, seen: 1, added: 0, gone: 0 }), / · 1 roll$/)
    assert.match(syncLine({ ...base, status: 'failed', error: 'the ERP refused the key' }), /Last sync failed .*the ERP refused the key/)
    assert.equal(syncLine({ ...base, status: 'running' }, Date.parse(base.started_at) + 60_000), 'Syncing with the ERP…')
    assert.match(syncLine({ ...base, status: 'running' }, Date.parse(base.started_at) + 3_600_000), /did not finish/)
  })
  it('shows a quantity with its unit', () => {
    assert.equal(quantityText(null, 'm'), '—')
    assert.equal(quantityText(1250.5, 'm'), '1,250.5 m')
  })
})

describe('migration 20271024000000, the page and the nightly run', () => {
  const sql = readFileSync('supabase/migrations/20271024000000_fabric_stock.sql', 'utf8')
  it('clients only read; row security is forced', () => {
    assert.match(sql, /revoke all on public\.fabric_stock_items, public\.fabric_stock_syncs from anon, authenticated, public;/)
    assert.match(sql, /grant select on public\.fabric_stock_items, public\.fabric_stock_syncs to authenticated;/)
    assert.match(sql, /force row level security/)
    assert.doesNotMatch(sql, /grant (insert|update|delete)/i)
  })
  it('runs once a night from vercel.json, with time for one busy wait', () => {
    const crons = JSON.parse(readFileSync('vercel.json', 'utf8')).crons as { path: string; schedule: string }[]
    assert.deepEqual(crons.filter(c => c.path === '/api/inventory/fabric-stock/sync'), [{ path: '/api/inventory/fabric-stock/sync', schedule: '30 20 * * *' }])
    assert.match(readFileSync('src/app/api/inventory/fabric-stock/sync/route.ts', 'utf8'), /export const maxDuration = 150/)
  })
  it('the page lists only rolls in stock, and never shows the rack', () => {
    assert.match(readFileSync('src/lib/inventory/fabricStock.ts', 'utf8'), /\.eq\('in_erp', true\)/)
    const screen = readFileSync('src/components/inventory/FabricStockScreen.tsx', 'utf8')
    assert.doesNotMatch(screen, /rack/i)
    assert.doesNotMatch(screen, /Not in ERP/)
  })
})
