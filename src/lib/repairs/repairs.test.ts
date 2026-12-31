import { describe, test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { repairCards } from '@/lib/modules/forYouWork'
import { getNotificationMeta } from '@/lib/notificationMeta'
import { istDateOf } from '@/lib/istDate'
import {
  MAX_BYTES, PICTURE_BUCKETS, SKILLS, cityName, fileKind, isLate, listIssues, mayStart, openFor, phoneDigits, readVendor, type Issue, type Waiting,
} from './repairs'

// The migration's own rules are proven by supabase/tests/repairs_assertions.sql, run inside a rolled-back rehearsal.
const sql = readFileSync('supabase/migrations/20271098000000_repairs.sql', 'utf8')

const issue = (over: Partial<Issue>): Issue => ({
  id: 'a', number: 1, order_id: null, old_order_id: null, order_number: '512', project: 'Saffron Courtyard', city: 'Pune',
  product_code: '512-BE0004', product_name: 'Dining chair', ordered_qty: 36, image_path: null, pieces: 5, problem: 'Back leg cracked',
  reported_by: 'u', created_at: '2026-12-27T05:00:00Z', status: 'to_plan', who: null, plan: null, finish_by: null, cost: null,
  approval_due: false, approved_cost: null, version: 0, resolved_at: null, reporter: null, planner: null, vendor: null, ...over,
})

describe('the list', () => {
  const list = [
    issue({ id: 'old', created_at: '2026-12-01T05:00:00Z' }),
    issue({ id: 'mine', created_at: '2026-12-20T05:00:00Z', status: 'approval', city: 'Goa' }),
    issue({ id: 'done1', status: 'resolved', resolved_at: '2026-12-02T05:00:00Z' }),
    issue({ id: 'done2', status: 'resolved', resolved_at: '2026-12-09T05:00:00Z', who: 'team' }),
  ]
  const ids = (tab: 'open' | 'mine' | 'resolved', q = '') => listIssues(list, new Set(['mine']), tab, q).map(i => i.id)

  test('what waits on the reader comes first, then the oldest; resolved shows the newest first', () => {
    assert.deepEqual(ids('open'), ['mine', 'old'])
    assert.deepEqual(ids('mine'), ['mine'])
    assert.deepEqual(ids('resolved'), ['done2', 'done1'])
  })
  test('search needs every word, in any field', () => {
    assert.deepEqual(ids('open', ' 512-be0004  GOA '), ['mine'])
    assert.deepEqual(ids('resolved', 'our own team'), ['done2'])
    assert.deepEqual(ids('open', 'zzz'), [])
  })
  test('late is after the finish date, not on it, and only while under repair', () => {
    const i = { status: 'repair' as const, finish_by: '2026-12-30' }
    assert.equal(isLate(i, '2026-12-30'), false)
    assert.equal(isLate(i, '2026-12-31'), true)
    assert.equal(isLate({ ...i, status: 'resolved' }, '2026-12-31'), false)
  })
  test('days open are Indian days', () => {
    assert.equal(openFor('2026-12-30T19:00:00Z', '2026-12-31', istDateOf), 'Today')
    assert.equal(openFor('2026-12-30T10:00:00Z', '2026-12-31', istDateOf), '1 day')
    assert.equal(openFor('2026-12-14T10:00:00Z', '2026-12-31', istDateOf), '17 days')
  })
  test('nothing starts while an approval is owed', () => {
    assert.equal(mayStart({ approval_due: true }), false)
    assert.equal(mayStart({ approval_due: false }), true)
  })
})

describe('vendors', () => {
  test('one spelling for a city', () => {
    assert.equal(cityName(' pune '), 'Pune')
    assert.equal(cityName('BANGALORE'), 'Bengaluru')
    assert.equal(cityName('navi  mumbai'), 'Navi Mumbai')
    assert.equal(cityName(null), '')
  })
  test('one spelling for a phone number', () => {
    for (const p of ['90000 55511', '+91 90000-55511', '090000 55511', '919000055511', '00919000055511']) assert.equal(phoneDigits(p), '9000055511', p)
    assert.equal(phoneDigits('9155512345'), '9155512345')
    for (const p of ['', '12345', '900005551123']) assert.equal(phoneDigits(p), '', p)
  })
  test('a form is read, or refused in plain words', () => {
    const form = new FormData()
    assert.equal(readVendor(form), 'Write the vendor’s name.')
    form.set('name', ' Ramesh '); form.set('phone', '90000 55511'); form.set('city', 'poona')
    assert.equal(readVendor(form), 'Choose what the vendor is good at.')
    form.append('skills', 'Wood')
    assert.deepEqual(readVendor(form), { name: 'Ramesh', phone: '9000055511', city: 'Pune', skills: ['Wood'], brief: null })
    assert.equal((readVendor(form, 'Goa') as { city: string }).city, 'Goa')
  })
})

describe('photos and videos', () => {
  const f = (name: string, type: string, size = 10) => ({ name, type, size })
  test('phone files are recognised even without a type', () => {
    assert.deepEqual(fileKind(f('IMG_1.MOV', '')), { video: true, type: 'video/quicktime', ext: 'mov' })
    assert.deepEqual(fileKind(f('VID-WA0001.mp4', 'video/mp4')), { video: true, type: 'video/mp4', ext: 'mp4' })
    assert.deepEqual(fileKind(f('IMG_2.HEIC', '')), { video: false, type: 'image/jpeg', ext: 'jpg' })
  })
  test('what cannot be used is refused by name', () => {
    assert.match(fileKind(f('quote.pdf', 'application/pdf')) as string, /quote\.pdf is not a photo or video/)
    assert.match(fileKind(f('long.mp4', 'video/mp4', MAX_BYTES + 1)) as string, /over 50 MB/)
    assert.match(fileKind(f('a.avi', 'video/x-msvideo')) as string, /MP4 or MOV/)
  })
  test('the bucket takes exactly what the screen sends', () => {
    assert.match(sql, new RegExp(`'repair-media', 'repair-media', false, ${MAX_BYTES}`))
    for (const name of ['a.mp4', 'a.mov', 'a.webm', 'a.3gp', 'a.jpg']) {
      const kind = fileKind(f(name, ''))
      assert.ok(typeof kind === 'object' && sql.includes(`'${kind.type}'`), name)
    }
  })
})

test('the screen and the database name the same skills and picture buckets', () => {
  assert.ok(sql.includes(`array[${SKILLS.map(s => `'${s}'`).join(',')}]`))
  assert.deepEqual([...new Set([...sql.matchAll(/then '([\w-]+)' end/g)].map(m => m[1]))].sort(), [...PICTURE_BUCKETS].sort())
})

test('For you: each approval and question on its own, everything to plan in one card', () => {
  const w = (over: Partial<Waiting>): Waiting => ({ id: '1', label: '512-BE0004, Saffron', why: 'approve', who: 'Pooja', cost: 6500, note: 'Glue it', since: 's', version: 1, ...over })
  const cards = repairCards([w({}), w({ id: '2', why: 'asked', cost: null, note: 'Is it safe?' }), w({ id: '3', why: 'plan' }), w({ id: '4', why: 'check' })])
  assert.deepEqual(cards.map(c => [c.label, c.href]), [
    ['Repair to approve · ₹6,500', '/repairs/1'], ['Pooja asks you', '/repairs/2'], ['2 repairs to plan or check', '/repairs?tab=mine'],
  ])
  assert.deepEqual(repairCards([]), [])
  // A plan sent again is a new card, so "Clear all" on the first never hides the second.
  assert.notEqual(repairCards([w({})])[0].key, repairCards([w({ version: 3 })])[0].key)
})

test('an alert opens its own issue', () => {
  const p = getNotificationMeta({ type: 'repair_notice', title: 'x', body: null, entity_id: 'abc', task_id: null } as never)
  assert.equal(p.href, '/repairs/abc')
  assert.equal(p.category, 'order')
})
