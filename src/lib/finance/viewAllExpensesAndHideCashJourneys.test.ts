// Finance: read every expense (finance.view_all_expenses) and hide Cash journeys
// (finance.hide_cash_journeys) — migration 20270904000000.
//
// The database behaviour is proven by supabase/tests/finance_view_all_expenses_pglite.mjs
// (it applies the real migration over the real expenses policies; not part of
// npm test). This file pins what npm test CAN read: the migration's shape, the
// screens that draw the two options, and the rule that reading is not editing.
import { describe, test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { readScreenSource } from '@/lib/testing/readScreenSource'
import { mayDeleteExpense, mayEditExpense } from '@/lib/finance/expenseDeletion'
import { deriveFinanceCapabilities } from '@/lib/permissions/finance'

const ROOT = process.cwd()
const text = (p: string) => readFileSync(join(ROOT, p), 'utf8').replace(/\r/g, '')
const MIGRATION = 'supabase/migrations/20270904000000_finance_view_all_expenses_and_hide_cash_journeys.sql'
const REHEARSAL = 'supabase/tests/finance_view_all_expenses_pglite.mjs'

// SQL without its comments, so a sentence in a header cannot satisfy or break a check.
const sql = () => text(MIGRATION).replace(/--.*$/gm, '')

describe('the migration', () => {
  test('registers exactly two Finance actions, both deny-by-default, and grants nothing', () => {
    const s = sql()
    assert.match(s, /insert into public\.permission_actions[\s\S]*'view_all_expenses',\s+'View All Expenses'[\s\S]*'hide_cash_journeys',\s+'Hide Cash Journeys'/)
    assert.match(s, /select pm\.id, pa\.id, false\s+from public\.permission_modules pm/)
    assert.equal(/employee_permission_overrides/.test(s.replace(/'[^']*'/g, '')), false, 'no grant is written to any person')
    assert.equal(/role_permissions|department_permissions/.test(s), false, 'no role or team rule is written')
  })

  test('widens reading of expenses with ONE select policy and nothing that writes', () => {
    const s = sql()
    const policies = [...s.matchAll(/create policy (\w+)\s+on ([\w.]+)\s+for (\w+)/g)].map(m => [m[1], m[2], m[3]])
    assert.deepEqual(policies, [['expenses_view_all_expenses_select', 'public.expenses', 'select']])
    assert.equal(/alter table|drop table|drop column|insert into public\.expenses|update public\.expenses|delete from/i.test(s), false,
      'no table, column or row of expenses is changed')
  })

  test('can_view_expense() keeps author, payer and view_all and adds the new action', () => {
    const body = sql().match(/create or replace function public\.can_view_expense[\s\S]*?\$fn\$;/)?.[0] ?? ''
    for (const clause of ['e.created_by = auth.uid()', 'e.paid_by = auth.uid()',
      "actor_has_module_permission('finance', 'view_all')", "actor_has_permission('finance', 'view_all_expenses')",
      "module_entry_open('finance')"]) {
      assert.ok(body.includes(clause), `can_view_expense() must still contain: ${clause}`)
    }
    assert.match(body, /security definer\s+set search_path = public, pg_temp/)
    assert.match(sql(), /revoke all on function public\.can_view_expense\(uuid\) from public, anon;\s+grant execute on function public\.can_view_expense\(uuid\) to authenticated;/)
  })

  test('asserts its own result when it runs, including that no write policy names the new action', () => {
    const s = sql()
    assert.match(s, /do \$assert\$/)
    assert.match(s, /no write policy may depend on view_all_expenses/)
    assert.match(s, /both new Finance actions must be registered and deny-by-default/)
  })

  test('has an executable rehearsal that names it', () => {
    assert.ok(existsSync(join(ROOT, REHEARSAL)))
    assert.ok(text(REHEARSAL).includes('20270904000000_finance_view_all_expenses_and_hide_cash_journeys.sql'))
  })
})

describe('reading every expense is not editing or deleting one', () => {
  const holder = { userId: 'alice', canManageExpenses: false }
  const caps = deriveFinanceCapabilities('member', [
    { actionKey: 'view', allowed: true, source: 'employee_override' },
    { actionKey: 'use_expenses', allowed: true, source: 'employee_override' },
    { actionKey: 'view_all_expenses', allowed: true, source: 'employee_override' },
  ])

  test('the holder reads everything and manages nothing', () => {
    assert.equal(caps.canViewAllExpenses, true)
    assert.equal(caps.canManageExpenses, false)
    assert.equal(caps.canViewAllFinance, false)
  })

  test('the Edit and Delete rule is still the author, or finance.manage', () => {
    assert.equal(mayEditExpense({ created_by: 'bob' }, holder), false)
    assert.equal(mayDeleteExpense({ created_by: 'bob' }, holder), false)
    assert.equal(mayEditExpense({ created_by: 'alice' }, holder), true)
    assert.equal(mayDeleteExpense({ created_by: 'alice' }, holder), true)
    assert.equal(mayEditExpense({ created_by: 'bob' }, { userId: 'alice', canManageExpenses: true }), true)
  })

  test('the expenses screen draws "who paid" for any company-wide reader but keeps reimbursement batches for the reimburser', () => {
    const view = readScreenSource('src/app/finance/expenses/ExpensesView.tsx')
    assert.ok(view.includes('{caps.canViewAllExpenses && ('), 'the Who paid filter follows company-wide sight of expenses')
    assert.ok(view.includes('onOpenReimbursement={caps.canReimburseExpenses ?'), 'the whole reimbursement batch is still Finance’s')
    assert.equal(/canViewAllExpenses[^\n]*(mayRecord|Reimburs)/.test(view), false)
  })
})

describe('Cash journeys is hidden for the person it was hidden from', () => {
  const layout = readScreenSource('src/components/layout/FinanceLayout.tsx')
  const page = readScreenSource('src/app/finance/handovers/page.tsx')

  test('the capability is the section’s own switch since 20271065000000; the old restriction is read by nothing', () => {
    const grant = (actionKey: string) => ({ actionKey, allowed: true, source: 'employee_override' as const })
    assert.equal(deriveFinanceCapabilities('member', [grant('view')]).canSeeCashJourneys, false)
    assert.equal(deriveFinanceCapabilities('member', [grant('view'), grant('use_cash_journeys'), grant('hide_cash_journeys')]).canSeeCashJourneys, true)
    assert.equal(deriveFinanceCapabilities('admin', []).canSeeCashJourneys, true)
  })

  test('the layout takes the sidebar entry, both Hand over cash buttons and the money line away, and nothing flickers while loading', () => {
    // It follows the DISPLAYED person (View As previews it faithfully) and stays drawn until that is known.
    assert.ok(layout.includes('const displaySubject = useDisplaySubject()'))
    assert.match(layout, /const showCashJourneys = !displaySubject\.ready \|\| deriveFinanceCapabilities\(\s*displaySubject\.subjectRole,\s*displaySubject\.subjectPermissionsByModule\.get\('finance'\) \?\? \[\],\s*\)\.canSeeCashJourneys/)
    assert.match(layout, /\.\.\.\(showCashJourneys\s+\? \[\{ label: 'Cash journeys'/)
    assert.match(layout, /\{showCashJourneys && \(\s*<button type="button" className="boe-btn boe-btn-secondary boe-desktop-only" onClick=\{\(\) => setHandoverOpen\(true\)\}>/)
    assert.match(layout, /\.\.\.\(showCashJourneys\s+\? \[\{ key: 'handover', label: 'Hand over cash'/)
    assert.ok(layout.includes('{showCashJourneys && <UnclosedFundsCard />}'))
  })

  test('the open-handover banner is NEVER hidden: it is how somebody offered cash is told', () => {
    assert.ok(layout.includes('<HandoverBanner />'))
    assert.equal(/showCashJourneys\s*&&\s*<HandoverBanner/.test(layout), false)
    assert.equal(/cashHidden[^\n]*HandoverBanner/.test(page), false)
  })

  test('the page refuses a hidden person and asks the database nothing for them', () => {
    assert.match(page, /const cashHidden = displaySubject\.ready\s+&& !deriveFinanceCapabilities\(displaySubject\.subjectRole,/)
    assert.ok(page.includes('const unclosedQ = useUnclosedFunds(!cashHidden)'))
    assert.ok(page.includes('const recordsQ = useTrackedPaymentRecords(!cashHidden)'))
    assert.match(page, /if \(cashHidden\) \{\s*return \(\s*<FinanceLayout[\s\S]*?Cash journeys is not available to you/)
    // The refusal sits after every hook of the view, so the hooks are never conditional.
    const refusal = page.indexOf('if (cashHidden) {')
    assert.ok(refusal > page.indexOf('const statesQ = usePaymentCustodyStatus'))
    assert.ok(refusal > page.indexOf('const [handOverOpen, setHandOverOpen]'))
  })
})

describe('the two actions are offered in Control Center in plain words', () => {
  test('both have a label, a meaning and are protected, so no level sets them', async () => {
    await import('@/lib/permissions/modules')   // registers every module as a side effect
    const { sectionsFor, ticksOf } = await import('@/lib/permissions/accessCatalog')
    const { getRegisteredModule } = await import('@/lib/permissions/registry')
    const { isProtectedAction } = await import('@/lib/permissions/levels')
    const finance = getRegisteredModule('finance')
    assert.ok(finance)
    const keys = finance.actions.map(a => a.actionKey)
    for (const key of ['view_all_expenses', 'view_all_cash']) {
      assert.ok(keys.includes(key), `${key} is registered`)
      assert.equal(isProtectedAction(key), true, `${key} is protected: no level sets it`)
    }
    const by = Object.fromEntries(ticksOf(sectionsFor('finance', 'Finance', keys)).map(a => [a.actionKey, a]))
    assert.match(by.view_all_expenses.meaning, /bills to view and download/)
    assert.match(by.view_all_expenses.meaning, /no payments are shown/)
    assert.equal(keys.includes('hide_cash_journeys'), false, 'the restriction is retired: Cash journeys is a switch')
  })
})
