/**
 * Sales Incentives, piece 2: the module's registration, its tables and the doors to them.
 *
 *   npx tsx --test src/lib/incentive/foundation.test.ts
 *
 * THESE ARE SOURCE-PINNED CHECKS. They hold the shape of the two migrations and of the registry together so a
 * careless edit fails the build; they do not run the SQL. What the doors actually do, and whom they refuse, is
 * proven by the executed rehearsal (supabase/tests/incentives_rehearsal_footer.sql, see the dossier) against the
 * real schema in a transaction that is rolled back.
 */

import { test, describe } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'

import { INCENTIVE_ORDER_FACT_COLUMNS, clientTypeIdFor } from './orderFacts'
import { ACTION_DEPENDENCIES, PROTECTED_ACTIONS } from '../permissions/levels'
import { MODULE_ENFORCEMENT } from '../permissions/enforcement'
import { ENGINE_GATED_MODULE_KEYS } from '../permissions/moduleVisibility'
import { getRegisteredModule } from '../permissions/registry'
import '../permissions/modules'

const MIGRATIONS = join(process.cwd(), 'supabase', 'migrations')
const FOUNDATION = '20270831000000_incentives_foundation.sql'
const ORDERS = '20270831000100_incentives_orders_and_facts.sql'
const read = (name: string) => readFileSync(join(MIGRATIONS, name), 'utf8').replace(/\r/g, '')
const foundation = read(FOUNDATION)
const orders = read(ORDERS)
const both = foundation + '\n' + orders

/** The text of each `create [or replace] function public.NAME(` up to the next one. */
function functionBlocks(sql: string): Array<{ name: string; text: string }> {
  const parts = sql.split(/\ncreate (?:or replace )?function public\./)
  return parts.slice(1).map(p => ({ name: p.slice(0, p.indexOf('(')), text: p }))
}

describe('the two migrations', () => {
  test('exist, in order and next to each other', () => {
    const all = readdirSync(MIGRATIONS).sort()
    const at = all.indexOf(FOUNDATION)
    assert.ok(at > -1, 'part 1 must exist')
    assert.equal(all[at + 1], ORDERS, 'part 2 must follow part 1 with nothing between')
  })

  test('every incentive table is closed to client roles: RLS on, everything revoked, no policy', () => {
    const tables = [...both.matchAll(/create table public\.(incentive_[a-z_]+)/g)].map(m => m[1])
    assert.deepEqual(tables.sort(), [
      'incentive_audit', 'incentive_custom_targets', 'incentive_order_notes', 'incentive_pod_members',
      'incentive_pods', 'incentive_profiles', 'incentive_rule_versions',
    ])
    for (const t of tables) {
      assert.match(both, new RegExp(`alter table public\\.${t}\\s+enable row level security`), `${t}: RLS on`)
      assert.match(both, new RegExp(`revoke all on public\\.${t}\\s+from anon, authenticated`), `${t}: client roles revoked`)
    }
    assert.ok(!/create policy/i.test(both), 'no policy: the functions are the only door')
  })

  test('money is whole paise in every table: no numeric, float or money column', () => {
    for (const block of both.split('create table ').slice(1)) {
      const body = block.slice(0, block.indexOf('\n);')).replace(/--[^\n]*/g, '')
      assert.ok(!/\b(numeric|float|double precision|real|money)\b/i.test(body), `a table has a fractional money column: ${body.slice(0, 60)}`)
    }
    assert.ok(/amount_paise\s+bigint/.test(foundation))
    assert.ok(/short_payment_paise\s+bigint/.test(orders))
  })

  test('every security definer function pins its search_path', () => {
    // A function's head is everything before its body: the text up to "as $".
    const head = (text: string) => text.slice(0, text.search(/\bas \$/))
    const definers = functionBlocks(both).filter(b => /security definer/.test(head(b.text)))
    assert.equal(definers.length, 13, 'nine in part 1 (four helpers, four management doors, one read) and four in part 2')
    for (const b of definers) assert.match(head(b.text), /set search_path = public, pg_temp/, `${b.name} must pin search_path`)
  })

  test('doors are open to signed-in users only; helpers to nobody; nothing to anon', () => {
    const doors = [
      'incentive_profile_save', 'incentive_custom_target_save', 'incentive_pod_save', 'incentive_rule_version_add',
      'incentive_config_read', 'incentive_order_note_save', 'incentive_order_note_decide', 'incentive_order_facts',
    ]
    for (const d of doors) {
      assert.match(both, new RegExp(`grant execute on function public\\.${d}\\([^)]*\\)\\s+to authenticated`), `${d}: granted to authenticated`)
      assert.match(both, new RegExp(`revoke all on function public\\.${d}\\([^)]*\\)\\s+from public, anon`), `${d}: revoked from public and anon`)
    }
    const helpers = [
      'incentive_month_ok', 'incentive_forbid_change', 'incentive_assert_entry', 'incentive_assert_action',
      'incentive_log', 'incentive_people_in_scope', 'incentive_first_advance',
    ]
    for (const h of helpers) {
      assert.match(both, new RegExp(`revoke all on function public\\.${h}\\([^)]*\\)\\s+from public, (anon, )?authenticated`), `${h}: closed to clients`)
    }
    assert.ok(!/grant\s+execute[^;]*\bto\b[^;]*\banon\b/i.test(both), 'nothing is granted to anon')
  })

  test('EXPLICIT GRANTS ONLY: no permission is seeded to anybody, and no door asks for the administrator role', () => {
    assert.ok(!/insert into public\.role_permissions/i.test(both), 'no role grant')
    assert.ok(!/insert into public\.employee_permission_overrides/i.test(both), 'no person grant')
    assert.ok(/actor_has_permission\(/.test(both))
    assert.ok(!/actor_has_module_permission\(/.test(both), 'that helper has an administrator branch; these doors must not')
    assert.ok(!/role\s*=\s*'admin'/.test(both.replace(/--[^\n]*/g, '')), 'no door looks at users.role')
  })

  test('the real scheme is never loaded by a migration: the rule table starts empty', () => {
    // The only insert is the one INSIDE the door a person calls; a seed row would sit outside any function.
    const inserts = both.match(/insert into public\.incentive_rule_versions/gi) ?? []
    assert.equal(inserts.length, 1, 'exactly one insert into the rule table')
    const door = functionBlocks(foundation).find(b => b.name === 'incentive_rule_version_add')
    assert.ok(door && /insert into public\.incentive_rule_versions/i.test(door.text), 'and it is in incentive_rule_version_add')
    assert.match(foundation, /the rule table must start empty/)
  })

  test('the module row is hidden and every permission defaults to off', () => {
    assert.match(foundation, /'incentives', 'Incentives'[^;]*'hidden'/)
    assert.match(foundation, /select pm\.id, pa\.id, false/)
  })

  test('history cannot be rewritten: audit and rule versions are append only', () => {
    assert.match(foundation, /incentive_audit_append_only before update or delete/)
    assert.match(foundation, /incentive_rule_versions_append_only before update or delete/)
  })
})

describe('the rules of the doors, pinned in the source', () => {
  test('nobody approves their own sale, a filed note is locked, short payment is the approver\'s', () => {
    assert.match(orders, /INCENTIVE_OWN_SALE/)
    assert.match(orders, /INCENTIVE_NOTE_LOCKED/)
    assert.match(orders, /INCENTIVE_SHORT_PAYMENT_APPROVER_ONLY/)
    assert.match(orders, /INCENTIVE_NOT_YOUR_ORDER/)
  })

  test('the first advance is Finance\'s own "verified", active allocations to the Order, never test payments', () => {
    const first = functionBlocks(orders).find(b => b.name === 'incentive_first_advance')
    assert.ok(first)
    assert.match(first.text, /finance_payment_status_is_verified\(f\.status\)/)
    assert.match(first.text, /a\.status = 'active'/)
    assert.match(first.text, /is_test_data/)
    assert.match(first.text, /min\(f\.payment_date\)/)
  })

  test('the value is the Orders "Product Value" rule, and the commission reads all four named PI figures', () => {
    const reader = functionBlocks(orders).find(b => b.name === 'incentive_order_facts')
    assert.ok(reader)
    assert.match(reader.text, /s\.subtotal_after_discount/)
    assert.match(reader.text, /round\(s\.grand_total \* 100\) = round\(o\.total_value \* 100\)/)
    assert.match(reader.text, /o\.total_product_value/)
    for (const figure of ['gross_product_amount', 'subtotal_after_discount', 'total_before_gst', 'grand_total']) {
      assert.ok(reader.text.includes(`when '${figure}'`), `commission percent of ${figure}`)
    }
    assert.match(reader.text, /to_char\(coalesce\(fa\.first_advance, o\.confirm_date\), 'YYYY-MM'\)/)
    assert.match(reader.text, /coalesce\(o\.is_test_data, false\) = false/)
  })

  test('the reader is the only place that works out the sale\'s month and the commission', () => {
    assert.ok(!/middleman_commission_percent/.test(foundation), 'part 1 knows nothing about commission')
  })
})

describe('the reader contract with TypeScript', () => {
  test('the SQL column list equals INCENTIVE_ORDER_FACT_COLUMNS, in order', () => {
    const reader = functionBlocks(orders).find(b => b.name === 'incentive_order_facts')
    assert.ok(reader)
    const at = reader.text.indexOf('returns table (')
    const body = reader.text.slice(at + 'returns table ('.length, reader.text.indexOf('\n)', at))
    const names = body.split('\n').map(l => /^\s{2}([a-z_]+)\s/.exec(l)?.[1]).filter((n): n is string => !!n)
    assert.deepEqual(names, [...INCENTIVE_ORDER_FACT_COLUMNS])
  })

  test('the client type id is the kind and new/repeat, as the approval step composes it', () => {
    assert.equal(clientTypeIdFor({ client_kind: 'zz', is_repeat: false }), 'zz_new')
    assert.equal(clientTypeIdFor({ client_kind: 'zz', is_repeat: true }), 'zz_repeat')
    assert.equal(clientTypeIdFor({ client_kind: null, is_repeat: true }), null)
    assert.match(orders, /v_n\.client_kind \|\| '_' \|\| v_repeat/)
    assert.match(orders, /case when v_o\.lead_source = 'repeat_customer' then 'repeat' else 'new' end/)
  })
})

describe('the registry matches the migration', () => {
  const ACTIONS = ['view', 'edit', 'view_all', 'manage', 'approve_incentives']

  test('five actions, the same in the registry and the migration', () => {
    const mod = getRegisteredModule('incentives')
    assert.ok(mod, 'registered')
    assert.deepEqual(mod.actions.map(a => a.actionKey), ACTIONS)
    const inSql = /pa\.action_key in \(([^)]*)\)/.exec(foundation)?.[1]
    assert.ok(inSql)
    assert.deepEqual([...inSql.matchAll(/'([a-z_]+)'/g)].map(m => m[1]), ACTIONS)
  })

  test('view_all, manage and approve_incentives are protected; view and edit are not', () => {
    for (const a of ['view_all', 'manage', 'approve_incentives']) assert.ok(PROTECTED_ACTIONS.has(a), `${a} protected`)
    for (const a of ['view', 'edit']) assert.ok(!PROTECTED_ACTIONS.has(a), `${a} is a standard action`)
  })

  test('approving needs sight of everything', () => {
    assert.equal(ACTION_DEPENDENCIES.approve_incentives, 'view_all')
  })

  test('engine-gated, and claimed as enforced in the database', () => {
    assert.ok((ENGINE_GATED_MODULE_KEYS as readonly string[]).includes('incentives'))
    assert.equal(MODULE_ENFORCEMENT.incentives?.state, 'enforced')
  })
})
