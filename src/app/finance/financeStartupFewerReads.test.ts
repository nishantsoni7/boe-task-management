// THE FINANCE LIST'S FIRST BURST OF READS (2026-10-22).
//
// Measured on the live site: a request that waits beside others finishes about 70 ms later for each
// one of them (three at once end near 370 ms, eleven near 1,000 ms). The Finance list opened with
// eight reads at once (profile, two permission reads, the rows, four badge counts). It now opens with
// three: the profile, ONE permissions read for every module, and the rows. The four head-only badge
// counts follow once the page has drawn. None of this touches who may do what: capabilities are still
// resolved by the database on every load and still fail closed to none.
//
// Run with: npx tsx --test "src/app/finance/financeStartupFewerReads.test.ts"

import { describe, test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

const PAGE = readFileSync(join(__dirname, 'page.tsx'), 'utf8').replace(/\r/g, '')
const INIT = PAGE.slice(PAGE.indexOf('const cutoffIso = archiveCutoffIso(Date.now())\n      setCutoffMs'), PAGE.indexOf('void loadCounts(cutoffIso)') + 40)

describe('the first group of reads', () => {
  // 2026-11-12: the profile and the one permissions read for every module are the Finance
  // ModuleGuard's (usePermissionContext), resolved before this page renders, so the page itself
  // reads only its rows. Before, it asked for both again beside the rows.
  test('is the rows only: the profile and the permissions come from the ModuleGuard\'s context', () => {
    assert.ok(INIT.length > 300, 'the startup block was found')
    assert.equal(/getEffectivePermissions(ForUser)?\(/.test(INIT), false, 'no permission read is left in the group')
    assert.equal(/\.from\('users'\)/.test(INIT), false, 'no profile read is left in the group')
    assert.match(PAGE, /const \{ profile: sessionProfile, permissionsByModule \} = usePermissionContext\(\)/)
    assert.equal((INIT.match(/loadRequests\(cutoffIso\)/g) ?? []).length, 1)
    assert.equal(/reload\(\)|loadCounts\(cutoffIso\),/.test(INIT.slice(0, INIT.indexOf('setPageLoading(false)'))), false, 'the badge counts are not in the group')
  })

  test('the badge counts are read after the page has drawn, against the same cutoff', () => {
    assert.ok(INIT.indexOf('setPageLoading(false)') < INIT.indexOf('void loadCounts(cutoffIso)'))
    assert.match(INIT, /setCutoffMs\(Date\.parse\(cutoffIso\)\)/)
  })

  test('both modules are still taken from the database\'s answer and fail closed', () => {
    // usePermissionContext fails closed: a failed permissions read is an empty map, so no capability.
    assert.match(INIT, /permissionsByModule\.get\('finance'\) \?\? \[\]/)
    assert.match(INIT, /permissionsByModule\.get\('orders'\) \?\? \[\]/)
    assert.match(INIT, /deriveFinanceCapabilities\(me\?\.role, financePerms\)/)
  })

  test('a search or tab change still reloads rows and counts together', () => {
    assert.match(PAGE, /const reload = async \(\) => \{[\s\S]*?await Promise\.all\(\[loadRequests\(cutoffIso\), loadCounts\(cutoffIso\)\]\)/)
  })
})

// THE PENDING TAB'S BANK READS START BESIDE THE LIST, AND THE SIDEBAR'S COUNTS WAIT FOR THE PAGE (2026-12-01).
//
// On the live page, for a person who holds Bank statements, the reads ran as a chain: the list, THEN (once
// `caps` was set from the rows landing) every pending payment and the bank-check list, THEN the links, the
// credits, the dismissals and four statement-date reads. The first of those steps did not need the list: the
// permissions it waited for were already resolved by the ModuleGuard. And the sidebar's Confirmed Payments
// counts, the slowest reads of the page, started with the loading frame, beside the list.
describe('the bank reads of Pending', () => {
  const EFFECT = PAGE.slice(
    PAGE.indexOf('// Every pending payment, and what is still waiting for its bank credit.'),
    PAGE.indexOf('useEffect(() => {\n    if (!caps.canReconcileBank || !detailRequest'),
  )

  test('wait for the permissions the guard resolved, not for the rows to land', () => {
    assert.ok(EFFECT.length > 500, 'the effect was found')
    assert.match(EFFECT, /if \(!canReadBankEarly \|\| activeTab !== 'pending'\) return/)
    assert.equal(/caps\./.test(EFFECT), false, 'the effect does not read `caps`, which is set after the first rows land')
    assert.match(PAGE, /const canReadBankEarly = deriveFinanceCapabilities\(sessionProfile\?\.role, permissionsByModule\.get\('finance'\) \?\? \[\]\)\.canReconcileBank/)
  })

  test('it is the same derivation `caps` gets, so nobody reads the bank who could not before', () => {
    assert.match(INIT, /setCaps\(deriveFinanceCapabilities\(me\?\.role, financePerms\)\)/)
    assert.match(INIT, /const me = sessionProfile/)
    assert.match(INIT, /permissionsByModule\.get\('finance'\) \?\? \[\]/)
  })

  test('the statement dates start first and both lookups share the one answer', () => {
    const coverageAt = EFFECT.indexOf('const coverage = loadBankCoverage(supabase)')
    assert.ok(coverageAt > 0, 'the coverage read starts in the effect')
    assert.ok(coverageAt < EFFECT.indexOf('loadPendingBankPayments(supabase)'))
    assert.match(EFFECT, /loadBankState\(supabase, rows, coverage\)/)
    assert.match(EFFECT, /\}\)\), coverage\)/, 'the bank-check marks get it too')
    assert.match(EFFECT, /coverage\.catch\(\(\) => undefined\)/, 'a failure is marked seen where it starts; each lookup still awaits it')
  })

  test('a refresh and a tab change still read again', () => {
    assert.match(EFFECT, /\}, \[canReadBankEarly, activeTab, bankReload, supabase\]\)/)
  })
})

describe('the sidebar counts of a loading Finance page', () => {
  const read = (p: string) => readFileSync(join(__dirname, '..', '..', '..', p), 'utf8').replace(/\r/g, '')

  test('the loading frame holds them back and the real page asks for them', () => {
    assert.match(read('src/components/layout/ModuleRouteFallback.tsx'), /<FinanceLayout profile=\{null\} title=\{title\} onSignOut=\{signOut\} holdCounts>/)
    const layout = read('src/components/layout/FinanceLayout.tsx')
    assert.match(layout, /holdCounts = false,/)
    assert.match(layout, /useReceivedPaymentsCounts\(financeCaps\.canAllocatePayment \? ALLOCATOR_COUNTED_VIEWS : SIDEBAR_COUNTED_VIEWS, !holdCounts && mayOpen\(RECEIVED_PAYMENTS_PATH\)\)/)
    assert.match(read('src/hooks/queries/useReceivedPaymentsCounts.ts'), /enabled = true,[\s\S]*?useQuery\(\{\s*enabled,/)
  })

  test('the Payment Requests page draws its real layout without holding them', () => {
    assert.equal(/<FinanceLayout[^>]*holdCounts/.test(PAGE), false)
    assert.match(PAGE, /if \(pageLoading\) return <FinanceRouteFallback \/>/)
  })
})
