// Sharing a structure page with the person it is about (20271046000000). The SQL is source-pinned here; it was also
// rehearsed on the live database inside a rolled-back transaction (each person reads only their own page; every owner
// door refuses them). Behaviour-tested where it is plain TypeScript. NO scheme value or person's name is used here.
import { describe, test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { isPersistableKey } from '@/lib/queryPersist/persistedCache'
import type { RpcClient } from '../api'
import { listSharePeople, readMyOffer, shareOwnerDoc } from './offerApi'
import { mapOwnerError, NOT_AVAILABLE } from './ownerApi'

const read = (p: string) => readFileSync(join(process.cwd(), p), 'utf8').replace(/\r/g, '')
const code = (src: string) => src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*(\/\/|--).*$/gm, '')
const MIGRATION = 'supabase/migrations/20271046000000_incentive_owner_share.sql'
const A = '11111111-1111-4111-8111-111111111111'

type Reply = { data?: unknown; error?: { message: string; code?: string } }
function fakeClient(replies: Record<string, Reply>, calls: { fn: string; args?: Record<string, unknown> }[] = []): RpcClient {
  return { rpc: async (fn, args) => { calls.push({ fn, args }); const r = replies[fn] ?? {}; return { data: r.data ?? null, error: r.error ?? null } } }
}

describe('the database: a person reads their own page and nothing else', () => {
  const body = code(read(MIGRATION))
  test("the person's door takes nothing and answers for auth.uid() alone, with no module grant needed", () => {
    assert.match(body, /create or replace function public\.incentive_my_offer\(\)\s*\nreturns jsonb/)
    assert.match(body, /v_me\s+uuid := auth\.uid\(\)/)
    assert.match(body, /where d\.shared_with = v_me and d\.kind = 'structure'/)
    const fn = body.slice(body.indexOf('function public.incentive_my_offer()'), body.indexOf('revoke all on function public.incentive_owner_docs_list()'))
    assert.ok(!/incentive_assert_owner|p_key|p_user/.test(fn), 'nothing in it names another page or person')
  })
  test('one page per person, structure pages only, nothing shared by the migration', () => {
    assert.match(body, /create unique index incentive_owner_docs_one_per_person\s+on public\.incentive_owner_docs \(shared_with\) where shared_with is not null/)
    assert.match(body, /check \(shared_with is null or kind = 'structure'\)/)
    assert.match(body, /nothing is shared by a migration/)
  })
  test('the rule set reaches the person without the calculator\'s own pay figures and samples', () => {
    assert.match(body, /jsonb_set\(r\.payload - 'samples' - 'start', '\{pay\}', '\{"oldFixed": 0, "newGross": 0, "deduction": 0\}'::jsonb\)/)
  })
  test('sharing, the picker and the list ask the owner lock first; anon calls nothing', () => {
    for (const fn of ['incentive_owner_docs_list()', 'incentive_owner_share_people()', 'incentive_owner_doc_share(p_key text, p_user uuid)']) {
      const at = body.indexOf(`function public.${fn}`)
      assert.ok(at > 0, fn)
      assert.match(body.slice(at, at + 400), /v_actor uuid := public\.incentive_assert_owner\(\)/, `${fn} asks the lock`)
    }
    assert.equal((body.match(/from public, anon;/g) ?? []).length, 4)
    assert.ok(!/grant execute[^;]*to anon/.test(body))
  })
})

describe('the helpers', () => {
  test('the person sends no argument at all; nothing shared is an empty answer, not an error', async () => {
    const calls: { fn: string; args?: Record<string, unknown> }[] = []
    const none = await readMyOffer(fakeClient({}, calls))
    assert.ok(none.ok && none.offer === null)
    assert.deepEqual(calls, [{ fn: 'incentive_my_offer', args: undefined }])
    const mine = await readMyOffer(fakeClient({ incentive_my_offer: { data: { title: 'T', payload: {}, figures: null, updated_at: 'x', shared_at: 'y', rules: {} } } }))
    assert.ok(mine.ok && mine.offer?.title === 'T')
    const signedOut = await readMyOffer(fakeClient({ incentive_my_offer: { error: { message: 'INCENTIVE_UNAUTHENTICATED: sign in first', code: '28000' } } }))
    assert.ok(!signedOut.ok && signedOut.failure.status === 401)
  })
  test('sharing: a bad key or id is never sent; refused looks like missing; the two share refusals read plainly', async () => {
    const calls: { fn: string; args?: Record<string, unknown> }[] = []
    assert.deepEqual(await shareOwnerDoc(fakeClient({}, calls), '../x', A), { ok: false, failure: NOT_AVAILABLE })
    const bad = await shareOwnerDoc(fakeClient({}, calls), 'a-page', 'not-an-id')
    assert.ok(!bad.ok && bad.failure.status === 400)
    assert.equal(calls.length, 0)
    assert.deepEqual(await shareOwnerDoc(fakeClient({}, calls), 'a-page', A), { ok: true })
    assert.deepEqual(await shareOwnerDoc(fakeClient({}, calls), 'a-page', null), { ok: true })
    assert.deepEqual(calls.map(c => c.args), [{ p_key: 'a-page', p_user: A }, { p_key: 'a-page', p_user: null }])
    const refused = await shareOwnerDoc(fakeClient({ incentive_owner_doc_share: { error: { message: 'INCENTIVE_FORBIDDEN: x', code: '42501' } } }), 'a-page', A)
    assert.deepEqual(refused, { ok: false, failure: NOT_AVAILABLE })
    assert.equal(mapOwnerError({ message: 'INCENTIVE_SHARE_TAKEN: x', code: '23505' }).status, 409)
    assert.equal(mapOwnerError({ message: 'INCENTIVE_SHARE_INVALID: x', code: '22023' }).code, 'INVALID')
    const people = await listSharePeople(fakeClient({ incentive_owner_share_people: { error: { message: 'INCENTIVE_FORBIDDEN: x', code: '42501' } } }))
    assert.ok(!people.ok && people.failure.status === 404)
  })
})

describe('the routes and screens', () => {
  test('every new route: View As refused first, signed-out is 401, cookie session only, the caller names no person', () => {
    for (const f of ['src/app/api/incentives/my-offer/route.ts', 'src/app/api/incentives/owner/people/route.ts', 'src/app/api/incentives/owner/docs/[key]/share/route.ts']) {
      const c = code(read(f))
      assert.match(c, /isPreviewRequest\(request\.headers\)/, f)
      assert.ok(c.indexOf('isPreviewRequest') < c.indexOf('signedIn()'), `${f}: refused before anything is read`)
      assert.match(c, /if \(!user\) return unauthenticated\(\)/, f)
      assert.ok(!/service|admin'|createClient|searchParams|cookies\(\)/.test(c), f)
    }
    assert.ok(!/params|request\.json/.test(code(read('src/app/api/incentives/my-offer/route.ts'))), 'the person\'s route reads nothing from the request')
  })
  test("the person's screen sends nothing, asks nothing under View As, and draws no owner tools", () => {
    const screen = code(read('src/components/incentive/MyOfferScreen.tsx'))
    assert.match(screen, /enabled: !!profile && !previewing/)
    assert.match(screen, /<StructureBody model=\{model\} \/>/, 'no tools, so no Adjust figures')
    assert.ok(!/FiguresPanel|saveFigures|fetchOwnerDoc\b/.test(screen))
    assert.match(read('src/app/my-offer/layout.tsx'), /router\.replace\(`\/login\?redirect=/)
  })
  test('My Incentive links to the reader\'s own page only when one is shared, and asks nothing under View As', () => {
    const card = code(read('src/components/incentive/OfferCard.tsx'))
    assert.match(card, /queryKey: ownerKeys\.myOffer, queryFn: fetchMyOffer, enabled: signedIn && !previewing/)
    assert.match(card, /if \(previewing \|\| !q\.data\) return null/)
    assert.match(card, /href=\{MY_OFFER_PATH\}/)
    assert.match(read('src/components/incentive/MyIncentiveScreen.tsx'), /<OfferCard signedIn=\{!!profile\} \/>/)
  })
  test('the offer page can be saved as a PDF through the print window, without the menu, and the pods section draws a map', () => {
    const src = code(read('src/components/incentive/MyOfferScreen.tsx'))
    assert.match(src, /window\.print\(\)/)
    const css = read('src/components/incentive/incentive.module.css')
    assert.match(css, /@media print[^}]*hideOnPrint[\s\S]*boe-sidebar/)
    const body = read('src/components/incentive/StructureBody.tsx')
    assert.match(body, /<PodMap \/>/)
    assert.doesNotMatch(body.slice(body.indexOf('function PodMap'), body.indexOf('function LetterSection')), /[\u20b9]|\d{3,}/)
  })
  test('the owner can download each structure page as a PDF too, from the owner bar that does not print', () => {
    const src = code(read('src/components/incentive/OwnerStructureScreen.tsx'))
    assert.match(src, /window\.print\(\)[\s\S]*Download PDF/)
    assert.match(src, /className=\{`\$\{p\.ownerBar\} \$\{p\.noPrint\}`\}/)
  })
  test('the offer page opens with a how-to panel, only when the page is drawn, and holds no figures', () => {
    const src = code(read('src/components/incentive/MyOfferScreen.tsx'))
    assert.match(src, /const shown = !previewing && model && !open\n/)
    assert.match(src, /\{shown && <HowTo blocks=\{'layout' in model\} \/>\}/)
    assert.doesNotMatch(src.slice(src.indexOf('function HowTo'), src.indexOf('export function MyOfferScreen')), /[\u20b9]|\d{2,}/)
  })
  test("the person's page is never kept in the device's copy of the cache", () => {
    assert.match(read('src/components/incentive/ownerClient.ts'), /myOffer: \['incentive', 'my-offer'\]/)
    assert.equal(isPersistableKey(['incentive', 'my-offer'], 'user-1'), false)
    assert.equal(isPersistableKey(['incentive', 'owner', 'people'], 'user-1'), false)
  })
})
