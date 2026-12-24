// Final offers (20271060000000): locked versions, one acceptance, the history. The SQL is source-pinned here and was
// rehearsed on the live schema inside a rolled-back transaction (supabase/tests/incentives_final_offer_rehearsal_footer.sql).
// Every figure below belongs to the fictional example set.
import { describe, test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { isPersistableKey } from '@/lib/queryPersist/persistedCache'
import { FOR_YOU_ITEMS } from '@/lib/modules/forYouCatalogue'
import { incentiveOfferCard } from '@/lib/modules/forYouWork'
import type { RpcClient } from '../api'
import { EXAMPLE_PAGE, EXAMPLE_SENIOR_RULES } from './exampleSeniorRules'
import { acceptOffer, lockOffer, readOfferState, readOfferVersion } from './offerApi'
import { inr } from './format'
import { offerChanges, offerModel as anyModel, offerStanding, offerTime, type OfferCopy, type OfferEntry } from './offerView'
import type { PageModel } from './page'
import { mapOwnerError, NOT_AVAILABLE } from './ownerApi'

const read = (p: string) => readFileSync(join(process.cwd(), p), 'utf8').replace(/\r/g, '')
const code = (src: string) => src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*(\/\/|--).*$/gm, '')
const SQL = code(read('supabase/migrations/20271060000000_incentive_final_offer.sql'))
const fn = (name: string) => { const at = SQL.indexOf(`function public.${name}(`); return SQL.slice(at, SQL.indexOf('$fn$;', at)) }
const offerModel = (o: OfferCopy) => anyModel(o) as PageModel | null // every copy here is a structure page
const ID = '11111111-1111-4111-8111-111111111111'
const copy = (payload: object, figures: unknown = null) => ({ title: 'T', payload, figures, rules: EXAMPLE_SENIOR_RULES })

describe('the database', () => {
  test('the versions are closed to clients, and a locked row takes one change only: the acceptance', () => {
    assert.match(SQL, /alter table public\.incentive_offer_versions enable row level security/)
    assert.ok(!/create policy/i.test(SQL) && !/grant (select|insert|update|delete)/i.test(SQL))
    assert.match(SQL, /before update or delete on public\.incentive_offer_versions/)
    assert.match(SQL, /before truncate on public\.incentive_offer_versions/)
    assert.match(fn('incentive_offer_versions_guard'), /old\.accepted_at is not null or new\.accepted_at is null/)
  })
  test('the owner lock guards locking and the state; accepting is for the caller alone, on the one pending version', () => {
    for (const f of ['incentive_owner_offer_state', 'incentive_offer_lock']) assert.match(fn(f), /v_actor uuid := public\.incentive_assert_owner\(\)/, f)
    const accept = fn('incentive_offer_accept')
    assert.match(accept, /v_me\s+uuid := auth\.uid\(\)/)
    assert.match(accept, /p_version is null or public\.incentive_offer_pending\(v_me\) is distinct from p_version/)
    for (const f of ['incentive_my_offer', 'incentive_offer_for_you']) assert.match(fn(f), /incentive_offer_pending\((v_me|auth\.uid\(\))\)/, `${f}: one answer to who must act`)
  })
  test('the lock copies the page inside the database and refuses a page that moved on', () => {
    const lock = fn('incentive_offer_lock')
    assert.match(lock, /v_doc\.updated_at is distinct from p_page_at or v_doc\.figures_updated_at is distinct from p_figures_at/)
    assert.ok(!/p_payload|p_figures[^_]|p_title/.test(lock), 'no content is taken from the browser')
  })
  test('the bundle keeps every earlier part, line for line, and gains one', () => {
    const old = read('supabase/migrations/20271047000000_for_you_bundle_hiring_dispatch.sql')
    for (const line of old.split('\n').filter(l => /v_data :=|elsif v_part|from public\.(for_you_item_settings|user_for_you_preferences)/.test(l))) assert.ok(SQL.includes(line.trim()), line)
    assert.match(SQL, /v_part = 'incentive_offer' then\s+v_data := public\.incentive_offer_for_you\(\)/)
  })
  test('a notice never holds a figure or undoes the action', () => {
    assert.equal((SQL.match(/exception when others then\s+raise warning/g) ?? []).length, 2)
    assert.ok(!/₹|salary of/i.test(SQL))
  })
})

describe('what changed between two copies', () => {
  const before = { ...EXAMPLE_PAGE, terms: { title: 'Terms', rows: [{ k: 'Start', text: 'In spring' }, { k: 'Leave', text: 'By agreement' }] } }
  test('the same copy changes nothing', () => assert.deepEqual(offerChanges(copy(before), copy(before)), []))
  test('a figure and the terms are named with what they were and are', () => {
    const after = { ...before, pay: { ...EXAMPLE_PAGE.pay, newFixed: 26000 }, terms: { title: 'Terms', rows: [{ k: 'Start', text: 'In summer' }, { k: 'Reviews', text: 'Yearly' }] } }
    assert.deepEqual(offerChanges(copy(before), copy(after)), [
      { label: 'New fixed salary', from: '₹24,000', to: '₹26,000' },
      { label: 'Start', from: 'In spring', to: 'In summer' },
      { label: 'Reviews', from: 'Not in the earlier offer', to: 'Yearly' },
      { label: 'Leave', from: 'By agreement', to: 'Taken out' },
    ])
  })
  test('a first list of terms is left to the note, not listed as changes', () => assert.deepEqual(offerChanges(copy(EXAMPLE_PAGE), copy(before)), []))
})

describe('the page', () => {
  test('the highlight, the terms, when incentive is paid and the target note are drawn with their figures; absent, nothing changes', () => {
    const m = offerModel(copy({ ...EXAMPLE_PAGE, highlight: { title: 'Early', text: 'From {newFixed}' }, terms: { title: 'Agreed', rows: [{ k: 'Pay', text: '{newFixed} a month' }] }, paidWhen: 'after both', targetNote: 'Lower at first', invite: { title: 'Join us', paras: ['One year with us.'], sign: 'The owners' }, welcome: 'Welcome' }))!
    assert.equal(m.highlight?.text, 'From ₹24,000')
    assert.deepEqual(m.terms?.rows, [{ k: 'Pay', text: '₹24,000 a month' }])
    assert.deepEqual(m.sections.slice(0, 2).map(x => x.id), ['top', 'terms'])
    assert.ok(m.steps.some(x => x.text.endsWith('Incentive is paid after both.')))
    const plain = offerModel(copy(EXAMPLE_PAGE))!
    const [y1, y2] = EXAMPLE_SENIOR_RULES.years
    const early = offerModel(copy({ ...EXAMPLE_PAGE, yearId: y2.id, capsTodayYearId: y1.id }))!.changes.find(c => c.key === 'caps')!
    assert.ok(early.today.startsWith(inr(Math.min(...y1.caps))) && early.next.startsWith(inr(Math.min(...y2.caps))), 'top amounts of an earlier year today, of the later year from now on')
    assert.equal(offerModel(copy({ ...EXAMPLE_PAGE, capsTodayYearId: 99 })), null)
    assert.equal(plain.terms, null)
    assert.deepEqual([m.invite?.paras, m.welcome, plain.invite, plain.welcome], [['One year with us.'], 'Welcome', null, null])
    assert.ok(plain.steps.some(x => x.text.endsWith('Incentive is paid once the order is dispatched.')))
    assert.equal(offerModel(copy({})), null, 'a copy that cannot be read is "not available", never a crash')
  })
  test('the history names each version by where it stands, and times are IST', () => {
    const e: OfferEntry = { id: ID, version: 1, note: null, changes: [], locked_at: '2026-12-24T20:00:00Z', locked_by_name: 'O', accepted_at: null, accepted_name: null, accepted_by_name: null }
    assert.equal(offerStanding(e, true).state, 'waiting')
    assert.equal(offerStanding(e, false).state, 'replaced')
    assert.equal(offerStanding({ ...e, accepted_at: e.locked_at }, false).state, 'accepted')
    assert.equal(offerStanding({ ...e, version: 0 }, true).state, 'shared')
    assert.match(offerTime(e.locked_at), /^25 Dec 2026, 1:30 am IST$/i)
  })
})

describe('the helpers, routes and screens', () => {
  test('ids and keys the database cannot hold are never sent; refusals read plainly', async () => {
    const calls: { fn: string; args?: Record<string, unknown> }[] = []
    const client: RpcClient = { rpc: async (f, args) => { calls.push({ fn: f, args }); return { data: { version: 1 }, error: null } } }
    assert.deepEqual(await acceptOffer(client, 'x', 'A B'), { ok: false, failure: NOT_AVAILABLE })
    assert.deepEqual(await readOfferVersion(client, 'x'), { ok: false, failure: NOT_AVAILABLE })
    assert.deepEqual(await readOfferState(client, '../x'), { ok: false, failure: NOT_AVAILABLE })
    assert.equal(calls.length, 0)
    assert.ok((await lockOffer(client, 'a-page', { note: 'n', changes: [], pageAt: 't', figuresAt: null })).ok)
    assert.deepEqual(calls[0].args, { p_key: 'a-page', p_note: 'n', p_changes: [], p_page_at: 't', p_figures_at: null })
    assert.equal(mapOwnerError({ message: 'INCENTIVE_OFFER_NOT_OPEN: x', code: '40001' }).code, 'NOT_OPEN')
    assert.equal(mapOwnerError({ message: 'INCENTIVE_OFFER_SAME: x', code: '22023' }).status, 409)
  })
  test('every route refuses View As before reading anything, and signed out is 401', () => {
    for (const f of ['my-offer/accept', 'my-offer/versions/[id]', 'owner/docs/[key]/offer']) {
      const c = code(read(`src/app/api/incentives/${f}/route.ts`))
      for (const part of c.split('export async function ').slice(1)) {
        assert.ok(part.indexOf('isPreviewRequest') >= 0 && part.indexOf('isPreviewRequest') < part.indexOf('signedIn()'), f)
        assert.match(part, /if \(!user\) return unauthenticated\(\)/, f)
      }
      assert.ok(!/service|admin'|createClient|searchParams/.test(c), f)
    }
  })
  test('unsaved figures cannot be locked, the accept box needs the tick and a name, and offers never reach the device cache', () => {
    assert.match(read('src/components/incentive/OfferLock.tsx'), /unsaved \? 'Save or reset the figures first\.'/)
    assert.match(read('src/components/incentive/OfferAccept.tsx'), /disabled=\{!read \|\| name\.trim\(\)\.length < 2 \|\| accept\.isPending\}/)
    for (const k of [['incentive', 'owner', 'offer', 'x'], ['incentive', 'offer-version', 'x'], ['for-you', 'work', 'incentive_offer', 'user-1']]) assert.equal(isPersistableKey(k, 'user-1'), false, k.join('/'))
  })
  test('the Modules card cannot be turned off, holds no figure and is gone once nothing is pending', () => {
    assert.equal(FOR_YOU_ITEMS.find(i => i.key === 'incentive_offer')?.defaultMode, 'always')
    assert.deepEqual(incentiveOfferCard(null), [])
    const [card] = incentiveOfferCard({ id: ID, version: 2, locked_at: '2026-12-24T10:00:00Z' })
    assert.equal(card.href, '/my-offer')
    assert.ok(!/₹|\d{3,}/.test(`${card.label} ${card.detail}`))
  })
})
