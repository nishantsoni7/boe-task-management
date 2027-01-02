import { strict as assert } from 'node:assert'
import { readFileSync } from 'node:fs'
import { afterEach, beforeEach, test } from 'node:test'
import { GET } from './route'

const real = globalThis.fetch, error = console.error, log = console.log, saved = { ...process.env }
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
const get = (secret = 's') => GET(new Request('http://localhost/api/sales/leads/read', { headers: { authorization: `Bearer ${secret}` } }))
const ok = { summary: 'Wants chairs.', project: 'cafe', seats: 60, pieces: 0, rooms: 0, city: '', products: [], days: 0, asker: 'owner', buyer: 'yes' }
let queue: string[][], claims: number, done: Record<string, unknown>[][], service: () => Response

beforeEach(() => {
  queue = []; claims = 0; done = []
  service = () => json({ stop_reason: 'end_turn', content: [{ type: 'text', text: JSON.stringify(ok) }] })
  Object.assign(process.env, { CRON_SECRET: 's', ANTHROPIC_API_KEY: 'key', NEXT_PUBLIC_SUPABASE_URL: 'http://supabase.test', SUPABASE_SERVICE_ROLE_KEY: 'service-key' })
  console.error = console.log = () => {}
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = input instanceof Request ? input.url : String(input)
    if (url.startsWith('https://api.anthropic.com')) return service()
    if (url.endsWith('/rpc/sales_lead_reads_claim')) { claims++; return json((queue.shift() ?? []).map(id => ({ id, version: 3, requirement: '60 chairs', notes: null }))) }
    if (url.endsWith('/rpc/sales_lead_reads_done')) { done.push(JSON.parse(String(init?.body)).p_results); return new Response(null, { status: 204 }) }
    throw new Error(`unexpected ${url}`)
  }) as typeof fetch
})
afterEach(() => { globalThis.fetch = real; console.error = error; console.log = log; process.env = { ...saved } })

test('the door: a wrong secret, or none set, touches nothing', async () => {
  assert.equal((await get('wrong')).status, 401)
  delete process.env.CRON_SECRET
  assert.equal((await get()).status, 503)
  assert.equal(claims, 0)
})
test('readings are handed back with the version they were made from, then the next batch', async () => {
  queue = [['a', 'b'], ['c']]
  assert.deepEqual(await (await get()).json(), { read: 3, failed: 0, stopped: null })
  assert.deepEqual(done.map(d => d.map(r => [r.id, r.version])), [[['a', 3], ['b', 3]], [['c', 3]]])
})
test('a failed service stops the run and gives the tries back', async () => {
  queue = [['a', 'b'], ['c']]
  service = () => json({}, 529)
  const run = await (await get()).json()
  assert.deepEqual([run.read, run.failed, run.stopped, claims], [0, 2, 'status 529', 1])
  assert.deepEqual(done, [[{ id: 'a', service: true }, { id: 'b', service: true }]])
})
test('Vercel runs it every 2 minutes', () => {
  assert.ok(JSON.parse(readFileSync('vercel.json', 'utf8')).crons.some((c: { path: string; schedule: string }) => c.path === '/api/sales/leads/read' && c.schedule === '*/2 * * * *'))
})
