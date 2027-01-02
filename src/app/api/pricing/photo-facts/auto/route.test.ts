/**
 * GET /api/pricing/photo-facts/auto, the handler run against a stand-in for Supabase and the reading service behind a
 * stubbed `fetch`. Proves the door, that readings and bad photos are handed back, and that a failure of the service
 * (no credit, or nothing in time) stops the run and is not held against the photos.
 */
import { strict as assert } from 'node:assert'
import { readFileSync } from 'node:fs'
import { afterEach, beforeEach, describe, test } from 'node:test'
import { GET } from './route'

const realFetch = globalThis.fetch
const realError = console.error
const saved = { ...process.env }
const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2])
const FACTS = { kind: 'chair', arms: 'yes', back: 'cane', seat: 'cane', base: 'four_legs', top: 'none', metal: 'none', carving: 'no', confidence: 90, note: 'Cane' }
let queue: string[][]
let claims: number
let done: { p_results: Record<string, unknown>[]; p_stop: string | null }[]
let asked: number
let spent: number[]
let service: () => Response | Promise<Response>

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
const get = (secret = 'cron-secret') => GET(new Request('http://localhost/api/pricing/photo-facts/auto', { headers: { authorization: `Bearer ${secret}` } }))

beforeEach(() => {
  queue = []; claims = 0; done = []; asked = 0; spent = []
  service = () => json({ stop_reason: 'end_turn', usage: { input_tokens: 2000, output_tokens: 200 }, content: [{ type: 'text', text: JSON.stringify(FACTS) }] })
  Object.assign(process.env, { CRON_SECRET: 'cron-secret', ANTHROPIC_API_KEY: 'key', NEXT_PUBLIC_SUPABASE_URL: 'http://supabase.test', SUPABASE_SERVICE_ROLE_KEY: 'service-key' })
  console.error = () => {}
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = input instanceof Request ? input.url : String(input)
    if (url.startsWith('https://api.anthropic.com')) { asked++; return service() }
    if (url.endsWith('/rpc/pricing_photo_auto_claim')) { claims++; return json((queue.shift() ?? []).map(key => ({ key, label: null }))) }
    if (url.endsWith('/rpc/pricing_photo_auto_done')) { done.push(JSON.parse(String(init?.body))); return new Response(null, { status: 204 }) }
    if (url.endsWith('/rpc/pricing_photo_spend')) { spent.push(JSON.parse(String(init?.body)).p_inr); return json(90) }
    if (url.includes('/storage/v1/object/')) return url.includes('gone') ? json({ message: 'not found' }, 404) : new Response(JPEG, { headers: { 'content-type': 'image/jpeg' } })
    throw new Error(`unexpected ${url}`)
  }) as typeof fetch
})
afterEach(() => { globalThis.fetch = realFetch; console.error = realError; process.env = { ...saved } })

const key = (n: string) => `quotation-images/a/${n}.jpg`

describe('the automatic photo reading', () => {
  test('a wrong secret, or none set, touches nothing', async () => {
    assert.equal((await get('wrong')).status, 401)
    delete process.env.CRON_SECRET
    assert.equal((await get()).status, 503)
    assert.equal(claims + asked, 0)
  })
  test('nothing waiting: one question to the database, no photo sent', async () => {
    assert.deepEqual(await (await get()).json(), { read: 0, failed: 0, inr: 0, stopped: null })
    assert.deepEqual([claims, asked, done.length], [1, 0, 0])
  })
  test('good photos are kept and one that cannot be opened is reported; then the next batch', async () => {
    queue = [[key('1'), key('gone')], [key('2')]]
    const run = await (await get()).json()
    assert.deepEqual([run.read, run.failed, run.stopped], [2, 1, null])
    assert.deepEqual(spent.map(x => x.toFixed(3)), ['0.030', '0.030'], '3 paise a photo; one that cannot be opened costs nothing')
    assert.deepEqual(done[0], { p_results: [{ key: key('1'), facts: FACTS, model: 'claude-haiku-5-5' }, { key: key('gone'), error: 'The photo could not be opened.' }], p_stop: null })
  })
  test('at most 20 photos a run', async () => {
    queue = Array.from({ length: 6 }, (_, i) => Array.from({ length: 5 }, (_, j) => key(`${i}${j}`)))
    await get()
    assert.deepEqual([claims, asked], [4, 20])
  })
  test('no credit: the run stops, says why, and the photos get their try back', async () => {
    queue = [[key('1'), key('gone')], [key('2')]]
    service = () => json({ error: { type: 'invalid_request_error', message: 'Your credit balance is too low.' } }, 400)
    await get()
    assert.equal(done.length, 1)
    assert.match(done[0].p_stop ?? '', /credit balance is too low/)
    assert.deepEqual(done[0].p_results, [{ key: key('1'), service: true }, { key: key('gone'), error: 'The photo could not be opened.' }])
  })
  test('a photo the service refuses counts against that photo; the run goes on', async () => {
    queue = [[key('1')], [key('2')]]
    service = () => json({ error: { type: 'invalid_request_error', message: 'Could not process image' } }, 400)
    await get()
    assert.equal(done.length, 2)
    assert.equal(done[0].p_stop, null)
    assert.match(String(done[0].p_results[0].error), /Could not process image/)
  })
  test('not one photo of a batch back in time is the service, not the photos', async () => {
    queue = [[key('1'), key('2')]]
    service = () => { throw new Error('timeout') }
    await get()
    assert.equal(done[0].p_stop, 'Reading took too long.')
    assert.deepEqual(done[0].p_results.map(r => r.service), [true, true])
  })
  test('every update in its database functions has a where: the live API refuses one without (2 Jan 2027, the job never ran)', () => {
    const sql = readFileSync('supabase/migrations/20271101000000_pricing_photo_auto_where.sql', 'utf8').replace(/--.*$/gm, '')
    const updates = sql.match(/^\s*update public\.[^;$]+/gm) ?? []
    assert.equal(updates.length, 7)
    for (const u of updates) assert.match(u, /\bwhere\b/, u)
  })
  test('scheduled every 10 minutes, and the batch in hand can finish', () => {
    const { crons } = JSON.parse(readFileSync('vercel.json', 'utf8')) as { crons: { path: string; schedule: string }[] }
    assert.deepEqual(crons.filter(c => c.path.includes('photo-facts')), [{ path: '/api/pricing/photo-facts/auto', schedule: '5-59/10 * * * *' }])
    const route = readFileSync('src/app/api/pricing/photo-facts/auto/route.ts', 'utf8')
    assert.match(route, /maxDuration = 300/); assert.match(route, /WORK_MS = 180_000/)
  })
})
