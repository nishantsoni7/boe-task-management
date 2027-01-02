/**
 * The contract of 20261006000000 — the two financial-data exposures, closed.
 *
 * WHAT THIS FILE IS FOR
 * ---------------------
 * The behaviour is proved by execution, as real roles, in
 * supabase/tests/payment_participant_security.sql, driven by
 * supabase/tests/run_security_suite.sh: it builds a production-shaped schema,
 * demonstrates both exposures on the applied definitions, applies the three
 * unapplied migrations in order, and requires the whole matrix to hold.
 *
 * This file holds the shipped migration to the shape those proofs depend on, so
 * the fix cannot be edited away without a test going red. In particular it
 * pins the two things that would silently reopen an exposure: a bare read of the
 * orders table inside a definer, and an ungated total.
 *
 * Run:
 *   npx tsx --test src/lib/finance/participantAndOrderTotalSecurity.test.ts
 */

import { test, describe } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { execSync } from 'node:child_process'
import { createHash } from 'node:crypto'

const BINARY_EXT = /\.(png|jpe?g|gif|ico|woff2?|ttf|eot|pdf)$/i

/**
 * A pure-JS stand-in for `grep -rn`, portable across shells. The previous
 * `execSync('grep ... 2>/dev/null || true')` depended on a POSIX shell;
 * Windows' default cmd.exe (what execSync spawns there) has neither `grep`
 * nor `/dev/null`, so the command silently produced empty output instead of
 * throwing — turning both call sites below into permanently-empty greps that
 * happened to pass one of the two by coincidence (its assertion expected
 * nothing found).
 */
function grepLines(dirs: string[], needle: string): Array<{ file: string; line: string }> {
  const hits: Array<{ file: string; line: string }> = []
  const walk = (dir: string) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const full = join(dir, entry.name)
      if (entry.isDirectory()) { walk(full); continue }
      if (BINARY_EXT.test(entry.name)) continue
      const text = readFileSync(full, 'utf8')
      const rel = full.split('\\').join('/')
      for (const line of text.split('\n')) {
        if (line.includes(needle)) hits.push({ file: rel, line })
      }
    }
  }
  for (const dir of dirs) walk(dir)
  return hits
}

/**
 * Every file name in supabase/migrations, read from the filesystem.
 *
 * Both migration-list tests below used `execSync('dir /b supabase\\migrations')`,
 * which only cmd.exe understands: on Linux the command does not exist, so the
 * tests failed there for a reason that had nothing to do with migrations. Same
 * fix as grepLines above. The assertions that read this list are unchanged —
 * only how the list is obtained moved.
 */
function migrationFileNames(): string[] {
  return readdirSync(join('supabase', 'migrations'), { withFileTypes: true })
    .filter(entry => entry.isFile())
    .map(entry => entry.name)
}

/** Distinct files (not `.test.` files) containing at least one match. */
function grepFiles(dirs: string[], needle: string): string[] {
  return [...new Set(grepLines(dirs, needle).map(h => h.file))].filter(f => !/\.test\./.test(f))
}

const FIX = 'supabase/migrations/20261006000000_payment_participant_and_order_total_security.sql'
const ATTRIBUTION = 'supabase/migrations/20261005000000_order_linked_payment_total_counts_allocations.sql'
const SUITE = 'supabase/tests/payment_participant_security.sql'
const GRANTS = 'supabase/tests/participant_predicate_grants.sql'
const SCHEMA = 'supabase/tests/_production_shaped_schema.sql'
const RUNNER = 'supabase/tests/run_security_suite.sh'

const readText = (p: string) => readFileSync(p, 'utf8').replace(/\r\n/g, '\n')
const fix = readText(FIX)
const attribution = readText(ATTRIBUTION)
const suite = readText(SUITE)
const grants = readText(GRANTS)
const schema = readText(SCHEMA)
const runner = readText(RUNNER)

/** One function's definition, isolated from the rest of the migration. */
function body(sql: string, name: string): string {
  const start = sql.indexOf(`create or replace function public.${name}(`)
  assert.ok(start > 0, `${name} must be defined`)
  const end = sql.indexOf(`comment on function public.${name}(`, start)
  assert.ok(end > start, `${name} must be commented`)
  return sql.slice(start, end)
}


/**
 * Every function's ACL must be set by explicit statements, never inherited.
 *
 * THREE REVOKES, NOT ONE. A hosted Supabase database gives every new function in
 * schema public four grants: PostgreSQL's built-in EXECUTE to PUBLIC, plus
 * DIRECT entries for anon, authenticated and service_role from the platform's
 * `alter default privileges`. `revoke ... from public, anon` clears the first
 * and one of the second and leaves service_role standing — which is exactly how
 * this migration was rejected on the linked database the second time.
 */
function assertDeterministicAcl(sig: string) {
  for (const role of ['public', 'anon', 'service_role']) {
    assert.ok(fix.includes(`revoke all on function public.${sig} from ${role};`),
      `${sig} must explicitly revoke ALL from ${role}`)
  }
  const grants = fix.match(
    new RegExp(`grant execute on function public\\.${sig.replace(/[()[\]]/g, '\\$&')} to ([^\n;]+)`, 'g')) ?? []
  assert.equal(grants.length, 1, `${sig} must carry exactly one grant`)
  assert.match(grants[0], /to authenticated$/)

  // Order matters: a revoke after the grant would undo it.
  const lastRevoke = Math.max(...['public', 'anon', 'service_role']
    .map(r => fix.indexOf(`revoke all on function public.${sig} from ${r};`)))
  const grantAt = fix.indexOf(`grant execute on function public.${sig} to authenticated;`)
  assert.ok(grantAt > lastRevoke, `${sig}: the grant must follow every revoke`)
}

const participant = body(fix, 'can_read_payment_as_participant')
const viewOrder = body(fix, 'can_view_order_as_actor')
const total = body(fix, 'order_linked_payment_total')

describe('it edits no applied migration', () => {
  test('the correction is a new forward-only file after 20261005000000', () => {
    assert.ok(FIX.includes('20261006000000'))
    assert.ok(fix.includes('FORWARD-ONLY. Edits no applied file.'))
  })

  test('it creates, drops and alters no policy', () => {
    // Both fixes are function replacements at existing signatures. A policy edit
    // here would change visibility for callers this migration never analysed.
    for (const forbidden of [/\bcreate policy\b/i, /\bdrop policy\b/i, /\balter policy\b/i]) {
      assert.equal(fix.match(forbidden), null,
        `20261006000000 must not ${String(forbidden)} — it replaces functions only`)
    }
  })

  test('and it moves no table grant', () => {
    assert.equal(fix.match(/grant .* on (table )?public\.\w+ to/i), null)
  })
})

describe('exposure 1 — the participant predicate', () => {
  test('the Order branch no longer reads the orders table at all', () => {
    // THE WHOLE FIX. `exists (select 1 from public.orders ...)` inside a
    // SECURITY DEFINER is evaluated for the OWNER, who is exempt from that
    // table's RLS, so it meant "the Order exists" for every caller.
    assert.equal(participant.match(/from public\.orders/), null,
      'a direct read of the orders table inside this definer means "the Order exists"')
    assert.match(participant, /public\.can_view_order_as_actor\(a\.order_id\)/)
  })

  test('the PI branch is untouched, gate and all', () => {
    assert.match(participant, /public\.module_entry_open\('orders'\)/)
    assert.match(participant, /public\.can_view_order_submission\(a\.order_submission_id\)/)
  })

  test('it stays a definer, and the migration says why an invoker is impossible', () => {
    // Reading finance_payment_allocations as the invoker is a policy cycle:
    // its payment_owner policy reads finance_payment_requests, whose policies
    // call this function. PostgreSQL refuses the cycle outright.
    assert.match(participant, /security definer/)
    assert.ok(fix.includes('WHY THE FUNCTION CANNOT SIMPLY BECOME AN INVOKER'))
    assert.ok(fix.includes('infinite recursion detected in policy for relation'))
  })

  test('signature, return type and volatility are unchanged, so all four policies keep working', () => {
    assert.match(participant, /can_read_payment_as_participant\(p_payment_id uuid\)/)
    assert.match(participant, /returns boolean/)
    assert.match(participant, /\bstable\b/)
  })

  test('the migration re-checks all four dependent policies at apply time', () => {
    assert.ok(fix.includes('expected 4 policies to consult the participant predicate'))
    assert.ok(fix.includes('participant visibility must NEVER appear in a WITH CHECK'))
  })
})

describe('the definer-safe Order predicate', () => {
  test('every branch is auth.uid()-based, so nesting cannot change its meaning', () => {
    assert.match(viewOrder, /u\.role = 'admin'/)
    assert.match(viewOrder, /u\.team = 'operations'/)
    assert.match(viewOrder, /o\.requested_by = auth\.uid\(\)/)
    assert.match(viewOrder, /o\.assigned_to  = auth\.uid\(\)/)
    assert.match(viewOrder, /public\.resolve_permission\(auth\.uid\(\), 'orders', 'view_all'\)/)
  })

  test('the RESTRICTIVE module gate is ANDed, not ORed', () => {
    // A restrictive policy is reached before any ownership or view_all branch.
    const gate = viewOrder.indexOf("public.module_entry_open('orders')")
    const firstBranch = viewOrder.indexOf("u.role = 'admin'")
    assert.ok(gate > 0 && gate < firstBranch,
      'module entry must be required before any permissive branch is consulted')
    assert.match(viewOrder, /and public\.module_entry_open\('orders'\)/)
  })

  test('it pins search_path and schema-qualifies everything', () => {
    assert.match(viewOrder, /set search_path = public, pg_temp/)
    assert.match(viewOrder, /from public\.orders o/)
    assert.match(viewOrder, /from public\.users u/)
  })

  test('its ACL is set deterministically, not left to database defaults', () => {
    assertDeterministicAcl('can_view_order_as_actor(uuid)')
  })

  test('it does NOT replace can_view_order, which stays the invoker answer', () => {
    // can_view_order asks the orders policies and can never drift from them. It
    // remains correct — and preferable — everywhere the call chain is invoker.
    assert.equal(fix.match(/create or replace function public\.can_view_order\(/), null)
    assert.ok(fix.includes('can_view_order() stays the right tool for policies'))
  })

  test('being a restatement, it is guarded by an apply-time drift check', () => {
    assert.ok(fix.includes('orders_admin_select'))
    assert.ok(fix.includes('orders_operations_select'))
    assert.ok(fix.includes('orders_sales_select'))
    assert.ok(fix.includes('orders_permission_engine_select'))
    assert.ok(fix.includes('and that set has changed to %; update §1 before applying'))
    assert.ok(fix.includes('the RESTRICTIVE orders_module_entry_gate is missing'))
  })

  test('and the repository still contains exactly those four SELECT policies', () => {
    // The CI half of the same guard: the apply-time assertion cannot run until
    // someone applies the migration, but this runs on every commit.
    const all = readFileSync('supabase/migrations/20260655_create_orders.sql', 'utf8')
      + readFileSync('supabase/migrations/20260666_convert_users_team_to_text.sql', 'utf8')
      + readFileSync('supabase/migrations/20260685000000_orders_permission_engine_select.sql', 'utf8')
      + readFileSync('supabase/migrations/20260903000000_protected_visibility_actions.sql', 'utf8')
    const names = new Set(
      [...all.matchAll(/create policy "(orders_[a-z_]*select)" on public\.orders/gi)]
        .map(m => m[1].toLowerCase()))
    assert.deepEqual([...names].sort(), [
      'orders_admin_select', 'orders_operations_select',
      'orders_permission_engine_select', 'orders_sales_select',
    ])
  })
})

describe('exposure 2 — the Order total', () => {
  test('it is gated on Order visibility', () => {
    assert.match(total, /public\.can_view_order_as_actor\(p_order_id\)/)
  })

  test('an unauthorised caller gets NULL — not 0, and not an error', () => {
    // 0 is a financial claim; an error distinguishes rows that exist from rows
    // that do not. NULL is the same answer for both, so neither is an oracle.
    assert.match(total, /select case when \(select ok from authorized\) then coalesce\(sum\(/)
    assert.equal(total.match(/raise exception/), null,
      'refusing by exception would distinguish an unreadable Order from an unknown one')
  })

  test('the canonical attribution rule is preserved exactly', () => {
    assert.match(total, /when s\.active_total > 0\s+then s\.own_total/)
    assert.match(total, /when s\.order_id = p_order_id\s+then s\.amount/)
    const allocation = total.indexOf('active_total > 0')
    const link = total.indexOf('s.order_id = p_order_id   then s.amount')
    assert.ok(allocation > 0 && link > allocation,
      'allocations must still be tested before the direct link')
  })

  test('the attribution body is the one 20261005000000 shipped, not a rewrite', () => {
    // The gate is a wrapper. Every line that decides money is character-for-
    // character the previous migration's, so a transcription slip here cannot
    // quietly change what an Order is owed. Compared on the `shares` CTE, which
    // is where all of the arithmetic lives.
    const shares = (fn: string) => {
      const from = fn.indexOf('  shares as (')
      const to = fn.indexOf('  from candidates c')
      assert.ok(from > 0 && to > from, 'the shares CTE must be present')
      return fn.slice(from, to)
    }
    assert.equal(shares(total), shares(body(attribution, 'order_linked_payment_total')))
  })

  test('and the migration re-asserts that shape at apply time', () => {
    assert.ok(fix.includes('must prefer active allocations over the direct link'))
    assert.ok(fix.includes('must use the shared verified predicate'))
  })

  test('its ACL is set deterministically, not left to database defaults', () => {
    assertDeterministicAcl('order_linked_payment_total(uuid)')
  })

  test('the browser caller is the reason authenticated keeps EXECUTE', () => {
    // src/app/orders/[id]/OrderAmendmentModals.tsx calls it through a session
    // client, so the role is `authenticated`. If that call ever disappears, the
    // grant should be revisited — so the test reads the real call site.
    const modal = readFileSync('src/app/orders/[id]/OrderAmendmentModals.tsx', 'utf8')
    assert.match(modal, /supabase\.rpc\('order_linked_payment_total'/)
    assert.ok(fix.includes('OrderAmendmentModals.tsx:351'))
  })

  test('and no service-role caller exists anywhere in the repository', () => {
    const hits = grepFiles(['src', 'scripts'], "rpc('order_linked_payment_total'")
    // One call site, and it is the browser modal. A server route using a
    // service-role client would appear here and would change the ACL decision.
    assert.deepEqual(hits, ['src/app/orders/[id]/OrderAmendmentModals.tsx'])
  })

  test('a null auth.uid() is admitted, and the migration justifies it', () => {
    // Not an end user: the service role or direct psql. anon holds no EXECUTE,
    // and the service role bypasses RLS anyway, so it grants nothing new — while
    // refusing it would blank the received figure in operational scripts.
    assert.match(total, /or auth\.uid\(\) is null as ok/)
    assert.ok(fix.includes('WHY auth.uid() IS NULL IS ALLOWED THROUGH'))
    assert.ok(fix.includes('which is the service role and direct psql'))
  })
})

describe('all three functions meet the protected-RPC rules', () => {
  for (const [name, sql] of [
    ['can_view_order_as_actor', viewOrder],
    ['can_read_payment_as_participant', participant],
    ['order_linked_payment_total', total],
  ] as const) {
    test(`${name}: pinned search_path, pg_temp last`, () => {
      const path = /set search_path = ([^\n]+)/.exec(sql)?.[1] ?? ''
      assert.ok(path.trim().endsWith('pg_temp'), `${name}: pg_temp must be last, got "${path}"`)
    })

    test(`${name}: no unqualified reference to a public table`, () => {
      // String literals are stripped first: module_entry_open('orders') names a
      // MODULE KEY, not the orders table, and a search_path cannot redirect a
      // quoted constant.
      const inner = (sql.split('$$')[1] ?? '').replace(/'[^']*'/g, "''")
      for (const table of ['orders', 'users', 'finance_payment_requests',
                           'finance_payment_allocations', 'order_submissions']) {
        const bare = new RegExp(`(?<!public\\.)(?<!_)\\b${table}\\b(?!_)`, 'g')
        assert.equal(inner.match(bare), null,
          `${name} references ${table} without its schema`)
      }
    })

    test(`${name}: ownership is never reassigned`, () => {
      assert.equal(fix.match(new RegExp(`alter function public\\.${name}[^\\n]*owner to`, 'i')), null)
    })
  }
})


describe('exposure 3 — the EXECUTE grant that was never revoked', () => {
  const ORIGIN = 'supabase/migrations/20260919000000_pi_submission_payment_entry.sql'

  test('the applied migration really did write a grant and no revoke', () => {
    // The root cause, pinned so this test explains itself in five years.
    // PostgreSQL grants EXECUTE on a new function to PUBLIC by default, and anon
    // is a member of PUBLIC.
    const origin = readFileSync(ORIGIN, 'utf8')
    assert.ok(origin.includes(
      'grant execute on function public.can_read_payment_as_participant(uuid) to authenticated;'))
    assert.equal(origin.match(
      /revoke execute on function public\.can_read_payment_as_participant/), null,
      'if a revoke ever appears in the applied file, this whole section is obsolete')
  })

  test('20261006000000 writes the revokes, and writes them before the grant', () => {
    assertDeterministicAcl('can_read_payment_as_participant(uuid)')
  })

  test('the revokes follow the function body, because create or replace keeps an ACL', () => {
    // Replacing the function in §2 preserved the stray PUBLIC grant untouched.
    // That is why correcting the body was not enough.
    const body = fix.indexOf('create or replace function public.can_read_payment_as_participant(')
    const revoke = fix.indexOf(
      'revoke all on function public.can_read_payment_as_participant(uuid) from public;')
    assert.ok(body > 0 && revoke > body)
    assert.ok(fix.includes('CREATE OR REPLACE DOES NOT RESET AN ACL'))
  })

  test('service_role is NOT granted, and the migration proves the call path', () => {
    assert.equal(fix.match(/grant\s+execute on function[^\n;]*to[^\n;]*service_role/i), null,
      'bypassing RLS is not a reason to hold an RPC')
    assert.ok(fix.includes('SERVICE_ROLE IS DELIBERATELY NOT GRANTED'))
    assert.ok(fix.includes('service_role holds BYPASSRLS, so those policies are never'))
  })

  test('no code calls the predicate as an RPC, which is the other half of that argument', () => {
    // Only a comment refers to it; there is no invocation anywhere in src/.
    const hits = grepLines(['src'], 'can_read_payment_as_participant')
      .filter(h => !/\.test\./.test(h.file))
      .filter(h => /\.rpc\(|rpc\(['"`]can_read_payment_as_participant/.test(h.line))
    assert.deepEqual(hits, [], 'a real RPC call would change the service_role analysis')
  })
})

describe('the apply-time ACL assertion is per function, and reads the real ACL', () => {
  test('EFFECTIVE privilege is asked for PUBLIC and anon', () => {
    // A PUBLIC entry makes anon effective without anon appearing in the ACL at
    // all, so both have to be asked this way as well as read out of proacl.
    assert.ok(fix.includes("raise exception 'PUBLIC must not hold EXECUTE on %', v_fn"))
    assert.ok(fix.includes("raise exception 'anon must not hold EXECUTE on %', v_fn"))
    assert.ok(fix.includes("'% must hold EXECUTE on %, and does not'"))
  })

  test('DIRECT grantees are read from proacl, which privilege checks cannot answer', () => {
    assert.ok(fix.includes('aclexplode(v_acl)'))
    assert.ok(fix.includes("when a.grantee = 0 then 'PUBLIC'"))
    assert.ok(fix.includes('if v_grantees is distinct from v_expected then'))
    assert.ok(fix.includes('expected exactly % beside the owner %'))
  })

  test('each function has its OWN expected list, not a shared one', () => {
    // Three separate case arms. They agree today; a change to one must not be
    // waved through because the other two still match.
    for (const fn of ['can_view_order_as_actor(uuid)',
                      'can_read_payment_as_participant(uuid)',
                      'order_linked_payment_total(uuid)']) {
      assert.ok(new RegExp(`when '${fn.replace(/[()]/g, '\\$&')}'\\s+then array\\['authenticated'\\]`).test(fix),
        `${fn} must have its own expected-grantee arm`)
    }
    assert.ok(fix.includes('every function must have its own'),
      'and an unspecified function must fail rather than default to something')
  })

  test('a NULL proacl is treated as the default privileges it represents', () => {
    assert.ok(fix.includes('carries default privileges, which include EXECUTE to PUBLIC'))
  })

  test('and the owner is required to keep EXECUTE', () => {
    // Every SECURITY DEFINER in this migration reaches its helpers as the owner.
    assert.ok(fix.includes("raise exception 'the owner % lost EXECUTE on %'"))
  })
})

describe('the production-shaped schema reproduces the REAL grant state', () => {
  test('it grants without revoking, exactly as the applied migration does', () => {
    // The bug in the harness itself: an earlier version added a revoke the
    // applied migration never had, so it reproduced a grant state that did not
    // exist. That is why 20261006000000 passed locally and failed remotely.
    assert.ok(schema.includes(
      'grant execute on function public.can_read_payment_as_participant(uuid) to authenticated;'))
    assert.equal(schema.match(
      /revoke execute on function public\.can_read_payment_as_participant/), null,
      'a revoke here would hide the very defect this file exists to reproduce')
    assert.ok(schema.includes('Reproducing the REAL grant state is the point of this file'))
  })

  test('it applies the platform default privileges, or nothing below is real', () => {
    // This single line is what the first two attempts at 20261006000000 were
    // missing: it is why a new function is born with a direct service_role grant.
    assert.match(schema,
      /alter default privileges in schema public\n\s*grant all on functions to postgres, anon, authenticated, service_role;/)
  })

  test('the pre-correction order_linked_payment_total keeps its real, narrower revoke', () => {
    // 20260816000000 wrote `from public, anon`, so under the platform defaults it
    // reaches 20261006000000 still holding a direct service_role grant — exactly
    // the state the linked database is in.
    assert.ok(schema.includes(
      'revoke execute on function public.order_linked_payment_total(uuid) from public, anon;'))
  })

  test('anon exists as a role, or nothing could inherit through PUBLIC', () => {
    assert.ok(schema.includes("rolname = 'anon'"))
    assert.ok(schema.includes("rolname = 'service_role'"))
  })
})

describe('the grant regression test', () => {
  test('it requires the defect to reproduce in the BEFORE phase', () => {
    assert.ok(grants.includes('BEFORE: PUBLIC does not hold EXECUTE'))
    assert.ok(grants.includes('BEFORE: anon does not inherit EXECUTE'))
  })

  test('it asserts all four grant questions after the fix', () => {
    assert.ok(grants.includes('AFTER  grants FAILED: PUBLIC still holds EXECUTE'))
    assert.ok(grants.includes('AFTER  grants FAILED: anon still holds EXECUTE'))
    assert.ok(grants.includes('AFTER  grants FAILED: authenticated lost EXECUTE'))
    assert.ok(grants.includes('EXECUTE granted to %, expected only {authenticated}'))
    assert.ok(grants.includes('AFTER  grants FAILED: service_role holds EXECUTE'))
  })

  test('it proves no policy broke because of the revoke', () => {
    // A lost grant raises "permission denied for function" rather than returning
    // zero rows, so the policies are exercised for real and the participant
    // reads are required to still return their rows.
    assert.ok(grants.includes('all four payment policies still resolve for authenticated callers'))
    assert.ok(grants.includes('Order and PI participant reads still return their rows'))
    assert.ok(grants.includes('anon is refused with insufficient_privilege'))
  })

  test('it runs in both phases and leaves nothing behind', () => {
    assert.ok(grants.includes("to_regprocedure('public.can_view_order_as_actor(uuid)') is not null"))
    assert.ok(grants.trimEnd().endsWith('rollback;'))
  })

  test('and the runner runs it in both phases', () => {
    const runs = [...runner.matchAll(/participant_predicate_grants\.sql/g)]
    assert.equal(runs.length, 2, 'once before the migrations and once after')
  })
})


describe('the ACL regression reproduces the linked database before it proves the fix', () => {
  test('it asserts the harness gives a NEW function the linked database\'s privileges', () => {
    // If this stops matching, every grant assertion downstream is meaningless —
    // which is precisely what happened twice.
    assert.ok(grants.includes(
      "array['PUBLIC','anon','authenticated','service_role']"))
    assert.ok(grants.includes('HARNESS DOES NOT MATCH THE LINKED DATABASE'))
  })

  test('it reproduces remote failure 1 — inherited PUBLIC / anon', () => {
    assert.ok(grants.includes('REMOTE FAILURE 1 did not reproduce: PUBLIC does not hold EXECUTE'))
    assert.ok(grants.includes('REMOTE FAILURE 1 did not reproduce: anon cannot execute'))
  })

  test('it reproduces remote failure 2 — the direct service_role grant', () => {
    assert.ok(grants.includes('REMOTE FAILURE 2 did not reproduce'))
    assert.ok(grants.includes("array['authenticated','service_role']"),
      'the probe must end in the exact ACL the linked database rejected')
  })

  test('and shows the deterministic form fixing the same probe', () => {
    for (const role of ['public', 'anon', 'service_role']) {
      assert.ok(grants.includes(`revoke all on function public.t_acl_probe() from ${role};`))
    }
    assert.ok(grants.includes('the deterministic revoke form cost the owner its EXECUTE'),
      'and that the owner survives it')
  })

  test('it checks each function\'s own exact ACL after the migration', () => {
    assert.ok(grants.includes('AFTER  ACL FAILED: % is granted to %, expected exactly %'))
    for (const fn of ['can_view_order_as_actor(uuid)',
                      'can_read_payment_as_participant(uuid)',
                      'order_linked_payment_total(uuid)']) {
      assert.ok(grants.includes(`'${fn}'`), `${fn} must have its own ACL assertion`)
    }
  })

  test('it proves direct service-role execution is refused, function by function', () => {
    for (const fn of ['can_view_order_as_actor',
                      'can_read_payment_as_participant',
                      'order_linked_payment_total']) {
      assert.ok(grants.includes(`AFTER  service_role FAILED: executed ${fn}`),
        `${fn} must be probed as service_role`)
    }
    // And that service_role keeps what it actually needs.
    assert.ok(grants.includes('still reads the finance tables directly, bypassing RLS'))
  })
})

describe('the applied migrations are frozen', () => {
  /**
   * Every migration the linked database has run, and the SHA-256 of the exact
   * bytes it ran.
   *
   * Applied means immutable. A forward-only correction that edited one of these
   * would put the repository and the database permanently out of step, and
   * nothing would say so — `supabase db push` records that a version was
   * applied, not what it contained, so the migration history cannot tell you
   * afterwards whether the file still matches what ran. These hashes are the
   * only thing that can, and they protect the repository side going forward.
   * They are not evidence about the bytes already in the database.
   *
   * 106 was applied before this branch existed; 107 and 108 were applied on
   * 2026-08-23, and `supabase migration list --linked` shows Local and Remote
   * matching through 108.
   *
   * TO CORRECT A DATABASE AFTER THIS POINT: add migration 109 or later. Do not
   * edit a file below.
   */
  //
  // 20261009000000 is deliberately NOT in this list. It is not applied, so its
  // bytes are still the repository's to change; it joins this list on the day
  // `supabase db push` runs it and not before. A hash pinned for an unapplied
  // file would assert the wrong thing entirely — that the file may not be
  // corrected, which until it is applied is exactly what it may be.
  const FROZEN: ReadonlyArray<readonly [file: string, sha256: string]> = [
    // Allocation state on the received-payments projection (PR #49).
    ['supabase/migrations/20261004000000_finance_received_payments_allocation_state.sql',
     'b17c7f931424fe952135d42a5d20a4366225353c131ebeaed36bd5fd6067fd5d'],
    // Order-linked payment totals from allocations (PR #49).
    ['supabase/migrations/20261005000000_order_linked_payment_total_counts_allocations.sql',
     'c0f4a27e5f28aa32b00c690bb9a97b7aadbd820a8d3d4797c1f6947e6d994dcf'],
    // Retiring the Order Request workflow: four guards, two dropped permissive
    // write policies, ten revoked RPCs. Deletes nothing.
    ['supabase/migrations/20261007000000_retire_order_requests.sql',
     '0ff189e3ea7a0bcde8e1c98286e21c25ebca3e5846c7badd8117169b7e9ff373'],
    // The canonical payment classification, as columns on the existing
    // projection. Creates no table and stores nothing.
    ['supabase/migrations/20261008000000_finance_payment_classification.sql',
     'e2494ca54ae65fa4d155b3b9ff7e9eae27663fd455757c882a6d10d8c9aa2fbb'],
    // 115. APPLIED. `supabase db push` ran it and `supabase migration list
    // --linked` reports Local and Remote both at 20261015000000. It stops
    // run_task_health_check() from inserting notifications; the activity-log
    // writes it leaves behind are the whole point of the change.
    //
    // ITS HEADER STILL SAYS "NOT APPLIED". That line is stale and is left
    // alone on purpose — 20261007000000 and 20261008000000 carry the same
    // stale line for the same reason. Editing an applied migration is what
    // this list exists to prevent, and a comment-only edit is not exempt: the
    // hash below is a claim about the exact bytes the database ran, and it
    // stops being true the moment the file is touched for any reason. THIS
    // LIST, not the file header, is where applied status is recorded.
    ['supabase/migrations/20261015000000_task_health_check_stops_notifying.sql',
     'f05f7ffffb964ea2a6e0a70a214ca6001b6321a9767fc315c3001fbf22736349'],
    // 116. APPLIED. `supabase db push` ran it against the linked database and
    // the remote ledger reports it. Verified on the remote AFTER it ran, not
    // assumed from the file: notifications.activity_log_id is a nullable uuid;
    // its foreign key references task_activity_log(id) ON DELETE SET NULL; the
    // partial index is present; and transition_task_review() is still SECURITY
    // DEFINER, still pins search_path to public, pg_temp, is still owned by
    // postgres, still grants EXECUTE to postgres, authenticated and
    // service_role only, and now references activity_log_id and v_log_id.
    //
    // ITS HEADER STILL SAYS "NOT APPLIED", for exactly the reason spelled out
    // for 115 above: the hash below is a claim about the bytes the database
    // ran, and a comment-only edit would break it just as surely as a DDL one.
    // The file is not touched. This list is where applied status lives.
    ['supabase/migrations/20261016000000_notifications_link_activity_log.sql',
     '9d586c1e27cb00ad4ad3724a125d5f454e222ce8729efe7a0a6dafab29338fa8'],
    // Half-day company holidays. APPLIED: `supabase migration list` confirms
    // Local and Remote both carry 20261105000000. holiday_type/half_session
    // are added to payroll_holidays as nullable/defaulted columns, so every
    // existing row (including full-day holidays) is unaffected.
    ['supabase/migrations/20261105000000_holiday_half_day.sql',
     '0f2fe234b336b8f574ba5b148b2b2f2a907331544c6b8c33f8fb5c0b1d100265'],
    // Payroll holidays lock guard. APPLIED 2026-12-07 11:52 IST on the linked
    // (Mumbai) database; the hash is of the file as applied (unchanged since
    // commit cb4b99888). To change the rule, add a new migration.
    ['supabase/migrations/20270921000000_payroll_holiday_lock_guard.sql',
     '2075217d39fc1cb63e9876b8ed69dccea9e07c20d4581cf5c9c894d966684f96'],
  ]

  test('each applied migration still hashes to the bytes that were applied', () => {
    // Hashed from the file on disk, against a literal. No git object is
    // consulted: the previous form of this test read `git show 3d57fb2:<file>`,
    // and 3d57fb2 is a PRE-SQUASH commit that exists only while the merged
    // branch survives on the remote. In a clone that lacked it, `git show`
    // failed, the pipe carried nothing, and `sha256sum` of an empty stream
    // (e3b0c442…b7852b855) became the "expected" value — so the test failed for
    // a reason that had nothing to do with the migrations. A pinned literal
    // cannot rot that way.
    for (const [file, expected] of FROZEN) {
      // Text-normalized, not the raw disk bytes: `supabase db push` applies
      // the git-tracked (LF) content, but a Windows checkout with
      // core.autocrlf=true rewrites these files to CRLF on disk. Hashing the
      // raw bytes would make this test fail on every such checkout even
      // though nothing about the migration changed — exactly the false
      // positive this list exists to avoid.
      const actual = createHash('sha256').update(readFileSync(file, 'utf8').replace(/\r\n/g, '\n')).digest('hex')
      assert.equal(actual, expected,
        `${file} must not change: it is applied. Correct the database with a new migration instead.`)
    }
  })

  test('the two PR #49 migrations match the squash commit on main', () => {
    // Provenance for the first two literals, and a second opinion on them: main
    // is where those files live permanently, so this is the durable reference
    // the pre-squash commit never was. Skipped rather than failed where the
    // commit is not in the clone — a shallow checkout is not a defect in the
    // migrations, which the literals above have already checked.
    const SQUASH = '39825a2ed3dc1021523f578bbf60457220c0fc23'
    let reachable = true
    try {
      execSync(`git cat-file -e ${SQUASH}^{commit}`, { stdio: 'ignore' })
    } catch {
      reachable = false
    }
    if (!reachable) return

    for (const [file, expected] of FROZEN.slice(0, 2)) {
      const onMain = createHash('sha256')
        .update(execSync(`git show ${SQUASH}:${file}`, { maxBuffer: 32 * 1024 * 1024 }))
        .digest('hex')
      assert.equal(onMain, expected, `${file} on main disagrees with its pinned hash`)
    }
  })

  test('no migration has been added after 108 without being accounted for', () => {
    // The list is asserted EXACTLY rather than as a count, so adding a migration
    // is a decision somebody makes on purpose and has to record here.
    //
    // This says nothing about whether any of them is applied — 106, 107 and 108
    // all are, and a future 109 may be by the time it is read. What it protects
    // is that a new file cannot appear unnoticed beside four frozen ones.
    const later = migrationFileNames()
      .filter(f => /^\d{14}_/.test(f) && f.slice(0, 14) > '20261005000000')
      .sort()
    assert.deepEqual(later, [
      '20261006000000_payment_participant_and_order_total_security.sql',
      '20261007000000_retire_order_requests.sql',
      '20261008000000_finance_payment_classification.sql',
      // 109. NOT APPLIED. Split payment entry, and a reservable Order number.
      // Recorded here on purpose: this list is asserted exactly, so a new
      // migration cannot appear unnoticed beside the frozen ones — and its
      // absence from FROZEN above is the statement that it has not been pushed.
      '20261009000000_split_payment_entry_and_order_submission_number_reservation.sql',
      // 110. NOT APPLIED either, and it must be pushed AFTER 109 — it carries
      // the higher number and depends on nothing in 109, but a file that lands
      // in front of a lower-numbered one leaves that one permanently out of
      // order behind the last applied remote migration. Both live on this
      // branch precisely so they cannot be shipped in the wrong order.
      '20261010000000_order_submission_and_finance_test_data_reset.sql',
      // 111. NOT APPLIED. Payment ID, admin-only payment deletion (extending
      // 110's durable claim protocol to Confirmed Payments), and the
      // multi-target allocation door. Recorded here for the same reason as
      // 109 and 110: this list is exact, so its arrival is a decision on
      // record rather than a file nobody noticed.
      '20261011000000_admin_payment_deletion_and_payment_id.sql',
      // 112. Removes the direct-link fallback from order_linked_payment_total()
      // and finance_received_payments, so active allocation rows are the only
      // financial source in the database as well as in the application, and
      // drops the four obsolete Link/Unlink RPCs. Recorded here for the same
      // reason as 109-111: the list is exact.
      '20261012000000_allocation_ledger_as_single_source.sql',
      // 113. NOT APPLIED. The payment-entry destination model: client_name
      // becomes nullable, a pending Payment Request records an allocation
      // INTENT rather than an allocation, approval converts it, and both entry
      // forms derive the customer server-side. Recorded here for the same
      // reason as the four above: this list is exact, so a new migration
      // cannot appear unnoticed.
      '20261013000000_payment_entry_destination_model.sql',
      // 114. NOT APPLIED. The destination a payment SHOWS (derived from the
      // allocation ledger and the pending intent, never from the provenance
      // columns), the four current payment modes with the five legacy values
      // kept storable for history, and the PNB/Paytm custody event log.
      // Recorded here for the same reason as the five above: this list is exact.
      '20261014000000_payment_destination_display_modes_and_custody.sql',
      // 115. APPLIED (see FROZEN above). run_task_health_check() stops writing
      // notifications nobody can act on: four `overdue`/`escalation` inserts
      // go, the 24h and 48h branches go with them (they had no other effect),
      // and the three activity-log writes, both CONTINUEs, the stale
      // calculation and every threshold are preserved byte for byte. Recorded
      // here for the same reason as 109-114: this list is exact, so a new
      // migration cannot appear unnoticed. Unlike them it IS pushed, which is
      // why it also appears in FROZEN and no longer in the pending list below.
      '20261015000000_task_health_check_stops_notifying.sql',
      // 116. APPLIED (see FROZEN above). notifications.activity_log_id — one
      // nullable FK to task_activity_log(id) ON DELETE SET NULL, plus a partial
      // index for the referential action, and transition_task_review() now
      // records the id. A notification can carry the id of the activity row
      // that caused it, so the feed can show a real comment preview and a real
      // previous status instead of matching timestamps. Additive: no backfill,
      // no trigger, no NOT NULL, no default, no change to task_activity_log,
      // no RLS change — so every pre-existing row still reads null and renders
      // its fallback. Recorded here for the same reason as 109-115: this list
      // is exact. Like 115 it IS pushed, which is why it also appears in
      // FROZEN and no longer in the pending list below.
      '20261016000000_notifications_link_activity_log.sql',
      // 117. NOT APPLIED. Customer Review Outreach: three new tables, a private
      // photo bucket, five SECURITY DEFINER functions and two permission-engine
      // actions (`use`, `verify`). It touches NOTHING that exists — no ALTER on
      // another module's table, no policy dropped, no function replaced outside
      // its own namespace.
      '20261017000000_customer_review_outreach.sql',
      // 118. NOT APPLIED. A task submitted for approval, completed or
      // cancelled loses its personal Top 3 Focus pin: the existing
      // cleanup_top_tasks_on_completion() gains 'pending_approval', and a
      // one-time delete clears the rows the trigger could never have reached
      // because it only fires on a future status change.
      //
      // BOTH are recorded here for the same reason as 109-116: this list is
      // exact, so a new migration cannot appear unnoticed beside the frozen
      // ones, and their absence from FROZEN is the statement that neither has
      // been pushed. 117 and 118 were authored on separate branches and are
      // numbered apart on purpose — two files sharing a version is the
      // migration-history collision this repository has already had to repair
      // once.
      '20261018000000_unpin_tasks_submitted_for_approval.sql',
      // 120. NOT APPLIED. Registers the Image Editor module and its two actions
      // in the permission engine. Like 117 and 118 it only adds, and like them
      // its absence from FROZEN is the statement that it has not been pushed.
      '20261020000000_register_image_editor_module.sql',
      '20261021000000_seed_customer_review_test_cards.sql',
      // 122. NOT APPLIED. The Image Editor's private per-user result history:
      // one private bucket, one table, five table policies and three storage
      // policies, all its own. Like 117, 118 and 120 it only adds, and like
      // them its absence from FROZEN is the statement that it has not been
      // pushed. It is numbered 122 because 121 was taken by the seed above —
      // the collision this list exists to catch, caught.
      '20261022000000_image_editor_result_history.sql',
      '20261023000000_review_workflow_ai_drafts.sql',
      // The batch-approval pair, in the order they must apply. The deletion
      // migration runs FIRST so the schema one lands on an empty card table
      // and can enforce its approval invariants without a legacy exemption.
      '20261025000000_review_workflow_remove_legacy_test_data.sql',
      '20261026000000_review_workflow_batch_approval.sql',
      // Provider-call idempotency: a request key is CLAIMED before the model
      // is called, so two simultaneous requests cannot both be billed for.
      '20261027000000_review_workflow_generation_claims.sql',
      // Assets & Access, from a separate branch: the delegated Access Register
      // permission and the asset handover acknowledgement. Neither touches
      // this work's tables, policies or functions.
      '20261028000000_assets_access_manage_access_records.sql',
      '20261029000000_asset_handover_acknowledgement.sql',
      // Verifier deletion, and the Add-versus-Replace choice at approval.
      '20261030000000_review_workflow_deletion_and_replacement.sql',
      // Twelve drafts a batch, editing a pending draft before approval, and up
      // to four review images. Touches only the Review Workflow's own tables.
      '20261031000000_review_workflow_twelve_drafts_editing_and_images.sql',
      // BOE Credits Phase 1A: the append-only credit ledger, its derived balance
      // view, the settings table and the service-role posting functions. Two new
      // tables of its own; it touches nothing any other module creates.
      '20261101000000_boe_credits_foundation.sql',
      // BOE Credits Phase 1B: re-creates transition_customer_review_test_card() so a
      // verified review posts its review_reward in the same transaction. One
      // function, no table, no data.
      '20261102000000_boe_credits_review_reward.sql',
      // BOE Credits Phase 1C: the attendance redemption record table and the
      // service-role function that covers one attendance day with credits. One
      // new table of its own; it touches nothing any other module creates.
      '20261103000000_boe_credits_attendance_redemption.sql',
      // BOE Credits Phase 1D: configurable settings, monthly review qualification
      // and the payroll salary addition. Three new credits tables of its own; it
      // touches nothing any other module creates.
      '20261104000000_boe_credits_phase_1d.sql',
      // Half-day company holidays: adds holiday_type/half_session to
      // payroll_holidays. Touches nothing this list already accounts for.
      '20261105000000_holiday_half_day.sql',
      // Employee designation level: one nullable, informational column on
      // public.users, granted to authenticated. Reaches nothing here.
      '20261106000000_employee_designation_level.sql',
      // Review types, batch assignment and the project image library: two new
      // tables of its own, columns on customer_review_test_cards and one on
      // boe_credit_settings. It reaches nothing here.
      '20261107000000_review_types_assignment_and_image_groups.sql',
      // Variable Review Workflow batch size: three CHECKs on its own batch and
      // claim tables widened from 12 to a 6-20 range, two nullable columns added
      // to customer_review_draft_batches, and three of its own functions
      // redefined. It creates no table and reaches nothing here.
      '20261108000000_review_workflow_variable_batch_size.sql',
      // Performance: Personal Performance and Team Performance become separately
      // configurable capabilities. It registers two actions on the existing
      // `performance` permission module and seeds the admin/manager role grants
      // that reproduce today's role checks exactly. It creates no table, alters
      // no table and defines no function, so it reaches nothing asserted here.
      '20261109000000_performance_personal_and_team_capabilities.sql',
      // The forward-only correction to it: Performance management visibility is
      // granted per employee, never inherited from the `manager` role name. It
      // deletes two role_permissions rows and inserts two
      // employee_permission_overrides rows. It creates no table, alters no table
      // and defines no function, so it reaches nothing asserted here.
      '20261110000000_performance_team_visibility_is_granted_not_inherited.sql',
      // The two permission_modules rows whose display_name and description had
      // drifted from src/lib/permissions/modules.ts, moved onto the registry text.
      // Two UPDATE statements against display text. It creates no table, alters no
      // table and defines no function, so it reaches nothing asserted here.
      '20261111000000_permission_module_labels_follow_the_registry.sql',
      // Performance participation: one UPDATE holding a partner out of the
      // measured population, via users.performance_tracking_enabled (20260719000000).
      // A DATA migration — it creates no table, alters no table, defines no
      // function and deletes nothing, so it reaches nothing asserted here.
      '20261112000000_exclude_partner_from_performance_population.sql',
      // Minop Stage 1: raw authenticated webhook audit/quarantine only.
      // It creates one isolated Minop delivery table and does not touch the
      // schema, functions or data asserted by this older migration test.
      '20261113000000_create_minop_webhook_deliveries.sql',
      // Widens the Review Workflow test_body column CHECK from 900 to 1800
      // characters, so a 200-word generation ceiling is not silently capped by
      // storage. One constraint dropped and re-added, wider. It creates no
      // table, alters no other table and defines no function, so it reaches
      // nothing asserted here.
      '20261114000000_review_generation_word_range_and_body_length.sql',
      '20261115000000_minop_attendance_processing.sql',
      '20261118000000_restore_finance_payment_verification_context.sql',
      '20261119000000_order_submission_pi_review_gate_versions_and_production.sql',
      '20261120000000_order_submission_post_approval_edits_use_the_amendment_context.sql',
      // Review is not the Order door: one trigger function on
      // public.order_submissions re-emitted so a PI can be sent for review
      // without its file already carrying the reserved Order number. It
      // creates no table, alters no table, writes no row, adds no trigger
      // and grants nothing, so it reaches nothing asserted here.
      '20261121000000_order_submission_does_not_require_the_reserved_number_before_review.sql',
      // Control Center label wording for the three order-approval
      // capabilities: three permission_actions.display_name UPDATEs. It
      // creates no table, alters no table and defines no function, so it
      // reaches nothing asserted here.
      '20261122000000_order_approval_capability_labels.sql',
      // A new RPC only — the native-share equivalent of
      // record_customer_review_test_card_whatsapp_opened(). It creates no
      // table, alters no table and touches nothing Finance or Orders, so it
      // reaches nothing asserted here.
      '20261123000000_review_native_share_records_the_open.sql',
      // The PI Excel no longer needs to carry the reserved Order number, and
      // BOE item codes: re-emits assign_order_display_number() and the two PI
      // approval functions (unrelated to payment/participant total security),
      // and adds one new table, public.order_product_codes, of its own. It
      // touches no function or table this older migration's own assertions
      // read, so it reaches nothing asserted here.
      '20261124000000_order_submission_reserved_number_gate_removed_and_boe_item_codes.sql',
      '20261201000000_order_submission_confirmation_required_fields.sql',
      // Confirmed Order update notifications: four notification_type values,
      // one configuration table of its own (public.order_notification_recipients)
      // and one partial index on public.notifications. It creates nothing else,
      // alters no existing table and defines no function, so it reaches nothing
      // asserted here.
      '20261202000000_order_update_notifications.sql',
      // Meetings Order discussion evidence: one append-only table of its own
      // (meeting_order_evidence), one private bucket with three storage
      // policies, two new meeting functions, and remove_meeting_order()
      // re-emitted with one more refusal. It reaches nothing asserted here.
      '20261203000000_meeting_order_evidence.sql',
      // Decimal BOE Credits: five credit-amount columns become numeric(12,2) and
      // the credit functions that carried an amount as integer are re-created
      // with numeric amounts, bodies otherwise unchanged. It reaches nothing
      // asserted here.
      '20261204000000_boe_credits_decimal_credits.sql',
      // Custom Review Submissions: one table of its own
      // (customer_review_custom_submissions), one private bucket with one SELECT
      // storage policy, and five new functions. It alters no existing table and
      // redefines no existing function, so it reaches nothing asserted here.
      '20261205000000_customer_review_custom_submissions.sql',
      // The Custom Review phase: reapplication, the monthly submission rules,
      // reviewer notifications, an append-only history table of its own, two
      // boe_credit_settings columns and a booking trigger on
      // customer_review_test_cards. It reaches nothing asserted here.
      '20261206000000_customer_review_custom_reapply_and_monthly_rules.sql',
      // Repair: re-creates customer_review_custom_submissions_trail() so a
      // reapplied event records the right attempt number. One function; it
      // reaches nothing asserted here.
      '20261207000000_customer_review_reapplied_event_attempt_number.sql',
      // BOE Credits redemption switches: two boe_credit_settings columns and a
      // BEFORE INSERT guard on boe_credit_attendance_redemptions. It reaches
      // nothing asserted here.
      '20261208000000_boe_credits_redemption_toggles.sql',
      // Review Workflow admin purge of internal test records. It reaches
      // nothing asserted here.
      '20261209000000_customer_review_test_card_admin_purge.sql',
      // Minop raw capture by URL path token: widens the
      // minop_webhook_deliveries auth_method CHECK by one value. It reaches
      // nothing asserted here.
      '20261210000000_minop_webhook_url_path_token_auth.sql',
      // Payment decisions belong to payment verifiers: one BEFORE INSERT OR
      // UPDATE trigger on finance_payment_requests and one new RPC,
      // reject_finance_payment_request(). It changes no column, policy or
      // existing function, so it reaches nothing asserted here.
      '20261211000000_finance_payment_decisions_belong_to_verifiers.sql',
      // 20261212000000 re-creates transition_task_review() with the approval
      // notification skipped. It changes no table, column, policy or grant, so
      // it reaches nothing asserted here.
      '20261212000000_task_review_approval_stops_notifying.sql',
      // 20261213000000 adds the Meetings order-discussion workflow: three new
      // tables (meeting_discussion_items / _appearances / _events), one nullable
      // column on meeting_order_evidence and one AFTER INSERT trigger on
      // public.meetings. It edits no existing table, policy, grant or function,
      // so it reaches nothing asserted here.
      '20261213000000_meeting_order_discussion_workflow.sql',
      // 20261215000000 — one read-only RPC, payment_allocation_ledger_for_correction(uuid),
      // for the Correct Allocation screen. It creates no table, column, policy, grant
      // on a table or permission action, and edits no existing function, so it reaches
      // nothing asserted here.
      '20261215000000_payment_allocation_ledger_for_correction.sql',
      // 20261216000000 — one read-only RPC, received_payment_allocation_targets(uuid[]),
      // for the Confirmed Payments Allocated Against column. It creates no table,
      // column, policy, grant on a table or permission action, and edits no existing
      // function, so it reaches nothing asserted here.
      '20261216000000_received_payment_allocation_targets.sql',
      // 20261217000000 — re-emits update_order_submission_schedule_terms() with the
      // amendment context around its one Order UPDATE. It creates no table,
      // column, policy, grant or permission action; only that one PI function body
      // changes, and nothing asserted here reads it.
      '20261217000000_order_submission_schedule_terms_use_the_amendment_context.sql',
      // 20261218000000 — re-emits finance_payment_deletable_by() and the payment
      // delete guard so a verified payment is permanent unless test data. No table,
      // column, policy, grant or permission action changes; only those two bodies
      // change, and nothing asserted here reads them.
      '20261218000000_finance_verified_payments_are_permanent.sql',
      // 20261219000000 — the launch audit's three gaps (PR #172): renames the three
      // payment-creation doors and create_order_submission to *_core and wraps each
      // with an idempotency key; adds the two key tables (client-closed), the
      // rupees-and-paise CHECK and trigger on finance_payment_requests.amount, and
      // discard_unsaved_order_submission; revokes the direct INSERT on
      // finance_payment_requests and drops its own-insert policy. No read path, no
      // participant rule and no order total changes.
      '20261219000000_order_submission_unsaved_drafts_and_payment_idempotency.sql',
      // 20261220000000 — Finance → Expenses, Phase 1. Two NEW tables of its own
      // (expense_categories, expenses) with their own constraints, indexes, RLS
      // policies and triggers. Additive only: it alters no existing table, drops
      // nothing, registers no permission module or action, and runs no DML against
      // any business table. It reaches nothing here.
      '20261220000000_finance_expenses.sql',
      // 20261221000000 — drops the declared scale from expenses.amount so an
      // over-precise figure is REFUSED by the CHECK rather than silently rounded.
      // One ALTER COLUMN TYPE on an empty table of its own. It reaches nothing here.
      '20261221000000_expense_amounts_are_never_rounded.sql',
      // 20261222000000 — Expenses Phase 2: the deleted_at/deleted_by tombstone on
      // public.expenses, the new public.expense_drafts table and
      // finalize_expense_draft(). Additive: it creates one table, adds two
      // nullable columns, drops nothing, registers no permission module or
      // action, and runs no DML against any business table. It reaches nothing
      // here.
      '20261222000000_expense_lifecycle.sql',
      // 20261223000000 — revokes EXECUTE on finalize_expense_draft from anon,
      // which 20261222000000 meant to do and did not (it revoked from the
      // pseudo-role public only). One revoke and one grant on one function.
      // No CREATE FUNCTION, no table, no policy, no DML. It reaches nothing here.
      '20261223000000_finalize_expense_draft_is_not_for_anon.sql',
      // 20261224000000 — Order Approval: an explicit, unrevokable
      // orders.approve_order override for the seeded owner account, a guard trigger
      // on employee_permission_overrides scoped to that one row, and the PI decision
      // stamped inside submit_pi_for_review_internal for a submitter who already
      // holds that action. It creates no table, alters no table, registers no new
      // permission module or action, and writes one override row. It reaches nothing
      // here.
      '20261224000000_order_submission_approval_permanent_grant_and_auto_approval.sql',
      '20261225000000_order_submission_pi_header_terms_and_fabric.sql',
      // The PI-level finance verification stops being a requirement: two
      // approval functions re-emitted with one check removed and one added, no
      // schema change and no DML. It reaches nothing asserted here.
      '20261226000000_order_submission_finance_verification_no_longer_required.sql',
      // Fabric and Finish approvals on a confirmed Order: its own tables and
      // policies, reaching nothing asserted here. (Absent until now — it landed
      // without this line, which is why this assertion was already failing on a
      // clean main.)
      '20261227000000_order_fabric_finish_approvals.sql',
      // A personal display order for the /modules launcher: one user-scoped
      // preference table, no DML, and no payment, participant or order total in
      // it at all.
      '20261228000000_personal_module_order.sql',
      // The PI-to-operations handoff: two new tables, one trigger on
      // order_pi_versions and two RPCs. It re-emits no existing function,
      // alters no existing table, writes no row and drops nothing, so it
      // reaches nothing here.
      '20261229000000_order_operations_handoff.sql',
      // Order 0524's one-time handoff: one DO block writing one handoff, one
      // history row and one notification for ONE pinned Order. No DDL, and it
      // re-emits nothing, so it reaches nothing here.
      '20261230000000_order_0524_operations_handoff_for_existing_approval.sql',
      // Announcements (20270110000000): three new tables, their functions, a
      // private PDF bucket and its storage policies. Purely additive; it reads
      // public.users and touches nothing this suite is about.
      '20270110000000_announcements.sql',
      // A payment's typed reference is kept in proof_note on insert (trigger), carried
      // forward on unverified rows, and read by pi_submission_payment_summary.
      '20270111120000_finance_payment_reference_survives_verification.sql',
      '20270112000000_order_document_submissions.sql',
      '20270113000000_order_submission_revised_pi_promotes_on_operations_acceptance.sql',
      '20270114000000_order_submission_numbering_at_conversion_and_exception_reasons.sql',
      '20270115000000_order_submission_pi_edit_revisions.sql',
      '20270116000000_order_pi_revision_in_force_at_admin_approval.sql',
      '20270117000000_order_finance_guards_run_as_owner.sql',
      '20270118120000_finance_payment_proof_opens_for_its_reviewers.sql',
      '20270120000000_order_submission_admin_decisions_ask_permissions.sql',
      '20270122000000_order_submission_internal_details.sql',
      '20270123000000_order_submission_internal_details_required_on_submit.sql',
      '20270201000000_order_pi_version_pdf_order_number.sql',
      '20270205000000_order_production_needs_order_level_exception.sql',
      '20270205120000_expense_reimbursements_and_bills.sql',
      '20270210000000_order_submission_highlight_remark.sql',
      '20270211000000_order_submission_sales_order_details.sql',
      '20270211120000_expense_payment_source_required.sql',
      '20270212000000_order_submission_legacy_advance_doors_closed.sql',
      '20270213000000_security_definer_search_path_pins_pg_temp.sql',
      '20270214000000_permission_resolvers_are_not_for_anon.sql',
      '20270215000000_attendance_requests.sql',
      '20270215000100_attendance_request_notification_types.sql',
      '20270216000000_test_data_cleanup_pi_version_set_null.sql',
      '20270217000000_order_submission_cleanup_number_choice.sql',
      '20270220000000_asset_catalogue.sql',
      '20270221000000_orders_dashboard_factory_focus.sql',
      '20270222000000_attendance_request_live_uniqueness.sql',
      '20270223000000_customer_review_custom_edit_delete.sql',
      '20270224000000_customer_review_custom_duplicate_detection.sql',
      '20270225000000_customer_review_reporting_and_leaderboard.sql',
      '20270226000000_payment_request_owner_soft_delete.sql',
      '20270227000000_order_submission_advance_on_total_before_gst.sql',
      '20270228000000_salesperson_orders_dashboard.sql',
      '20270301000000_notifications_event_idempotency.sql',
      '20270302000000_task_change_status_rpc.sql',
      '20270303000000_task_acknowledge_rpc.sql',
      '20270304000000_customer_review_admin_reject_and_delete.sql',
      '20270305000000_exhibition_leads.sql',
      '20270306000000_exhibition_management.sql',
      '20270307000000_exhibition_lead_standings.sql',
      '20270308000000_exhibition_lead_email_and_card.sql',
      '20270309000000_exhibition_leads_view_all.sql',
      '20270310000000_exhibition_lead_requirement_residential.sql',
      '20270311000000_exhibition_lead_duplicate_owner_name.sql',

      '20270312000000_exhibition_close_reopen.sql',

      '20270313000000_inventory_module.sql',

      '20270314000000_inventory_notification_types.sql',

      '20270314000100_inventory_booking_notifications.sql',

      '20270315000000_order_submission_deletion_releases_deleted_payment_allocations.sql',
      '20270316000000_order_submission_deletion_awaiting_approval.sql',
      '20270317000000_order_submission_admin_order_deletion.sql',
      '20270318000000_custody_handed_by_outside_name.sql',
      '20270319000000_meetings_rpcs_require_module_entry.sql',
      // Sample choice on PI and Order (owner, 2026-10-19).
      '20270320000000_order_submission_sample_type.sql',
      // Orders notifications from the database (owner audit, 2026-10-19).
      '20270321000000_order_submission_notification_types.sql',
      '20270321000001_order_submission_notifications_complete.sql',
      '20270322000000_finance_payment_edit_reallocates.sql',
      '20270323000000_finance_payment_proof_admin_attach.sql',
      '20270324000000_payment_mode_hdfc_secondary.sql',
      '20270325000000_order_pendencies.sql',
      '20270326000000_meetings_admin_delete.sql',
      '20270327000000_pi_drafts_list_advance_percent.sql',
      '20270328000000_orders_dashboard_overview.sql',
      '20270328000100_order_submission_review_notify_salesperson.sql',
      '20270328000200_order_submission_returned_rejected_dashboard.sql',
      '20270328000300_orders_finance_real_data_not_test.sql',
      '20270329000000_finance_bank_statements.sql',
      '20270330000000_finance_bank_money_out.sql',
      '20270331000000_finance_admin_may_delete_confirmed_payment.sql',
      '20270401000000_operations_dashboard.sql',
      '20270402000000_operations_dashboard_order_details.sql',
      '20270403000000_finance_reimburse_permission.sql',
      '20270404000000_order_submission_attached_percent_computed_column.sql',
      '20270405000000_payment_deletion_clears_allocation_intents.sql',
      '20270406000000_order_page_bundle.sql',
      '20270407000000_finance_allocate_to_old_order.sql',
      '20270408000000_inventory_retail_price.sql',
      '20270409000000_admin_impersonation_sessions.sql',
      // Cash handover with acceptance. NOT APPLIED. The enum values first, alone.
      '20270410000000_finance_handover_notification_types.sql',
      '20270410000100_finance_cash_handovers.sql',
      '20270411000000_order_submission_reorder_renumbers_lines.sql',
      // Typed cash + cash-in-hand ledger (PR #434): APPLIED, its UI retired.
      '20270412000000_finance_handover_cash_balance.sql',
      // Cash journeys: every non-HDFC payment travels until it reaches the company.
      '20270413000000_finance_cash_journeys.sql',
      // Order approval with cash not yet with the company: reason required.
      '20270414000000_order_submission_cash_exceptions.sql',
      // A payment in an open or accepted cash handover cannot be edited or deleted.
      '20270415000000_finance_payment_cash_handover_lock.sql',
      '20270416000000_finance_accept_handover_confirms_payment.sql',
      // Accepting a handover never approves a payment (removes the 20270416 auto-approval).
      '20270417000000_finance_accept_handover_no_auto_approval.sql',
      // "Not received" is final; handovers carry whole payments only.
      '20270418000000_finance_handover_not_received_final.sql',
      // Bank Statements: Add to Confirmed Payments from a bank credit.
      '20270419000000_finance_bank_add_confirmed_payment.sql',
      // Customize image learning: attempts, house rules, approved examples. APPLIED 2026-10-25.
      '20270420000000_orders_customize_image_learning.sql',
      '20270421000000_order_pendency_approvals.sql',
      // Operations handoff: respond to a clarification request with remarks and resubmit. APPLIED 2026-10-28.
      '20270422000000_order_handoff_clarification_response.sql',
      // Bank Statements: sync bank credits into Confirmed Payments. APPLIED 2026-10-27.
      '20270423000000_finance_bank_line_sync.sql',
      // My Tasks: personal drag-and-drop order. APPLIED 2026-10-28.
      '20270424000000_user_task_order.sql',
      // Phone alerts (Web Push): device table, mute settings, notifications trigger. APPLIED 2026-10-28.
      '20270425000000_phone_push_notifications.sql',
      // Vendor Management: vendors, append-only visits, visit photographs. APPLIED 2026-10-28.
      '20270426000000_vendor_management.sql',
      // Vendors: Area, and the team-size / area filters. APPLIED 2026-10-28.
      '20270427000000_vendor_area_and_filters.sql',
      '20270428000000_order_payment_plan.sql',
      // Vendors: real access levels (view / create / edit / approve / export / view_all). NOT APPLIED.
      '20270429000000_vendor_access_levels.sql',
      '20270430000000_order_payment_plan_account_cash.sql',
      // Orders: Fabric & Finish cost sheet per PI line (sheet + typed values). APPLIED 2026-10-29.
      '20270431000000_order_submission_fabric_finish_lines.sql',
      // Finance: Founders' payouts (owner-only, no admin branch). APPLIED 2026-10-29.
      '20270501000000_finance_founder_payouts.sql',
      // Orders: an administrator changes an Order number; the newest goes back to the next Order. APPLIED 2026-10-29.
      '20270502000000_order_number_rename.sql',
      '20270503000000_order_payment_plan_bdpi.sql',
      '20270504000000_order_payment_plan_line_costs.sql',
      // PI payments popup: each payment row also carries its Payment ID. APPLIED 2026-10-29.
      '20270505000000_pi_payment_summary_payment_id.sql',
      // Payments counted once, Step 1: a closed PI gives its money back; Use this money. APPLIED 2026-10-29.
      '20270506000000_order_submission_close_returns_payments.sql',
      // Sales dashboard: one definition of a PI returned to you, and the Modules card's read. APPLIED 2026-10-30.
      '20270507000000_returned_pis_for_sales.sql',
      // Sales dashboard: last month's sales, rupees short of 40%, ready since. APPLIED 2026-10-30.
      '20270508000000_salesperson_dashboard_last_month.sql',
      // PI returned / closed notice: one line, not the whole note. APPLIED 2026-10-30.
      '20270509000000_pi_review_notice_short.sql',
      // Attendance machine: each punch kept once, and each person's Machine ID. APPLIED 2026-10-30.
      '20270510000000_minop_punches.sql',
      '20270510000100_users_minop_user_id.sql',
      // Attendance machine: the notification sent when punches stop arriving.
      '20270511000000_attendance_machine_stopped_notification_type.sql',
      // For you: what an administrator allows, and what each person turned off. APPLIED 2026-10-31.
      '20270513000000_for_you_settings.sql',
      // Bank Statements: Synced is checked; a person reviews every possible duplicate.
      '20270514000000_finance_bank_line_review.sql',
      // Sales, Marketing and Pricing registered; each opens a Coming soon page.
      '20270515000000_register_sales_marketing_pricing_modules.sql',
      // An HDFC payment is verified only against the bank.
      '20270516000000_finance_bank_proof_before_verify.sql',
      // The old bank doors closed to browsers, now the new screens are proven.
      '20270516000100_finance_bank_old_routes_closed.sql',
      // Bank Statements ID, Not this one, and a search of the money not matched yet.
      '20270517000000_finance_bank_line_ids_and_match_search.sql',
      // Confirmed Orders: the Advance column's one read.
      '20270517000100_orders_advance_percent.sql',
      // SEO: the module's registration, then its six tables.
      '20270518000000_register_seo_module.sql',
      '20270518000100_seo_tables.sql',
      // SEO step 2: board edits and answers to strategy changes.
      '20270519000000_seo_board_edits_and_decisions.sql',
      // Orders: dispatch records and their papers.
      '20270520000000_order_dispatch_records.sql',
      '20270521000000_seo_six_month_review.sql',
      // Marketing, Meta Ads: the `edit` action, then the six tables and the function that sets the two numbers.
      '20270522000000_marketing_meta_edit_action.sql',
      '20270522000100_meta_ads_tables.sql',
      '20270523000000_meta_weekly_review.sql',
      // Sales, Lead Master: three more actions on the Sales module, the register, its history and the functions.
      '20270524000000_sales_lead_master.sql',
      // Sales, Lead Board: stages, the log of what happened, who sees whose leads, and the functions that work a lead.
      '20270525000000_sales_lead_board.sql',
      // Sales, going live: the notification types, then the import, Team page, Sales team tab and alerts.
      '20270526000000_sales_notification_types.sql',
      '20270526000100_sales_go_live.sql',
      // Sales, after the first full review: who can hold a lead, Converted checked, ClickUp's full history.
      '20270527000000_sales_review_fixes.sql',
      // Orders, dispatch drives the status: the roll-up, Ready back to Running, no cancel after a dispatch, the list's read.
      '20270528000000_order_dispatch_status_rollup.sql',
      // Sales, who can be given a lead: a per-person choice beside the job.
      '20270529000000_sales_can_be_given_leads.sql',
      // Sales, the two old Google Sheets: old leads kept for the record, existing leads filled in.
      '20270530000000_sales_sheet_import.sql',
      // Sales, website leads arrive by themselves: the new-lead notice type, then the capture.
      '20270531000000_sales_lead_waiting_type.sql',
      '20270531000100_sales_website_capture.sql',
      // Sales, the Lead Board loads a column page by page: one read-only function.
      '20270601000000_sales_board_page.sql',
      // Sales, website leads allotted by themselves: levels, Premium, presence and daily limits.
      '20270602000000_sales_auto_allot.sql',
      // Finance, a private note on a payment that only an admin can see: one table, two functions.
      '20270603000000_finance_payment_admin_notes.sql',
      // Payroll, a payslip can hold half a paid leave: two columns become numeric(3,1).
      '20270604000000_payroll_results_half_paid_leave.sql',
      // BOE Credits, a review month that is still open follows the saved monthly target: two functions replaced, one added, one trigger.
      '20270605000000_boe_credits_open_months_follow_target.sql',
      // Sales, the Lead Master list can be cut to a day or a range of days: one read-only function replaced.
      '20270606000000_sales_lead_master_date_range.sql',
      '20270607000000_finance_payment_request_old_order.sql',
      // Finance, a duplicate Sales request is merged into the payment already confirmed: one door, two activity events.
      '20270608000000_finance_merge_duplicate_payment_request.sql',
      // Sales, a chat on WhatsApp becomes a lead: one table for the ads, one service-role function.
      '20270609000000_sales_whatsapp_capture.sql',
      // Tasks, the hourly health check stops writing "Auto-escalated" lines: one function replaced, the stale flag untouched.
      '20270610000000_task_health_check_stops_escalating.sql',
      // Orders, the PIs Operations flagged that the caller must answer: one read-only function.
      '20270611000000_my_flagged_pis.sql',
      // Finance, a PNB / Paytm / Canara payment is Confirmed when its cash reaches the company: one trigger, two helpers, three functions restated.
      '20270612000000_finance_non_hdfc_confirmed_on_company_receipt.sql',
      // Sales, a WhatsApp chat is judged before it becomes a lead: two columns, one table, the capture replaced, four functions.
      '20270613000000_sales_whatsapp_classify.sql',
      // Quotations, phase 1: four tables closed to clients, checked functions, the client link, a public picture bucket
      '20270614000000_quotations_module.sql',
      '20270615000000_quotation_pi_link.sql',
      '20270616000000_order_line_flags.sql',
      '20270617000000_quotation_pricing_desk.sql',
      '20270618000000_quotation_reports.sql',
      '20270619000000_order_handoff_send_to_sales.sql',
      '20270620000000_pricing_price_book.sql',
      '20270621000000_pricing_model_v2.sql',
      '20270622000000_day_close.sql',
      '20270623000000_quotation_versions.sql',
      '20270624000000_day_close_in_tasks.sql',
      '20270625000000_scoreboard.sql',
      '20270626000000_scoreboard_vote_rating.sql',
      '20270627000000_scoreboard_monthly_review.sql',
      '20270628000000_star_seller_focus.sql',
      '20270629000000_quotation_links.sql',
      // Finance, Confirmed Payments: search by any order number, an order's confirmed total, an old order's client corrected: three functions, one guard restated, one history event.
      '20270701000000_finance_confirmed_payments_order_search.sql',
      // Reviews, one on/off switch for the leaderboard, set by an administrator: one table (one row, starts hidden), one admin-only function.
      '20270702000000_review_rankings_switch.sql',
      // Sales, an Admin can be given leads when ticked: one read-only function re-issued (sales_lead_can_hold), no table.
      '20270703000000_sales_admin_can_be_given_leads.sql',
      // Sales, the lead popup: comments, follow-up dates, No answer moves New on: three CHECK lists widened, two writes, four functions.
      '20270703000100_sales_comments_and_due_dates.sql',
      // Day Close and the Scoreboard, one team switch that starts paused: two columns on day_close_settings, the proof rule restated.
      '20270704000000_day_close_team_switch.sql',
      // Scoreboard: the Top 5 hidden from staff by default, with the owner's switch on day_close_settings.
      '20270705000000_scoreboard_top5_switch.sql',
      // Sales, a Visit / Meeting stage and the ClickUp Important Bulk / Bulk leads moved to Potential Clients: stage CHECK widened, four functions re-issued, one data move.
      '20270710000000_sales_visit_meeting_stage.sql',
      // Sales, what a move asks for: the project value and the expected timeline, never the quantity: one function re-issued, no table.
      '20270711000000_sales_value_timeline_gates.sql',
      // Draft Orders (ClickUp): one closed table and one private bucket for the orders copied out of ClickUp; nothing existing touched.
      '20270713000000_clickup_draft_orders.sql',
      // Quotations, the builder redesign: client email, company name, GSTIN and one dimensions unit per quotation (four columns), the product note for the client copied into Remarks, quotation_save and quotation_client_doc re-issued.
      '20270714000000_quotation_builder_fields.sql',
      // Price learning, piece 1: four closed tables (batches, PIs, lines, feedback) and their functions; pricing_all_points and pricing_pool re-issued with the learned lines (pool cap 800 → 2,500).
      '20270715000000_pricing_learning.sql',
      // Sales, the Lead Board's totals without the 480 lead rows nobody read: one new read-only function (sales_board_summary), nothing existing replaced.
      '20270716000000_sales_board_summary.sql',
      // Quotations, the premium client document: project type, seats and lead time (four columns); quotation_save, quotation_client_doc, quotation_get and quotation_public re-issued (salesperson mobile and e-mail on the document).
      '20270717000000_quotation_document_fields.sql',
      // The PI review chain: three columns on order_operations_handoffs (who holds the PI), one trigger, one new door, three re-issued functions, one re-issued list function.
      '20270718000000_order_handoff_review_chain.sql',
      // Page speed: the Payment Requests badges in one call, one new read-only SECURITY INVOKER function (finance_payment_request_tab_counts), nothing existing replaced.
      '20270719000000_finance_payment_request_tab_counts.sql',
      // Pricing > Training: three closed tables (cases, lines, messages), their SECURITY DEFINER functions, the actions create and approve on pricing (off by default), and the public bucket pricing-training. Nothing existing replaced.
      '20270720000000_pricing_training.sql',
      // Quotations, Start from a client file: one column on quotation_lines (reference_images, checked by the new IMMUTABLE quotation_line_refs_ok), quotation_save re-issued. Nothing else replaced; the client copy is unchanged.
      '20270721000000_quotation_line_reference_images.sql',
      // Sales Lead Board: files on an update. A private bucket, one closed table, three storage policies and three helpers, add_sales_lead_comment re-issued with a files argument (the four-argument function dropped) and get_sales_lead re-issued with the files. Nothing existing changed.
      '20270722000000_sales_lead_attachments.sql',
      // Pricing > Training: kind 'structure' and the nullable wood_amount column on pricing_training_lines; pricing_training_save re-created only to store it.
      '20270723000000_pricing_training_structure.sql',
      // Pricing > Training: submitting is what counts. Two statuses, submit_count / submitted_by / updated_by, the closed history table pricing_training_events, six functions re-created, pricing_training_decide dropped, the approve action removed from pricing.
      '20270724000000_pricing_training_submit_counts.sql',
      // Pricing: the wood list. One closed table (pricing_woods) and three SECURITY DEFINER functions; nothing existing replaced.
      '20270725000000_pricing_woods.sql',
      // Pricing > Training: pricing_training_library(), one read-only SECURITY DEFINER function for the quotation screen. No table changed, nothing replaced.
      '20270726000000_pricing_training_library.sql',
      // Pricing > Training: pricing_training_library() re-created with `parts` (the elements a quotation line may leave out or borrow). No table changed.
      '20270727000000_pricing_training_library_parts.sql',
      // Sales: create_sales_lead re-issued, a salesperson keeps the lead they add. One function, no table or data change.
      '20270728000000_sales_add_lead_keeps_own.sql',
      // Sales: move_sales_lead re-issued, Potential Clients no longer asks for the project value. One function, no table or data change.
      '20270728000100_sales_potential_without_value.sql',
      // Pricing, the watcher: the CHECK on pricing_feedback.kind re-created with 'differs_taught' (no row changed), and the read-only pricing_taught_quotes().
      '20270729000000_pricing_taught_watcher.sql',
      // Page speed: for_you_bundle(), the For you column's reads in one call, run as the caller (security invoker). No table or data change.
      '20270730000000_for_you_bundle.sql',
      // Quotations: who sees price suggestions, a new one-row table and two functions; no existing table or data change.
      '20270731000000_quotation_suggestions_switch.sql',
      // Quotations: the salesperson's own details on the document, a new table, two functions and the two read functions; no existing row changes.
      '20270801000000_quotation_salesperson_card.sql',
      // Day Close, the attendance hold: the notification type alone first, then the holds table, the Scoreboard switch and proof as a written line.
      '20270802000000_day_close_hold_notification_type.sql',
      '20270802000100_day_close_attendance_hold.sql',
      // Day Close, the owner's payroll decision on a held day: four columns on day_close_holds.
      '20270803000000_day_close_hold_decision.sql',
      // Quotation requests go to the owner or Nitish: an action, three functions, a guard trigger, three admin read policies, Nitish's grants.
      '20270804000000_quotation_request_receivers.sql',
      // The request page shows its quotation: one read-only function.
      '20270805000000_quotation_for_request.sql',
      // Logo marks on quotation pictures: a private bucket for the clean originals and two storage policies.
      '20270806000000_quotation_picture_originals.sql',
      // Quotations: the delivery city, one column and quotation_save re-created with one more line; no existing row changes.
      '20270806000100_quotation_delivery_city.sql',
      '20270806000200_quotation_picture_mark_switch.sql',
      // Quotations: no gate on price approval, suggestions for the pricing desk, payment details table; only function bodies and a new table.
      '20270807000000_quotation_payment_and_desk.sql',
      // Picture credits: three closed tables (settings, allowances, ledger) and four service-role-only functions; limits ship off; nothing existing changes.
      '20270808000000_picture_wallet.sql',
      // Quotations: client choices, one column with a default on the lines and quotation_save re-created with one more field; no existing row changes.
      '20270808000100_quotation_client_choices.sql',
      // Quotations: the client's copy carries the client choices (never the note); one function body replaced, no table or row changes.
      '20270809000000_quotation_client_choices_output.sql',
      // Task Management: the three sidebar badge counts in one read-only SECURITY INVOKER function; no table, row, policy or grant changes.
      '20270810000000_task_nav_counts.sql',
      // Quotations: an optional link to the Sales lead (one nullable column, two functions); existing rows keep no lead, no policy or grant opens.
      '20270811000000_quotation_lead_link.sql',
      // Quotations: the quotations linked to a lead, for the lead popup (one read-only SECURITY DEFINER function); no table, row, policy or table grant changes.
      '20270812000000_quotation_for_lead.sql',
      // Quotations: a lost quotation carries one of the lead's eleven reasons (quotation_set_status gains an optional argument, quotation_report groups by it); two functions replaced, no table or data changes.
      '20270813000000_quotation_lost_reasons.sql',
      // Quotations: a quotation starts FROM a Sales lead (two new functions, additive; no table, row, policy or table grant changes).
      '20270814000000_quotation_start_from_lead.sql',
      // Quotations: quotation_create now needs a lead (one function replaced; applied only after the code that calls quotation_start is live).
      '20270814000100_quotation_lead_required.sql',
      // Quotations: requests live inside Quotations (one new table closed to the browser, history kinds asked / answered, seven functions); the old Task requests are untouched.
      '20270814000200_quotation_requests.sql',
      // Quotations: report cards and the price brief (three functions; one CHECK gains a value; no rows change).
      '20270814000300_quotation_cards_and_briefs.sql',
      // Sales leads: an optional contact role (one nullable column, existing leads keep none) and the quick note "Waiting for BOQ" (three functions replaced).
      '20270815000000_lead_contact_role_and_boq.sql',
      // Quotations: quotation_start also copies the lead's contact role into the client type (one function re-created; no table or data changes).
      '20270816000000_quotation_start_contact_role.sql',
      // Quotations: delete (one new table closed to the browser, three functions, quotation_list replaced with one more field, the price-review trigger now fires on a direct change only); no rows change.
      '20270817000000_quotation_delete.sql',
      // Orders: pi_submissions_payment_summaries, the approver's payment chips in one call (a read-only wrapper over pi_submission_payment_summary; no table or data changes). APPLIED 2026-11-24 18:37 IST.
      '20270818000000_pi_payment_summaries_batch.sql',
      // Quotations: fabric and packing costed per product (one nullable-free column with a default and two checker functions; quotation_save and quotation_line_choices_ok re-created; no existing row changes).
      '20270819000000_quotation_line_costing.sql',
      // Quotations: the client's copy carries per-piece fabric and packing figures (one new immutable function; quotation_client_doc re-created; no table or row changes).
      '20270820000000_quotation_client_costing_view.sql',
      // Launcher: which cards are the big blocks (one nullable text[] column and a check on user_module_order; no row changes). APPLIED 2026-11-23 14:02 IST.
      '20270821000000_launcher_big_module_keys.sql',
      // Quotations: the Open quotations card counts quotations the person owns OR made, as the list does (one function re-created, same signature and grants; no table or row changes).
      '20270822000000_quotation_cards_open_owned_or_made.sql',
      // Pricing: elements worked out by calculators (wood cut list, metal weight, area, percentage), price level, metals and dated rates (two new closed tables, three new columns, the kind check widened, pricing_training_save re-created). APPLIED 2026-11-23 18:05 IST.
      '20270823000000_pricing_calculators.sql',
      // Pricing: the echo guard (pricing_used_suggestion; pricing_pool and pricing_all_points re-created to leave out a line still at the price a suggestion's Use set; no table or row changes). APPLIED 2026-11-23 21:20 IST.
      '20270824000000_pricing_echo_guard.sql',
      // Pricing: photo facts (new closed table pricing_photo_facts; queue, list, save and correct functions; no existing row changes). APPLIED 2026-11-23 22:55 IST.
      '20270825000000_pricing_photo_facts.sql',
      // Pricing: engine v3's inputs (pricing_pool re-created with each price's photo facts and the submitted selling-price Training cases; new pricing_photo_facts_for; no table or row changes). APPLIED 2026-11-24 00:15 IST.
      '20270826000000_pricing_engine_v3.sql',
      // Tasks: the hourly stale flag counts an update as progress and takes the flag down once there is one (one function replaced; no table or row changes). APPLIED 2026-11-24 14:46 IST.
      '20270827000000_task_health_check_updates_count_as_progress.sql',
      // Quotations: client choices with any name (quotation_line_choices_ok re-created, same signature and grants: an x_ key with a label, at most 12 per product; no table or row changes). APPLIED 2026-11-25 13:45 IST.
      '20270828000000_quotation_choices_any_name.sql',
      // Pricing: the chair's own rates (new closed tables pricing_part_rates and pricing_part_rate_history, a history trigger and four functions; no existing table, function or row changes). APPLIED 2026-11-28 22:33 IST.
      '20270829000000_pricing_part_rates.sql',
      // Pricing: the standard sizes (new closed tables pricing_standards and pricing_standard_history, a history trigger and four functions; the list is readable by Quotations people; no existing table, function or row changes). APPLIED 2026-11-29 11:22 IST.
      '20270829000100_pricing_standards.sql',
      // Pricing: a taught row can follow an entry of Rates (one nullable column rate_key on pricing_training_lines; pricing_training_save re-created with it, same signature and grants; no row changes). APPLIED 2026-11-29 14:58 IST.
      '20270830000000_pricing_training_rate_key.sql',
      // Pricing: part 2 of the re-price list (one nullable column rates_checked_at on pricing_training_cases and two new functions, pricing_training_followers and pricing_training_keep; no existing function or row changes). APPLIED 2026-11-29 16:18 IST.
      '20270830000100_pricing_training_reprice.sql',
      // Incentives, part 1: the module's own records (six new tables closed to the browser, an append-only audit and rule history, the Incentives module registered hidden with five permissions nobody holds, nine functions); no existing table, function or row changes and NOTHING is seeded. NOT APPLIED.
      '20270831000000_incentives_foundation.sql',
      // Incentives, part 2: the per-order notes and their approval, and the reader of BOE One's Orders (one new closed table and four functions; reads Orders and Finance, changes neither). NOT APPLIED.
      '20270831000100_incentives_orders_and_facts.sql',
      // Incentives, piece 3b: the senior's answer on the note, the approval queue and the help requests (not yet applied).
      '20270901000000_incentives_approvals_and_help.sql',
      // Incentives, piece 3d: the Team and pods doors, functions only (applied 30 Nov 2026).
      '20270902000000_incentives_team_doors.sql',
      // Incentives, piece 3c-B: the notification types, the trigger that writes them and the widened phone-alert mute list (all applied 30 Nov 2026).
      '20270903000000_incentive_notification_types.sql',
      '20270903000100_incentive_notifications.sql',
      '20270903000200_push_mute_list_sales_incentive.sql',
      // Finance: two per-person options (two permission rows deny-by-default, one new read policy on expenses and can_view_expense() re-emitted with one more OR; no table, column or row change; applied 1 Dec 2026).
      '20270904000000_finance_view_all_expenses_and_hide_cash_journeys.sql',
      // Finance: change a pending HDFC payment between HDFC PRI and HDFC SEC from the bank match window (one new function, the history's event list widened by one value; no table, column or row change; APPLIED 2026-12-01 16:37 IST).
      '20270905000000_finance_switch_payment_bank_account.sql',
      // Pricing: upload pricing workings (two new nullable columns on training cases, three functions re-created, one new private bucket with two policies; no row changes; APPLIED 2026-12-02, by 19:01 IST).
      '20270906000000_pricing_training_workings.sql',
      // Image Editor: Hotel Catalog collections (two new service-role-only tables, one new private bucket with no policies, the existing `approve` action attached to image_editor, the picture credit ledger's tool list widened by one value; no row changes; APPLIED 2026-12-03 09:34 IST).
      '20270907000000_hotel_catalog_collections.sql',
      // Image Editor: Hotel Catalog room pieces (two new nullable columns on hotel_catalog_pictures, one check, one unique partial index: one locked picture per collection and piece; no row changes; APPLIED 2026-12-03 11:29 IST).
      '20270908000000_hotel_catalog_piece_locks.sql',
      // Image Editor: Hotel Catalog standard sizes (one new service-role-only single-row table, one new nullable jsonb column on hotel_catalog_pictures with an object check; no row changes; APPLIED 2026-12-03 15:04 IST).
      '20270909000000_hotel_catalog_sizes.sql',
      // Tasks: Follow-ups (three new private tables and one protected action granted to the owner; no existing table, function or row changes). NOT APPLIED.
      '20270910000000_follow_ups.sql',
      // Image Editor: Hotel Catalog design theme (one new nullable text column on hotel_catalog_collections with a length check; no row changes; APPLIED 2026-12-04 14:40 IST).
      '20270911000000_hotel_catalog_design_theme.sql',
      // Image Editor: Hotel Catalog range brief (the design_theme length check widened from 1500 to 6000; no row changes; APPLIED 2026-12-04 18:55 IST).
      '20270912000000_hotel_catalog_range_brief.sql',
      // Image Editor: Hotel Catalog editions (two new columns on hotel_catalog_collections, edition default resort and pair_of, two checks, one unique partial index; existing rows take the default).
      '20270913000000_hotel_catalog_editions.sql',
      // Quotations: the client's costing view also carries metres per piece and rate per metre for a priced fabric (one function re-created; no table or row changes).
      '20270914000000_quotation_costing_view_metres_rate.sql',
      // Pricing Training: a case can keep up to 6 extra photos (one new jsonb column `photos` on pricing_training_cases with a check on shape/size; pricing_training_save re-created with it, same signature and grants; no existing row changes). Rehearsed in a rolled-back transaction. NOT APPLIED.
      '20270915000000_pricing_training_photos.sql',
      // Pricing Training: one overall note on how a case's price was arrived at (one new nullable `price_note` column on pricing_training_cases with a 2000-character check; pricing_training_save re-created with it, same signature and grants; no existing row changes). Rehearsed in a rolled-back transaction. NOT APPLIED.
      '20270916000000_pricing_training_price_note.sql',
      // Pricing Training: named parts and the kind of product (one new nullable `part` column on pricing_training_lines with a check; the calc check widened to allow 'seat' and 'panel'; one new Rates entry `metal_finish` with no rate; pricing_training_save re-created with `part` and `family`, same signature and grants; two new functions, pricing_training_tag and pricing_training_parts_review; no existing row changes). Rehearsed in a rolled-back transaction. NOT APPLIED.
      '20270917000000_pricing_training_named_parts.sql',
      // Pricing Training asks what it needs to know (one new table pricing_training_answers, closed to the browser; one new function pricing_training_answer that keeps an answer and fills blanks only; pricing_training_parts_review re-created with each case's size and answers). No existing row is changed. APPLIED 2026-12-07 09:20 IST.
      '20270918000000_pricing_training_answers.sql',
      // Pricing Training: the admin's list of questions (one new table pricing_training_questions, closed to the browser, seeded with the six built-in questions all on; pricing_training_questions_list; pricing_training_question_save for the admin only; pricing_training_answer_clear forgets one answer). No existing row is changed. APPLIED 2026-12-07.
      '20270919000000_pricing_training_questions.sql',
      // Pricing Training proposes questions, the admin approves (the part check on pricing_training_lines widened to allow 'upholstery' and 'cushion'; two new nullable columns rule and part on pricing_training_questions with its key check widened to 80 characters; one new built-in row 'amount'; pricing_training_questions_list and pricing_training_question_save re-created, same signatures and grants). No existing row is changed. Rehearsed in a rolled-back transaction. APPLIED 2026-12-07 11:07 IST.
      '20270920000000_pricing_training_learned_questions.sql',
      // Payroll holidays: one trigger function and one trigger that refuse to add, change or delete a holiday in a month whose payroll is locked (no table, column, row or policy changed). Rehearsed in a rolled-back transaction. APPLIED 2026-12-07 11:52 IST.
      '20270921000000_payroll_holiday_lock_guard.sql',
      // Pricing Training: the same product taught twice is merged on the admin's say-so (pricing_training_cases gains the status 'merged' and four nullable columns merged_into, merged_at, merged_by, merged_from_status with a whole-or-nothing check and a guard trigger that keeps a merged entry's status until the undo; pricing_training_events.what also allows 'merged' and 'unmerged'; new table pricing_training_pairs for "Not the same", RLS on and closed to the browser; new functions pricing_training_merge, pricing_training_unmerge, pricing_training_not_same (admin only) and pricing_training_merge_state; pricing_training_list and pricing_training_parts_review re-created without merged entries, pricing_training_library re-created with merged_nos, same signatures and grants). No existing row is changed. Rehearsed in a rolled-back transaction. APPLIED 2026-12-07 11:55 IST (numbered 20270922000000 because payroll_holiday_lock_guard took 20270921000000 the same morning).
      '20270922000000_pricing_training_merge.sql',
      // Sales, Add lead: photos and files with a new lead (sales_lead_files_can_write re-created with one more way in, the person who added the lead for 30 minutes; new function add_sales_lead_enquiry_files puts them on one 'note' entry of the lead's activity and changes nothing else on the lead). No table, column, policy or row is changed. Rehearsed in a rolled-back transaction. APPLIED 2026-12-07 15:47 IST.
      '20270923000000_sales_add_lead_files.sql',
      // Sales, Add lead: photos and files with a repeat enquiry too (sales_lead_files_can_write and add_sales_lead_enquiry_files re-created, same signatures and grants: whoever recorded a repeat enquiry on a lead may upload to it and put the files on it for 30 minutes; one 'note' entry, nothing else on the lead moves). No table, column, policy or row is changed. Rehearsed in a rolled-back transaction. APPLIED 2026-12-07 17:22 IST.
      '20270924000000_sales_repeat_enquiry_files.sql',
      // Pricing Training on a quotation line: the taught list also says whether a figure is the price of ONE piece
      // (pricing_training_library re-created with per_set and price_level on every case; same gate, same submitted-only
      // filter, same parts for everyone and lines for Pricing people only). Case #2 is a set of 2, so the screen now
      // shows the figure and refuses to offer Use for it. One function body, no table, column, row, policy or grant
      // changed. Rehearsed in a rolled-back transaction, then APPLIED to the live database on 7 Dec 2026 at
      // 17:23 IST (no backup: function-only). Read back live: per_set and price_level on all 21 cases, the gate,
      // the submitted-only filter and merged_nos unchanged, still not granted to anon or public.
      '20270925000000_pricing_training_library_set_and_level.sql',
      // Pricing > Rates: the "behind Rates" list stops hiding the products whose overhead and margin are the
      // owner's own percentages (pricing_training_followers re-created, same gate, same submitted-only filter,
      // same columns, rows, order, limit and grants; its exists clause also matches a 'percent' row of kind
      // overhead or margin). Measured live 7 Dec 2026: 4 of 143 rows carried a rate_key, so a percentage change
      // could list 2 of 21 products; it now lists 21. One function body, no table, column, row, policy or grant
      // changed. Rehearsed in a rolled-back transaction with a negative control, then APPLIED to the live
      // database on 7 Dec 2026 at 23:38 IST (no backup: function-only). Read back live: the list returns 21
      // products where it returned 2, every one submitted and with its rows, gate / submitted-only filter /
      // rates_checked_at / limit 200 unchanged, still not granted to anon or public.
      '20270926000000_pricing_training_followers_percents.sql',
      // Expenses: the payment mode says which pocket paid. The two CHECKs that list an expense's modes
      // (expenses.payment_mode, expense_drafts.parsed_payment_mode) learn hdfc and hdfc_sec; the five retired
      // values stay storable and no row is rewritten. Rehearsed in an aborted transaction, backed up, then APPLIED to
      // the live database on 7 Dec 2026 at 23:37 IST. Read back live: both CHECKs name the nine values, 66 expenses
      // and 7 captures unchanged.
      '20270927000000_expense_payment_modes_hdfc.sql',
      // Attendance: names for the Machine IDs of factory and operations staff, who are not BOE One employees
      // (new table minop_non_sales_staff: Machine ID, name, type, department, active; RLS on with no policy,
      // nothing granted to anon or authenticated, service role only). No existing table, column, row, policy or
      // function is changed and the file loads no rows (public repository: the names go straight into production).
      // Rehearsed in a rolled-back transaction, then APPLIED to the live database on 7 Dec 2026 at 23:53 IST and 168 names loaded.
      '20270928000000_minop_non_sales_staff.sql',
      // Expenses: category clean-up. Renames Software Susbcription, moves 19 live expenses to the category they belong
      // in (category_id only), retires Maintenance and Repairing. Data only, no row deleted. Rehearsed in an aborted
      // transaction, then backed up and APPLIED to the live database on 8 Dec 2026 at 00:15 IST. Read back live: 63 live
      // expenses and 274,790.58 unchanged, every moved expense under its new category, the two categories retired.
      '20270929000000_expense_category_cleanup.sql',
      // Review Workflow: On hold (Google not showing the review yet) and notices. Four hold columns and a CHECK on
      // customer_review_custom_submissions, five notification types, the guard and trail re-created, three functions
      // (hold, release, the daily reminder). No row changed. Rehearsed in a rolled-back transaction, then backed up and
      // APPLIED to the live database on 8 Dec 2026.
      '20270930000000_customer_review_on_hold_and_notices.sql',
      // Review Workflow: the review passbook and month report. One read-only function, customer_review_passbook(uuid):
      // reviews with their dates plus the BOE Credits ledger of the same people (verify: everyone; others: themselves).
      // No table, row, policy or grant on a table changed. Rehearsed in a discarded transaction, then APPLIED on 8 Dec 2026.
      '20271001000000_customer_review_passbook.sql',
      // Quotations: the progress trail of a confirmed quotation. One read-only function, quotation_trails(uuid[], uuid[]):
      // the PI's status, the Order's number and whether it is aligned, for quotations the caller may see. No table, row,
      // policy or grant on a table changed. Rehearsed on in-memory Postgres, then APPLIED on 8 Dec 2026.
      '20271002000000_quotation_trails.sql',
      // Quotations: the client backs out. One trigger function and one BEFORE DELETE trigger on order_submissions:
      // deleting a PI reopens the Confirmed quotation it was made from (Negotiating, link cleared, history row). No
      // table, column, policy or grant changed; no existing row changes on apply. APPLIED to production 9 Dec 2026 06:14 IST.
      '20271003000000_quotation_reopens_when_pi_deleted.sql',
      // Pricing > Rates step 3: data only. The owner's rates (polish armchair 600, metal finish by chair type, booth
      // sofa per seat, table tops and finish per sq ft, misc for tables) and 48 taught rows linked to them; no taught
      // amount changes. No table, column, function, policy or grant. APPLIED to production 9 Dec 2026 09:39 IST.
      '20271004000000_pricing_rates_link_taught_rows.sql',
      // Customization pictures release 3: a nullable note column on order_submission_item_images and
      // replace_order_submission_parse restated (only its insert differs). APPLIED to production 9 Dec 2026.
      '20271005000000_order_submission_picture_notes.sql',
      // Quotations: the note above the totals saved per quotation (one column, two functions, quotation_client_doc restated).
      // APPLIED to production 10 Dec 2026 about 08:15 IST after a verified backup.
      '20271006000000_quotation_price_note.sql',
      // Quotations: an internal name per quotation (one column, quotation_rename, quotation_list restated with quote_name and may_edit).
      // No row changes; the client document is not touched. APPLIED to production 11 Dec 2026 about 12:05 IST after a verified backup.
      '20271007000000_quotation_name.sql',
      // The lead's quotations carry that name: quotation_for_lead restated with quote_name. Read-only. APPLIED to production 11 Dec 2026 about 12:31 IST.
      '20271009000000_quotation_for_lead_name.sql',
      // The price-approval queue carries that name: quotation_price_queue restated with quote_name. Read-only. APPLIED to production 11 Dec 2026 about 12:56 IST.
      '20271011000000_quotation_price_queue_name.sql',
      // Announcements: up to 10 files each (PDF, Word, Excel, PowerPoint, pictures). New table announcement_attachments, existing
      // attachments copied into it, the three attachment columns dropped, two storage policies and four functions restated. APPLIED to production 11 Dec 2026 13:11 IST.
      '20271012000000_announcement_attachments.sql',
      // Quotations: change the sales person of a quotation (one new function, quotation_set_owner). APPLIED to production 12 Dec 2026 about 14:42 IST.
      '20271013000000_quotation_set_owner.sql',
      // Quotations: My quotations is the sales person's own list (two functions restated). APPLIED to production 12 Dec 2026 about 16:20 IST.
      '20271014000000_quotation_my_list_holder_only.sql',
      // Quotations: every quotation its own name, never twice on one lead (one unique index, four functions restated). APPLIED to production 12 Dec 2026.
      '20271015000000_quotation_name_unique_per_lead.sql',
      // Quotations list grouped by lead: quotation_list restated to also return lead_id (one function). APPLIED to production 12 Dec 2026 17:59 IST.
      '20271016000000_quotation_list_lead.sql',
      // Orders: no advance hold on an aligned Order (stuck holds retired), a flag never un-aligns, and withdraw_order_pi_revision (three guards and one decision restated). APPLIED to production 14 Dec 2026 14:21 IST.
      '20271017000000_order_submission_pi_withdraw.sql',
      // Announcements: opening one marks it read and records a view; reads and views deleted 15 days after it is over. One table,
      // one helper, acknowledge_announcement restated. APPLIED to production 14 Dec 2026 15:47 IST.
      '20271018000000_announcement_views.sql',
      // Inventory: the Fabric Library (BOE Standard catalogs, shades, rates for the client). Three tables, a public photo bucket,
      // the protected action inventory.manage_fabrics, inventory_my_access restated with one more key. APPLIED 14 Dec 2026 16:56 IST after a verified backup.
      '20271019000000_fabric_library.sql',
      // Fabric Library: Indoor / Outdoor / Both per catalog (one column, fabric_save_catalog restated). APPLIED 15 Dec 2026 10:42 IST after a verified backup.
      '20271020000000_fabric_indoor_outdoor.sql',
      // Add payment: find the client's money already in the bank (find_bank_money, claim_bank_money; two payment guards
      // let ONE change through, verified -> waiting inside the claim). APPLIED 15 Dec 2026 15:31 IST.
      '20271021000000_add_payment_find_bank_money.sql',
      // Quotations: the discount as a ₹ amount (one column; quotation_save, quotation_value_before_gst, quotation_price_fingerprint,
      // quotation_price_check and quotation_client_doc restated). APPLIED 15 Dec 2026 16:04 IST after a verified backup.
      '20271022000000_quotation_discount_amount.sql',
      // Inventory: Fabric Stock, the stock fabrics copied from the Base44 ERP (two read-only tables: items and the sync log). APPLIED 16 Dec 2026 06:23 IST after a verified backup.
      '20271024000000_fabric_stock.sql',
      // Order page: "Already in the bank" (find_order_bank_money, claim_order_bank_money; the PI doors restated
      // on shared internal parts, same behaviour). APPLIED 16 Dec 2026 08:50 IST.
      '20271025000000_order_find_bank_money.sql',
      // Draft Orders (ClickUp): the products of each order saved once from its Excel (two closed tables, two server-only functions); nothing existing touched.
      '20271026000000_clickup_order_sheets.sql',
      // Orders: the Dispatch plan (two actions, one enum value, three closed tables, five functions); nothing existing touched.
      '20271027000000_dispatch_plan.sql',
      // Dispatch plan, piece 2: dispatch_plan_for_you replaced (two reminder keys added); nothing else touched.
      '20271028000000_dispatch_plan_reminders.sql',
      // Dispatch plan, piece 3: dispatch_plan_sales added (read-only, planners only); nothing else touched.
      '20271029000000_dispatch_plan_fair_share.sql',
      // Take back a returned PI: submit_pi_for_review_internal replaced (approver may submit a returned PI below the advance); nothing else touched.
      '20271030000000_pi_take_back_from_sales.sql',
      // Dispatch plan: dispatch_plan_find_orders added (read-only, planners only); nothing else touched.
      '20271031000000_dispatch_plan_find_orders.sql',
      // Owner sends a draft PI on without payment: submit_pi_for_review_internal replaced (owner may submit a draft below the advance); nothing else touched.
      '20271032000000_pi_draft_without_payment.sql',
      // Sales performance: one deny-by-default action and sales_performance_read added (read-only, admins and holders only); nothing else touched.
      '20271033000000_sales_performance.sql',
      // Hiring resume bank: a new module with its own six tables, bucket and functions; nothing existing touched.
      '20271034000000_hiring_resume_bank.sql',
      // Hiring stages: adds stage columns, one event kind and set_hiring_stage, replaces hiring_candidate_list; nothing outside Hiring touched.
      '20271035000000_hiring_stages.sql',
      // Hiring openings: two new tables, two columns and three event kinds on Hiring tables, three functions, hiring_candidate_list replaced; nothing outside Hiring touched.
      '20271036000000_hiring_openings.sql',
      // Hiring interviews: four new Hiring tables, one event kind, Hiring functions and the hiring-files read rule; nothing outside Hiring touched.
      '20271037000000_hiring_interviews.sql',
      // Hiring offers: five columns and one event kind on Hiring tables, one Hiring function; nothing outside Hiring touched.
      '20271038000000_hiring_offers.sql',
      // PI change chain: two Orders functions replaced (the handoff trigger function and the change list); no table, grant or trigger touched.
      '20271039000000_order_pi_change_chain.sql',
      // Sales, no WhatsApp lead is missed: two closed tables (kept deliveries, hidden numbers), seven new functions; the capture is not replaced.
      '20271040000000_sales_whatsapp_safety.sql',
      // Hiring AI reader: one column on hiring_candidates, three on hiring_candidate_openings, one event kind, one Hiring function.
      '20271041000000_hiring_ai_reader.sql',
      // Quotations: fabric per area from our stock or anywhere else (quotation_line_choices_ok re-created, same signature and grants: sources stock and other, a ref on stock only; no table or row changes).
      '20271042000000_quotation_choices_stock_other.sql',
      // Orders: where each fabric / finish choice comes from (order_submission_fabric_finish_check_finish re-created, same signature, no grants; optional source, code, supplier, ref; no table or row changes).
      '20271043000000_order_submission_fabric_finish_sources.sql',
      // Incentives owner tools: one closed table (incentive_owner_docs, created empty), one internal lock and two doors, one new protected action seeded for the owner's account only; no existing table or function changed.
      '20271044000000_incentive_owner_tools.sql',
      // Incentives owner tools: the owner's figures on a structure page (two columns and a shape check on incentive_owner_docs, created empty; one internal helper; one write door behind the same lock; incentive_owner_doc_read re-created, same signature and grants, now returning the saved figures; no row changes).
      '20271045000000_incentive_owner_figures.sql',
      // Incentives owner tools: share a structure page with its one person (two columns, a check and a unique index on incentive_owner_docs, all empty; incentive_owner_docs_list re-created, same grants; three new doors; nothing shared; no row changes).
      '20271046000000_incentive_owner_share.sql',
      // Page speed: for_you_bundle() re-issued with two more parts (hiring rounds, Dispatch plan), same signature, still security invoker. No table or data change.
      '20271047000000_for_you_bundle_hiring_dispatch.sql',
      // A deleted quotation's pictures: quotation_pictures_unused(paths), service role only, for /api/quotations/delete. No table or data change.
      '20271048000000_quotation_pictures_unused.sql',
      // Storage: the quotation_images_delete policy dropped, so no browser deletes of quotation pictures. No table or data change.
      '20271049000000_quotation_images_no_client_delete.sql',
      // Hiring: two text columns on hiring_candidates, save_hiring_assessment, hiring_candidate_list replaced so search reads them; nothing outside Hiring touched.
      '20271050000000_hiring_assessment.sql',
      // The Incentives module renamed to My Role & Pay: two name values updated (app_modules, permission_modules).
      '20271051000000_incentives_module_rename.sql',
      // Sales: move_sales_lead re-issued, a move to Negotiation asks for the value only. One function, no table or data change.
      '20271052000000_sales_negotiation_value_only.sql',
      '20271053000000_picture_credit_press_detail.sql',
      // Quotations: files. A private bucket, one column on quotation_lines, the closed table quotation_documents with three functions, quotation_save re-issued. No existing row changes.
      '20271054000000_quotation_files.sql',
      // The files of a quotation, seen from its PI and Order. Two read functions and one storage SELECT policy. No table or row changes.
      '20271055000000_quotation_files_on_pi.sql',
      // Orders by pod: read rules, and one trigger that stops a senior paying onto a junior's record.
      '20271056000000_orders_by_pod.sql',
      // My Role & Pay: the Sales pods board, one read and one save over the applied pod doors. Functions only.
      '20271057000000_sales_pods_board.sql',
      // Image Editor: Hotel Catalog picture prompt (one new nullable text column on hotel_catalog_pictures with a length check; no row changes). APPLIED 2026-12-24.
      '20271058000000_hotel_catalog_picture_prompt.sql',
      // Incentives, final offers (1 of 2): two notification types, nothing else.
      '20271059000000_incentive_offer_notification_types.sql',
      // Incentives, final offers (2 of 2): one closed, unchangeable table of locked versions (the pages already shared are copied in as version 0), five new doors, incentive_my_offer and for_you_bundle re-created with the same grants. No existing row changed.
      '20271060000000_incentive_final_offer.sql',
      // Image Editor: one switch per section. Four permission actions and a copy of what people hold today. New rows only; no table, function or existing row changes.
      '20271061000000_image_editor_sections.sql',
      // Inventory and Quotations: one switch per section. Five permission actions, a copy of what people hold today, module_section_open(), and the two modules' doors and row rules narrowed to it. No Finance or Orders object.
      '20271062000000_inventory_quotations_sections.sql',
      // a page of blocks no longer carries the senior rule set: two functions replaced, no table or data
      '20271063000000_incentive_offer_blocks_no_rules.sql',
      // Order Management: one switch per section. Three permission actions, a copy of what people hold today, and the doors and row rules of Orders and PIs narrowed from module entry to the section. finance_payment_allocations keeps its rule, narrowed the same way.
      '20271064000000_orders_sections.sql',
      // Finance: one switch per section. Six permission actions, a copy of what people hold today, and the doors and row rules narrowed from module entry to the section.
      '20271065000000_finance_sections.sql',
      // Hotel Catalog: three columns for the client's catalogue, the one-row master list, and the private bucket takes PDF. No finance or order object.
      '20271066000000_hotel_catalog_master_catalogue.sql',
      // Client fabric and finish approvals: new tables and functions only, plus one column on order_approval_events.
      '20271067000000_order_finish_approvals.sql',
      // Follow-ups: one nullable details column on follow_up_items. No finance or order object.
      '20271068000000_follow_up_details.sql',
      // Powder coat finish type: one nullable column on finish_standards and two finish functions. No finance or order object.
      '20271069000000_finish_type.sql',
      // The rounds of the client's approvals: nullable columns on order_finish_items / _events and the order_finish_* functions. No finance object.
      '20271070000000_order_finish_rounds.sql',
      '20271071000000_attendance_issue_decisions.sql',
      // Hotel Catalog categories (two new tables) and a Business hotel collection with no Resort one. No finance object.
      '20271072000000_hotel_catalog_categories.sql',
      '20271073000000_hotel_catalog_business_from_photos.sql',
      // Fabric Library: rub count, weight, width, weave and care per catalog (five columns, fabric_save_catalog restated). APPLIED 27 Dec 2026 after a verified backup.
      '20271074000000_fabric_catalog_specs.sql',
      // Fabric vendor prices: three owner-only tables, two lowest-rate columns, a rate guard. No finance or order object.
      '20271075000000_fabric_vendor_prices.sql',
      // One fabric priced on its own: three columns on the private price table, one owner function. No finance or order object.
      '20271076000000_fabric_vendor_own_pricing.sql',
      // Inventory is shown as Stock & Materials: two name rows. No finance or order object.
      '20271077000000_rename_inventory_module.sql',
      // MRP and allowed discount of a stock fabric: one new table, one function. No finance or order object.
      '20271078000000_fabric_stock_prices.sql',
      // The Finishes photo bucket stops being public: one storage flag. No finance or order object.
      '20271079000000_finish_pictures_private.sql',
      // NOT APPLIED. Portfolio step 1: two new tables and a private bucket.
      '20271080000000_portfolio_projects.sql',
      // NOT APPLIED. Hiring: two more reject reasons, the note on the list, old Other notes re-filed.
      '20271081000000_hiring_reject_reasons.sql',
      // NOT APPLIED. Portfolio: one column, added to website.
      '20271082000000_portfolio_on_website.sql',
      // NOT APPLIED. Fabric Library: verification and who added each catalog.
      '20271083000000_fabric_verification.sql',
      // NOT APPLIED. Fabric Library: the owner types a purchase price on a catalog page.
      '20271084000000_fabric_catalog_purchase_price.sql',
      // APPLIED 29 Dec 2026. Fabric Library: Martindale and care no longer mandatory (fabric_save_catalog restated; function only).
      '20271085000000_fabric_specs_optional.sql',
      // APPLIED 29 Dec 2026. Orders: packaging per product (BCF or carton).
      '20271086000000_order_packaging.sql',
      // APPLIED 29 Dec 2026. Orders: the client sends a material themselves.
      '20271087000000_order_finish_client_supplies.sql',
      // APPLIED 29 Dec 2026. Orders: add changes to a revised PI that still waits (one new function).
      '20271088000000_order_pi_add_changes_to_waiting_revision.sql',
      // 20271089000000 (withdraw a revised PI while a later one waits) re-emits withdraw_order_pi_revision() only.
      '20271089000000_order_submission_pi_withdraw_while_later_waits.sql',
      // 20271090000000 (fabric the client sends): one new read function; three read functions also answer it.
      '20271090000000_order_client_fabric.sql',
      // 20271091000000 (Catalog Manager): five new tables and a private bucket. No finance or order object.
      '20271091000000_catalog_manager.sql',
      // 20271092000000 (Hotel Catalog into the Catalog Manager): permission rows and catalog_manager_can. No finance or order object.
      '20271092000000_hotel_catalog_in_catalog_manager.sql',
      // 20271093000000 (fabric the client has not chosen yet): five finish-approval functions re-created. No finance or order object.
      '20271093000000_order_finish_client_fabric_not_chosen.sql',
      // 20271094000000 (Catalog Manager, tables): one new column on catalog_products and a wider check on catalog_photos. No finance or order object.
      '20271094000000_catalog_manager_tables.sql',
      // 20271095000000 (export orders in dollars): two rate columns; a payment on a dollar PI counts at its dollars. order_linked_payment_total keeps its reader check.
      '20271095000000_order_submission_usd_rate.sql',
      // 20271096000000 (Pricing learns answered quotations): one new internal function and two read-only pricing functions re-created. No finance or order object.
      '20271096000000_pricing_learns_answered_quotations.sql',
      // 20271097000000 (PI exception alert): one notification trigger on the PI activity log. No finance object, amount or grant.
      '20271097000000_order_submission_exception_request_notice.sql',
      // 20271098000000 (Repairs): four new tables, their functions and a private bucket. No finance or order object is changed.
      '20271098000000_repairs.sql',
      // 20271099000000 (the other PI alerts): that notification trigger, replaced by one for every PI alert. No finance object, amount or grant.
      '20271099000000_order_submission_activity_notices.sql',
      // 20271100000000 (Pricing reads new photos by itself): two closed tables and four server-only functions; pricing_photo_queue gains two keys. No finance or order object.
      '20271100000000_pricing_photo_auto_read.sql',
      // 20271101000000 (that reading never ran): its four server-only functions again, each update with a where. No finance or order object.
      '20271101000000_pricing_photo_auto_where.sql',
      // 20271102000000 (salary advances): one server-only table, one column on payroll adjustments and three server-only functions. No finance or order object.
      '20271102000000_salary_advances.sql',
      // 20271103000000 (Needs you now): nine Sales lead functions, five new and four replaced. No table, and no finance or order object.
      '20271103000000_sales_needs_you_now.sql',
      // 20271105000000 (settling an advance): one server-only history table and two server-only functions. No finance or order object.
      '20271105000000_salary_advance_settlement.sql',
      // 20271106000000 (simple task screen): one protected Task Management action, one table (task_reads) and its one function. No finance or order object.
      '20271106000000_simple_task_screen.sql',
      // 20271107000000 (what AI reads in a lead): one server-only Sales table, three functions, three triggers on the lead tables, and two Sales functions replaced. No finance or order object.
      '20271107000000_sales_lead_reads.sql',
      // 20271108000000 (simple task screen, step 2): tasks.order_number, one function that gives an unopened task to somebody else, the one exception for it in tasks_enforce_review_path(), and new-task alerts reaching a phone. No finance or order object.
      '20271108000000_simple_task_screen_step_2.sql',
      // 20271109000000 (messages between two people): one table, its functions and policies, one private file bucket, one protected Task Management action, one alert type. No finance or order object.
      '20271109000000_direct_messages.sql',
      // 20271110000000 (the Lead Board's Size filter): one internal read-only function, and two read-only Sales functions with one more parameter. Nothing of finance.
      '20271110000000_sales_board_size_filter.sql',
      // 20271111000000 (the same Size filter on Lead Master): one read-only Sales function with one more parameter. Nothing of finance.
      '20271111000000_sales_lead_master_size_filter.sql',
      // 20271112000000 (the Operations screen): one protected Task Management action granted to nobody, messages_open_for() accepting it too, and a function that marks my own task as unread. No finance or order object.
      '20271112000000_operations_screen.sql',
      // 20271113000000 (the company WhatsApp chat beside each lead): one Sales table for the service role only, its functions, and the lead row and lead record with one more field each. Nothing of finance.
      '20271113000000_sales_lead_chat.sql',
    ])
  })

  test('109 to 114 and 118 are in ascending order, and none is pinned as applied', () => {
    // The whole reason the module reset lives on this branch rather than on
    // PR #50: unapplied migrations in one tree apply in filename order
    // whatever sequence the branches merge in.
    const frozenFiles = new Set(FROZEN.map(([file]) => file.split('/').pop()))
    const pending = migrationFileNames()
      .filter(f => /^\d{14}_/.test(f) && f.slice(0, 14) > '20261008000000')
      .filter(f => !frozenFiles.has(f))
      .sort()
    assert.deepEqual(pending, [
      '20261009000000_split_payment_entry_and_order_submission_number_reservation.sql',
      '20261010000000_order_submission_and_finance_test_data_reset.sql',
      '20261011000000_admin_payment_deletion_and_payment_id.sql',
      '20261012000000_allocation_ledger_as_single_source.sql',
      '20261013000000_payment_entry_destination_model.sql',
      '20261014000000_payment_destination_display_modes_and_custody.sql',
      // 117 and 118 are pending like the six above them, and like them neither
      // is pinned as frozen. They are last in filename order, so whatever
      // sequence these branches merge in they still apply after every one of
      // them — which is what this assertion exists to protect.
      '20261017000000_customer_review_outreach.sql',
      '20261018000000_unpin_tasks_submitted_for_approval.sql',
      '20261020000000_register_image_editor_module.sql',
      '20261021000000_seed_customer_review_test_cards.sql',
      // 122 is pending too, and is now the last file in filename order, so it
      // applies after every one of them whatever sequence the branches merge in.
      '20261022000000_image_editor_result_history.sql',
      '20261023000000_review_workflow_ai_drafts.sql',
      // The batch-approval pair, in the order they must apply. The deletion
      // migration runs FIRST so the schema one lands on an empty card table
      // and can enforce its approval invariants without a legacy exemption.
      '20261025000000_review_workflow_remove_legacy_test_data.sql',
      '20261026000000_review_workflow_batch_approval.sql',
      // Provider-call idempotency: a request key is CLAIMED before the model
      // is called, so two simultaneous requests cannot both be billed for.
      '20261027000000_review_workflow_generation_claims.sql',
      // Assets & Access, from a separate branch: the delegated Access Register
      // permission and the asset handover acknowledgement. Neither touches
      // this work's tables, policies or functions.
      '20261028000000_assets_access_manage_access_records.sql',
      '20261029000000_asset_handover_acknowledgement.sql',
      // Verifier deletion, and the Add-versus-Replace choice at approval.
      '20261030000000_review_workflow_deletion_and_replacement.sql',
      // Twelve drafts a batch, editing a pending draft before approval, and up
      // to four review images. Touches only the Review Workflow's own tables.
      '20261031000000_review_workflow_twelve_drafts_editing_and_images.sql',
      // BOE Credits Phase 1A: the append-only credit ledger, its derived balance
      // view, the settings table and the service-role posting functions. Two new
      // tables of its own; it touches nothing any other module creates.
      '20261101000000_boe_credits_foundation.sql',
      // BOE Credits Phase 1B: re-creates transition_customer_review_test_card() so a
      // verified review posts its review_reward in the same transaction. One
      // function, no table, no data.
      '20261102000000_boe_credits_review_reward.sql',
      // BOE Credits Phase 1C: the attendance redemption record table and the
      // service-role function that covers one attendance day with credits. One
      // new table of its own; it touches nothing any other module creates.
      '20261103000000_boe_credits_attendance_redemption.sql',
      // BOE Credits Phase 1D: configurable settings, monthly review qualification
      // and the payroll salary addition. Three new credits tables of its own; it
      // touches nothing any other module creates.
      '20261104000000_boe_credits_phase_1d.sql',
      // Employee designation level: one nullable, informational column on
      // public.users. Unapplied, and last in filename order, so it lands after
      // every file above it whatever sequence the branches merge in.
      '20261106000000_employee_designation_level.sql',
      // Review types, batch assignment and the project image library: two new
      // tables of its own, columns on customer_review_test_cards and one on
      // boe_credit_settings. It reaches nothing here.
      '20261107000000_review_types_assignment_and_image_groups.sql',
      // Variable Review Workflow batch size: three CHECKs on its own batch and
      // claim tables widened from 12 to a 6-20 range, two nullable columns added
      // to customer_review_draft_batches, and three of its own functions
      // redefined. It creates no table and reaches nothing here.
      '20261108000000_review_workflow_variable_batch_size.sql',
      // Performance: Personal Performance and Team Performance become separately
      // configurable capabilities. It registers two actions on the existing
      // `performance` permission module and seeds the admin/manager role grants
      // that reproduce today's role checks exactly. It creates no table, alters
      // no table and defines no function, so it reaches nothing asserted here.
      '20261109000000_performance_personal_and_team_capabilities.sql',
      // The forward-only correction to it: Performance management visibility is
      // granted per employee, never inherited from the `manager` role name. It
      // deletes two role_permissions rows and inserts two
      // employee_permission_overrides rows. It creates no table, alters no table
      // and defines no function, so it reaches nothing asserted here.
      '20261110000000_performance_team_visibility_is_granted_not_inherited.sql',
      // The two permission_modules rows whose display_name and description had
      // drifted from src/lib/permissions/modules.ts, moved onto the registry text.
      // Two UPDATE statements against display text. It creates no table, alters no
      // table and defines no function, so it reaches nothing asserted here.
      '20261111000000_permission_module_labels_follow_the_registry.sql',
      // Performance participation: one UPDATE holding a partner out of the
      // measured population, via users.performance_tracking_enabled (20260719000000).
      // A DATA migration — it creates no table, alters no table, defines no
      // function and deletes nothing, so it reaches nothing asserted here.
      '20261112000000_exclude_partner_from_performance_population.sql',
      // Minop Stage 1: raw authenticated webhook audit/quarantine only.
      // It creates one isolated Minop delivery table and does not touch the
      // schema, functions or data asserted by this older migration test.
      '20261113000000_create_minop_webhook_deliveries.sql',
      // Widens the Review Workflow test_body column CHECK from 900 to 1800
      // characters, so a 200-word generation ceiling is not silently capped by
      // storage. One constraint dropped and re-added, wider. It creates no
      // table, alters no other table and defines no function, so it reaches
      // nothing asserted here.
      '20261114000000_review_generation_word_range_and_body_length.sql',
      '20261115000000_minop_attendance_processing.sql',
      '20261118000000_restore_finance_payment_verification_context.sql',
      '20261119000000_order_submission_pi_review_gate_versions_and_production.sql',
      '20261120000000_order_submission_post_approval_edits_use_the_amendment_context.sql',
      // Review is not the Order door: one trigger function on
      // public.order_submissions re-emitted so a PI can be sent for review
      // without its file already carrying the reserved Order number. It
      // creates no table, alters no table, writes no row, adds no trigger
      // and grants nothing, so it reaches nothing asserted here.
      '20261121000000_order_submission_does_not_require_the_reserved_number_before_review.sql',
      // Control Center label wording for the three order-approval
      // capabilities: three permission_actions.display_name UPDATEs. It
      // creates no table, alters no table and defines no function, so it
      // reaches nothing asserted here.
      '20261122000000_order_approval_capability_labels.sql',
      // A new RPC only — the native-share equivalent of
      // record_customer_review_test_card_whatsapp_opened(). It creates no
      // table, alters no table and touches nothing Finance or Orders, so it
      // reaches nothing asserted here.
      '20261123000000_review_native_share_records_the_open.sql',
      // The PI Excel no longer needs to carry the reserved Order number, and
      // BOE item codes: re-emits assign_order_display_number() and the two PI
      // approval functions (unrelated to payment/participant total security),
      // and adds one new table, public.order_product_codes, of its own. It
      // touches no function or table this older migration's own assertions
      // read, so it reaches nothing asserted here.
      '20261124000000_order_submission_reserved_number_gate_removed_and_boe_item_codes.sql',
      '20261201000000_order_submission_confirmation_required_fields.sql',
      // Confirmed Order update notifications: four notification_type values,
      // one configuration table of its own (public.order_notification_recipients)
      // and one partial index on public.notifications. It creates nothing else,
      // alters no existing table and defines no function, so it reaches nothing
      // asserted here.
      '20261202000000_order_update_notifications.sql',
      // Meetings Order discussion evidence: one append-only table of its own
      // (meeting_order_evidence), one private bucket with three storage
      // policies, two new meeting functions, and remove_meeting_order()
      // re-emitted with one more refusal. It reaches nothing asserted here.
      '20261203000000_meeting_order_evidence.sql',
      // Decimal BOE Credits: five credit-amount columns become numeric(12,2) and
      // the credit functions that carried an amount as integer are re-created
      // with numeric amounts, bodies otherwise unchanged. It reaches nothing
      // asserted here.
      '20261204000000_boe_credits_decimal_credits.sql',
      // Custom Review Submissions: one table of its own
      // (customer_review_custom_submissions), one private bucket with one SELECT
      // storage policy, and five new functions. It alters no existing table and
      // redefines no existing function, so it reaches nothing asserted here.
      '20261205000000_customer_review_custom_submissions.sql',
      // The Custom Review phase: reapplication, the monthly submission rules,
      // reviewer notifications, an append-only history table of its own, two
      // boe_credit_settings columns and a booking trigger on
      // customer_review_test_cards. Not applied; it reaches nothing asserted here.
      '20261206000000_customer_review_custom_reapply_and_monthly_rules.sql',
      // Repair: re-creates customer_review_custom_submissions_trail() so a
      // reapplied event records the right attempt number. Not applied; it reaches
      // nothing asserted here.
      '20261207000000_customer_review_reapplied_event_attempt_number.sql',
      // BOE Credits redemption switches: two boe_credit_settings columns and a
      // BEFORE INSERT guard on boe_credit_attendance_redemptions. Not applied; it
      // reaches nothing asserted here.
      '20261208000000_boe_credits_redemption_toggles.sql',
      // Review Workflow admin purge of internal test records. Not applied; it
      // reaches nothing asserted here.
      '20261209000000_customer_review_test_card_admin_purge.sql',
      // Minop raw capture by URL path token: widens the
      // minop_webhook_deliveries auth_method CHECK by one value. It reaches
      // nothing asserted here.
      '20261210000000_minop_webhook_url_path_token_auth.sql',
      // Payment decisions belong to payment verifiers: one BEFORE INSERT OR
      // UPDATE trigger on finance_payment_requests and one new RPC,
      // reject_finance_payment_request(). It changes no column, policy or
      // existing function, so it reaches nothing asserted here.
      '20261211000000_finance_payment_decisions_belong_to_verifiers.sql',
      // 20261212000000 re-creates transition_task_review() with the approval
      // notification skipped. It changes no table, column, policy or grant, so
      // it reaches nothing asserted here.
      '20261212000000_task_review_approval_stops_notifying.sql',
      // 20261213000000 adds the Meetings order-discussion workflow: three new
      // tables (meeting_discussion_items / _appearances / _events), one nullable
      // column on meeting_order_evidence and one AFTER INSERT trigger on
      // public.meetings. It edits no existing table, policy, grant or function,
      // so it reaches nothing asserted here.
      '20261213000000_meeting_order_discussion_workflow.sql',
      // 20261215000000 — one read-only RPC, payment_allocation_ledger_for_correction(uuid),
      // for the Correct Allocation screen. It creates no table, column, policy, grant
      // on a table or permission action, and edits no existing function, so it reaches
      // nothing asserted here.
      '20261215000000_payment_allocation_ledger_for_correction.sql',
      // 20261216000000 — one read-only RPC, received_payment_allocation_targets(uuid[]),
      // for the Confirmed Payments Allocated Against column. It creates no table,
      // column, policy, grant on a table or permission action, and edits no existing
      // function, so it reaches nothing asserted here.
      '20261216000000_received_payment_allocation_targets.sql',
      // 20261217000000 — re-emits update_order_submission_schedule_terms() with the
      // amendment context around its one Order UPDATE. It creates no table,
      // column, policy, grant or permission action; only that one PI function body
      // changes, and nothing asserted here reads it.
      '20261217000000_order_submission_schedule_terms_use_the_amendment_context.sql',
      // 20261218000000 — re-emits finance_payment_deletable_by() and the payment
      // delete guard so a verified payment is permanent unless test data. No table,
      // column, policy, grant or permission action changes; only those two bodies
      // change, and nothing asserted here reads them.
      '20261218000000_finance_verified_payments_are_permanent.sql',
      // 20261219000000 — the launch audit's three gaps (PR #172): renames the three
      // payment-creation doors and create_order_submission to *_core and wraps each
      // with an idempotency key; adds the two key tables (client-closed), the
      // rupees-and-paise CHECK and trigger on finance_payment_requests.amount, and
      // discard_unsaved_order_submission; revokes the direct INSERT on
      // finance_payment_requests and drops its own-insert policy. No read path, no
      // participant rule and no order total changes.
      '20261219000000_order_submission_unsaved_drafts_and_payment_idempotency.sql',
      // 20261220000000 — Finance → Expenses, Phase 1. Two NEW tables of its own
      // (expense_categories, expenses) with their own constraints, indexes, RLS
      // policies and triggers. Additive only: it alters no existing table, drops
      // nothing, registers no permission module or action, and runs no DML against
      // any business table. It reaches nothing here.
      '20261220000000_finance_expenses.sql',
      // 20261221000000 — drops the declared scale from expenses.amount so an
      // over-precise figure is REFUSED by the CHECK rather than silently rounded.
      // One ALTER COLUMN TYPE on an empty table of its own. It reaches nothing here.
      '20261221000000_expense_amounts_are_never_rounded.sql',
      // 20261222000000 — Expenses Phase 2: the deleted_at/deleted_by tombstone on
      // public.expenses, the new public.expense_drafts table and
      // finalize_expense_draft(). Additive: it creates one table, adds two
      // nullable columns, drops nothing, registers no permission module or
      // action, and runs no DML against any business table. It reaches nothing
      // here.
      '20261222000000_expense_lifecycle.sql',
      // 20261223000000 — revokes EXECUTE on finalize_expense_draft from anon,
      // which 20261222000000 meant to do and did not (it revoked from the
      // pseudo-role public only). One revoke and one grant on one function.
      // No CREATE FUNCTION, no table, no policy, no DML. It reaches nothing here.
      '20261223000000_finalize_expense_draft_is_not_for_anon.sql',
      // 20261224000000 — Order Approval: an explicit, unrevokable
      // orders.approve_order override for the seeded owner account, a guard trigger
      // on employee_permission_overrides scoped to that one row, and the PI decision
      // stamped inside submit_pi_for_review_internal for a submitter who already
      // holds that action. It creates no table, alters no table, registers no new
      // permission module or action, and writes one override row. It reaches nothing
      // here.
      '20261224000000_order_submission_approval_permanent_grant_and_auto_approval.sql',
      '20261225000000_order_submission_pi_header_terms_and_fabric.sql',
      // The PI-level finance verification stops being a requirement: two
      // approval functions re-emitted with one check removed and one added, no
      // schema change and no DML. It reaches nothing asserted here.
      '20261226000000_order_submission_finance_verification_no_longer_required.sql',
      // Fabric and Finish approvals on a confirmed Order: its own tables and
      // policies, reaching nothing asserted here. (Absent until now — it landed
      // without this line, which is why this assertion was already failing on a
      // clean main.)
      '20261227000000_order_fabric_finish_approvals.sql',
      // A personal display order for the /modules launcher: one user-scoped
      // preference table, no DML, and no payment, participant or order total in
      // it at all.
      '20261228000000_personal_module_order.sql',
      // The PI-to-operations handoff: two new tables, one trigger on
      // order_pi_versions and two RPCs. It re-emits no existing function,
      // alters no existing table, writes no row and drops nothing, so it
      // reaches nothing here.
      '20261229000000_order_operations_handoff.sql',
      // Order 0524's one-time handoff: one DO block writing one handoff, one
      // history row and one notification for ONE pinned Order. No DDL, and it
      // re-emits nothing, so it reaches nothing here.
      '20261230000000_order_0524_operations_handoff_for_existing_approval.sql',
      // Announcements (20270110000000): three new tables, their functions, a
      // private PDF bucket and its storage policies. Purely additive; it reads
      // public.users and touches nothing this suite is about.
      '20270110000000_announcements.sql',
      // A payment's typed reference is kept in proof_note on insert (trigger), carried
      // forward on unverified rows, and read by pi_submission_payment_summary.
      '20270111120000_finance_payment_reference_survives_verification.sql',
      '20270112000000_order_document_submissions.sql',
      '20270113000000_order_submission_revised_pi_promotes_on_operations_acceptance.sql',
      '20270114000000_order_submission_numbering_at_conversion_and_exception_reasons.sql',
      '20270115000000_order_submission_pi_edit_revisions.sql',
      '20270116000000_order_pi_revision_in_force_at_admin_approval.sql',
      '20270117000000_order_finance_guards_run_as_owner.sql',
      '20270118120000_finance_payment_proof_opens_for_its_reviewers.sql',
      '20270120000000_order_submission_admin_decisions_ask_permissions.sql',
      '20270122000000_order_submission_internal_details.sql',
      '20270123000000_order_submission_internal_details_required_on_submit.sql',
      '20270201000000_order_pi_version_pdf_order_number.sql',
      '20270205000000_order_production_needs_order_level_exception.sql',
      '20270205120000_expense_reimbursements_and_bills.sql',
      '20270210000000_order_submission_highlight_remark.sql',
      '20270211000000_order_submission_sales_order_details.sql',
      '20270211120000_expense_payment_source_required.sql',
      '20270212000000_order_submission_legacy_advance_doors_closed.sql',
      '20270213000000_security_definer_search_path_pins_pg_temp.sql',
      '20270214000000_permission_resolvers_are_not_for_anon.sql',
      '20270215000000_attendance_requests.sql',
      '20270215000100_attendance_request_notification_types.sql',
      '20270216000000_test_data_cleanup_pi_version_set_null.sql',
      '20270217000000_order_submission_cleanup_number_choice.sql',
      '20270220000000_asset_catalogue.sql',
      '20270221000000_orders_dashboard_factory_focus.sql',
      '20270222000000_attendance_request_live_uniqueness.sql',
      '20270223000000_customer_review_custom_edit_delete.sql',
      '20270224000000_customer_review_custom_duplicate_detection.sql',
      '20270225000000_customer_review_reporting_and_leaderboard.sql',
      '20270226000000_payment_request_owner_soft_delete.sql',
      '20270227000000_order_submission_advance_on_total_before_gst.sql',
      '20270228000000_salesperson_orders_dashboard.sql',
      '20270301000000_notifications_event_idempotency.sql',
      '20270302000000_task_change_status_rpc.sql',
      '20270303000000_task_acknowledge_rpc.sql',
      '20270304000000_customer_review_admin_reject_and_delete.sql',
      '20270305000000_exhibition_leads.sql',
      '20270306000000_exhibition_management.sql',
      '20270307000000_exhibition_lead_standings.sql',
      '20270308000000_exhibition_lead_email_and_card.sql',
      '20270309000000_exhibition_leads_view_all.sql',
      '20270310000000_exhibition_lead_requirement_residential.sql',
      '20270311000000_exhibition_lead_duplicate_owner_name.sql',

      '20270312000000_exhibition_close_reopen.sql',

      '20270313000000_inventory_module.sql',

      '20270314000000_inventory_notification_types.sql',

      '20270314000100_inventory_booking_notifications.sql',

      '20270315000000_order_submission_deletion_releases_deleted_payment_allocations.sql',
      '20270316000000_order_submission_deletion_awaiting_approval.sql',
      '20270317000000_order_submission_admin_order_deletion.sql',
      '20270318000000_custody_handed_by_outside_name.sql',
      '20270319000000_meetings_rpcs_require_module_entry.sql',
      // Sample choice on PI and Order (owner, 2026-10-19).
      '20270320000000_order_submission_sample_type.sql',
      // Orders notifications from the database (owner audit, 2026-10-19).
      '20270321000000_order_submission_notification_types.sql',
      '20270321000001_order_submission_notifications_complete.sql',
      '20270322000000_finance_payment_edit_reallocates.sql',
      '20270323000000_finance_payment_proof_admin_attach.sql',
      '20270324000000_payment_mode_hdfc_secondary.sql',
      '20270325000000_order_pendencies.sql',
      '20270326000000_meetings_admin_delete.sql',
      '20270327000000_pi_drafts_list_advance_percent.sql',
      '20270328000000_orders_dashboard_overview.sql',
      '20270328000100_order_submission_review_notify_salesperson.sql',
      '20270328000200_order_submission_returned_rejected_dashboard.sql',
      '20270328000300_orders_finance_real_data_not_test.sql',
      '20270329000000_finance_bank_statements.sql',
      '20270330000000_finance_bank_money_out.sql',
      '20270331000000_finance_admin_may_delete_confirmed_payment.sql',
      '20270401000000_operations_dashboard.sql',
      '20270402000000_operations_dashboard_order_details.sql',
      '20270403000000_finance_reimburse_permission.sql',
      '20270404000000_order_submission_attached_percent_computed_column.sql',
      '20270405000000_payment_deletion_clears_allocation_intents.sql',
      '20270406000000_order_page_bundle.sql',
      '20270407000000_finance_allocate_to_old_order.sql',
      '20270408000000_inventory_retail_price.sql',
      '20270409000000_admin_impersonation_sessions.sql',
      // Cash handover with acceptance. NOT APPLIED. The enum values first, alone.
      '20270410000000_finance_handover_notification_types.sql',
      '20270410000100_finance_cash_handovers.sql',
      '20270411000000_order_submission_reorder_renumbers_lines.sql',
      // Typed cash + cash-in-hand ledger (PR #434): APPLIED, its UI retired.
      '20270412000000_finance_handover_cash_balance.sql',
      // Cash journeys: every non-HDFC payment travels until it reaches the company.
      '20270413000000_finance_cash_journeys.sql',
      // Order approval with cash not yet with the company: reason required.
      '20270414000000_order_submission_cash_exceptions.sql',
      // A payment in an open or accepted cash handover cannot be edited or deleted.
      '20270415000000_finance_payment_cash_handover_lock.sql',
      '20270416000000_finance_accept_handover_confirms_payment.sql',
      // Accepting a handover never approves a payment (removes the 20270416 auto-approval).
      '20270417000000_finance_accept_handover_no_auto_approval.sql',
      // "Not received" is final; handovers carry whole payments only.
      '20270418000000_finance_handover_not_received_final.sql',
      // Bank Statements: Add to Confirmed Payments from a bank credit.
      '20270419000000_finance_bank_add_confirmed_payment.sql',
      // Customize image learning: attempts, house rules, approved examples. APPLIED 2026-10-25.
      '20270420000000_orders_customize_image_learning.sql',
      '20270421000000_order_pendency_approvals.sql',
      // Operations handoff: respond to a clarification request with remarks and resubmit. APPLIED 2026-10-28.
      '20270422000000_order_handoff_clarification_response.sql',
      // Bank Statements: sync bank credits into Confirmed Payments. APPLIED 2026-10-27.
      '20270423000000_finance_bank_line_sync.sql',
      // My Tasks: personal drag-and-drop order. APPLIED 2026-10-28.
      '20270424000000_user_task_order.sql',
      // Phone alerts (Web Push): device table, mute settings, notifications trigger. APPLIED 2026-10-28.
      '20270425000000_phone_push_notifications.sql',
      // Vendor Management: vendors, append-only visits, visit photographs. APPLIED 2026-10-28.
      '20270426000000_vendor_management.sql',
      // Vendors: Area, and the team-size / area filters. APPLIED 2026-10-28.
      '20270427000000_vendor_area_and_filters.sql',
      '20270428000000_order_payment_plan.sql',
      // Vendors: real access levels (view / create / edit / approve / export / view_all). NOT APPLIED.
      '20270429000000_vendor_access_levels.sql',
      '20270430000000_order_payment_plan_account_cash.sql',
      // Orders: Fabric & Finish cost sheet per PI line (sheet + typed values). APPLIED 2026-10-29.
      '20270431000000_order_submission_fabric_finish_lines.sql',
      // Finance: Founders' payouts (owner-only, no admin branch). APPLIED 2026-10-29.
      '20270501000000_finance_founder_payouts.sql',
      // Orders: an administrator changes an Order number; the newest goes back to the next Order. APPLIED 2026-10-29.
      '20270502000000_order_number_rename.sql',
      '20270503000000_order_payment_plan_bdpi.sql',
      '20270504000000_order_payment_plan_line_costs.sql',
      // PI payments popup: each payment row also carries its Payment ID. APPLIED 2026-10-29.
      '20270505000000_pi_payment_summary_payment_id.sql',
      // Payments counted once, Step 1: a closed PI gives its money back; Use this money. APPLIED 2026-10-29.
      '20270506000000_order_submission_close_returns_payments.sql',
      // Sales dashboard: one definition of a PI returned to you, and the Modules card's read. APPLIED 2026-10-30.
      '20270507000000_returned_pis_for_sales.sql',
      // Sales dashboard: last month's sales, rupees short of 40%, ready since. APPLIED 2026-10-30.
      '20270508000000_salesperson_dashboard_last_month.sql',
      // PI returned / closed notice: one line, not the whole note. APPLIED 2026-10-30.
      '20270509000000_pi_review_notice_short.sql',
      // Attendance machine: each punch kept once, and each person's Machine ID. APPLIED 2026-10-30.
      '20270510000000_minop_punches.sql',
      '20270510000100_users_minop_user_id.sql',
      // Attendance machine: the notification sent when punches stop arriving.
      '20270511000000_attendance_machine_stopped_notification_type.sql',
      // For you: what an administrator allows, and what each person turned off. APPLIED 2026-10-31.
      '20270513000000_for_you_settings.sql',
      // Bank Statements: Synced is checked; a person reviews every possible duplicate.
      '20270514000000_finance_bank_line_review.sql',
      // Sales, Marketing and Pricing registered; each opens a Coming soon page.
      '20270515000000_register_sales_marketing_pricing_modules.sql',
      // An HDFC payment is verified only against the bank.
      '20270516000000_finance_bank_proof_before_verify.sql',
      // The old bank doors closed to browsers, now the new screens are proven.
      '20270516000100_finance_bank_old_routes_closed.sql',
      // Bank Statements ID, Not this one, and a search of the money not matched yet.
      '20270517000000_finance_bank_line_ids_and_match_search.sql',
      // Confirmed Orders: the Advance column's one read.
      '20270517000100_orders_advance_percent.sql',
      // SEO: the module's registration, then its six tables.
      '20270518000000_register_seo_module.sql',
      '20270518000100_seo_tables.sql',
      // SEO step 2: board edits and answers to strategy changes.
      '20270519000000_seo_board_edits_and_decisions.sql',
      // Orders: dispatch records and their papers.
      '20270520000000_order_dispatch_records.sql',
      '20270521000000_seo_six_month_review.sql',
      // Marketing, Meta Ads: the `edit` action, then the six tables and the function that sets the two numbers.
      '20270522000000_marketing_meta_edit_action.sql',
      '20270522000100_meta_ads_tables.sql',
      '20270523000000_meta_weekly_review.sql',
      // Sales, Lead Master: three more actions on the Sales module, the register, its history and the functions.
      '20270524000000_sales_lead_master.sql',
      // Sales, Lead Board: stages, the log of what happened, who sees whose leads, and the functions that work a lead.
      '20270525000000_sales_lead_board.sql',
      // Sales, going live: the notification types, then the import, Team page, Sales team tab and alerts.
      '20270526000000_sales_notification_types.sql',
      '20270526000100_sales_go_live.sql',
      // Sales, after the first full review: who can hold a lead, Converted checked, ClickUp's full history.
      '20270527000000_sales_review_fixes.sql',
      // Orders, dispatch drives the status: the roll-up, Ready back to Running, no cancel after a dispatch, the list's read.
      '20270528000000_order_dispatch_status_rollup.sql',
      // Sales, who can be given a lead: a per-person choice beside the job.
      '20270529000000_sales_can_be_given_leads.sql',
      // Sales, the two old Google Sheets: old leads kept for the record, existing leads filled in.
      '20270530000000_sales_sheet_import.sql',
      // Sales, website leads arrive by themselves: the new-lead notice type, then the capture.
      '20270531000000_sales_lead_waiting_type.sql',
      '20270531000100_sales_website_capture.sql',
      // Sales, the Lead Board loads a column page by page: one read-only function.
      '20270601000000_sales_board_page.sql',
      // Sales, website leads allotted by themselves: levels, Premium, presence and daily limits.
      '20270602000000_sales_auto_allot.sql',
      // Finance, a private note on a payment that only an admin can see: one table, two functions.
      '20270603000000_finance_payment_admin_notes.sql',
      // Payroll, a payslip can hold half a paid leave: two columns become numeric(3,1).
      '20270604000000_payroll_results_half_paid_leave.sql',
      // BOE Credits, a review month that is still open follows the saved monthly target: two functions replaced, one added, one trigger.
      '20270605000000_boe_credits_open_months_follow_target.sql',
      // Sales, the Lead Master list can be cut to a day or a range of days: one read-only function replaced.
      '20270606000000_sales_lead_master_date_range.sql',
      '20270607000000_finance_payment_request_old_order.sql',
      '20270608000000_finance_merge_duplicate_payment_request.sql',
      '20270609000000_sales_whatsapp_capture.sql',
      '20270610000000_task_health_check_stops_escalating.sql',
      '20270611000000_my_flagged_pis.sql',
      '20270612000000_finance_non_hdfc_confirmed_on_company_receipt.sql',
      '20270613000000_sales_whatsapp_classify.sql',
      '20270614000000_quotations_module.sql',
      '20270615000000_quotation_pi_link.sql',
      '20270616000000_order_line_flags.sql',
      '20270617000000_quotation_pricing_desk.sql',
      '20270618000000_quotation_reports.sql',
      '20270619000000_order_handoff_send_to_sales.sql',
      '20270620000000_pricing_price_book.sql',
      '20270621000000_pricing_model_v2.sql',
      '20270622000000_day_close.sql',
      '20270623000000_quotation_versions.sql',
      '20270624000000_day_close_in_tasks.sql',
      '20270625000000_scoreboard.sql',
      '20270626000000_scoreboard_vote_rating.sql',
      '20270627000000_scoreboard_monthly_review.sql',
      '20270628000000_star_seller_focus.sql',
      '20270629000000_quotation_links.sql',
      '20270701000000_finance_confirmed_payments_order_search.sql',
      '20270702000000_review_rankings_switch.sql',
      '20270703000000_sales_admin_can_be_given_leads.sql',
      '20270703000100_sales_comments_and_due_dates.sql',
      '20270704000000_day_close_team_switch.sql',
      '20270705000000_scoreboard_top5_switch.sql',
      '20270710000000_sales_visit_meeting_stage.sql',
      '20270711000000_sales_value_timeline_gates.sql',
      '20270713000000_clickup_draft_orders.sql',
      // Quotations, the builder redesign: client email, company name, GSTIN and one dimensions unit per quotation (four columns), the product note for the client copied into Remarks, quotation_save and quotation_client_doc re-issued.
      '20270714000000_quotation_builder_fields.sql',
      '20270715000000_pricing_learning.sql',
      '20270716000000_sales_board_summary.sql',
      '20270717000000_quotation_document_fields.sql',
      '20270718000000_order_handoff_review_chain.sql',
      '20270719000000_finance_payment_request_tab_counts.sql',
      '20270720000000_pricing_training.sql',
      '20270721000000_quotation_line_reference_images.sql',
      '20270722000000_sales_lead_attachments.sql',
      '20270723000000_pricing_training_structure.sql',
      '20270724000000_pricing_training_submit_counts.sql',
      '20270725000000_pricing_woods.sql',
      '20270726000000_pricing_training_library.sql',
      '20270727000000_pricing_training_library_parts.sql',
      '20270728000000_sales_add_lead_keeps_own.sql',
      '20270728000100_sales_potential_without_value.sql',
      '20270729000000_pricing_taught_watcher.sql',
      '20270730000000_for_you_bundle.sql',
      '20270731000000_quotation_suggestions_switch.sql',
      // Quotations: the salesperson's own details on the document, a new table, two functions and the two read functions; no existing row changes.
      '20270801000000_quotation_salesperson_card.sql',
      '20270802000000_day_close_hold_notification_type.sql',
      '20270802000100_day_close_attendance_hold.sql',
      '20270803000000_day_close_hold_decision.sql',
      '20270804000000_quotation_request_receivers.sql',
      '20270805000000_quotation_for_request.sql',
      // Logo marks on quotation pictures: a private bucket for the clean originals and two storage policies.
      '20270806000000_quotation_picture_originals.sql',
      '20270806000100_quotation_delivery_city.sql',
      '20270806000200_quotation_picture_mark_switch.sql',
      // Quotations: no gate on price approval, suggestions for the pricing desk, payment details table; only function bodies and a new table.
      '20270807000000_quotation_payment_and_desk.sql',
      '20270808000000_picture_wallet.sql',
      // Quotations: client choices, one column with a default on the lines and quotation_save re-created with one more field; no existing row changes.
      '20270808000100_quotation_client_choices.sql',
      // Quotations: the client's copy carries the client choices (never the note); one function body replaced, no table or row changes.
      '20270809000000_quotation_client_choices_output.sql',
      // Task Management: the three sidebar badge counts in one read-only SECURITY INVOKER function; no table, row, policy or grant changes.
      '20270810000000_task_nav_counts.sql',
      // Quotations: an optional link to the Sales lead (one nullable column, two functions); existing rows keep no lead, no policy or grant opens.
      '20270811000000_quotation_lead_link.sql',
      // Quotations: the quotations linked to a lead, for the lead popup (one read-only SECURITY DEFINER function); no table, row, policy or table grant changes.
      '20270812000000_quotation_for_lead.sql',
      // Quotations: a lost quotation carries one of the lead's eleven reasons (quotation_set_status gains an optional argument, quotation_report groups by it); two functions replaced, no table or data changes.
      '20270813000000_quotation_lost_reasons.sql',
      // Quotations: a quotation starts FROM a Sales lead (two new functions, additive; no table, row, policy or table grant changes).
      '20270814000000_quotation_start_from_lead.sql',
      // Quotations: quotation_create now needs a lead (one function replaced; applied only after the code that calls quotation_start is live).
      '20270814000100_quotation_lead_required.sql',
      // Quotations: requests live inside Quotations (one new table closed to the browser, history kinds asked / answered, seven functions); the old Task requests are untouched.
      '20270814000200_quotation_requests.sql',
      // Quotations: report cards and the price brief (three functions; one CHECK gains a value; no rows change).
      '20270814000300_quotation_cards_and_briefs.sql',
      // Sales leads: an optional contact role (one nullable column, existing leads keep none) and the quick note "Waiting for BOQ" (three functions replaced).
      '20270815000000_lead_contact_role_and_boq.sql',
      // Quotations: quotation_start also copies the lead's contact role into the client type (one function re-created; no table or data changes).
      '20270816000000_quotation_start_contact_role.sql',
      // Quotations: delete (one new table closed to the browser, three functions, quotation_list replaced with one more field, the price-review trigger now fires on a direct change only); no rows change.
      '20270817000000_quotation_delete.sql',
      // Orders: pi_submissions_payment_summaries, the approver's payment chips in one call (a read-only wrapper over pi_submission_payment_summary; no table or data changes). APPLIED 2026-11-24 18:37 IST.
      '20270818000000_pi_payment_summaries_batch.sql',
      // Quotations: fabric and packing costed per product (one nullable-free column with a default and two checker functions; quotation_save and quotation_line_choices_ok re-created; no existing row changes).
      '20270819000000_quotation_line_costing.sql',
      // Quotations: the client's copy carries per-piece fabric and packing figures (one new immutable function; quotation_client_doc re-created; no table or row changes).
      '20270820000000_quotation_client_costing_view.sql',
      // Launcher: which cards are the big blocks (one nullable text[] column and a check on user_module_order; no row changes). APPLIED 2026-11-23 14:02 IST.
      '20270821000000_launcher_big_module_keys.sql',
      // Quotations: the Open quotations card counts quotations the person owns OR made, as the list does (one function re-created, same signature and grants; no table or row changes).
      '20270822000000_quotation_cards_open_owned_or_made.sql',
      // Pricing: elements worked out by calculators (wood cut list, metal weight, area, percentage), price level, metals and dated rates (two new closed tables, three new columns, the kind check widened, pricing_training_save re-created). APPLIED 2026-11-23 18:05 IST.
      '20270823000000_pricing_calculators.sql',
      // Pricing: the echo guard (pricing_used_suggestion; pricing_pool and pricing_all_points re-created to leave out a line still at the price a suggestion's Use set; no table or row changes). APPLIED 2026-11-23 21:20 IST.
      '20270824000000_pricing_echo_guard.sql',
      // Pricing: photo facts (new closed table pricing_photo_facts; queue, list, save and correct functions; no existing row changes). APPLIED 2026-11-23 22:55 IST.
      '20270825000000_pricing_photo_facts.sql',
      // Pricing: engine v3's inputs (pricing_pool re-created with each price's photo facts and the submitted selling-price Training cases; new pricing_photo_facts_for; no table or row changes). APPLIED 2026-11-24 00:15 IST.
      '20270826000000_pricing_engine_v3.sql',
      // Tasks: the hourly stale flag counts an update as progress and takes the flag down once there is one (one function replaced; no table or row changes). APPLIED 2026-11-24 14:46 IST.
      '20270827000000_task_health_check_updates_count_as_progress.sql',
      // Quotations: client choices with any name (quotation_line_choices_ok re-created, same signature and grants: an x_ key with a label, at most 12 per product; no table or row changes). APPLIED 2026-11-25 13:45 IST.
      '20270828000000_quotation_choices_any_name.sql',
      // Pricing: the chair's own rates (new closed tables pricing_part_rates and pricing_part_rate_history, a history trigger and four functions; no existing table, function or row changes). APPLIED 2026-11-28 22:33 IST.
      '20270829000000_pricing_part_rates.sql',
      // Pricing: the standard sizes (new closed tables pricing_standards and pricing_standard_history, a history trigger and four functions; the list is readable by Quotations people; no existing table, function or row changes). APPLIED 2026-11-29 11:22 IST.
      '20270829000100_pricing_standards.sql',
      // Pricing: a taught row can follow an entry of Rates (one nullable column rate_key on pricing_training_lines; pricing_training_save re-created with it, same signature and grants; no row changes). APPLIED 2026-11-29 14:58 IST.
      '20270830000000_pricing_training_rate_key.sql',
      // Pricing: part 2 of the re-price list (one nullable column rates_checked_at on pricing_training_cases and two new functions, pricing_training_followers and pricing_training_keep; no existing function or row changes). APPLIED 2026-11-29 16:18 IST.
      '20270830000100_pricing_training_reprice.sql',
      // Incentives, part 1: the module's own records (six new tables closed to the browser, an append-only audit and rule history, the Incentives module registered hidden with five permissions nobody holds, nine functions); no existing table, function or row changes and NOTHING is seeded. NOT APPLIED.
      '20270831000000_incentives_foundation.sql',
      // Incentives, part 2: the per-order notes and their approval, and the reader of BOE One's Orders (one new closed table and four functions; reads Orders and Finance, changes neither). NOT APPLIED.
      '20270831000100_incentives_orders_and_facts.sql',
      // Incentives, piece 3b: the senior's answer on the note, the approval queue and the help requests (not yet applied).
      '20270901000000_incentives_approvals_and_help.sql',
      // Incentives, piece 3d: the Team and pods doors, functions only (applied 30 Nov 2026).
      '20270902000000_incentives_team_doors.sql',
      // Incentives, piece 3c-B: the notification types, the trigger that writes them and the widened phone-alert mute list (all applied 30 Nov 2026).
      '20270903000000_incentive_notification_types.sql',
      '20270903000100_incentive_notifications.sql',
      '20270903000200_push_mute_list_sales_incentive.sql',
      // Finance: two per-person options (two permission rows deny-by-default, one new read policy on expenses and can_view_expense() re-emitted with one more OR; no table, column or row change; applied 1 Dec 2026).
      '20270904000000_finance_view_all_expenses_and_hide_cash_journeys.sql',
      // Finance: change a pending HDFC payment between HDFC PRI and HDFC SEC from the bank match window (one new function, the history's event list widened by one value; no table, column or row change; APPLIED 2026-12-01 16:37 IST).
      '20270905000000_finance_switch_payment_bank_account.sql',
      // Pricing: upload pricing workings (two new nullable columns on training cases, three functions re-created, one new private bucket with two policies; no row changes; APPLIED 2026-12-02, by 19:01 IST).
      '20270906000000_pricing_training_workings.sql',
      // Image Editor: Hotel Catalog collections (two new service-role-only tables, one new private bucket with no policies, the existing `approve` action attached to image_editor, the picture credit ledger's tool list widened by one value; no row changes; APPLIED 2026-12-03 09:34 IST).
      '20270907000000_hotel_catalog_collections.sql',
      // Image Editor: Hotel Catalog room pieces (two new nullable columns on hotel_catalog_pictures, one check, one unique partial index: one locked picture per collection and piece; no row changes; APPLIED 2026-12-03 11:29 IST).
      '20270908000000_hotel_catalog_piece_locks.sql',
      // Image Editor: Hotel Catalog standard sizes (one new service-role-only single-row table, one new nullable jsonb column on hotel_catalog_pictures with an object check; no row changes; APPLIED 2026-12-03 15:04 IST).
      '20270909000000_hotel_catalog_sizes.sql',
      // Tasks: Follow-ups (three new private tables and one protected action granted to the owner; no existing table, function or row changes). NOT APPLIED.
      '20270910000000_follow_ups.sql',
      // Image Editor: Hotel Catalog design theme (one new nullable text column on hotel_catalog_collections with a length check; no row changes; APPLIED 2026-12-04 14:40 IST).
      '20270911000000_hotel_catalog_design_theme.sql',
      // Image Editor: Hotel Catalog range brief (the design_theme length check widened from 1500 to 6000; no row changes; APPLIED 2026-12-04 18:55 IST).
      '20270912000000_hotel_catalog_range_brief.sql',
      // Image Editor: Hotel Catalog editions (two new columns on hotel_catalog_collections, edition default resort and pair_of, two checks, one unique partial index; existing rows take the default).
      '20270913000000_hotel_catalog_editions.sql',
      // Quotations: the client's costing view also carries metres per piece and rate per metre for a priced fabric (one function re-created; no table or row changes).
      '20270914000000_quotation_costing_view_metres_rate.sql',
      // Pricing Training: a case can keep up to 6 extra photos. NOT APPLIED, so it belongs here rather than in FROZEN.
      '20270915000000_pricing_training_photos.sql',
      // Pricing Training: one overall note on how a case's price was arrived at. NOT APPLIED, so it belongs here rather than in FROZEN.
      '20270916000000_pricing_training_price_note.sql',
      // Pricing Training: named parts (cane, wood finish, metal finish), a panel by sq ft and the kind of product. NOT APPLIED, so it belongs here rather than in FROZEN.
      '20270917000000_pricing_training_named_parts.sql',
      // Pricing Training: the answers to what Training asks about a taught product (APPLIED 2026-12-07 09:20 IST).
      '20270918000000_pricing_training_answers.sql',
      // Pricing Training: the admin's list of questions and asking an answer again (APPLIED 2026-12-07).
      '20270919000000_pricing_training_questions.sql',
      // Pricing Training: proposals the admin decides, two more named parts, the amount question. (APPLIED 2026-12-07 11:07 IST).
      '20270920000000_pricing_training_learned_questions.sql',
      // Pricing Training: the same product taught twice is merged, undone or called "Not the same" (APPLIED 2026-12-07 11:55 IST).
      '20270922000000_pricing_training_merge.sql',
      // Sales, Add lead: photos and files with a new lead (APPLIED 2026-12-07 15:47 IST).
      '20270923000000_sales_add_lead_files.sql',
      // Sales, Add lead: photos and files with a repeat enquiry too (APPLIED 2026-12-07 17:22 IST).
      '20270924000000_sales_repeat_enquiry_files.sql',
      // Pricing Training: the taught list says whether a figure is a per-piece selling price (per_set, price_level). APPLIED 7 Dec 2026 17:23 IST.
      '20270925000000_pricing_training_library_set_and_level.sql',
      // Pricing > Rates: the behind-Rates list also sees a case whose overhead or margin is the owner's percentage. APPLIED 7 Dec 2026 23:38 IST.
      '20270926000000_pricing_training_followers_percents.sql',
      // Expenses: payment mode CHECKs learn hdfc and hdfc_sec; retired values stay storable. APPLIED 7 Dec 2026 23:37 IST.
      '20270927000000_expense_payment_modes_hdfc.sql',
      // Attendance: Non Sales staff names for Machine IDs (new table minop_non_sales_staff, service role only). APPLIED 7 Dec 2026 23:53 IST.
      '20270928000000_minop_non_sales_staff.sql',
      // Expenses: category clean-up (rename, 19 moves, two categories retired). Data only. APPLIED 8 Dec 2026 00:15 IST.
      '20270929000000_expense_category_cleanup.sql',
      // Review Workflow: On hold + notices (hold columns, five notice types, guard/trail, three functions). APPLIED 8 Dec 2026.
      '20270930000000_customer_review_on_hold_and_notices.sql',
      // Review Workflow: review passbook (one read-only function). APPLIED 8 Dec 2026.
      '20271001000000_customer_review_passbook.sql',
      // Quotations: progress trail (one read-only function). APPLIED 8 Dec 2026.
      '20271002000000_quotation_trails.sql',
      // Quotations: a deleted PI reopens its quotation (one trigger). APPLIED to production 9 Dec 2026 06:14 IST.
      '20271003000000_quotation_reopens_when_pi_deleted.sql',
      // Pricing > Rates step 3: the owner's rates and 48 taught rows linked (data only). APPLIED to production 9 Dec 2026 09:39 IST.
      '20271004000000_pricing_rates_link_taught_rows.sql',
      // Picture notes: a nullable column and one restated function. APPLIED to production 9 Dec 2026 about 3:30 pm IST after a verified backup.
      '20271005000000_order_submission_picture_notes.sql',
      // Saved price note: one column, two functions, quotation_client_doc restated. APPLIED to production 10 Dec 2026 about 08:15 IST after a verified backup.
      '20271006000000_quotation_price_note.sql',
      // Quotation name: one column, one new function, quotation_list restated. APPLIED to production 11 Dec 2026 about 12:05 IST after a verified backup.
      '20271007000000_quotation_name.sql',
      // Quotation name on the lead: quotation_for_lead restated, read-only. APPLIED to production 11 Dec 2026 about 12:31 IST.
      '20271009000000_quotation_for_lead_name.sql',
      // Quotation name in the price-approval queue: quotation_price_queue restated, read-only. APPLIED to production 11 Dec 2026 about 12:56 IST.
      '20271011000000_quotation_price_queue_name.sql',
      // Announcement files: a new table (existing attachments copied, old columns dropped), policies and functions restated. APPLIED to production 11 Dec 2026 13:11 IST.
      '20271012000000_announcement_attachments.sql',
      // Change a quotation's sales person: one new function. APPLIED to production 12 Dec 2026 about 14:42 IST.
      '20271013000000_quotation_set_owner.sql',
      // Quotations: My quotations is the sales person's own list (two functions restated). APPLIED to production 12 Dec 2026 about 16:20 IST.
      '20271014000000_quotation_my_list_holder_only.sql',
      // Quotation names unique on a lead: one unique index, four functions restated. APPLIED to production 12 Dec 2026.
      '20271015000000_quotation_name_unique_per_lead.sql',
      // Quotations list grouped by lead: quotation_list restated to also return lead_id (one function). APPLIED to production 12 Dec 2026 17:59 IST.
      '20271016000000_quotation_list_lead.sql',
      // Orders: no advance hold on an aligned Order (stuck holds retired), a flag never un-aligns, and withdraw_order_pi_revision (three guards and one decision restated). APPLIED to production 14 Dec 2026 14:21 IST.
      '20271017000000_order_submission_pi_withdraw.sql',
      // Announcements: opening one marks it read and records a view; reads and views deleted 15 days after it is over. One table,
      // one helper, acknowledge_announcement restated. APPLIED to production 14 Dec 2026 15:47 IST.
      '20271018000000_announcement_views.sql',
      // Inventory: the Fabric Library (BOE Standard catalogs, shades, rates for the client). Three tables, a public photo bucket,
      // the protected action inventory.manage_fabrics, inventory_my_access restated with one more key. APPLIED 14 Dec 2026 16:56 IST after a verified backup.
      '20271019000000_fabric_library.sql',
      // Fabric Library: Indoor / Outdoor / Both per catalog (one column, fabric_save_catalog restated). APPLIED 15 Dec 2026 10:42 IST after a verified backup.
      '20271020000000_fabric_indoor_outdoor.sql',
      // Add payment: find the client's money already in the bank (find_bank_money, claim_bank_money; two payment guards
      // let ONE change through, verified -> waiting inside the claim). APPLIED 15 Dec 2026 15:31 IST.
      '20271021000000_add_payment_find_bank_money.sql',
      // Quotations: the discount as a ₹ amount (one column; quotation_save, quotation_value_before_gst, quotation_price_fingerprint,
      // quotation_price_check and quotation_client_doc restated). APPLIED 15 Dec 2026 16:04 IST after a verified backup.
      '20271022000000_quotation_discount_amount.sql',
      // Inventory: Fabric Stock, the stock fabrics copied from the Base44 ERP (two read-only tables: items and the sync log). APPLIED 16 Dec 2026 06:23 IST after a verified backup.
      '20271024000000_fabric_stock.sql',
      // Order page: "Already in the bank" (find_order_bank_money, claim_order_bank_money; the PI doors restated
      // on shared internal parts, same behaviour). APPLIED 16 Dec 2026 08:50 IST.
      '20271025000000_order_find_bank_money.sql',
      // Draft Orders (ClickUp): the products of each order saved once from its Excel (two closed tables, two server-only functions); nothing existing touched.
      '20271026000000_clickup_order_sheets.sql',
      // Orders: the Dispatch plan (two actions, one enum value, three closed tables, five functions); nothing existing touched.
      '20271027000000_dispatch_plan.sql',
      // Dispatch plan, piece 2: dispatch_plan_for_you replaced (two reminder keys added); nothing else touched.
      '20271028000000_dispatch_plan_reminders.sql',
      // Dispatch plan, piece 3: dispatch_plan_sales added (read-only, planners only); nothing else touched.
      '20271029000000_dispatch_plan_fair_share.sql',
      // Take back a returned PI: submit_pi_for_review_internal replaced (approver may submit a returned PI below the advance); nothing else touched.
      '20271030000000_pi_take_back_from_sales.sql',
      // Dispatch plan: dispatch_plan_find_orders added (read-only, planners only); nothing else touched.
      '20271031000000_dispatch_plan_find_orders.sql',
      // Owner sends a draft PI on without payment: submit_pi_for_review_internal replaced (owner may submit a draft below the advance); nothing else touched.
      '20271032000000_pi_draft_without_payment.sql',
      // Sales performance: one deny-by-default action and sales_performance_read added (read-only, admins and holders only); nothing else touched.
      '20271033000000_sales_performance.sql',
      // Hiring resume bank: a new module with its own six tables, bucket and functions; nothing existing touched.
      '20271034000000_hiring_resume_bank.sql',
      // Hiring stages: adds stage columns, one event kind and set_hiring_stage, replaces hiring_candidate_list; nothing outside Hiring touched.
      '20271035000000_hiring_stages.sql',
      // Hiring openings: two new tables, two columns and three event kinds on Hiring tables, three functions, hiring_candidate_list replaced; nothing outside Hiring touched.
      '20271036000000_hiring_openings.sql',
      // Hiring interviews: four new Hiring tables, one event kind, Hiring functions and the hiring-files read rule; nothing outside Hiring touched.
      '20271037000000_hiring_interviews.sql',
      // Hiring offers: five columns and one event kind on Hiring tables, one Hiring function; nothing outside Hiring touched.
      '20271038000000_hiring_offers.sql',
      // PI change chain: two Orders functions replaced (the handoff trigger function and the change list); no table, grant or trigger touched.
      '20271039000000_order_pi_change_chain.sql',
      // Sales, no WhatsApp lead is missed: two closed tables (kept deliveries, hidden numbers), seven new functions; the capture is not replaced.
      '20271040000000_sales_whatsapp_safety.sql',
      // Hiring AI reader: one column on hiring_candidates, three on hiring_candidate_openings, one event kind, one Hiring function.
      '20271041000000_hiring_ai_reader.sql',
      // Quotations: fabric per area from our stock or anywhere else (quotation_line_choices_ok re-created, same signature and grants: sources stock and other, a ref on stock only; no table or row changes).
      '20271042000000_quotation_choices_stock_other.sql',
      // Orders: where each fabric / finish choice comes from (order_submission_fabric_finish_check_finish re-created, same signature, no grants; optional source, code, supplier, ref; no table or row changes).
      '20271043000000_order_submission_fabric_finish_sources.sql',
      // Incentives owner tools: one closed table (incentive_owner_docs, created empty), one internal lock and two doors, one new protected action seeded for the owner's account only; no existing table or function changed.
      '20271044000000_incentive_owner_tools.sql',
      // Incentives owner tools: the owner's figures on a structure page (two columns and a shape check on incentive_owner_docs, created empty; one internal helper; one write door behind the same lock; incentive_owner_doc_read re-created, same signature and grants, now returning the saved figures; no row changes).
      '20271045000000_incentive_owner_figures.sql',
      // Incentives owner tools: share a structure page with its one person (two columns, a check and a unique index on incentive_owner_docs, all empty; incentive_owner_docs_list re-created, same grants; three new doors; nothing shared; no row changes).
      '20271046000000_incentive_owner_share.sql',
      // Page speed: for_you_bundle() re-issued with two more parts (hiring rounds, Dispatch plan), same signature, still security invoker. No table or data change.
      '20271047000000_for_you_bundle_hiring_dispatch.sql',
      // A deleted quotation's pictures: quotation_pictures_unused(paths), service role only, for /api/quotations/delete. No table or data change.
      '20271048000000_quotation_pictures_unused.sql',
      // Storage: the quotation_images_delete policy dropped, so no browser deletes of quotation pictures. No table or data change.
      '20271049000000_quotation_images_no_client_delete.sql',
      // Hiring: two text columns on hiring_candidates, save_hiring_assessment, hiring_candidate_list replaced so search reads them; nothing outside Hiring touched.
      '20271050000000_hiring_assessment.sql',
      // The Incentives module renamed to My Role & Pay: two name values updated (app_modules, permission_modules).
      '20271051000000_incentives_module_rename.sql',
      // Sales: move_sales_lead re-issued, a move to Negotiation asks for the value only. One function, no table or data change.
      '20271052000000_sales_negotiation_value_only.sql',
      '20271053000000_picture_credit_press_detail.sql',
      // Quotations: files. A private bucket, one column on quotation_lines, the closed table quotation_documents with three functions, quotation_save re-issued. No existing row changes.
      '20271054000000_quotation_files.sql',
      // The files of a quotation, seen from its PI and Order. Two read functions and one storage SELECT policy. No table or row changes.
      '20271055000000_quotation_files_on_pi.sql',
      // Orders by pod: read rules, and one trigger that stops a senior paying onto a junior's record.
      '20271056000000_orders_by_pod.sql',
      // My Role & Pay: the Sales pods board, one read and one save over the applied pod doors. Functions only.
      '20271057000000_sales_pods_board.sql',
      // Image Editor: Hotel Catalog picture prompt (one new nullable text column on hotel_catalog_pictures with a length check; no row changes). APPLIED 2026-12-24.
      '20271058000000_hotel_catalog_picture_prompt.sql',
      // Incentives, final offers (1 of 2): two notification types, nothing else.
      '20271059000000_incentive_offer_notification_types.sql',
      // Incentives, final offers (2 of 2): one closed, unchangeable table of locked versions (the pages already shared are copied in as version 0), five new doors, incentive_my_offer and for_you_bundle re-created with the same grants. No existing row changed.
      '20271060000000_incentive_final_offer.sql',
      // Image Editor: one switch per section. Four permission actions and a copy of what people hold today. New rows only; no table, function or existing row changes.
      '20271061000000_image_editor_sections.sql',
      // Inventory and Quotations: one switch per section. Five permission actions, a copy of what people hold today, module_section_open(), and the two modules' doors and row rules narrowed to it. No Finance or Orders object.
      '20271062000000_inventory_quotations_sections.sql',
      // a page of blocks no longer carries the senior rule set: two functions replaced, no table or data
      '20271063000000_incentive_offer_blocks_no_rules.sql',
      // Order Management: one switch per section. Three permission actions, a copy of what people hold today, and the doors and row rules of Orders and PIs narrowed from module entry to the section. finance_payment_allocations keeps its rule, narrowed the same way.
      '20271064000000_orders_sections.sql',
      // Finance: one switch per section. Six permission actions, a copy of what people hold today, and the doors and row rules narrowed from module entry to the section.
      '20271065000000_finance_sections.sql',
      // Hotel Catalog: three columns for the client's catalogue, the one-row master list, and the private bucket takes PDF. No finance or order object.
      '20271066000000_hotel_catalog_master_catalogue.sql',
      // Client fabric and finish approvals: new tables and functions only, plus one column on order_approval_events.
      '20271067000000_order_finish_approvals.sql',
      // Follow-ups: one nullable details column on follow_up_items. No finance or order object.
      '20271068000000_follow_up_details.sql',
      // Powder coat finish type: one nullable column on finish_standards and two finish functions. No finance or order object.
      '20271069000000_finish_type.sql',
      // The rounds of the client's approvals: nullable columns on order_finish_items / _events and the order_finish_* functions. No finance object.
      '20271070000000_order_finish_rounds.sql',
      '20271071000000_attendance_issue_decisions.sql',
      // Hotel Catalog categories (two new tables) and a Business hotel collection with no Resort one. No finance object.
      '20271072000000_hotel_catalog_categories.sql',
      '20271073000000_hotel_catalog_business_from_photos.sql',
      // Fabric Library: rub count, weight, width, weave and care per catalog (five columns, fabric_save_catalog restated). APPLIED 27 Dec 2026 after a verified backup.
      '20271074000000_fabric_catalog_specs.sql',
      // Fabric vendor prices: three owner-only tables, two lowest-rate columns, a rate guard. No finance or order object.
      '20271075000000_fabric_vendor_prices.sql',
      // One fabric priced on its own: three columns on the private price table, one owner function. No finance or order object.
      '20271076000000_fabric_vendor_own_pricing.sql',
      // Inventory is shown as Stock & Materials: two name rows. No finance or order object.
      '20271077000000_rename_inventory_module.sql',
      // MRP and allowed discount of a stock fabric: one new table, one function. No finance or order object.
      '20271078000000_fabric_stock_prices.sql',
      // The Finishes photo bucket stops being public: one storage flag. No finance or order object.
      '20271079000000_finish_pictures_private.sql',
      // NOT APPLIED. Portfolio step 1: two new tables and a private bucket.
      '20271080000000_portfolio_projects.sql',
      // NOT APPLIED. Hiring: two more reject reasons, the note on the list, old Other notes re-filed.
      '20271081000000_hiring_reject_reasons.sql',
      // NOT APPLIED. Portfolio: one column, added to website.
      '20271082000000_portfolio_on_website.sql',
      // NOT APPLIED. Fabric Library: verification and who added each catalog.
      '20271083000000_fabric_verification.sql',
      // NOT APPLIED. Fabric Library: the owner types a purchase price on a catalog page.
      '20271084000000_fabric_catalog_purchase_price.sql',
      // APPLIED 29 Dec 2026. Fabric Library: Martindale and care no longer mandatory (fabric_save_catalog restated; function only).
      '20271085000000_fabric_specs_optional.sql',
      // APPLIED 29 Dec 2026. Orders: packaging per product (BCF or carton).
      '20271086000000_order_packaging.sql',
      // APPLIED 29 Dec 2026. Orders: the client sends a material themselves.
      '20271087000000_order_finish_client_supplies.sql',
      // APPLIED 29 Dec 2026. Orders: add changes to a revised PI that still waits (one new function).
      '20271088000000_order_pi_add_changes_to_waiting_revision.sql',
      // 20271089000000 (withdraw a revised PI while a later one waits) re-emits withdraw_order_pi_revision() only.
      '20271089000000_order_submission_pi_withdraw_while_later_waits.sql',
      // 20271090000000 (fabric the client sends): one new read function; three read functions also answer it.
      '20271090000000_order_client_fabric.sql',
      // 20271091000000 (Catalog Manager): five new tables and a private bucket. No finance or order object.
      '20271091000000_catalog_manager.sql',
      // 20271092000000 (Hotel Catalog into the Catalog Manager): permission rows and catalog_manager_can. No finance or order object.
      '20271092000000_hotel_catalog_in_catalog_manager.sql',
      // 20271093000000 (fabric the client has not chosen yet): five finish-approval functions re-created. No finance or order object.
      '20271093000000_order_finish_client_fabric_not_chosen.sql',
      // 20271094000000 (Catalog Manager, tables): one new column on catalog_products and a wider check on catalog_photos. No finance or order object.
      '20271094000000_catalog_manager_tables.sql',
      // 20271095000000 (export orders in dollars): two rate columns; a payment on a dollar PI counts at its dollars. order_linked_payment_total keeps its reader check.
      '20271095000000_order_submission_usd_rate.sql',
      // 20271096000000 (Pricing learns answered quotations): one new internal function and two read-only pricing functions re-created. No finance or order object.
      '20271096000000_pricing_learns_answered_quotations.sql',
      // 20271097000000 (PI exception alert): one notification trigger on the PI activity log. No finance object, amount or grant.
      '20271097000000_order_submission_exception_request_notice.sql',
      // 20271098000000 (Repairs): four new tables, their functions and a private bucket. No finance or order object is changed.
      '20271098000000_repairs.sql',
      // 20271099000000 (the other PI alerts): that notification trigger, replaced by one for every PI alert. No finance object, amount or grant.
      '20271099000000_order_submission_activity_notices.sql',
      // 20271100000000 (Pricing reads new photos by itself): two closed tables and four server-only functions; pricing_photo_queue gains two keys. No finance or order object.
      '20271100000000_pricing_photo_auto_read.sql',
      // 20271101000000 (that reading never ran): its four server-only functions again, each update with a where. No finance or order object.
      '20271101000000_pricing_photo_auto_where.sql',
      // 20271102000000 (salary advances): one server-only table, one column on payroll adjustments and three server-only functions. No finance or order object.
      '20271102000000_salary_advances.sql',
      // 20271103000000 (Needs you now): nine Sales lead functions, five new and four replaced. No table, and no finance or order object.
      '20271103000000_sales_needs_you_now.sql',
      // 20271105000000 (settling an advance): one server-only history table and two server-only functions. No finance or order object.
      '20271105000000_salary_advance_settlement.sql',
      // 20271106000000 (simple task screen): one protected Task Management action, one table (task_reads) and its one function. No finance or order object.
      '20271106000000_simple_task_screen.sql',
      // 20271107000000 (what AI reads in a lead): one server-only Sales table, three functions, three triggers on the lead tables, and two Sales functions replaced. No finance or order object.
      '20271107000000_sales_lead_reads.sql',
      // 20271108000000 (simple task screen, step 2): tasks.order_number, one function that gives an unopened task to somebody else, the one exception for it in tasks_enforce_review_path(), and new-task alerts reaching a phone. No finance or order object.
      '20271108000000_simple_task_screen_step_2.sql',
      // 20271109000000 (messages between two people): one table, its functions and policies, one private file bucket, one protected Task Management action, one alert type. No finance or order object.
      '20271109000000_direct_messages.sql',
      // 20271110000000 (the Lead Board's Size filter): one internal read-only function, and two read-only Sales functions with one more parameter. Nothing of finance.
      '20271110000000_sales_board_size_filter.sql',
      // 20271111000000 (the same Size filter on Lead Master): one read-only Sales function with one more parameter. Nothing of finance.
      '20271111000000_sales_lead_master_size_filter.sql',
      // 20271112000000 (the Operations screen): one protected Task Management action granted to nobody, messages_open_for() accepting it too, and a function that marks my own task as unread. No finance or order object.
      '20271112000000_operations_screen.sql',
      // 20271113000000 (the company WhatsApp chat beside each lead): one Sales table for the service role only, its functions, and the lead row and lead record with one more field each. Nothing of finance.
      '20271113000000_sales_lead_chat.sql',
    ])
    // 115, 116, 20261105000000 and 20270921000000 are deliberately absent: all have been
    // pushed, so they belong in FROZEN and not here. 2026101500 and 2026101600
    // are therefore NOT in the guard below.
    for (const [file] of FROZEN) {
      assert.ok(file.slice(-70).slice(0, 14) <= '20261008000000'
        || !/2026100900|2026101000|2026101100|2026101200|2026101300|2026101400/.test(file),
        `${file} is unapplied and must not be pinned as frozen`)
    }
  })
})

describe('the executable suite exists and covers the whole matrix', () => {
  test('it runs the same file twice — before the fix and after it', () => {
    assert.ok(runner.includes('BEFORE: the exposures, demonstrated'))
    assert.ok(runner.includes('AFTER: the same matrix, now required to hold'))
    assert.ok(suite.includes("to_regprocedure('public.can_view_order_as_actor(uuid)') is not null"),
      'the file must detect for itself which phase it is in')
  })

  test('it applies all three unapplied migrations, in order', () => {
    const order = ['20261004000000', '20261005000000', '20261006000000']
      .map(m => runner.indexOf(m))
    assert.ok(order.every(i => i > 0), 'all three must be applied by the runner')
    assert.deepEqual(order, [...order].sort((a, b) => a - b), 'and in ascending order')
  })

  test('every case A–P is asserted', () => {
    for (const letter of 'ABCDEFGHIJKLMNOP') {
      assert.ok(new RegExp(`% ${letter} pass|AFTER  ${letter} pass|% ${letter} FAILED|AFTER  ${letter} FAILED`)
        .test(suite), `case ${letter} must be asserted in ${SUITE}`)
    }
  })

  test('the BEFORE phase requires the exposures to actually reproduce', () => {
    // A test that only checks the fixed state cannot tell a fix from a fixture
    // that never exercised the bug.
    assert.ok(suite.includes('BEFORE G: the exposure did not reproduce'))
    assert.ok(suite.includes('BEFORE L: the exposure did not reproduce'))
  })

  test('the schema carries the pre-correction definitions, so BEFORE is real', () => {
    assert.ok(schema.includes('THE TWO DEFECTIVE DEFINITIONS, AS THEY ARE IN THE APPLIED SCHEMA'))
    assert.ok(schema.includes('exists (select 1 from public.orders o where o.id = a.order_id)'))
  })

  test('the schema is a test fixture and says so', () => {
    assert.ok(schema.includes('must never be added to supabase/migrations'))
  })

  test('both SQL files leave nothing behind', () => {
    assert.ok(suite.trimEnd().endsWith('rollback;'))
    assert.ok(runner.includes('drop database'))
  })
})
