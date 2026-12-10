/**
 * Login as member — the gate and the stash, plus source pins for the routes.
 *
 * Run: npx tsx --test src/lib/impersonation.test.ts
 */

import { test, describe } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { isEligibleImpersonator, startRefusal, parseStash, clampPosition, parsePosition, parseMembersCache, memberSearchText } from './impersonation'

const read = (p: string) => readFileSync(p, 'utf8')

describe('who may log in as a member', () => {
  test('only an active, non-deleted administrator', () => {
    assert.equal(isEligibleImpersonator({ role: 'admin' }), true)
    assert.equal(isEligibleImpersonator({ role: 'admin', is_active: false }), false)
    assert.equal(isEligibleImpersonator({ role: 'admin', is_deleted: true }), false)
    assert.equal(isEligibleImpersonator({ role: 'manager' }), false)
    assert.equal(isEligibleImpersonator({ role: 'member' }), false)
    assert.equal(isEligibleImpersonator(null), false)
  })

  test('a start request needs a target other than yourself', () => {
    assert.ok(startRefusal('a', null))
    assert.ok(startRefusal('a', 'a'))
    assert.equal(startRefusal('a', 'b'), null)
  })
})

describe('the stash', () => {
  const good = {
    sessionId: 's', startedAt: 'x',
    admin: { id: 'a', fullName: 'A', accessToken: 't', refreshToken: 'r' },
    target: { id: 'b', fullName: 'B', subtitle: '' },
  }
  test('round-trips and rejects anything malformed', () => {
    assert.deepEqual(parseStash(JSON.stringify(good)), good)
    assert.equal(parseStash(null), null)
    assert.equal(parseStash('not json'), null)
    assert.equal(parseStash(JSON.stringify({ sessionId: 's' })), null)
  })
})

describe('where the floating button is parked (owner, 2026-11-25: it covered page content)', () => {
  const box = { width: 48, height: 48 }
  const win = { width: 1000, height: 800 }

  test('a spot inside the window is kept as it is', () => {
    assert.deepEqual(clampPosition({ right: 300, bottom: 200 }, box, win), { right: 300, bottom: 200 })
  })

  test('the whole button stays inside the window, 8px from every edge', () => {
    assert.deepEqual(clampPosition({ right: -50, bottom: -50 }, box, win), { right: 8, bottom: 8 })
    assert.deepEqual(clampPosition({ right: 5000, bottom: 5000 }, box, win), { right: 1000 - 48 - 8, bottom: 800 - 48 - 8 })
  })

  test('a window smaller than the button never gives a negative or flipped spot', () => {
    assert.deepEqual(clampPosition({ right: 40, bottom: 40 }, box, { width: 30, height: 30 }), { right: 8, bottom: 8 })
  })

  test('a saved spot is read back, and anything malformed is ignored', () => {
    assert.deepEqual(parsePosition('{"right":20,"bottom":90}'), { right: 20, bottom: 90 })
    assert.equal(parsePosition(null), null)
    assert.equal(parsePosition('nope'), null)
    assert.equal(parsePosition('{"right":"20","bottom":90}'), null)
    assert.equal(parsePosition('{"right":20}'), null)
  })

  test('the widget moves by pointer drag, ignores the open list, and swallows the click after a drag', () => {
    const w = read('src/components/layout/LoginAsMemberWidget.tsx')
    assert.ok(w.includes('onPointerDown={onPointerDown}') && w.includes('onClickCapture={swallowDragClick}'))
    // Only the three buttons start a drag; the open list scrolls and takes the search box.
    assert.ok(w.includes(`b.closest('[role="dialog"]')`))
    // Captured only once the pointer has really moved, so a plain click still reaches its button.
    assert.ok(w.indexOf('Math.hypot(dx, dy) < 6') < w.indexOf('setPointerCapture'))
    // A press released out of the box's hearing must not turn the next bare hover into a drag.
    assert.ok(w.includes('if (e.buttons === 0) { drag.current = null; return }'))
    // The slim phone tab slides along its edge only; everything else follows the pointer both ways.
    assert.ok(w.includes('right: slim ? (pos?.right ?? 16) : d.right - dx'))
    assert.ok(w.includes('if (d.last) writePosition(d.last)'))
    // A finger that drags a button must not scroll the page.
    assert.ok(w.includes("touchAction: 'none'"))
  })

  test('the open list grows toward the roomier side so a parked button cannot push it off screen', () => {
    const w = read('src/components/layout/LoginAsMemberWidget.tsx')
    assert.ok(w.includes('...(flip.left ? { left: 0 } : { right: 0 })'))
    assert.ok(w.includes("...(flip.down ? { top: 'calc(100% + 10px)' } : { bottom: 'calc(100% + 10px)' })"))
    assert.ok(w.includes('const down = r.top < window.innerHeight - r.bottom'))
  })
})

describe('the routes', () => {
  test('start and members are admin-gated; start audits before issuing the token', () => {
    const start = read('src/app/api/impersonation/start/route.ts')
    assert.ok(start.includes('requireAdmin(req)'))
    assert.ok(start.includes('isEligibleImpersonator'))
    assert.ok(start.indexOf("from('admin_impersonation_sessions')") < start.indexOf('auth.admin.generateLink'))
    assert.ok(read('src/app/api/impersonation/members/route.ts').includes('requireAdmin(req)'))
  })

  test('end only closes a session whose target is the caller', () => {
    const end = read('src/app/api/impersonation/end/route.ts')
    assert.ok(end.includes('row.target_user_id !== caller.id'))
  })

  test('the audit table has no browser access', () => {
    const sql = read('supabase/migrations/20270409000000_admin_impersonation_sessions.sql')
    assert.ok(sql.includes('enable row level security'))
    assert.ok(sql.includes('revoke all on public.admin_impersonation_sessions from anon, authenticated'))
  })

  test('the widget is mounted once, globally, and never calls signOut on a swap', () => {
    assert.ok(read('src/components/layout/Providers.tsx').includes('<LoginAsMemberWidget />'))
    const w = read('src/components/layout/LoginAsMemberWidget.tsx')
    const swap = w.slice(w.indexOf('const loginAs'), w.indexOf('const filtered'))
    assert.equal(swap.includes('signOut'), true) // only the failure fallback
    assert.ok(swap.indexOf('writeStash({') < swap.indexOf('verifyOtp'), 'stash before the swap')
  })

  test('a swap and the return to admin stay on the page the admin was looking at (owner, 2026-11-25)', () => {
    const w = read('src/components/layout/LoginAsMemberWidget.tsx')
    const flows = w.slice(w.indexOf('const exit'), w.indexOf('const filtered'))
    assert.equal(flows.includes("assign('/modules')"), false, 'neither button sends the admin to the launcher')
    assert.equal(flows.match(/stayOnThisPage\(\)/g)?.length, 2, 'exit and loginAs both reload in place')
    assert.ok(w.includes('window.location.reload()'), 'a full reload keeps path, query and hash and drops the old cache')
  })

  test('on a phone the button is a slim tab on the right edge; the Acting as pill keeps its size', () => {
    const w = read('src/components/layout/LoginAsMemberWidget.tsx')
    assert.ok(w.includes("className={`boe-viewas${impersonating ? ' is-acting' : ''}`}"))
    assert.ok(w.includes('className="boe-viewas-trigger"'))
    assert.equal(w.includes("position: 'fixed', right: 16"), false, 'the position lives in CSS, so a phone can move it')
    const css = read('src/app/globals.css')
    const phone = css.slice(css.indexOf('.boe-viewas:not(.is-acting) { right: 0; }'))
    assert.ok(phone.startsWith('.boe-viewas:not(.is-acting) { right: 0; }'))
    assert.ok(phone.includes('border-radius: 12px 0 0 12px'))
  })
})

describe('the member list kept for this tab (owner, 2026-12-10)', () => {
  const m = { id: 'u1', full_name: 'Asha Rao', email: 'asha@boe.in', role: 'member', team: 'Sales',
    position: null, designation_level: 'L2', is_active: true, employee_code: 'E-7' }

  test('only the admin who loaded it gets it back; anything malformed is ignored', () => {
    const raw = JSON.stringify({ adminId: 'a1', members: [m] })
    assert.deepEqual(parseMembersCache(raw, 'a1'), [m])
    assert.equal(parseMembersCache(raw, 'a2'), null)
    assert.equal(parseMembersCache(null, 'a1'), null)
    assert.equal(parseMembersCache('nope', 'a1'), null)
    assert.equal(parseMembersCache('{"adminId":"a1","members":{}}', 'a1'), null)
  })

  test('search text covers every field the box promises, lower-cased', () => {
    const t = memberSearchText(m)
    for (const q of ['asha', 'boe.in', 'sales', 'l2', 'e-7', 'member']) assert.ok(t.includes(q), q)
  })

  test('the widget shows the kept list, reads once per page, and clears it on sign-out', () => {
    const w = read('src/components/layout/LoginAsMemberWidget.tsx')
    assert.ok(w.includes('loading.current ??='))
    assert.ok(w.includes('readMembersCache(adminId)') && w.includes('writeMembersCache(adminId, json.members)'))
    assert.ok(w.includes("if (!session) { writeMembersCache('', null)"))
    assert.ok(w.includes('useDeferredValue(query)'))
  })

  test('the route reads the list beside the admin check but sends nothing before it passes', () => {
    const r = read('src/app/api/impersonation/members/route.ts')
    assert.ok(r.includes('Promise.all([') && r.includes('requireAdmin(req)'))
    assert.ok(r.indexOf('if (isResponse(auth)) return auth') < r.indexOf('members: data'))
  })
})
