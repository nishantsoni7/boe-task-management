// The owner-only tools: who can reach them, and that nothing private can leak through the code. Source-pinned where the
// thing under test is SQL or a screen; behaviour-tested where it is plain TypeScript. NO scheme value, person name or
// real client type is used anywhere here: rule sets are the fictional ones.
import { describe, test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import '@/lib/permissions/modules'
import { getRegisteredModule } from '@/lib/permissions/registry'
import { PROTECTED_ACTIONS } from '@/lib/permissions/levels'
import { isPersistableKey } from '@/lib/queryPersist/persistedCache'
import type { RpcClient } from '../api'
import { defaultSettings } from './calculate'
import { EXAMPLE_SENIOR_RULES } from './exampleSeniorRules'
import { formToInput, initialForm, withSample } from './form'
import { FRAME_SANDBOX, frameHeightFrom, frameHtml } from './frame'
import { hubCards, listOwnerDocs, mapOwnerError, NOT_AVAILABLE, OWNER_DOC_KEY_RE, readOwnerDoc, saveOwnerFigures, type OwnerDocListItem } from './ownerApi'
import { parseSeniorRules } from './rules'

const read = (p: string) => readFileSync(join(process.cwd(), p), 'utf8').replace(/\r/g, '')
const code = (src: string) => src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*(\/\/|--).*$/gm, '')
const MIGRATION = 'supabase/migrations/20271044000000_incentive_owner_tools.sql'
const FIGURES_MIGRATION = 'supabase/migrations/20271045000000_incentive_owner_figures.sql'

type Reply = { data?: unknown; error?: { message: string; code?: string } }
function fakeClient(replies: Record<string, Reply>, calls: { fn: string; args?: Record<string, unknown> }[] = []): RpcClient {
  return { rpc: async (fn, args) => { calls.push({ fn, args }); const r = replies[fn] ?? {}; return { data: r.data ?? null, error: r.error ?? null } } }
}

describe('the database: structure only, closed, two locks', () => {
  const sql = read(MIGRATION)
  const body = code(sql)

  test('the grant is protected, deny-by-default, mirrored in the code registry', () => {
    assert.ok(getRegisteredModule('incentives')?.actions.some(a => a.actionKey === 'owner_tools'))
    assert.ok(PROTECTED_ACTIONS.has('owner_tools'))
    assert.match(body, /insert into public\.module_permission_actions[\s\S]*?false\s*\n\s*from public\.permission_modules pm/)
    assert.match(body, /role_permissions rp[\s\S]*?no role may hold owner_tools/, 'the migration checks no role holds it')
  })
  test('the store is closed to every client role, has no policy and starts empty', () => {
    assert.match(body, /alter table public\.incentive_owner_docs enable row level security/)
    assert.match(body, /revoke all on public\.incentive_owner_docs from anon, authenticated/)
    assert.ok(!/create policy/i.test(body), 'no policy: the functions are the only door')
    assert.ok(!/insert into public\.incentive_owner_docs/i.test(body), 'content is never loaded from a migration')
    assert.ok(!/grant (select|insert|update|delete)[^;]*incentive_owner_docs/i.test(body), 'no client privilege on the table')
  })
  test('both doors ask the lock first; the lock asks the grant AND the owner account', () => {
    for (const fn of ['incentive_owner_docs_list', 'incentive_owner_doc_read']) {
      const def = body.slice(body.indexOf(`function public.${fn}`))
      assert.match(def.slice(0, def.indexOf('end;')), /v_actor uuid := public\.incentive_assert_owner\(\)/, `${fn}: the lock is its first act`)
    }
    const lock = body.slice(body.indexOf('function public.incentive_assert_owner'), body.indexOf('function public.incentive_owner_docs_list'))
    assert.match(lock, /incentive_assert_action\('owner_tools'\)/)
    assert.match(lock, /u\.employee_code = 'TEST-001'/)
  })
  test('every function is a definer with a pinned search_path; the lock is internal; anon never executes', () => {
    assert.equal((body.match(/security definer/g) ?? []).length, 3)
    assert.equal((body.match(/set search_path = public, pg_temp/g) ?? []).length, 3)
    assert.match(body, /revoke all on function public\.incentive_assert_owner\(\)\s+from public, anon, authenticated/)
    assert.match(body, /revoke all on function public\.incentive_owner_docs_list\(\)\s+from public, anon/)
    assert.match(body, /revoke all on function public\.incentive_owner_doc_read\(text\)\s+from public, anon/)
  })
  test('the only grant seeded is the owner account\'s, and a leftover deny or revocation is corrected', () => {
    const inserts = body.match(/insert into public\.employee_permission_overrides/g) ?? []
    assert.equal(inserts.length, 1)
    assert.match(body, /where u\.employee_code = 'TEST-001'\s*\non conflict[\s\S]*?do update[\s\S]*?allowed\s+= true[\s\S]*?revoked_at = null/)
  })
  test('a page is text, a rule set or a structure page is json; a new person\'s page is a row, not a migration', () => {
    assert.match(body, /kind\s+text\s+not null check \(kind in \('page', 'rules', 'structure'\)\)/)
    assert.match(body, /\(kind = 'page' and body is not null and payload is null\)\s+or \(kind in \('rules', 'structure'\) and payload is not null and body is null\)/)
    assert.ok(!/function public\.incentive_owner_docs?_\w*(structure|person)/i.test(body), 'one pair of doors serves every kind')
  })
  test('it carries a self-check and a rollback note', () => {
    assert.match(sql, /do \$check\$/)
    assert.match(sql, /-- ROLLBACK/)
  })
  test('the first migration has no write door (the figures door is the only one, below), and the app never touches the table', () => {
    assert.ok(!/function public\.incentive_owner_doc_(write|save|set|put|upsert|delete)/i.test(body))
    assert.ok(!/\.from\('incentive_owner_docs'\)/.test(read('src/lib/incentive/senior/ownerApi.ts')))
  })
})

describe('the routes: the same plain answer for a refusal and a missing page', () => {
  test('a refusal, a missing page and an unknown error are told apart only as far as they must be', () => {
    const refused = mapOwnerError({ message: 'INCENTIVE_FORBIDDEN: incentives.owner_tools is not available to this account', code: '42501' })
    const missing = mapOwnerError({ message: 'INCENTIVE_OWNER_DOC_NOT_FOUND: that page is not there', code: 'P0002' })
    const noGrant = mapOwnerError({ message: 'INCENTIVE_FORBIDDEN: incentives.view is required', code: '42501' })
    assert.deepEqual(refused, NOT_AVAILABLE)
    assert.deepEqual(missing, NOT_AVAILABLE)
    assert.deepEqual(noGrant, NOT_AVAILABLE)
    assert.equal(NOT_AVAILABLE.status, 404)
    assert.ok(!/owner|grant|incentives\./i.test(NOT_AVAILABLE.message), 'the message names nothing')
    assert.equal(mapOwnerError({ message: 'INCENTIVE_UNAUTHENTICATED: sign in', code: '28000' }).status, 401)
    const other = mapOwnerError({ message: 'relation "x" does not exist: secret detail' })
    assert.equal(other.status, 500)
    assert.ok(!/secret/.test(other.message))
  })
  test('the list door: the owner gets the list, a refused caller gets the plain 404', async () => {
    const docs = [{ doc_key: 'a-page', title: 'A page', kind: 'page', updated_at: '2026-12-21T00:00:00Z' }]
    const ok = await listOwnerDocs(fakeClient({ incentive_owner_docs_list: { data: docs } }))
    assert.ok(ok.ok && ok.docs.length === 1)
    const no = await listOwnerDocs(fakeClient({ incentive_owner_docs_list: { error: { message: 'INCENTIVE_FORBIDDEN: x', code: '42501' } } }))
    assert.ok(!no.ok && no.failure.status === 404)
    const none = await listOwnerDocs(fakeClient({}))
    assert.ok(none.ok && none.docs.length === 0, 'an empty store is an empty list')
  })
  test('the read door: a key the database cannot hold is never sent; refused equals missing', async () => {
    const calls: { fn: string; args?: Record<string, unknown> }[] = []
    for (const bad of ['', 'Calculator', '../x', 'a'.repeat(41), 'a b', '-a', 'a_b']) {
      const a = await readOwnerDoc(fakeClient({}, calls), bad)
      assert.ok(!a.ok && a.failure.status === 404, `${JSON.stringify(bad)} is refused`)
    }
    assert.equal(calls.length, 0, 'not even asked')
    const refused = await readOwnerDoc(fakeClient({ incentive_owner_doc_read: { error: { message: 'INCENTIVE_FORBIDDEN: x', code: '42501' } } }), 'a-page')
    const missing = await readOwnerDoc(fakeClient({ incentive_owner_doc_read: { error: { message: 'INCENTIVE_OWNER_DOC_NOT_FOUND: x', code: 'P0002' } } }), 'a-page')
    const empty = await readOwnerDoc(fakeClient({}), 'a-page')
    assert.deepEqual(refused, missing)
    assert.deepEqual(refused, empty)
    const good = await readOwnerDoc(fakeClient({ incentive_owner_doc_read: { data: { doc_key: 'a-page', title: 'T', kind: 'page', body: '<p>x</p>', payload: null, updated_at: 'x' } } }), 'a-page')
    assert.ok(good.ok && good.doc.body === '<p>x</p>')
    assert.ok(OWNER_DOC_KEY_RE.test('senior-calculator'))
  })
  test('every route file: cookie session, signed-out is 401, View As is refused first, never cached, never the service role', () => {
    for (const f of ['src/app/api/incentives/owner/docs/route.ts', 'src/app/api/incentives/owner/docs/[key]/route.ts', 'src/app/api/incentives/owner/docs/[key]/figures/route.ts']) {
      const src = read(f)
      const c = code(src)
      assert.match(c, /isPreviewRequest\(request\.headers\)/, `${f}: refuses a View As request`)
      assert.ok(c.indexOf('isPreviewRequest') < c.indexOf('signedIn()'), `${f}: the View As refusal comes before anything is read`)
      assert.match(c, /if \(!user\) return unauthenticated\(\)/, `${f}: signed out is a 401`)
      assert.ok(!/service|admin'|createClient/.test(c), `${f}: no service-role client of its own`)
      assert.ok(!/searchParams|cookies\(\)/.test(c), `${f}: the caller cannot name another person or a filter`)
    }
    const support = read('src/lib/incentive/routeSupport.ts')
    assert.match(support, /'Cache-Control': 'no-store'/, 'every answer is never cached')
  })
})

describe('the saved figures: one owner-only write door', () => {
  const sql = read(FIGURES_MIGRATION)
  const body = code(sql)
  const save = body.slice(body.indexOf('function public.incentive_owner_figures_save'), body.indexOf('function public.incentive_owner_doc_read'))

  test('the store stays closed: no table, no policy, no client privilege, no content', () => {
    assert.ok(!/create table/i.test(body))
    assert.ok(!/create policy/i.test(body))
    assert.ok(!/grant (select|insert|update|delete)[^;]*incentive_owner_docs/i.test(body))
    assert.ok(!/insert into public\.incentive_owner_docs/i.test(body), 'figures are saved by the owner, never by a migration')
    assert.ok(!/update public\.incentive_owner_docs[^;]*payload/i.test(body), 'the page itself is never changed by the save door')
  })
  test('figures sit only on a structure page, always with the time they were saved', () => {
    assert.match(body, /add constraint incentive_owner_docs_figures_shape check \(/)
    assert.match(body, /kind = 'structure'/)
    assert.match(body, /figures_updated_at is not null/)
  })
  test('the save door asks the lock first, locks the row, and refuses a save from a page opened before the last save', () => {
    assert.match(save, /security definer\s+set search_path = public, pg_temp/)
    // the lock is the first declared value, so it runs before the body reads anything
    assert.match(save, /declare\s+v_actor\s+uuid := public\.incentive_assert_owner\(\);/)
    assert.match(save, /for update/)
    assert.match(save, /figures_updated_at is distinct from p_expected_at/)
    assert.match(save, /INCENTIVE_FIGURES_STALE[^;]*errcode = '40001'/)
  })
  test('only the known figure names, as whole numbers, in a short object', () => {
    for (const k of ['newTarget', 'newFixed', 'oldFixed', 'deduction', 'flatBp', 'stepBp', 'stepAbove', 'caps', 'bandFrom', 'teamRateBp', 'teamCapPerOrder', 'teamJuniorMin', 'oldTarget', 'oldRatesBp']) {
      assert.match(save, new RegExp(`'${k}'`), k)
    }
    assert.match(save, /INCENTIVE_FIGURES_INVALID[^;]*errcode = '22023'/)
    assert.match(save, /length\(p_figures::text\)/)
  })
  test('grants: the helper is internal, anon executes nothing, the read door keeps its grants', () => {
    assert.match(body, /revoke all on function public\.incentive_owner_figure_ok\(jsonb, numeric\)\s+from public, anon, authenticated/)
    assert.match(body, /revoke all on function public\.incentive_owner_figures_save\(text, jsonb, timestamptz\)\s+from public, anon/)
    assert.match(body, /grant execute on function public\.incentive_owner_figures_save\(text, jsonb, timestamptz\)\s+to authenticated/)
    assert.ok(!/grant execute on function public\.incentive_owner_figure_ok/.test(body))
    assert.match(body, /revoke all on function public\.incentive_owner_doc_read\(text\)\s+from public, anon/)
  })
  test('it carries a self-check and a rollback note', () => {
    assert.match(sql, /do \$check\$/)
    assert.match(sql, /-- Rollback/i)
  })
  test('the save: a key the database cannot hold is never sent; stale is 409, bad figures 400, refused is the plain 404', async () => {
    const calls: { fn: string; args?: Record<string, unknown> }[] = []
    assert.deepEqual(await saveOwnerFigures(fakeClient({}, calls), 'BAD KEY', {}, null), { ok: false, failure: NOT_AVAILABLE })
    assert.equal(calls.length, 0)
    const ok = await saveOwnerFigures(fakeClient({ incentive_owner_figures_save: { data: { figures_updated_at: '2027-01-01T00:00:00Z' } } }, calls), 'a-page', { newTarget: 1 }, null)
    assert.deepEqual(ok, { ok: true, savedAt: '2027-01-01T00:00:00Z' })
    assert.deepEqual(calls[0], { fn: 'incentive_owner_figures_save', args: { p_key: 'a-page', p_figures: { newTarget: 1 }, p_expected_at: null } })
    const stale = await saveOwnerFigures(fakeClient({ incentive_owner_figures_save: { error: { message: 'INCENTIVE_FIGURES_STALE: x', code: '40001' } } }), 'a-page', {}, 'then')
    assert.equal(!stale.ok && stale.failure.status, 409)
    const bad = await saveOwnerFigures(fakeClient({ incentive_owner_figures_save: { error: { message: 'INCENTIVE_FIGURES_INVALID: x', code: '22023' } } }), 'a-page', {}, null)
    assert.equal(!bad.ok && bad.failure.status, 400)
    const refusedSave = await saveOwnerFigures(fakeClient({ incentive_owner_figures_save: { error: { message: 'INCENTIVE_FORBIDDEN: no', code: '42501' } } }), 'a-page', {}, null)
    assert.deepEqual(refusedSave, { ok: false, failure: NOT_AVAILABLE })
  })
  test('the figures route accepts only an object, and the panel is never printed', () => {
    const route = code(read('src/app/api/incentives/owner/docs/[key]/figures/route.ts'))
    assert.match(route, /typeof f !== 'object' \|\| f === null \|\| Array\.isArray\(f\)/)
    assert.match(read('src/components/incentive/FiguresPanel.tsx'), /className=\{`\$\{p\.drawer\} \$\{p\.noPrint\}`\}/)
    assert.match(read('src/components/incentive/ownerPage.module.css'), /@media print[\s\S]*\.drawer/)
  })
})

describe('the screens and the menu', () => {
  const screens = read('src/components/incentive/OwnerScreens.tsx')
  const calc = read('src/components/incentive/SeniorCalculatorScreen.tsx')
  const hook = read('src/hooks/useOwnerTools.ts')
  const layout = read('src/components/layout/IncentivesLayout.tsx')

  test('while View As is on the screens do not even ask, and show the plain "not available"', () => {
    assert.equal((screens.match(/enabled: !!profile && !previewing/g) ?? []).length, 6, 'the hub, its people list, where each offer stands, the page screen and its share box (list + people) all hold back')
    const structure = read('src/components/incentive/OwnerStructureScreen.tsx')
    assert.match(screens, /!previewing && doc && doc\.kind === 'structure' && <StructureView/, 'a structure page is drawn only when View As is off')
    assert.match(structure, /saveFigures\(docKey, f, figuresUpdatedAt\)/, 'a save names the saved figures the page was opened with')
    assert.ok(!/useQuery\(\{ queryKey: ownerKeys\.docs/.test(structure), 'the structure view never lists the other pages')
    for (const [name, src] of [['hub', screens], ['calculator', calc]] as const) {
      assert.match(src, /useOwnerTools\(\)/, `${name}: asks the hook`)
      assert.match(src, /enabled: !!profile && !previewing/, `${name}: no fetch while previewing`)
      assert.match(src, /NotAvailable/, `${name}: the plain answer`)
    }
    assert.match(hook, /offered: holds && !viewAsUserId/)
  })
  test('the menu entry is display only and only when the grant is held and View As is off', () => {
    assert.match(layout, /useOwnerTools\(\)\.offered/)
    assert.match(layout, /\.\.\.\(ownerTools \? \[\{ href: `\$\{INCENTIVES_BASE\}\/owner`/)
    assert.match(hook, /p\.actionKey === 'owner_tools' && p\.allowed/)
  })
  test('the saved page is drawn in a sandbox that cannot reach the app\'s session', () => {
    assert.equal(FRAME_SANDBOX, 'allow-scripts')
    assert.ok(!/allow-same-origin/.test(code(screens)), 'never allow-same-origin')
    assert.match(screens, /sandbox=\{FRAME_SANDBOX\}/)
    assert.match(screens, /e\.source !== frame\.current\.contentWindow/, 'only the frame\'s own messages are heard')
    assert.ok(!/dangerouslySetInnerHTML/.test(code(screens)), 'the stored page is never put into the app\'s own document')
  })
  test('the private queries are never saved to the device\'s copy of the cache', () => {
    const client = read('src/components/incentive/ownerClient.ts')
    assert.match(client, /\['incentive', 'owner', 'docs'\]/)
    for (const key of [['incentive', 'owner', 'docs'], ['incentive', 'owner', 'doc', 'senior-calculator'], ['incentive', 'owner', 'doc', 'any-person-page']]) {
      assert.equal(isPersistableKey([...key, 'user-1'], 'user-1'), false, JSON.stringify(key))
      assert.equal(isPersistableKey(key, 'user-1'), false, JSON.stringify(key))
    }
  })
  test('the pages exist, with the cached-record layout the performance guard expects', () => {
    for (const f of ['owner/page.tsx', 'owner/calculator/page.tsx', 'owner/[docKey]/page.tsx', 'owner/[docKey]/layout.tsx']) {
      assert.ok(read(`src/app/my-incentive/${f}`).length > 0, f)
    }
    assert.match(read('src/app/my-incentive/owner/[docKey]/layout.tsx'), /export function generateStaticParams\(\) \{\s*return \[\]\s*\}/)
  })
})

describe('the hub lists every page the database holds', () => {
  const row = (doc_key: string, kind: OwnerDocListItem['kind'], title = doc_key): OwnerDocListItem => ({ doc_key, title, kind, updated_at: '2026-12-21T00:00:00Z' })

  test('a structure page per person, a stored page, and the calculator\'s rules: pages in the order given, the rules draw the calculator card', () => {
    const h = hubCards([row('one-a', 'structure'), row('one-b', 'structure'), row('a-page', 'page'), row('senior-calculator', 'rules')])
    assert.deepEqual(h.pages.map(p => p.doc_key), ['one-a', 'one-b', 'a-page'])
    assert.equal(h.calculator, true)
  })
  test('one more row is one more card, with no change to the code', () => {
    const before = hubCards([row('one-a', 'structure')])
    const after = hubCards([row('one-a', 'structure'), row('another', 'structure')])
    assert.equal(after.pages.length, before.pages.length + 1)
  })
  test('the rule set is never a page, a rule set under another key is not the calculator, and an empty store is an empty hub', () => {
    assert.deepEqual(hubCards([row('senior-calculator', 'rules'), row('other-rules', 'rules')]).pages, [])
    assert.equal(hubCards([row('other-rules', 'rules')]).calculator, false)
    assert.deepEqual(hubCards([]), { pages: [], calculator: false })
  })
})

describe('the frame helpers', () => {
  test('the height reporter goes before the closing body tag, or at the end, and carries no page content', () => {
    const withBody = frameHtml('<html><body><p>hello</p></BODY></html>')
    assert.ok(withBody.indexOf('<script>') > withBody.indexOf('hello'))
    assert.ok(withBody.indexOf('<script>') < withBody.toLowerCase().indexOf('</body>'))
    assert.ok(frameHtml('<p>no body tag</p>').endsWith('</script>'))
  })
  test('only the frame\'s own height message counts, and it is clamped', () => {
    assert.equal(frameHeightFrom({ boeOwnerFrame: 1, height: 900.2 }), 901)
    assert.equal(frameHeightFrom({ boeOwnerFrame: 1, height: 5 }), 160)
    assert.equal(frameHeightFrom({ boeOwnerFrame: 1, height: 9e9 }), 40000)
    for (const bad of [null, 'x', 4, {}, { height: 500 }, { boeOwnerFrame: 1 }, { boeOwnerFrame: 1, height: 'big' }, { boeOwnerFrame: 1, height: NaN }]) {
      assert.equal(frameHeightFrom(bad), null, JSON.stringify(bad))
    }
  })
})

describe('the calculator form', () => {
  const rules = parseSeniorRules(EXAMPLE_SENIOR_RULES)
  test('the starting form turns back into exactly the rule set\'s own settings', () => {
    assert.deepEqual(formToInput(initialForm(rules)).settings, defaultSettings(rules))
  })
  test('a sample month replaces only the orders', () => {
    const f = initialForm(rules)
    const g = withSample(rules, { ...f, flatPct: '9' }, 0)
    assert.equal(g.flatPct, '9')
    assert.equal(g.orders.length, rules.samples[0].orders.length)
  })
  test('an empty or bad box is a zero, never a crash', () => {
    const f = { ...initialForm(rules), newTarget: '', flatPct: 'abc', stepPct: '-3' }
    const s = formToInput(f).settings
    assert.equal(s.newTarget, 0)
    assert.equal(s.flatBp, 0)
    assert.equal(s.stepBp, 0)
  })
})

describe('nothing private reaches the repository', () => {
  const files = [
    MIGRATION, FIGURES_MIGRATION, 'src/components/incentive/OwnerScreens.tsx', 'src/components/incentive/SeniorCalculatorScreen.tsx',
    'src/components/incentive/StructureBody.tsx', 'src/components/incentive/FiguresPanel.tsx', 'src/app/api/incentives/owner/docs/[key]/figures/route.ts',
    'src/lib/incentive/senior/figures.ts', 'src/lib/incentive/senior/page.ts', 'src/lib/incentive/senior/tokens.ts',
    'src/components/incentive/OwnerStructureScreen.tsx', 'src/components/incentive/SeniorSchemeView.tsx', 'src/components/incentive/NotAvailable.tsx',
    'src/lib/incentive/senior/structure.ts', 'src/lib/incentive/senior/offerBoard.ts', 'src/components/incentive/OwnerOfferBoard.tsx', 'src/components/incentive/ShareControl.tsx',
    'src/components/incentive/ownerClient.ts', 'src/hooks/useOwnerTools.ts', 'src/lib/incentive/senior/exampleSeniorRules.ts',
    'src/lib/incentive/senior/ownerApi.ts', 'src/lib/incentive/senior/rules.ts', 'src/lib/incentive/senior/frame.ts',
  ]
  test('no file of this feature holds a number that looks like a rupee amount or a percentage rule', () => {
    // The fictional example set is the only place with sample values, and it is checked by senior.test.ts.
    for (const f of files.filter(x => !x.endsWith('exampleSeniorRules.ts'))) {
      const c = code(read(f)).replace(/'[^'\n]*'|"[^"\n]*"|`[^`\n]*`/g, m => (/\d{3,}/.test(m) ? m : ''))
      const big = [...c.matchAll(/\b(\d{4,})\b/g)].map(m => m[1]).filter(n => !['20271044000000', '42501', '22023', '40001', '28000', '40000', '10000', '4000'].includes(n) && !n.startsWith('2027')) // 22023, 40001: error codes; 4000: the size limit on saved figures, in characters
      assert.deepEqual(big, [], `${f}: no large figure`)
    }
  })
})
