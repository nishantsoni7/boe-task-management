/**
 * The database backstop for locked payroll months (20270921000000).
 *
 * This reads the migration's TEXT. Its behaviour was proved by executing it against the
 * linked database inside a rolled-back transaction (11 assertions, plus the same assertions
 * failing without the trigger); the text checks below only stop it drifting afterwards.
 *
 * Run: npx tsx --test src/lib/payroll/holidayLockGuardMigration.test.ts
 */

import { test, describe } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

// Checked out with CRLF on the Windows CI runner and with LF here: compare on LF only.
const SQL = readFileSync(
  join(process.cwd(), 'supabase/migrations/20270921000000_payroll_holiday_lock_guard.sql'),
  'utf8',
).replace(/\r\n/g, '\n')
// Comment lines carry the explanation; the checks look at the statements only.
const CODE = SQL.split('\n').filter(l => !l.trimStart().startsWith('--')).join('\n')

describe('payroll_holiday_lock_guard migration', () => {
  test('one function and one trigger on payroll_holidays, nothing else is created or altered', () => {
    assert.match(CODE, /create or replace function public\.payroll_holiday_lock_guard\(\)\s+returns trigger/)
    assert.match(CODE, /create trigger payroll_holidays_lock_guard\s+before insert or update or delete on public\.payroll_holidays\s+for each row/)
    assert.equal((CODE.match(/\bcreate\b/g) ?? []).length, 2)
    assert.doesNotMatch(CODE, /\b(alter table|create table|create policy|drop policy|drop table|delete from|update public|insert into)\b/i)
  })

  test('security definer with the search_path pinned, and closed to the browser roles', () => {
    assert.match(CODE, /security definer\s+set search_path = public, pg_temp/)
    assert.match(CODE, /revoke all on function public\.payroll_holiday_lock_guard\(\) from public, anon, authenticated;/)
  })

  test('it asks about the old date and the new date, and lets a change of name through', () => {
    assert.match(CODE, /new\.holiday_date = old\.holiday_date\s+and new\.holiday_type = old\.holiday_type\s+and new\.half_session is not distinct from old\.half_session/)
    assert.match(CODE, /if tg_op <> 'INSERT' then v_old := old\.holiday_date; end if;/)
    assert.match(CODE, /if tg_op <> 'DELETE' then v_new := new\.holiday_date; end if;/)
    assert.match(CODE, /p\.status = 'locked'/)
  })

  test('it refuses with check_violation, in the route\'s own words', () => {
    assert.match(CODE, /using errcode = 'check_violation'/)
    const said = /raise exception '([^']+)'/.exec(CODE)?.[1]
    assert.ok(said, 'no message found')
    // The words of lockedRefusal() in holidayInput.ts (the route's answer), written out so this
    // file stands on its own: the page shows the same sentence whichever side refuses.
    assert.equal(
      said.replace('%', 'October 2026'),
      'Payroll for October 2026 is locked, so this holiday cannot be added, changed or deleted. Unlock that payroll in Payroll Runs first.',
    )
  })

  test('it runs in one transaction, asserts itself, and says how to roll back', () => {
    assert.match(CODE, /^\s*begin;/m)
    assert.match(CODE, /^\s*commit;/m)
    assert.match(CODE, /do \$\$[\s\S]*payroll_holidays_lock_guard: the trigger must exist and be enabled[\s\S]*end \$\$;/)
    assert.match(SQL, /drop trigger payroll_holidays_lock_guard on public\.payroll_holidays;\n--\s+drop function public\.payroll_holiday_lock_guard\(\);/)
  })
})
