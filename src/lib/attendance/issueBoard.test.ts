import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import {
  byMonth, daysWaiting, hasStatus, isSalaryGenerated, machineRecord, matches, resultLabel, salaryNotChanged, salaryText,
  type BoardIssue,
} from './issueBoard'

const issue = (over: Partial<BoardIssue>): BoardIssue => ({
  id: 'x', employee_id: 'e', attendance_date: '2026-12-02', payroll_result_id: null, reason: 'r', subject_snapshot: '',
  status: 'pending', reviewed_by: null, reviewed_at: null, review_note: null, created_at: '2026-12-03T05:00:00Z',
  employee: { full_name: 'Asha Rao', employee_code: '128' }, ...over,
})

test('search reads the name and the code, and the reason filter knows whose reason it was', () => {
  assert.ok(matches(issue({}), ' asha ', 'all'))
  assert.ok(matches(issue({}), '128', 'all'))
  assert.equal(matches(issue({}), 'mohit', 'all'), false)
  assert.ok(matches(issue({ reason_code: 'company_vehicle' }), '', 'company'))
  assert.equal(matches(issue({ reason_code: 'company_vehicle' }), '', 'personal'), false)
  assert.ok(matches(issue({ reason_code: 'medical' }), '', 'personal'))
  assert.ok(matches(issue({}), '', 'none'), 'an older issue has no reason')
})

test('months come newest first; inside one, the longest waiting is first and decided ones follow', () => {
  const groups = byMonth([
    issue({ id: 'nov', attendance_date: '2026-11-09' }),
    issue({ id: 'decided', attendance_date: '2026-12-23', status: 'approved' }),
    issue({ id: 'new', attendance_date: '2026-12-01', created_at: '2026-12-20T05:00:00Z' }),
    issue({ id: 'old', attendance_date: '2026-12-25', created_at: '2026-12-02T05:00:00Z' }),
  ])
  assert.deepEqual(groups.map(g => [g.month, g.issues.map(i => i.id)]), [['2026-12', ['old', 'new', 'decided']], ['2026-11', ['nov']]])
})

test('waiting, decided and all add up', () => {
  const list = [issue({}), issue({ status: 'approved' }), issue({ status: 'rejected' })]
  assert.deepEqual((['waiting', 'decided', 'all'] as const).map(k => list.filter(i => hasStatus(i, k)).length), [1, 2, 3])
})

test('the machine record is read in words', () => {
  assert.equal(machineRecord('2026-12-23 · 10:18 → 18:51 · present'), 'In 10:18, out 18:51')
  assert.equal(machineRecord('2026-12-02 · 10:20 → no punch-out · checked_in'), 'In 10:20, no punch-out')
  assert.equal(machineRecord('2026-11-05 · no punch-in → 18:32 · checked_in'), 'No punch-in, out 18:32')
  assert.equal(machineRecord('2026-12-25 · no punch-in → no punch-out · absent'), 'No punches')
  assert.equal(machineRecord('something else'), 'something else')
})

test('a resolved issue with no salary effect says so; rejected and decided ones do not', () => {
  assert.ok(salaryNotChanged(issue({ status: 'approved' })))
  assert.equal(resultLabel(issue({ status: 'approved' })), 'Salary not changed')
  assert.equal(resultLabel(issue({ status: 'approved', decision_effect: 'part' })), 'Approved')
  assert.equal(resultLabel(issue({ status: 'rejected' })), 'Rejected')
})

test('the salary note asks for a decision only while the salary is still to be generated', () => {
  assert.equal(salaryText(undefined, 3), 'Decide before you generate the salary')
  assert.equal(salaryText('draft', 0), 'Salary not generated yet')
  assert.equal(salaryText('generated', 3), 'Salary generated')
  assert.equal(salaryText('locked', 3), 'Salary locked')
  assert.deepEqual([undefined, 'draft', 'generated', 'locked'].map(isSalaryGenerated), [false, false, true, true])
})

test('days waiting are whole days', () => {
  assert.equal(daysWaiting('2026-12-24T05:00:00Z', Date.parse('2026-12-26T04:00:00Z')), 1)
  assert.equal(daysWaiting('2026-12-26T05:00:00Z', Date.parse('2026-12-26T04:00:00Z')), 0)
})

test('only an admin is told which months have a salary', () => {
  const route = readFileSync('src/app/api/objections/route.ts', 'utf8')
  assert.ok(route.includes("if (caller.isAdmin && req.nextUrl.searchParams.get('with') === 'salary_months')"))
})

test('on a phone every control is 44px', () => {
  const css = readFileSync('src/components/objections/attendanceIssuesBoard.module.css', 'utf8').split('@media (max-width: 767px)')[1]
  assert.match(css, /\.action \{[^}]*min-height: 44px;/)
  assert.match(css, /\.said \{[^}]*min-height: 44px;/)
})
