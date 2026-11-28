/**
 * The Modules launcher's reads start from the saved permission copy (2026-11-28, page speed).
 *
 * The counts, the For you reads and the other launcher reads used to wait for `permsReady` (an answer fetched in
 * THIS visit, about half a second in), so a revisit sent them in a second wave after the cards were already drawn.
 * They now start with the cards, from `permsDisplayReady`. What DECIDES still waits for `permsReady`. While
 * previewing somebody else nothing starts from a saved copy.
 *
 * The page is a client component of 1,100 lines with no DOM harness, so this reads the sources as text (the same
 * reason launcherBigBlocks.test.ts does).
 *
 * Run:
 *   npx tsx --test src/app/modules/readsStartFromSavedCopy.test.ts
 */

import { test, describe } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

const read = (path: string) => readFileSync(join(process.cwd(), path), 'utf8')
const PAGE = read('src/app/modules/page.tsx')
const FOR_YOU = read('src/hooks/queries/useForYouSettings.ts')
const SUBJECT = read('src/hooks/queries/useDisplaySubject.ts')
const CONTEXT = read('src/hooks/queries/usePermissionContext.ts')

describe('the launcher starts its reads from the saved copy', () => {
  test('one named flag, taken from displayReady', () => {
    assert.match(PAGE, /const readsMayStart = permsDisplayReady\b/)
  })

  test('every read the page starts is gated on it, none on permsReady', () => {
    const lines = PAGE.split('\n')
    const startsARead = lines.filter(line => /useUnreadCountState\(|enabled:|load\(|const mayOpen|const mayVerify/.test(line))
    assert.ok(startsARead.length >= 12, 'the gates were found')
    for (const line of startsARead) {
      assert.ok(!line.includes('permsReady'), `a read is gated on permsReady: ${line.trim()}`)
    }
    for (const flag of ['mayOpenTask', 'mayOpenSample', 'mayOpenFinance', 'mayOpenOrders', 'mayOpenSales', 'mayOpenAssets', 'mayOpenInventory', 'mayVerifyReviews', 'mayOpenQuotations']) {
      assert.match(PAGE, new RegExp(`const ${flag}\\s+= readsMayStart && `), `${flag} starts from readsMayStart`)
    }
    assert.match(PAGE, /enabled: readsMayStart && canOpenExhibitionLeads/)
    assert.match(PAGE, /useUnreadCountState\('attendance_payroll', readsMayStart && /)
  })

  test('the Sample Tracking count effect waits on the same flag, and reruns when it changes', () => {
    assert.match(PAGE, /if \(!readsMayStart \|\| !userId\) return/)
    assert.match(PAGE, /\[readsMayStart, userId, mayOpenSample\]/)
  })

  test('what DECIDES still waits for the answer fetched in this visit', () => {
    assert.match(PAGE, /if \(permsReady && userId === null\) router\.push\('\/login'\)/)
    assert.match(PAGE, /const canOpenCustomerReviews =\s+permsReady &&/)
    assert.match(PAGE, /const canQuickAddExpense = permsReady && /)
  })

  test('the cards are still held until there is SOME answer', () => {
    assert.match(PAGE, /const loading = !permsDisplayReady \|\| modVisPending \|\| orderLoading/)
  })
})

describe('the For you column starts from the same copy', () => {
  test('its access gate reads displayReady', () => {
    assert.match(FOR_YOU, /const \{ displayReady: ready, actorRole, subjectRole, subjectPermissionsByModule, viewMode \} = useDisplaySubject\(\)/)
  })

  test('an item still shows only once both settings are known', () => {
    assert.match(FOR_YOU, /const ready = accessReady && !!modesRead\.data && \(viewMode \|\| !!choicesRead\.data\)/)
    assert.match(FOR_YOU, /on: \(key: ForYouItemKey\) => ready && isItemOn\(key, modes, hidden\)/)
  })
})

describe('nothing starts from a saved copy while previewing somebody else, and the copy stays display-only for guards', () => {
  test('a preview is displayReady only when the server has named the subject', () => {
    assert.match(SUBJECT, /displayReady: subjectReady/)
    assert.match(SUBJECT, /const subjectReady = actorReady && !subjectPending && subjectData !== undefined/)
  })

  test('ready (every guard) still refuses a saved copy', () => {
    assert.match(CONTEXT, /ready: !idPending && !contextPending && !savedOnly/)
    assert.match(CONTEXT, /displayReady: !idPending && data !== undefined/)
  })
})
