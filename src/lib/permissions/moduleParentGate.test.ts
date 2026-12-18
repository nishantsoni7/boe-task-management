/**
 * THE PARENT GATE — regression coverage for the Access Control V1 defect.
 *
 * The defect: Jasvi had Sample Tracking module access unticked. Access Control
 * stored an explicit `view = false` override and reported "Hidden". She could
 * still see the launcher card and still open /samples, because the launcher and
 * the (absent) route guard read app_modules.visibility_type — a table Access
 * Control does not write — while `view` was read by nothing.
 *
 * Two halves are tested here:
 *
 *   BEHAVIOUR   the rule itself, against canAccessManagementModule.
 *   SOURCE      that every affected module is actually WIRED to that rule, in
 *               both places. A rule nothing calls is what caused this defect,
 *               so asserting the wiring is the point, not a formality. Same
 *               technique as enforcement.test.ts.
 *
 * Reads files only. No DB, no network, no writes.
 *
 * Run:
 *   npx tsx --test src/lib/permissions/moduleParentGate.test.ts
 */

import { test, describe } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, existsSync } from 'node:fs'
import { join } from 'node:path'
import { canAccessManagementModule, ENGINE_GATED_MODULE_KEYS, isEngineGatedModule } from './moduleVisibility'
import type { EffectivePermission } from './types'

const ROOT = process.cwd()
const read = (p: string) => readFileSync(join(ROOT, p), 'utf8')

/** Escape a literal (URLs carry ? . & /) for use inside a RegExp. */
const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

// ── THE AUTHORIZATION PATH, AS OF THE SHARED-RESOLUTION REFACTOR ─────────────
//
// The rule and its two enforcement points are unchanged. What moved is WHERE the
// engine is resolved: ModuleGuard and the launcher each used to call the
// resolver themselves, and now both read one session-scoped resolution. So the
// source contract this file pins is a three-hop path, and every assertion below
// pins the hop it is responsible for:
//
//   ModuleGuard  ─┐
//                 ├─→ usePermissionContext ─→ getEffectivePermissionsForUser
//   /modules     ─┘        (one cache entry)        (the existing resolver)
//
// Pinning only the two ends would let a future edit sever the middle and still
// pass, which is exactly the class of defect this file exists for: a rule that
// nothing calls.
const GUARD_PATH    = 'src/components/layout/ModuleGuard.tsx'
const LAUNCHER_PATH = 'src/app/modules/page.tsx'
const CONTEXT_PATH  = 'src/hooks/queries/usePermissionContext.ts'

const perms = (allowed: string[], denied: string[] = []): EffectivePermission[] => [
  ...allowed.map(actionKey => ({ actionKey, allowed: true, source: 'employee_override' as const })),
  ...denied.map(actionKey => ({ actionKey, allowed: false, source: 'employee_override' as const })),
]

const canOpen = (role: string | null, moduleKey: string, permissions: EffectivePermission[]) =>
  canAccessManagementModule({ role, moduleKey, isModuleActive: true, permissions })

// The seven modules that were gated by app_modules, and the two that were
// already on the engine and serve as working controls.
const MIGRATED = [
  'task_management', 'sample_tracking', 'assets_access', 'showroom_qr',
  'employee_records', 'performance', 'finance',
] as const
const CONTROLS = ['orders', 'meetings'] as const

// Every engine-gated module's route root and the layout that guards it.
const MODULE_ROUTES: Record<string, { layout: string; guardedBy: 'ModuleGuard' | 'hasPermission' }> = {
  task_management:  { layout: 'src/app/dashboard/layout.tsx',      guardedBy: 'ModuleGuard' },
  sample_tracking:  { layout: 'src/app/samples/layout.tsx',        guardedBy: 'ModuleGuard' },
  assets_access:    { layout: 'src/app/assets-access/layout.tsx',  guardedBy: 'ModuleGuard' },
  showroom_qr:      { layout: 'src/app/showroom-admin/layout.tsx', guardedBy: 'ModuleGuard' },
  employee_records: { layout: 'src/app/admin/members/layout.tsx',  guardedBy: 'ModuleGuard' },
  performance:      { layout: 'src/app/performance/layout.tsx',    guardedBy: 'ModuleGuard' },
  finance:          { layout: 'src/app/finance/layout.tsx',        guardedBy: 'ModuleGuard' },
  orders:           { layout: 'src/app/orders/layout.tsx',         guardedBy: 'hasPermission' },
  meetings:         { layout: 'src/app/meetings/layout.tsx',       guardedBy: 'hasPermission' },
}

// ── The rule ────────────────────────────────────────────────────────────────

describe('the Jasvi case: view = false closes the module', () => {
  test('a denied view hides Sample Tracking, whatever else is stored', () => {
    assert.equal(canOpen('member', 'sample_tracking', perms([], ['view'])), false)
  })

  test('no permission rows at all is also closed', () => {
    assert.equal(canOpen('member', 'sample_tracking', []), false)
  })

  test('view = true opens it again — nothing else had to change', () => {
    assert.equal(canOpen('member', 'sample_tracking', perms(['view'])), true)
  })

  test('an admin is never affected', () => {
    assert.equal(canOpen('admin', 'sample_tracking', perms([], ['view'])), true)
  })
})

describe('the Aditya case: child actions are dormant, not an entry ticket', () => {
  test('dispatch + receive + mark_lost with view = false stays closed', () => {
    const aditya = perms(['dispatch', 'receive', 'mark_lost'], ['view'])
    assert.equal(canOpen('member', 'sample_tracking', aditya), false)
  })

  test('every single non-view action, alone, fails to open the module', () => {
    for (const action of [
      'create', 'edit', 'delete', 'approve', 'export', 'manage',
      'dispatch', 'receive', 'mark_lost', 'close',
    ]) {
      assert.equal(
        canOpen('member', 'sample_tracking', perms([action], ['view'])),
        false,
        `${action} must not open a module whose view is denied`,
      )
    }
  })

  test('restoring view lights the stored child actions back up', () => {
    const restored = perms(['view', 'dispatch', 'receive', 'mark_lost'])
    assert.equal(canOpen('member', 'sample_tracking', restored), true)
  })

  test('the same holds for every engine-gated module, not just Sample Tracking', () => {
    for (const moduleKey of [...MIGRATED, ...CONTROLS]) {
      assert.equal(
        canOpen('member', moduleKey, perms(['manage', 'edit', 'create'], ['view'])),
        false,
        `${moduleKey} must not open on child actions alone`,
      )
      assert.equal(
        canOpen('member', moduleKey, perms(['view'])),
        true,
        `${moduleKey} must open on view`,
      )
    }
  })
})

describe('the gated registry', () => {
  test('covers the seven migrated modules and the two controls', () => {
    for (const key of [...MIGRATED, ...CONTROLS]) {
      assert.ok(isEngineGatedModule(key), `${key} must be engine-gated`)
    }
    assert.equal(ENGINE_GATED_MODULE_KEYS.length, 20) // + inventory (20270313000000), vendors (20270426000000), sales, marketing, pricing (20270515000000), seo (20270518000000), quotations (20270614000000), incentives (20270831000000), hiring (20271034000000)
  })

  test('Attendance and Payroll are deliberately excluded', () => {
    assert.equal(isEngineGatedModule('attendance'), false)
    assert.equal(isEngineGatedModule('payroll'), false)
  })

  test('a stray view grant still cannot open Attendance or Payroll management', () => {
    assert.equal(canOpen('member', 'attendance', perms(['view'])), false)
    assert.equal(canOpen('member', 'payroll', perms(['view', 'manage'])), false)
  })
})

// The two states the shared resolution can be in besides "answered": not yet
// resolved, and failed. Both surface to callers as an EMPTY permission map (and,
// for a failed profile read, a null role), so the rule itself has to deny on
// exactly those inputs — for every gated module, not just the four with counts.
describe('an unresolved or failed resolution denies, for every gated module', () => {
  test('an empty permission map denies a non-admin', () => {
    for (const moduleKey of [...MIGRATED, ...CONTROLS]) {
      assert.equal(canOpen('member', moduleKey, []), false, moduleKey)
    }
  })

  test('a null role denies, even with a stored view grant', () => {
    for (const moduleKey of [...MIGRATED, ...CONTROLS]) {
      assert.equal(canOpen(null, moduleKey, []), false, `${moduleKey} with no role`)
      assert.equal(
        canOpen(null, moduleKey, perms(['view'])), false,
        `${moduleKey}: a stored view grant must not open a module for an unidentified caller`,
      )
    }
  })

  test('an admin still passes on the role short-circuit alone', () => {
    // A permissions RPC failure yields an empty map. It must not take an
    // administrator's access away — that is the other direction of the defect.
    for (const moduleKey of [...MIGRATED, ...CONTROLS]) {
      assert.equal(canOpen('admin', moduleKey, []), true, moduleKey)
    }
  })

  test('an explicit view grant still opens every gated module for a member', () => {
    for (const moduleKey of [...MIGRATED, ...CONTROLS]) {
      assert.equal(canOpen('member', moduleKey, perms(['view'])), true, moduleKey)
    }
  })
})

// ── The wiring ──────────────────────────────────────────────────────────────

describe('every engine-gated module has a route guard', () => {
  for (const [moduleKey, route] of Object.entries(MODULE_ROUTES)) {
    test(`${moduleKey} — ${route.layout} exists and resolves the engine`, () => {
      assert.ok(existsSync(join(ROOT, route.layout)), `${route.layout} is missing — the module has no route guard`)
      const source = read(route.layout)

      if (route.guardedBy === 'ModuleGuard') {
        assert.ok(source.includes('ModuleGuard'), `${route.layout} must guard with ModuleGuard`)
        assert.ok(
          source.includes(`moduleKey="${moduleKey}"`),
          `${route.layout} must guard on ${moduleKey}`,
        )
      } else {
        // Orders and Meetings keep their own hand-written guards. They are the
        // controls: if either stops resolving the engine, this fails. Both read
        // view from the resolved permission context since 2026-11-12.
        assert.ok(
          (source.includes('hasPermission') && source.includes(`'${moduleKey}', 'view'`))
          || source.includes(`(permissionsByModule.get('${moduleKey}') ?? []).some(p => p.actionKey === 'view' && p.allowed)`),
          `${route.layout} must still resolve ${moduleKey}:view`,
        )
      }
    })
  }

  // Matches the QUERY and the CALL, not the words: a layout is free to explain
  // in a comment why it no longer reads that table.
  test('no guarded layout reads app_modules for its authorization decision', () => {
    for (const route of Object.values(MODULE_ROUTES)) {
      const source = read(route.layout)
      assert.ok(
        !source.includes("from('app_modules')"),
        `${route.layout} still queries app_modules — that table is not what Access Control writes`,
      )
      assert.ok(
        !source.includes('resolveModuleAccess('),
        `${route.layout} still calls resolveModuleAccess — module entry must come from the engine`,
      )
    }
  })
})

describe('ModuleGuard cannot leak the page or its data', () => {
  const guard = read(GUARD_PATH)

  test('children render only in the allowed state', () => {
    // The guard no longer carries a three-valued state machine; `allowed` is
    // derived. THE RULE IS UNCHANGED and is if anything stated more directly:
    // ONE early return covers both "not resolved yet" and "denied", so children
    // mount in neither, and a child that fetches on mount cannot start early.
    assert.ok(
      guard.includes('if (!allowed) return <LoadingScreen />'),
      'children must not render while checking or denied — that is the content flash, ' +
      'and it is also what would let a child start fetching before authorization',
    )

    // …and `allowed` is false unless all three hold. Without the first two
    // conjuncts an unresolved context would read as a grant.
    const decision = guard.slice(guard.indexOf('const allowed ='), guard.indexOf('useEffect('))
    assert.ok(decision.includes('ready &&'), 'an unresolved context must not read as allowed')
    assert.ok(decision.includes('userId !== null &&'), 'an unidentified caller must not read as allowed')
    assert.ok(decision.includes('canAccessManagementModule({'), 'the grant must come from the shared rule')

    // The protected tree has exactly one render site, and it is past the gate.
    const gateAt     = guard.indexOf('if (!allowed) return <LoadingScreen />')
    const childrenAt = guard.indexOf('return <>{children}</>')
    assert.equal((guard.match(/\{children\}/g) ?? []).length, 1, 'children must have a single render site')
    assert.ok(gateAt > -1 && childrenAt > gateAt, 'the protected tree must render only past the gate')
  })

  test('a denial redirects rather than rendering the protected tree', () => {
    assert.ok(guard.includes('router.replace(deniedRoute)'), 'a denied module must redirect')
    assert.ok(guard.includes("router.replace('/login')"), 'an unidentified caller must be sent to sign in')

    // The redirect is driven by the same `allowed` the render gate uses, and is
    // WITHHELD until the context resolves. Redirecting while unresolved would
    // bounce authorized people, which is the mirror image of the leak.
    const effect = guard.slice(guard.indexOf('useEffect('), guard.indexOf('if (!allowed) return <LoadingScreen />'))
    assert.ok(effect.includes('if (!ready) return'), 'an unresolved context must not trigger a redirect')
    assert.ok(effect.includes('if (!allowed) router.replace(deniedRoute)'))
  })

  test('the decision comes from the shared rule, not a local reimplementation', () => {
    assert.ok(guard.includes('canAccessManagementModule'), 'the guard must ask the shared rule')

    // HOP 1 of the path. The engine resolution moved into the shared context, so
    // the guard reads it from there instead of resolving a second time. The far
    // end — that the context really calls the resolver — is pinned by the
    // usePermissionContext describe below; together they pin the whole path.
    // The shared resolution is now reached THROUGH useDisplaySubject, which
    // returns the session-scoped permission context unchanged outside View As
    // and the server-resolved subject inside it. One hop further along the same
    // path, not a second path.
    assert.ok(guard.includes('useDisplaySubject()'), 'the guard must read the shared resolution')
    assert.ok(
      guard.includes('permissionsByModule.get(moduleKey) ?? []'),
      'the permissions handed to the rule must come from that shared resolution',
    )

    // And no second opinion of any kind, from any source.
    for (const forbidden of ["from('app_modules')", 'resolveModuleAccess(', '.rpc(']) {
      assert.ok(!guard.includes(forbidden), `the guard must not resolve module entry via ${forbidden}`)
    }
  })

  test('it reads the DISPLAY SUBJECT, and asks nothing about authority', () => {
    // THIS ASSERTION WAS INVERTED, on purpose. It used to require the guard to
    // read the signed-in user even while previewing, on the reasoning that View
    // As must not lend or remove authority. The reasoning is right; the
    // conclusion was wrong, because a route guard decides what is DISPLAYED and
    // not what is permitted. Reading the admin meant "Viewing as Dhruv" could
    // walk into a module Dhruv does not have — which makes the preview useless
    // for the one thing it exists for.
    //
    // Authority is untouched by this: the guard grants nothing. RLS and each
    // route's own server checks refuse the DATA and they read the real caller,
    // so narrowing a preview here cannot weaken anything and widening it could
    // never have granted anything.
    assert.ok(guard.includes('useDisplaySubject'), 'the guard must resolve the display subject')
    assert.ok(guard.includes('subjectRole') && guard.includes('subjectPermissionsByModule'),
      'the guard must decide from the subject, not the actor')
    // And it still reads the ACTOR for the session check — a preview with no
    // session is not a preview.
    assert.ok(guard.includes('actorUserId'), 'the session check must read the authenticated actor')
  })
})

// HOP 2 of the path, and the fail-closed defaults every caller inherits from it.
describe('usePermissionContext is the one resolution, and it fails closed', () => {
  const context = read(CONTEXT_PATH)

  test('it resolves the real engine, for the signed-in user only', () => {
    assert.ok(
      context.includes('getEffectivePermissionsForUser(supabase, userId)'),
      'the shared context must call the EXISTING resolver — this is the far end of the path ' +
      'ModuleGuard and the launcher now depend on, and severing it would silently ungate both',
    )
    assert.ok(
      context.includes("queryKey: ['permission-context', userId ?? null]"),
      'the resolution must be keyed by the signed-in user, so one user cannot read another\'s entry',
    )
    assert.ok(
      !context.includes('useViewAs') && !context.includes('viewAsUserId'),
      'View As must not reach the single resolution both guards depend on',
    )
  })

  test('an unresolved context reports denial, not permission', () => {
    assert.ok(context.includes('ready: !idPending && !contextPending'), 'ready must mean BOTH halves resolved')
    assert.ok(
      /const NO_PERMISSIONS[^=]*=\s*new Map\(\)/.test(context),
      'the unresolved default must be an EMPTY permission map',
    )
    assert.ok(context.includes('permissionsByModule: data?.permissionsByModule ?? NO_PERMISSIONS'))
    assert.ok(context.includes('role: profile?.role ?? null'), 'an unresolved profile must report a null role')
  })

  test('a failed resolution fails closed on each half independently', () => {
    // Permissions: degrade to an empty map. That denies every non-admin, while
    // an admin still passes on the role short-circuit alone.
    assert.ok(
      /getEffectivePermissionsForUser\(supabase, userId\)\.catch\(\s*\(\) => new Map/.test(context),
      'a permissions RPC failure must degrade to an empty map, not resolve as a grant',
    )
    // Profile: reject rather than return a fail-closed object, so a blipped
    // refetch cannot overwrite a good cached answer with a denial — while a
    // FIRST failure still leaves no data, hence a null role, hence denial.
    assert.ok(
      context.includes('if (profileResult.error) throw profileResult.error'),
      'a failed profile read must reject rather than resolve to a denial that gets cached',
    )
  })
})

describe('the launcher agrees with the guards', () => {
  const launcher = read(LAUNCHER_PATH)

  test('every engine-gated module is gated by canOpenModule', () => {
    for (const moduleKey of Object.keys(MODULE_ROUTES)) {
      // Performance is retired (owner, 2026-11-13): its route keeps its guard (above) but it has no card at all.
      if (moduleKey === 'performance') {
        assert.equal(launcher.includes(`canOpenModule('performance')`), false, 'the retired Performance card is back')
        continue
      }
      assert.ok(
        launcher.includes(`canOpenModule('${moduleKey}')`),
        `${moduleKey}'s launcher card must use the parent gate`,
      )
    }
  })

  test('canOpenModule is the shared rule', () => {
    assert.ok(launcher.includes('canAccessManagementModule'), 'the card gate must ask the shared rule')

    // HOP 1 of the path, launcher side. The resolver call moved out of this file
    // and into usePermissionContext; the launcher reaches it through the hook.
    // That hop is what makes a card and a route agree BY CONSTRUCTION — both now
    // read one resolution — rather than by two implementations that look alike.
    assert.ok(launcher.includes('usePermissionContext()'), 'the launcher must read the shared resolution')
    assert.ok(
      !launcher.includes('getEffectivePermissionsForUser('),
      'the launcher must not resolve the engine a second time — that is what the shared context is for',
    )

    const gate = launcher.slice(launcher.indexOf('const canOpenModule'), launcher.indexOf('const isAdminFallback'))
    assert.ok(gate.includes('role: subjectRole'), 'the gate must read the DISPLAY SUBJECT\'s role')
    assert.ok(gate.includes('permissions: subjectPermissions.get(moduleKey) ?? []'))
    assert.ok(gate.includes('isModuleActive: true'))
  })

  test('View As changes what is SHOWN, and never what is permitted', () => {
    // The card grid follows the subject — that is the correction, and it is what
    // makes the preview truthful. What must NOT happen is the launcher inventing
    // an authority answer of its own: the gate reads the resolved subject and
    // nothing else. No raw View As id, no profile-shaped shortcut, and no second
    // resolution.
    const gate = launcher.slice(launcher.indexOf('const canOpenModule'), launcher.indexOf('const isAdminFallback'))
    for (const forbidden of ['viewAsProfile', 'viewAsUserId', 'effectiveProfile']) {
      assert.ok(!gate.includes(forbidden), `the parent gate must not read ${forbidden}`)
    }
    // The subject itself is resolved SERVER-SIDE, so the browser never decides
    // whether this caller may preview that employee.
    assert.ok(launcher.includes('useDisplaySubject'), 'the launcher must resolve the subject')
    assert.ok(!launcher.replace(/\/\/[^\n]*/g, '').includes('getEffectivePermissions('),
      'the launcher must not resolve another user’s permissions in the browser')
  })

  test('no card is rendered before authorization resolves', () => {
    // A card that appears before the gate has an answer is an unauthorized flash
    // — and, since the card is clickable, an invitation to a route that will
    // then bounce. The launcher holds the whole screen instead.
    //
    // Since 2026-11-15 (persisted cache, owner-approved) "an answer" includes the person's OWN saved answer
    // from their last visit (displayReady): the launcher still holds the screen until there is SOME answer, and
    // paints a revisit at once; the fresh answer replaces it and a module's own guard re-checks on opening. What
    // must NOT change: nothing is drawn with no answer at all, and everything that fetches, redirects or decides
    // still waits for `permsReady`, an answer fetched in this visit (pinned in src/lib/queryPersist).
    assert.ok(
      launcher.includes('const loading = !permsDisplayReady || modVisPending'),
      'the launcher must hold the screen until the gate has an answer (saved or fresh)',
    )
    assert.ok(
      launcher.includes('if (permsReady && userId === null) router.push'),
      'a signed-out visitor is still sent to /login only on a fresh answer',
    )
    const render = launcher.slice(launcher.indexOf('return ('))
    assert.ok(
      render.includes('loading ? <LoadingScreen /> :'),
      'an unresolved gate must show the loading screen, not a partial card list',
    )
  })

  test('no engine-gated module is still gated by app_modules', () => {
    for (const moduleKey of Object.keys(MODULE_ROUTES)) {
      assert.ok(
        !launcher.includes(`canSeeModule('${moduleKey}'`),
        `${moduleKey} must no longer read app_modules.visibility_type for authorization`,
      )
    }
  })

  test('Attendance and Payroll still use app_modules, unchanged', () => {
    assert.ok(launcher.includes("canSeeModule('attendance'"))
    assert.ok(launcher.includes("canSeeModule('payroll'"))
  })
})

describe('a disabled module never starts its count request', () => {
  const launcher = read(LAUNCHER_PATH)

  // The four module-specific endpoints the launcher used to call for everyone,
  // paired with the module whose gate must decide them and with the flag that
  // gate is stored in. The helper is now `load(<flag>, <url>, <field>)`; what
  // must hold is unchanged — no request for a module this person cannot open.
  // THE GUARANTEE IS UNCHANGED: no request for a module this person cannot
  // open. The MECHANISM now differs by module.
  //
  // Task, Finance and Orders read the one shared unread-count query
  // (useUnreadCountState), whose `enabled` is the very same `mayOpen…` flag the
  // launcher's own fetch used to be guarded by — so the gate moved into the
  // hook's argument rather than being weakened. Sample Tracking keeps the local
  // `load(...)` helper, because its count lives in its own table behind its own
  // endpoint and has no shared key to read.
  const SHARED_COUNTS: [moduleKey: string, category: string, flag: string][] = [
    ['task_management', 'task',    'mayOpenTask'],
    ['finance',         'finance', 'mayOpenFinance'],
    ['orders',          'order',   'mayOpenOrders'],
  ]
  const LOCAL_COUNTS: [moduleKey: string, url: string, flag: string][] = [
    ['sample_tracking', '/api/samples/notifications?count=1', 'mayOpenSample'],
  ]

  /** Every module that publishes a count, however it is fetched. */
  const COUNT_ENDPOINTS: [moduleKey: string, ...rest: string[]][] =
    [...SHARED_COUNTS, ...LOCAL_COUNTS]

  const hook = read('src/hooks/queries/useUnreadNotifications.ts')

  test('every gate flag is still the module gate itself', () => {
    for (const [moduleKey, , flag] of [...SHARED_COUNTS, ...LOCAL_COUNTS]) {
      assert.ok(
        new RegExp(`const ${flag}\\s*=\\s*readsMayStart && canOpenModule\\('${moduleKey}'\\)`).test(launcher),
        `${flag} must be defined as readsMayStart && canOpenModule('${moduleKey}')`,
      )
    }
  })

  test('a shared count is requested only through its own module gate', () => {
    for (const [, category, flag] of SHARED_COUNTS) {
      assert.ok(
        new RegExp(`useUnreadCountState\\('${category}',\\s*${flag}\\)`).test(launcher),
        `the ${category} count must be enabled by ${flag}`,
      )
    }
    // …and the hook honours `enabled` before issuing anything.
    assert.ok(hook.includes('enabled: enabled && !!userId'),
      'the shared count must not fetch for a module the caller may not open')
    assert.ok(hook.includes('`/api/notifications?count=1&category=${category}`'),
      'one endpoint, built from the category')
  })

  test('a local count keeps its own gate', () => {
    for (const [, url, flag] of LOCAL_COUNTS) {
      assert.equal(
        (launcher.match(new RegExp(esc(url), 'g')) ?? []).length, 1,
        `${url} must appear exactly once — a second call site would be ungated`,
      )
      assert.ok(
        new RegExp(`load\\(${flag},\\s*'${esc(url)}'`).test(launcher),
        `${url} must be requested through ${flag}`,
      )
    }
  })

  test('the launcher no longer names the shared endpoints at all', () => {
    // Stronger than "gated": there is no call site in this file to gate. A
    // duplicate fetch of a count two other surfaces already hold is exactly
    // what moving these onto the shared query removed.
    for (const [, category] of SHARED_COUNTS) {
      assert.equal(
        launcher.includes(`/api/notifications?count=1&category=${category}`), false,
        `the launcher must not fetch the ${category} count itself`,
      )
    }
  })

  test('there is exactly ONE fetch call site, and it is inside the gate', () => {
    // The strongest form of "does not fetch": there is no second place a
    // request could be issued from. If someone adds a bare fetch() back to this
    // page, this fails regardless of what they name it.
    //
    // `router.prefetch(` also ends in "fetch(" and is route warming, not a data
    // request, so it is excluded rather than counted.
    //
    // Since 2026-11-14 the one request goes through batchedCountGet (src/lib/notifications/batchedCounts.ts),
    // which shares it with the Task, Finance and Orders counts of a cold launcher: there is still no bare
    // fetch() on this page and exactly one place that asks for a count.
    const fetchSites = launcher.match(/(?<!pre)fetch\(/g) ?? []
    assert.equal(fetchSites.length, 0, 'the launcher must make no bare fetch of its own')
    const countSites = launcher.match(/batchedCountGet\(/g) ?? []
    assert.equal(countSites.length, 1, 'the launcher must have a single count call site')

    const gate = launcher.slice(
      launcher.indexOf('const load ='),
      launcher.indexOf('load(mayOpenSample'),
    )
    assert.ok(gate.includes('batchedCountGet(url)'), 'the one request must live inside the load gate')
    assert.ok(
      gate.includes('if (!allowed) return'),
      'a disallowed module must short-circuit before issuing a request',
    )
  })

  test('the gate is the shared rule, not a second opinion', () => {
    const gate = launcher.slice(launcher.indexOf('const canOpenModule'), launcher.indexOf('const isAdminFallback'))
    assert.ok(gate.includes('canAccessManagementModule'))
    assert.ok(gate.includes('permissions: subjectPermissions.get(moduleKey) ?? []'))
    // …and that map is the shared resolution, not a launcher-local lookup.
    assert.ok(
      launcher.includes('subjectPermissionsByModule: subjectPermissions'),
      'the permission map must come from useDisplaySubject',
    )
  })

  test('permissions resolve BEFORE any count is requested', () => {
    const contextAt = launcher.indexOf('} = useDisplaySubject()')
    const gateAt    = launcher.indexOf('const canOpenModule')
    const flagAt    = launcher.indexOf('const mayOpenTask')
    const loadAt    = launcher.indexOf('const load =')
    assert.ok(contextAt > -1 && gateAt > -1 && flagAt > -1 && loadAt > -1)
    assert.ok(contextAt < gateAt, 'the shared resolution must precede the gate')
    assert.ok(gateAt    < flagAt, 'the gate must precede the per-module flags')
    assert.ok(flagAt    < loadAt, 'the flags must precede the count requests')

    // Belt and braces: the effect that issues them refuses to start at all until
    // there is an answer (since 2026-11-28 a saved one counts: readsMayStart is permsDisplayReady), so an
    // unresolved gate cannot leak a request either.
    const effectGuardAt = launcher.indexOf('if (!readsMayStart || !userId) return')
    assert.ok(
      effectGuardAt > -1 && effectGuardAt < loadAt,
      'the counts effect must refuse to run before permissions resolve',
    )
  })

  // The behavioural half: the predicate countIfAllowed branches on. A module
  // with view = false returns false, so the ternary takes the Promise.resolve
  // branch and no request is made — for the Jasvi shape and the Aditya shape
  // alike.
  test('the predicate says no for view = false, with or without child actions', () => {
    for (const [moduleKey] of COUNT_ENDPOINTS) {
      assert.equal(canOpen('member', moduleKey, perms([], ['view'])), false, moduleKey)
      assert.equal(canOpen('member', moduleKey, perms(['manage', 'edit'], ['view'])), false, moduleKey)
      assert.equal(canOpen('member', moduleKey, []), false, `${moduleKey} with no rows at all`)
    }
  })

  test('an admin still gets every count, and a permissions failure does not stop them', () => {
    for (const [moduleKey] of COUNT_ENDPOINTS) {
      // An RPC failure yields an empty map, i.e. no permissions at all.
      assert.equal(canOpen('admin', moduleKey, []), true, moduleKey)
    }
  })

  test('a permissions failure is fail-closed for a non-admin', () => {
    for (const [moduleKey] of COUNT_ENDPOINTS) {
      assert.equal(canOpen('member', moduleKey, []), false, moduleKey)
      assert.equal(canOpen(null, moduleKey, perms(['view'])), false, `${moduleKey} with no role`)
    }
  })
})

describe('the launcher shows no visibility or readiness badge', () => {
  const launcher = read('src/app/modules/page.tsx')

  test('the badge maps are gone', () => {
    assert.ok(!launcher.includes('VIS_BADGE'), 'app_modules visibility badges must not return')
    assert.ok(!launcher.includes('STATUS_LABEL'), 'product-readiness labels must not return')
    assert.ok(!launcher.includes('ModuleStatus'))
  })

  test('none of the obsolete labels can be rendered', () => {
    for (const label of ["'Live'", "'Hidden'", "'Custom'", "'Admin Only'", 'Dept Only', "'Active'", "'Foundation'", "'Planned'"]) {
      assert.ok(!launcher.includes(label), `${label} must no longer appear on a launcher card`)
    }
  })

  test('a card carries no visibility fields at all', () => {
    for (const field of ['visibilityType', 'allowedDepartment', 'adminOnly']) {
      assert.ok(!launcher.includes(`${field}:`), `ModuleDef must not carry ${field}`)
    }
  })

  test('the notification COUNT is kept, as a badge and only as a badge', () => {
    // The count still reaches the card and still decides the badge — this
    // suite's subject, which is that the parent gate never cost a card its
    // notification, is unchanged.
    assert.ok(launcher.includes('notificationCount'))
    assert.ok(launcher.includes('const hasNotif = (mod.notificationCount ?? 0) > 0'))
    // What went is the FOOTER that spelled the same count out underneath the
    // badge, together with the "Open →" affordance beside it. A launcher card is
    // now an icon, its badge and the module name; the full card was already the
    // single control, so nothing was lost by dropping the word Open from it.
    assert.equal(launcher.includes("'No notifications'"), false)
    assert.equal(/>\s*Open\b/.test(launcher), false)
  })

  test('Attendance/Payroll still resolves through app_modules, unchanged', () => {
    assert.ok(launcher.includes("canSeeModule('attendance'"))
    assert.ok(launcher.includes("canSeeModule('payroll'"))
  })
})

describe('Sample Tracking no longer fetches before authorization', () => {
  test('/samples is behind the guard', () => {
    const layout = read('src/app/samples/layout.tsx')
    assert.ok(layout.includes('moduleKey="sample_tracking"'))
  })

  test('the page itself still queries sample_dispatches — the guard is what defers it', () => {
    // If this ever stops being true the test above is guarding nothing, and the
    // "no fetch before authorization" claim needs re-deriving from scratch.
    const page = read('src/app/samples/page.tsx')
    assert.ok(
      page.includes("from('sample_dispatches')"),
      'the premise of the guard test has changed',
    )
  })
})

// ── Control Center ──────────────────────────────────────────────────────────

describe('Control Center employee cards', () => {
  const page = read('src/app/admin/control-center/permissions/page.tsx')

  test('Visible/Hidden is derived from view alone', () => {
    assert.ok(page.includes("const MODULE_ENTRY_ACTION = 'view'"))
    assert.ok(page.includes('function moduleIsAccessible('))
    assert.ok(
      page.includes('moduleIsAccessible(mod, overrides)'),
      'the card must not derive Open from "any action is allowed"',
    )
  })

  test('no card computes access from an arbitrary allowed action any more', () => {
    assert.ok(
      !page.includes('mod.actions.some(a => effective[a.actionKey])'),
      'a leftover child grant must not make a disabled module read as Visible',
    )
    assert.ok(
      !page.includes('modules.filter(mod => mod.actions.some(a => a.allowed))'),
      'the accessible counter must key on view too',
    )
  })

  test('readiness badges are gone from employee cards', () => {
    assert.ok(
      !page.includes('<EnforcementBadge'),
      'Partly active / Prepared / Not used / Active describe the product, not the employee',
    )
    assert.ok(!page.includes('ENFORCEMENT_BADGE_LABEL'))
    assert.ok(!page.includes('ENFORCEMENT_BADGE_STYLE'))
  })

  test('action-enforcement information is kept inside the modal', () => {
    // Since 2026-10-29 an action that does nothing is not offered at all; the Modules screen
    // says which are withheld, from the catalogue that reads the enforcement map.
    const modules = read('src/app/admin/control-center/permissions/modules/page.tsx')
    assert.ok(modules.includes('hiddenActions('))
    assert.ok(modules.includes('read by nothing'))
  })

  test('the protected-permission warning is untouched', () => {
    assert.ok(page.includes('authoritiesClearedByOff'))
  })

  test('turning a module off still writes no_access across every action', () => {
    assert.ok(page.includes("desiredForLevel(mod.moduleKey, keysOf(mod), 'off', current)"))
    assert.ok(read('src/lib/permissions/accessCatalog.ts').includes('for (const a of moduleActionKeys) map[a] = false'))
  })
})

// ── The database half ───────────────────────────────────────────────────────

describe('the Sample Tracking RLS parent gate', () => {
  const MIGRATION = 'supabase/migrations/20260904000000_sample_tracking_view_parent_gate.sql'
  const sql = read(MIGRATION)

  test('the gate resolves view, and admins keep access', () => {
    assert.ok(sql.includes('CREATE OR REPLACE FUNCTION public.sample_tracking_module_open()'))
    assert.ok(sql.includes("public.resolve_permission(auth.uid(), 'sample_tracking', 'view')"))
    assert.ok(sql.includes("u.role = 'admin'"))
  })

  test('the gate function is STABLE, so Postgres forbids it from writing', () => {
    const body = sql.slice(
      sql.indexOf('CREATE OR REPLACE FUNCTION public.sample_tracking_module_open()'),
      sql.indexOf('COMMENT ON FUNCTION'),
    )
    assert.ok(body.includes('STABLE'))
  })

  test('SELECT evaluates the gate before ownership and before lifecycle grants', () => {
    const policy = sql.slice(
      sql.indexOf('CREATE POLICY "sample_dispatches_select"'),
      sql.indexOf('-- ── 3.'),
    )
    const gateAt  = policy.indexOf('sample_tracking_module_open()')
    const ownerAt = policy.indexOf('requested_by = auth.uid()')
    const childAt = policy.indexOf("'dispatch'")
    assert.ok(gateAt > -1 && ownerAt > -1 && childAt > -1)
    assert.ok(gateAt < ownerAt, 'the gate must precede the ownership branch')
    assert.ok(gateAt < childAt, 'the gate must precede the lifecycle branches')
  })

  test('INSERT requires the gate before requested_by', () => {
    const policy = sql.slice(
      sql.indexOf('CREATE POLICY "sample_dispatches_insert"'),
      sql.indexOf('-- ── 4.'),
    )
    assert.ok(policy.indexOf('sample_tracking_module_open()') < policy.indexOf('requested_by = auth.uid()'))
  })

  test('no lifecycle action can bypass the gate', () => {
    for (const policyName of ['sd_update_perm_dispatch', 'sd_update_perm_receive', 'sd_update_perm_lost']) {
      const start = sql.indexOf(`CREATE POLICY "${policyName}"`)
      assert.ok(start > -1, `${policyName} must be re-created`)
      const policy = sql.slice(start, sql.indexOf(';', start))
      // Both halves — USING decides which rows, WITH CHECK decides the result.
      assert.equal(
        (policy.match(/sample_tracking_module_open\(\)/g) ?? []).length, 2,
        `${policyName} must gate USING and WITH CHECK`,
      )
    }
  })

  test('it grants nothing and alters no stored permission', () => {
    for (const forbidden of [
      'employee_permission_overrides',
      'role_permissions',
      'department_permissions',
      'app_modules',
    ]) {
      assert.ok(!sql.includes(`INTO ${forbidden}`), `must not write ${forbidden}`)
      assert.ok(!sql.includes(`UPDATE public.${forbidden}`), `must not update ${forbidden}`)
      assert.ok(!sql.includes(`DELETE FROM public.${forbidden}`), `must not delete from ${forbidden}`)
    }
    assert.ok(!/\binsert\s+into\b/i.test(sql), 'the migration must not insert any row')
  })

  test("Aditya's grants are not backfilled and System Admin is untouched", () => {
    assert.ok(!sql.includes('973b4337-9cae-4f66-8e7f-b158326cdc10'), 'no employee is named, let alone granted')
    assert.ok(
      !sql.includes('CREATE POLICY "sample_dispatches_update_admin"'),
      'the admin UPDATE policy must be left exactly as it was',
    )
    assert.ok(sql.includes("p.polname = 'sample_dispatches_update_admin'"), 'and asserted unchanged')
  })

  test('it is the next unused timestamp and does not touch 903', () => {
    assert.ok(existsSync(join(ROOT, MIGRATION)))
    assert.ok(
      !existsSync(join(ROOT, 'supabase/migrations/20260905000000_sample_tracking_view_parent_gate.sql')),
      'no duplicate at a later stamp',
    )
    assert.ok(!sql.includes('20260903000000'), 'migration 903 must not be re-run or modified')
  })
})
