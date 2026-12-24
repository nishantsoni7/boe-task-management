/**
 * The Access page as one administrator workflow: source-shape checks on what the screen must never stop doing.
 * What each switch writes is tested in accessCatalog.test.ts. Repository files only. No DB, no browser.
 */

import { test, describe } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { moduleEnforcement } from './enforcement'

const ROOT = process.cwd()
const read = (p: string) => readFileSync(join(ROOT, p), 'utf8').replace(/\r\n/g, '\n')
const P = 'src/app/admin/control-center/permissions'
const screen = read('src/components/controlCenter/AccessScreen.tsx')
const edits = read('src/components/controlCenter/accessEdits.ts')

describe('one screen, two ways in', () => {
  test('both routes draw the same screen, and the Authorities page is gone', () => {
    assert.ok(read(`${P}/page.tsx`).includes('<AccessScreen by="person" />'))
    assert.ok(read(`${P}/modules/page.tsx`).includes('<AccessScreen by="module" />'))
    assert.equal(existsSync(join(ROOT, P, 'authorities/page.tsx')), false)
    assert.equal(existsSync(join(ROOT, 'src/components/controlCenter/AccessRow.tsx')), false)
  })

  test('the links other screens use still open the right person and module', () => {
    assert.ok(screen.includes("by === 'module' ? 'module' : 'employee'"))
    assert.ok(read('src/components/exhibitionLeads/ExhibitionsScreen.tsx').includes('/permissions/modules?module='))
  })

  test('none of the old words is on the page', () => {
    for (const word of ['Viewer', 'Contributor', 'Authorities']) assert.equal(screen.includes(word), false, word)
  })

  test('it writes through the one shared rule, and never module visibility or roles', () => {
    assert.ok(edits.includes('choicesForDesired(') && edits.includes('changesBetween('))
    assert.equal(/\bfetch\(|\.from\('/.test(screen), false, 'the screen saves only through saveAccess')
    assert.equal(/visibility_type|allowed_user_ids/.test(screen + edits), false)
  })
})

describe('nothing is lost by accident', () => {
  test('leaving with unsaved changes asks first, inside the page and out of it', () => {
    assert.ok(screen.includes("'You have unsaved access changes. Leave without saving?'"))
    assert.ok(screen.includes('window.confirm(UNSAVED_PROMPT)'))
    assert.ok(screen.includes("window.addEventListener('beforeunload', warn)"))
    assert.ok(screen.includes("window.removeEventListener('beforeunload', warn)"))
    const pick = screen.slice(screen.indexOf('const pick ='), screen.indexOf('const edit ='))
    assert.ok(pick.indexOf('mayLeave()') < pick.indexOf('router.replace('))
  })

  test('Save is off when nothing changed and while saving, what goes is named, and a failure keeps the edits', () => {
    assert.ok(screen.includes('disabled={!dirty || saving}'))
    assert.ok(screen.includes('Takes away: {joinWords(lost)}.'))
    const save = screen.slice(screen.indexOf('const save ='), screen.indexOf('const options ='))
    assert.ok(save.indexOf('close()') < save.indexOf('} catch'), 'the sheet closes only after a save that worked')
  })
})

describe('who is on the page', () => {
  test('nobody is silently left out: an inactive person is shown and labelled', () => {
    assert.equal(/\.slice\(0,|filter\(e => e\.is_active\)/.test(screen), false)
    assert.ok(screen.includes('(inactive)'))
  })

  test('an Administrator’s switches are locked, and only per-person ticks are offered', () => {
    assert.ok(screen.includes("emp.role === 'admin' ? all.map(s => ({ ...s, ticks: s.ticks.filter(t => t.perPerson) })) : all"))
    assert.ok(screen.includes('disabled={admin}'))
    assert.ok(edits.includes("if (employee.role === 'admin') changes = changes.filter(c => isAdminEditableAction(moduleKey, c.actionKey))"))
  })

  test('Attendance and Payroll are explained, not offered, and enforcement calls them role-only', () => {
    assert.ok(screen.includes('Attendance and Payroll are not listed'))
    for (const m of ['attendance', 'payroll']) assert.equal(moduleEnforcement(m).state, 'role_only')
  })

  test('the Control Center itself remains admin-only', () => {
    const layout = read('src/app/admin/control-center/layout.tsx')
    assert.ok(layout.includes('usePermissionContext()'))
    assert.ok(layout.includes("if (role !== 'admin') { router.replace('/dashboard'); return }"))
    assert.ok(layout.includes('exitViewMode()'))
  })
})
