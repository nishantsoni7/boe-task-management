/**
 * Shadow-mode punches: reading a stored Minop delivery into de-duplicated
 * punch rows, and the guarantees around it. Pure logic plus source pins — no
 * database is touched.
 *
 * Run:
 *   npx tsx --test src/lib/minop/punches.test.ts
 */

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import {
  MINOP_DEVICE_UTC_OFFSET_MINUTES,
  deviceTimeToUtcIso,
  extractMinopPunches,
  recordMinopPunches,
} from './punches'
import { summariseUnmapped } from './unmapped'
import { handleMinopPathTokenWebhook } from './pathTokenWebhook'

// Production shape, 2026-10: punchId is a JSON number, the rest are strings.
const real = {
  trans: [{ txnId: '41', dvcId: '1', dvcIP: '127.0.0.2', punchId: 1, txnDateTime: '2026-09-24 15:23:14', mode: '8' }],
}

test('the device clock is read as IST (+05:30) until a test punch proves otherwise', () => {
  assert.equal(MINOP_DEVICE_UTC_OFFSET_MINUTES, 330)
  assert.equal(deviceTimeToUtcIso('2026-09-24 15:23:14'), '2026-09-24T09:53:14.000Z')
})

test('device time across midnight maps to the previous UTC day', () => {
  assert.equal(deviceTimeToUtcIso('2026-10-01 00:10:00'), '2026-09-30T18:40:00.000Z')
})

test('impossible or malformed device times are refused, never rolled over', () => {
  assert.equal(deviceTimeToUtcIso('2026-02-31 10:00:00'), null)
  assert.equal(deviceTimeToUtcIso('2026-09-24 25:00:00'), null)
  assert.equal(deviceTimeToUtcIso('24/09/2026 10:00'), null)
  assert.equal(deviceTimeToUtcIso(''), null)
})

test('a real trans[] punch becomes one row; numeric punchId is stringified', () => {
  assert.deepEqual(extractMinopPunches(real), [{
    dvc_id: '1',
    txn_id: '41',
    minop_user_id: '1',
    punch_local: '2026-09-24 15:23:14',
    punch_at: '2026-09-24T09:53:14.000Z',
    mode: '8',
  }])
})

test('a replay yields identical rows, so the (dvc_id, txn_id) key collapses it', () => {
  assert.deepEqual(extractMinopPunches(real), extractMinopPunches(JSON.parse(JSON.stringify(real))))
})

test('a missing txnId falls back to punchId|txnDateTime so a replay still lands on the same key', () => {
  const { txnId: _txnId, ...noTxn } = real.trans[0]
  void _txnId
  const [row] = extractMinopPunches({ trans: [noTxn] })
  assert.equal(row.txn_id, '1|2026-09-24 15:23:14')
})

test('unreadable entries are skipped, readable ones kept, nothing guessed', () => {
  const rows = extractMinopPunches({
    trans: [null, 'x', { punchId: '', txnDateTime: '2026-09-24 10:00:00' }, { punchId: 5, txnDateTime: 'nope' }, real.trans[0]],
  })
  assert.equal(rows.length, 1)
  assert.equal(rows[0].minop_user_id, '1')
})

test('other shapes and empty deliveries produce no punches', () => {
  assert.deepEqual(extractMinopPunches({ trans: [] }), [])
  assert.deepEqual(extractMinopPunches({ RealTime: { PunchLog: { UserId: '7' } } }), [])
  assert.deepEqual(extractMinopPunches(null), [])
  assert.deepEqual(extractMinopPunches([real]), [])
})

test('recording calls the one RPC with the delivery id; an RPC error or throw never escapes', async () => {
  const calls: { fn: string; args: Record<string, unknown> }[] = []
  await recordMinopPunches({ rpc: async (fn, args) => { calls.push({ fn, args }); return { error: null } } }, 'd-1', real)
  assert.equal(calls.length, 1)
  assert.equal(calls[0].fn, 'minop_record_punches')
  assert.equal(calls[0].args.p_delivery_id, 'd-1')

  await recordMinopPunches({ rpc: async () => ({ error: { message: 'boom' } }) }, 'd-1', real)
  await recordMinopPunches({ rpc: async () => { throw new Error('network') } }, 'd-1', real)
  // No punches -> no call at all.
  const none: unknown[] = []
  await recordMinopPunches({ rpc: async (...a) => { none.push(a); return { error: null } } }, 'd-1', { trans: [] })
  assert.equal(none.length, 0)
})

test('the webhook still acknowledges Minop when recording the punches throws', async () => {
  const TOKEN = '0123456789abcdef'.repeat(4)
  const recorded: string[] = []
  const res = await handleMinopPathTokenWebhook(
    new Request('https://boe.example/x', { method: 'POST', body: JSON.stringify(real) }),
    TOKEN,
    {
      configuredToken: TOKEN,
      insertDelivery: async () => ({ ok: true, id: 'delivery-1' }),
      recordPunches: async id => { recorded.push(id); throw new Error('shadow table down') },
    },
  )
  assert.equal(res.status, 200)
  assert.equal(await res.text(), '{"status":1}')
  assert.deepEqual(recorded, ['delivery-1'])
})

test('punches are not recorded for a delivery that was not stored, or was invalid JSON', async () => {
  const TOKEN = '0123456789abcdef'.repeat(4)
  const recorded: string[] = []
  const deps = (ok: boolean) => ({
    configuredToken: TOKEN,
    insertDelivery: async () => ({ ok, id: ok ? 'd' : undefined }),
    recordPunches: async (id: string) => { recorded.push(id) },
  })
  const post = (body: string) => new Request('https://boe.example/x', { method: 'POST', body })
  assert.equal((await handleMinopPathTokenWebhook(post(JSON.stringify(real)), TOKEN, deps(false))).status, 500)
  assert.equal((await handleMinopPathTokenWebhook(post('not json'), TOKEN, deps(true))).status, 400)
  assert.deepEqual(recorded, [])
})

test('unmapped IDs: mapped ones are excluded, exact-string match, counts and range kept', () => {
  const punches = [
    { minop_user_id: '1', punch_local: '2026-09-24 10:00:00' },
    { minop_user_id: '2', punch_local: '2026-09-24 11:00:00' },
    { minop_user_id: '2', punch_local: '2026-09-25 09:00:00' },
    { minop_user_id: '01', punch_local: '2026-09-26 09:00:00' },
  ]
  const result = summariseUnmapped(punches, new Set(['1']))
  assert.deepEqual(result.map(r => r.minopUserId), ['01', '2'], '"01" is not "1" and newest first')
  const two = result.find(r => r.minopUserId === '2')!
  assert.equal(two.punchCount, 2)
  assert.equal(two.firstPunchLocal, '2026-09-24 11:00:00')
  assert.equal(two.lastPunchLocal, '2026-09-25 09:00:00')
})

test('source pins: punches.ts writes only through minop_record_punches; the migrations never touch attendance or payroll', () => {
  const punches = readFileSync('src/lib/minop/punches.ts', 'utf8')
  assert.deepEqual(punches.match(/\.rpc\([^)]*\)|rpc\('[a-z_]+'/g)?.length ?? 0, 1)
  assert.match(punches, /'minop_record_punches'/)
  assert.doesNotMatch(punches, /attendance_records|payroll_|\.from\(|\.update\(|\.upsert\(|\.delete\(/)

  const sql = readFileSync('supabase/migrations/20270421000000_minop_punches.sql', 'utf8').replace(/--.*$/gm, '')
  assert.doesNotMatch(sql, /attendance_records|payroll_/)
  assert.match(sql, /enable row level security/g)
  assert.match(sql, /revoke all on function public\.minop_record_punches\(uuid, jsonb\) from public, anon, authenticated/)
  assert.match(sql, /set search_path = public, pg_temp/)

  const users = readFileSync('supabase/migrations/20270421000100_users_minop_user_id.sql', 'utf8').replace(/--.*$/gm, '')
  assert.match(users, /create unique index users_minop_user_id_key/)
  assert.doesNotMatch(users, /grant /i)
})

test('the collection-only guard is still on', () => {
  const guard = readFileSync('src/lib/minop/collectionMode.ts', 'utf8')
  assert.match(guard, /export const MINOP_COLLECTION_ONLY = true/)
})
