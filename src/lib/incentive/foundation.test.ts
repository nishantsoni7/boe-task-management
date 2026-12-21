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
// The reader was recreated by piece 3b (its result grew by the senior's answer): its CURRENT definition is there.
const APPROVALS = '20270901000000_incentives_approvals_and_help.sql'
const approvals = read(APPROVALS)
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
    assert.equal(definers.length, 17, 'nine in part 1 (four helpers, four management doors, one read) and eight in part 2 (two doors, the reader, five internal helpers)')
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
      'incentive_order_values', 'incentive_rules_for', 'incentive_assert_client_type', 'incentive_assert_assist',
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
    const values = functionBlocks(orders).find(b => b.name === 'incentive_order_values')
    assert.ok(values)
    assert.match(values.text, /s\.subtotal_after_discount/)
    assert.match(values.text, /round\(s\.grand_total \* 100\) = round\(o\.total_value \* 100\)/)
    assert.match(values.text, /o\.total_product_value/)
    for (const figure of ['gross_product_amount', 'subtotal_after_discount', 'total_before_gst', 'grand_total']) {
      assert.ok(values.text.includes(`when '${figure}'`), `commission percent of ${figure}`)
    }
    const reader = functionBlocks(orders).find(b => b.name === 'incentive_order_facts')
    assert.ok(reader)
    assert.match(reader.text, /to_char\(coalesce\(fa\.first_advance, o\.confirm_date\), 'YYYY-MM'\)/)
    assert.match(reader.text, /coalesce\(o\.is_test_data, false\) = false/)
  })

  test('the value and the commission are worked out in ONE place, read by the reader and by the approver\'s door', () => {
    assert.ok(!/middleman_commission_percent/.test(foundation), 'part 1 knows nothing about commission')
    const holders = functionBlocks(orders).filter(b => /middleman_commission_percent/.test(b.text)).map(b => b.name)
    assert.deepEqual(holders, ['incentive_order_values'])
    for (const name of ['incentive_order_facts', 'incentive_order_note_decide']) {
      const block = functionBlocks(orders).find(b => b.name === name)
      assert.ok(block && /incentive_order_values\(/.test(block.text), `${name} reads incentive_order_values`)
    }
  })

  test('COMMISSION: the components reach only people who may read the PI\'s commission (Orders\' own rule) or hold view_all', () => {
    const reader = functionBlocks(orders).find(b => b.name === 'incentive_order_facts')
    assert.ok(reader)
    assert.match(reader.text, /v_all or public\.can_read_order_submission_commission\(o\.source_order_submission_id\)/)
    assert.match(reader.text, /case when k\.can and v\.product_value is not null then round\(v\.product_value \* 100\)::bigint end/)
    assert.match(reader.text, /case when k\.can then round\(coalesce\(v\.commission, 0\) \* 100\)::bigint end/)
    assert.match(reader.text, /case when k\.can then v\.commission_state end/)
  })

  test('the month is FIXED at approval and released on return; the reader returns the fixed month and flags drift', () => {
    assert.match(orders, /sales_month\s+text check/)
    assert.match(orders, /constraint incentive_order_notes_month_when_approved/)
    const decide = functionBlocks(orders).find(b => b.name === 'incentive_order_note_decide')
    assert.ok(decide)
    assert.match(decide.text, /sales_month\s+= case when v_status = 'approved' then v_month end/)
    assert.match(decide.text, /sales_month_source = case when v_status = 'approved' then v_src end/)
    const reader = functionBlocks(orders).find(b => b.name === 'incentive_order_facts')
    assert.ok(reader)
    assert.match(reader.text, /coalesce\(n\.sales_month, to_char\(coalesce\(fa\.first_advance, o\.confirm_date\), 'YYYY-MM'\)\) as sales_month/)
    assert.match(reader.text, /and m\.sales_month = p_month/)
    assert.match(reader.text, /m\.live_month is distinct from n\.sales_month/)
  })

  test('approval FIXES what it vouches for: new/repeat is resolved, the value must be known, the client type must exist', () => {
    const decide = functionBlocks(orders).find(b => b.name === 'incentive_order_note_decide')
    assert.ok(decide)
    assert.match(decide.text, /client_repeat\s+= case when v_status = 'approved' then v_repeat else client_repeat end/)
    assert.match(decide.text, /INCENTIVE_NO_VALUE/)
    assert.match(decide.text, /v_val\.commission_state = 'incomplete'/)
    assert.match(decide.text, /INCENTIVE_COMMISSION_INCOMPLETE/)
    assert.match(decide.text, /incentive_assert_client_type\(v_month, v_n\.client_kind, v_repeat\)/)
    // an approver's change to an approved note is held to the same type check, in its fixed month
    const save = functionBlocks(orders).find(b => b.name === 'incentive_order_note_save')
    assert.ok(save)
    assert.match(save.text, /incentive_assert_client_type\(v_n\.sales_month, v_kind, v_repeat\)/)
  })

  test('HELP is for a junior of a pod, from that pod\'s senior; the named senior cannot approve it', () => {
    const assist = functionBlocks(orders).find(b => b.name === 'incentive_assert_assist')
    assert.ok(assist)
    assert.match(assist.text, /INCENTIVE_ASSIST_SELF/)
    assert.match(assist.text, /j\.role = 'junior'/)
    assert.match(assist.text, /pd\.senior_id = p_senior/)
    assert.match(assist.text, /pd\.effective_from <= p_month/)
    assert.match(assist.text, /INCENTIVE_ASSIST_NOT_IN_POD/)
    for (const name of ['incentive_order_note_save', 'incentive_order_note_decide']) {
      const block = functionBlocks(orders).find(b => b.name === name)
      assert.ok(block && /incentive_assert_assist\(/.test(block.text), `${name} checks the help`)
    }
    const decide = functionBlocks(orders).find(b => b.name === 'incentive_order_note_decide')
    assert.ok(decide)
    assert.match(decide.text, /INCENTIVE_ASSIST_OWN/)
  })

  test('an approver who is the Order\'s own salesperson acts as the salesperson; two first saves cannot race', () => {
    const save = functionBlocks(orders).find(b => b.name === 'incentive_order_note_save')
    assert.ok(save)
    assert.match(save.text, /v_as_approver := v_approver and v_o\.assigned_to is distinct from v_actor/)
    assert.ok(!/if v_approver then/.test(save.text), 'the approver branch is v_as_approver')
    for (const name of ['incentive_order_note_save', 'incentive_order_note_decide']) {
      const block = functionBlocks(orders).find(b => b.name === name)
      assert.ok(block && /pg_advisory_xact_lock\(hashtext\('incentive_note:'/.test(block.text), `${name} serialises on the Order`)
    }
  })

  test('a plain viewer gets a SLICE of the rules, never another structure\'s caps or a higher tenure year', () => {
    const config = functionBlocks(foundation).find(b => b.name === 'incentive_config_read')
    assert.ok(config)
    assert.match(config.text, /if not v_all and v_payload is not null then/)
    assert.match(config.text, /s\.key = any\(v_structs\)/)
    assert.match(config.text, /'rules_complete', v_all/)
    assert.match(config.text, /least\(coalesce\(\(v_payload ->> 'maxTenureYear'\)::int, 1\), v_years \+ 1\)/)
  })
})

describe('the reader contract with TypeScript', () => {
  test("the SQL column list (the reader's current definition) equals INCENTIVE_ORDER_FACT_COLUMNS, in order", () => {
    const reader = functionBlocks(approvals).find(b => b.name === 'incentive_order_facts')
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
    assert.match(orders, /p_kind \|\| '_' \|\| p_repeat/)
    assert.match(orders, /case when v_o\.lead_source = 'repeat_customer' then 'repeat' else 'new' end/)
  })
})

describe('the registry matches the migration', () => {
  const ACTIONS = ['view', 'edit', 'view_all', 'manage', 'approve_incentives']

  test('five actions in the migration, the same in the registry (plus owner_tools, pinned in ownerTools.test.ts)', () => {
    const mod = getRegisteredModule('incentives')
    assert.ok(mod, 'registered')
    // the five of the foundation migration, then the owner's tools (20271044000000, its own test file)
    assert.deepEqual(mod.actions.map(a => a.actionKey), [...ACTIONS, 'owner_tools'])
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
