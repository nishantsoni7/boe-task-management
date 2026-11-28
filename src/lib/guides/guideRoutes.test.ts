/**
 * /api/guides/[guide] and /api/guides/[guide]/pdf — the handlers, executed.
 *
 * Runs the exported GET functions end to end: the real @supabase/ssr cookie session, the real supabase-js user, rpc and
 * storage calls and the real route logic, against a small Supabase stand-in behind a stubbed `fetch`. No database or bucket
 * is touched.
 *
 * WHAT IT PROVES
 *   · the guide opens for a person who may ENTER its module (Sales for the lead guide, Orders for the order guide) and for
 *     an admin, and for nobody else: another module's user, an inactive or deleted user and an anonymous caller are refused
 *     and storage is never asked to sign anything
 *   · the pictures are signed under guides/<key>/ for two hours, once, and a picture with no stored file is left out
 *   · the PDF answers with a redirect to a 60-second link that carries the saved name
 *   · an unknown guide is a 404, not a path into the bucket
 *
 * Run:
 *   npx tsx --test src/lib/guides/guideRoutes.test.ts
 */

import { test, describe, before, after, beforeEach } from 'node:test'
import assert from 'node:assert/strict'
import { AsyncLocalStorage } from 'node:async_hooks'
import { GUIDES, guidePictures } from './guides'

const globalWithStorage = globalThis as { AsyncLocalStorage?: unknown }
if (!globalWithStorage.AsyncLocalStorage) globalWithStorage.AsyncLocalStorage = AsyncLocalStorage

type Handler = (req: Request, ctx: { params: Promise<{ guide: string }> }) => Promise<Response>
let listGet: Handler
let pdfGet: Handler
let inRequestScope: <T>(cookieHeader: string, fn: () => Promise<T>) => Promise<T>

// ─── Sessions ────────────────────────────────────────────────────────────────

const SUPABASE_URL = 'https://stub.supabase.co'
const b64url = (s: string) => Buffer.from(s, 'utf8').toString('base64url')
const FAR_FUTURE = 4102444800 // 2100-01-01

function accessToken(sub: string): string {
  return [b64url(JSON.stringify({ alg: 'HS256', typ: 'JWT' })), b64url(JSON.stringify({ sub, role: 'authenticated', exp: FAR_FUTURE })), 'sig'].join('.')
}

function subjectOf(token: string): string | null {
  try {
    return JSON.parse(Buffer.from(token.split('.')[1] ?? '', 'base64url').toString('utf8')).sub ?? null
  } catch {
    return null
  }
}

function sessionCookie(userId: string): string {
  const session = {
    access_token: accessToken(userId), refresh_token: `refresh-${userId}`, token_type: 'bearer',
    expires_in: 3600, expires_at: FAR_FUTURE,
    user: { id: userId, aud: 'authenticated', role: 'authenticated', email: `${userId}@example.invalid` },
  }
  return `sb-stub-auth-token=base64-${b64url(JSON.stringify(session))}`
}

// ─── Fixtures ────────────────────────────────────────────────────────────────

const SALES_USER  = '11111111-1111-4111-8111-111111111111'
const ORDERS_USER = '22222222-2222-4222-8222-222222222222'
const ADMIN       = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
const OUTSIDER    = '33333333-3333-4333-8333-333333333333'
const INACTIVE    = '55555555-5555-4555-8555-555555555555'
const DELETED     = '66666666-6666-4666-8666-666666666666'

const USERS = [
  { id: SALES_USER, is_active: true, is_deleted: false },
  { id: ORDERS_USER, is_active: true, is_deleted: null },
  { id: ADMIN, is_active: true, is_deleted: false },
  { id: OUTSIDER, is_active: true, is_deleted: false },
  { id: INACTIVE, is_active: false, is_deleted: false },
  { id: DELETED, is_active: true, is_deleted: true },
]

/** What module_entry_open answers for each person, per module. The inactive and deleted users still hold the grant. */
const ENTRY: Record<string, string[]> = {
  [SALES_USER]: ['sales'],
  [ORDERS_USER]: ['orders'],
  [ADMIN]: ['sales', 'orders'],
  [INACTIVE]: ['sales', 'orders'],
  [DELETED]: ['sales', 'orders'],
}

/** Storage keys that exist. The PDFs are always there; a picture can be knocked out per test. */
let stored: Set<string>
let signCalls: { paths: string[]; expiresIn: number }[]

// ─── A Supabase stand-in, only as wide as these routes use ───────────────────

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })

async function fakeFetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const req = new Request(input, init)
  const url = new URL(req.url)
  const bearer = (req.headers.get('authorization') ?? '').replace(/^Bearer\s+/i, '')

  if (url.pathname === '/auth/v1/user') {
    const sub = subjectOf(bearer)
    return sub ? json(200, { id: sub, aud: 'authenticated', role: 'authenticated' }) : json(401, { message: 'invalid JWT' })
  }

  if (url.pathname === '/rest/v1/users') {
    const id = (url.searchParams.get('id') ?? '').replace(/^eq\./, '')
    const rows = USERS.filter(u => u.id === id)
    if ((req.headers.get('accept') ?? '').includes('vnd.pgrst.object')) {
      return rows.length === 1 ? json(200, rows[0]) : json(406, { code: 'PGRST116', message: 'no rows', details: null, hint: null })
    }
    return json(200, rows)
  }

  if (url.pathname === '/rest/v1/rpc/module_entry_open') {
    const body = JSON.parse(await req.text()) as { p_module_key: string }
    const sub = subjectOf(bearer)
    return json(200, !!sub && (ENTRY[sub] ?? []).includes(body.p_module_key))
  }

  // Signing, one picture list at a time (POST .../object/sign/<bucket>) or one file (POST .../object/sign/<bucket>/<path>).
  const sign = url.pathname.match(/^\/storage\/v1\/object\/sign\/order-files(?:\/(.+))?$/)
  if (sign && req.method === 'POST') {
    const body = JSON.parse(await req.text()) as { expiresIn: number; paths?: string[] }
    if (sign[1]) {
      const path = decodeURIComponent(sign[1])
      signCalls.push({ paths: [path], expiresIn: body.expiresIn })
      return stored.has(path)
        ? json(200, { signedURL: `/object/sign/order-files/${path}?token=t-${body.expiresIn}` })
        : json(400, { statusCode: '404', error: 'not_found', message: 'Object not found' })
    }
    signCalls.push({ paths: body.paths ?? [], expiresIn: body.expiresIn })
    return json(200, (body.paths ?? []).map(path => stored.has(path)
      ? { error: null, path, signedURL: `/object/sign/order-files/${path}?token=t-${body.expiresIn}` }
      : { error: 'Object not found', path, signedURL: null }))
  }

  throw new Error(`unexpected request: ${req.method} ${url.pathname}`)
}

const realFetch = globalThis.fetch
const ENV_KEYS = ['NEXT_PUBLIC_SUPABASE_URL', 'NEXT_PUBLIC_SUPABASE_ANON_KEY', 'SUPABASE_SERVICE_ROLE_KEY'] as const
const savedEnv: Partial<Record<(typeof ENV_KEYS)[number], string | undefined>> = {}

before(async () => {
  for (const k of ENV_KEYS) savedEnv[k] = process.env[k]
  process.env.NEXT_PUBLIC_SUPABASE_URL = SUPABASE_URL
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = 'stub-anon-key'
  process.env.SUPABASE_SERVICE_ROLE_KEY = 'stub-service-role-key'
  globalThis.fetch = fakeFetch as typeof fetch

  const [list, pdf, work, workUnit, cookieLib] = await Promise.all([
    import('@/app/api/guides/[guide]/route'),
    import('@/app/api/guides/[guide]/pdf/route'),
    import('next/dist/server/app-render/work-async-storage.external'),
    import('next/dist/server/app-render/work-unit-async-storage.external'),
    import('next/dist/compiled/@edge-runtime/cookies'),
  ])
  listGet = list.GET
  pdfGet = pdf.GET
  inRequestScope = <T>(cookieHeader: string, fn: () => Promise<T>) => {
    const requestCookies = new cookieLib.RequestCookies(new Headers(cookieHeader ? { cookie: cookieHeader } : {}))
    const workStore = { route: '/api/guides/[guide]', forceStatic: false, dynamicShouldError: false, isStaticGeneration: false }
    const requestStore = { type: 'request', phase: 'render', cookies: requestCookies }
    return work.workAsyncStorage.run(workStore as never, () => workUnit.workUnitAsyncStorage.run(requestStore as never, fn))
  }
})

after(() => {
  globalThis.fetch = realFetch
  for (const k of ENV_KEYS) {
    if (savedEnv[k] === undefined) delete process.env[k]
    else process.env[k] = savedEnv[k]
  }
})

beforeEach(() => {
  signCalls = []
  stored = new Set(Object.values(GUIDES).flatMap(g => [`guides/${g.key}/guide.pdf`, ...guidePictures(g).map(p => `guides/${g.key}/${p.file}`)]))
})

const call = (handler: Handler, guide: string, userId: string | null) =>
  inRequestScope(userId ? sessionCookie(userId) : '', () =>
    handler(new Request(`http://localhost/api/guides/${guide}`), { params: Promise.resolve({ guide }) }))

// ─── Access ──────────────────────────────────────────────────────────────────

describe('who may open a guide — the entry rule of the module it explains', () => {
  for (const [who, id, guide] of [
    ['a Sales user, the lead guide', SALES_USER, 'lead'],
    ['an Orders user, the order guide', ORDERS_USER, 'order'],
    ['an admin, the lead guide', ADMIN, 'lead'],
    ['an admin, the order guide', ADMIN, 'order'],
  ] as const) {
    test(`${who}: pictures and PDF are signed`, async () => {
      const list = await call(listGet, guide, id)
      assert.equal(list.status, 200)
      const pdf = await call(pdfGet, guide, id)
      assert.equal(pdf.status, 302)
    })
  }

  for (const [who, id, guide, status] of [
    ['an Orders user asking for the lead guide', ORDERS_USER, 'lead', 403],
    ['a Sales user asking for the order guide', SALES_USER, 'order', 403],
    ['a signed-in user with no module access', OUTSIDER, 'lead', 403],
    ['an inactive user, even with the grant', INACTIVE, 'order', 403],
    ['a deleted user, even with the grant', DELETED, 'lead', 403],
    ['an anonymous caller', null, 'lead', 401],
  ] as const) {
    test(`${who} is refused (${status}) and nothing is signed`, async () => {
      for (const handler of [listGet, pdfGet]) {
        const res = await call(handler, guide, id)
        assert.equal(res.status, status)
        assert.equal(res.headers.get('location'), null)
      }
      assert.equal(signCalls.length, 0)
    })
  }

  test('an unknown guide is a 404 and never becomes a storage path', async () => {
    for (const bad of ['finance', '..%2Flead', 'lead/../order', '']) {
      for (const handler of [listGet, pdfGet]) assert.equal((await call(handler, bad, ADMIN)).status, 404)
    }
    assert.equal(signCalls.length, 0)
  })
})

// ─── The pictures ────────────────────────────────────────────────────────────

describe('the picture links', () => {
  test('every picture is signed once, under guides/<key>/, for two hours', async () => {
    const res = await call(listGet, 'lead', SALES_USER)
    const body = await res.json() as { files: Record<string, string> }
    const expected = guidePictures(GUIDES.lead).map(p => p.file).sort()
    assert.deepEqual(Object.keys(body.files).sort(), expected)
    assert.equal(signCalls.length, 1, 'one signing call, not one per picture')
    assert.equal(signCalls[0].expiresIn, 7200)
    assert.deepEqual(signCalls[0].paths.slice().sort(), expected.map(f => `guides/lead/${f}`))
    for (const link of Object.values(body.files)) assert.ok(link.startsWith(`${SUPABASE_URL}/storage/v1/object/sign/order-files/guides/lead/`))
    assert.match(res.headers.get('cache-control') ?? '', /no-store/)
  })

  test('a picture with no stored file is left out, the rest still come', async () => {
    stored.delete('guides/order/order-upload.png')
    const body = await (await call(listGet, 'order', ORDERS_USER)).json() as { files: Record<string, string> }
    assert.ok(!('order-upload.png' in body.files))
    assert.equal(Object.keys(body.files).length, guidePictures(GUIDES.order).length - 1)
  })
})

// ─── The PDF ─────────────────────────────────────────────────────────────────

describe('the PDF download', () => {
  for (const guide of ['lead', 'order'] as const) {
    test(`${guide}: a redirect to a 60-second storage link that saves under the guide's name`, async () => {
      const res = await call(pdfGet, guide, ADMIN)
      assert.equal(res.status, 302)
      const location = new URL(res.headers.get('location') ?? '')
      assert.equal(location.origin, SUPABASE_URL)
      assert.equal(location.pathname, `/storage/v1/object/sign/order-files/guides/${guide}/guide.pdf`)
      assert.equal(location.searchParams.get('download'), GUIDES[guide].pdfName)
      assert.deepEqual(signCalls, [{ paths: [`guides/${guide}/guide.pdf`], expiresIn: 60 }])
      assert.match(res.headers.get('cache-control') ?? '', /no-store/)
    })
  }

  test('a PDF that is not in storage is reported, not redirected', async () => {
    stored.delete('guides/lead/guide.pdf')
    const res = await call(pdfGet, 'lead', ADMIN)
    assert.equal(res.status, 502)
    assert.equal(res.headers.get('location'), null)
  })
})
