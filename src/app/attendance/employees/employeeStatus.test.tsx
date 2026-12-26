import { before, test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import Module from 'node:module'
import { renderToStaticMarkup } from 'react-dom/server'
import type { EmployeeStatusBadge as BadgeType } from '@/components/attendancePayroll/ui'

let EmployeeStatusBadge: typeof BadgeType

// The runner cannot load a CSS module, so for this file each class is its own name.
before(async () => {
  const loaders = (Module as unknown as { _extensions: Record<string, (mod: { exports: unknown }) => void> })._extensions
  loaders['.css'] = mod => {
    mod.exports = { __esModule: true, default: new Proxy({}, { get: (_, name) => String(name) }) }
  }
  ;({ EmployeeStatusBadge } = await import('@/components/attendancePayroll/ui'))
})

const text = (is_active: boolean, payroll_active?: boolean) =>
  renderToStaticMarkup(<EmployeeStatusBadge emp={{ is_active, payroll_active }} />).replace(/<[^>]*>/g, '')

test('the badge tells a leaver, an untracked person and a tracked person apart', () => {
  assert.equal(text(false, true), 'Inactive')
  assert.equal(text(false, false), 'Inactive')
  assert.equal(text(true, false), 'Not tracked')
  assert.equal(text(true, true), 'Active')
  assert.equal(text(true), 'Active')
})

test('the admin list returns every field the Edit window opens with, so Save cannot reset one', () => {
  const page = readFileSync('src/app/attendance/employees/page.tsx', 'utf8')
  const route = readFileSync('src/app/api/employee-list/route.ts', 'utf8')
  const columns = [...route.matchAll(/const (?:BASE|FULL|ADMIN)_COLUMNS\s*=[^\n]*/g)].join(' ')
  const fields = [...(page.match(/type EditState = \{([\s\S]*?)\n\}/)?.[1] ?? '').matchAll(/^\s*(\w+):/gm)].map(m => m[1])
  assert.ok(fields.length > 10)
  // The performance note is admin-only on its own screen and is sent only once edited.
  for (const field of fields.filter(f => f !== 'performance_tracking_note')) {
    assert.match(columns, new RegExp(`\\b${field}\\b`), `${field} is missing from the employee list`)
  }
})
