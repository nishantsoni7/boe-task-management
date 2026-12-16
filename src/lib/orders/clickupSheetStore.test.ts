// Draft Orders (ClickUp): saving an order's products once (migration 20271026000000). The queue, the save and who may
// call them are proven in supabase/tests/clickup_order_sheets_pglite.mjs; here: what the job does with each order, and
// that the pages only read what was saved. Invented data; real orders never enter the repository.

import { test, describe } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import type { SupabaseClient } from '@supabase/supabase-js'
import { readSavedSheet } from './clickupSheetRead'
import { convertDraft, convertWaiting, readDraftWorkbook, type DraftToRead } from './clickupSheetStore'

const read = (p: string) => readFileSync(p, 'utf8').replace(/\r/g, '')

const draft = (over: Partial<DraftToRead> = {}): DraftToRead => ({
  draft_id: 'd1', clickup_id: 't1', picked_file_id: null, read_key: '1:abc',
  files: [
    { id: 'new.xlsx', name: 'New.xlsx', uploaded_at: '2026-10-05T00:00:00.000Z', uploaded_by: '', size: 10, sha256: '' },
    { id: 'old.xlsx', name: 'Old.xlsx', uploaded_at: '2026-10-01T00:00:00.000Z', uploaded_by: '', size: 10, sha256: '' },
  ], ...over,
})

/** The little of the service client the job uses. Every stored file is a broken workbook, so nothing reads as a PI. */
function fake(queue: DraftToRead[] = [], downloadFails = false) {
  const calls = { downloads: [] as string[], saved: [] as Record<string, unknown>[], errors: [] as unknown[] }
  const service = {
    storage: { from: () => ({
      download: async (path: string) => {
        calls.downloads.push(path)
        return downloadFails ? { data: null, error: { message: 'down' } } : { data: new Blob(['not a workbook']), error: null }
      },
      remove: async () => ({ error: null }),
    }) },
    rpc: async (name: string, args: Record<string, unknown>) => {
      if (name === 'claim_clickup_order_sheet') return { data: queue.splice(0, 1), error: null }
      calls.saved.push(args)
      return { data: [], error: null }
    },
    from: () => ({ update: (row: unknown) => ({ eq: async () => { calls.errors.push(row); return { error: null } } }) }),
  }
  return { service: service as unknown as SupabaseClient, calls }
}

describe('one order', () => {
  test('a broken file is an answer, not a crash', async () => {
    const r = await readDraftWorkbook(new TextEncoder().encode('not a workbook'))
    assert.equal(r.ok, false)
  })

  test('the newest Excel is tried first, then the older ones; when none reads the order is settled with the reason', async () => {
    const { service, calls } = fake()
    const r = await convertDraft(service, draft())
    assert.equal(r.state, 'not_read')
    assert.deepEqual(calls.downloads, ['t1/new.xlsx', 't1/old.xlsx'])
    const sheet = calls.saved[0].p_sheet as { state: string; reason: string | null; file_id: string | null }
    assert.equal(sheet.state, 'not_read')
    assert.ok(sheet.reason)
    assert.equal(calls.saved[0].p_read_key, '1:abc')
    assert.deepEqual(calls.saved[0].p_items, [])
  })

  test('an order with no Excel is settled without opening anything', async () => {
    const { service, calls } = fake()
    assert.equal((await convertDraft(service, draft({ files: [] }))).state, 'no_excel')
    assert.deepEqual(calls.downloads, [])
    assert.equal(calls.saved.length, 1)
  })

  test('an Excel picked earlier is the only one read; when it is gone from the order the newest is tried again', async () => {
    const a = fake()
    await convertDraft(a.service, draft({ picked_file_id: 'old.xlsx' }))
    assert.deepEqual(a.calls.downloads, ['t1/old.xlsx'])
    const b = fake()
    await convertDraft(b.service, draft({ picked_file_id: 'gone.xlsx' }))
    assert.deepEqual(b.calls.downloads, ['t1/new.xlsx', 't1/old.xlsx'])
  })

  test('a pick that cannot be read saves nothing: the products already there stay', async () => {
    const { service, calls } = fake()
    const r = await convertDraft(service, draft(), { fileId: 'old.xlsx', userId: 'u1' })
    assert.equal(r.state, 'not_read')
    assert.deepEqual(calls.downloads, ['t1/old.xlsx'])
    assert.equal(calls.saved.length, 0)
  })

  test('a download that fails is not "cannot be read": nothing is saved and the order is tried again later', async () => {
    const { service, calls } = fake([], true)
    await assert.rejects(convertDraft(service, draft()), /could not be downloaded/)
    assert.equal(calls.saved.length, 0)
  })
})

describe('the job', () => {
  test('it goes on until nothing is waiting', async () => {
    const { service } = fake([draft(), draft({ draft_id: 'd2', files: [] })])
    assert.deepEqual(await convertWaiting(service, Date.now() + 60_000), { read: 2, saved: 0, not_read: 1, no_excel: 1, failed: 0, finished: true })
  })

  test('one failing order is noted and the next one is still read', async () => {
    const { service, calls } = fake([draft(), draft({ draft_id: 'd2', files: [] })], true)
    const run = await convertWaiting(service, Date.now() + 60_000)
    assert.deepEqual([run.failed, run.no_excel, run.finished], [1, 1, true])
    assert.equal(calls.errors.length, 1)
  })

  test('it stops when its time is up and leaves the rest for the next run', async () => {
    const { service, calls } = fake([draft()])
    assert.deepEqual(await convertWaiting(service, Date.now() - 1), { read: 0, saved: 0, not_read: 0, no_excel: 0, failed: 0, finished: false })
    assert.equal(calls.saved.length, 0)
  })

  test('only the scheduler reaches it, every 10 minutes, and it stops before the time limit', () => {
    const route = read('src/app/api/orders/clickup-drafts/convert/route.ts')
    assert.ok(route.indexOf('secretMatches(provided, expected)') < route.indexOf('adminClient()'), 'the secret comes before the service role')
    assert.ok(route.includes('process.env.CRON_SECRET') && route.includes('timingSafeEqual(a, b)'))
    const limit = Number(/maxDuration = (\d+)/.exec(route)?.[1]) * 1000
    const work = Number((/WORK_MS = ([\d_]+)/.exec(route)?.[1] ?? '').replace(/_/g, ''))
    assert.ok(limit - work >= 60_000, 'the order in hand when the time is up can still finish')
    const { crons } = JSON.parse(read('vercel.json')) as { crons: { path: string; schedule: string }[] }
    assert.deepEqual(crons.filter(c => c.path.includes('clickup')), [{ path: '/api/orders/clickup-drafts/convert', schedule: '*/10 * * * *' }])
  })
})

describe('what the order page gets', () => {
  const files = draft().files
  const saved = (sheet: unknown, items: unknown[]) => ({
    storage: { from: () => ({ createSignedUrls: async (paths: string[]) => ({ data: paths.map(path => ({ path, signedUrl: `https://signed/${path}` })), error: null }) }) },
    from: (table: string) => {
      const q = { select: () => q, eq: () => q, maybeSingle: async () => ({ data: sheet, error: null }), order: async () => ({ data: table === 'clickup_order_items' ? items : [], error: null }) }
      return q
    },
  }) as unknown as SupabaseClient

  test('the saved lines in sheet order with signed pictures, numbers as numbers, and the order files for the switch', async () => {
    const reply = await readSavedSheet(saved(
      { state: 'saved', reason: null, file_id: 'old.xlsx', header: { kind: 'pi', totals: [{ label: 'Subtotal', value: '₹2,001' }], problems: [], footnotes: [] }, attempts: 0, last_error: null },
      [
        { sheet_row: 32, code: 'C-1', name: 'Bed', quantity: '2', size: null, material: 'Teak', customization: null, rate: '1000.5', total: '2001', image_path: 't1/pi/old.xlsx/32.jpg' },
        { sheet_row: 33, code: null, name: 'Stool', quantity: null, size: null, material: null, customization: null, rate: null, total: null, image_path: null },
      ]), 'd1', files)
    assert.equal(reply.current, 'old.xlsx')
    assert.deepEqual(reply.files.map(f => f.id), ['new.xlsx', 'old.xlsx'])
    assert.deepEqual(reply.sheet?.lines[0], { row: 32, code: 'C-1', name: 'Bed', quantity: 2, size: null, material: 'Teak', customization: null, rate: 1000.5, total: 2001, picture: 'https://signed/t1/pi/old.xlsx/32.jpg' })
    assert.deepEqual([reply.sheet?.lines[1].quantity, reply.sheet?.lines[1].picture, reply.sheet?.missingPictures], [null, null, 1])
  })

  test('an order the job has not reached is waiting; five failed tries say so', async () => {
    assert.equal((await readSavedSheet(saved(null, []), 'd1', files)).state, 'waiting')
    const gaveUp = await readSavedSheet(saved({ state: 'waiting', reason: null, file_id: null, header: {}, attempts: 5, last_error: 'x' }, []), 'd1', files)
    assert.equal(gaveUp.state, 'not_read')
    assert.match(gaveUp.reason ?? '', /five tries/)
  })
})

describe('migration 20271026000000', () => {
  const sql = read('supabase/migrations/20271026000000_clickup_order_sheets.sql').replace(/--[^\n]*/g, '')

  test('closed tables, server-only functions, nothing existing touched', () => {
    for (const t of ['clickup_order_sheets', 'clickup_order_items']) assert.ok(sql.includes(`alter table public.${t} enable row level security`))
    assert.equal(/create\s+policy|security definer|drop |truncate |alter table public\.clickup_draft_orders/i.test(sql), false)
    assert.ok(sql.includes('revoke all on function public.claim_clickup_order_sheet(integer) from public, anon, authenticated'))
    assert.ok(sql.includes('revoke all on function public.save_clickup_order_sheet(uuid, text, jsonb, jsonb, uuid) from public, anon, authenticated'))
  })
})

describe('opening an order (owner, 16 Dec 2026: no second wait)', () => {
  test('the order and its saved products come in one answer, with no Excel reader loaded', () => {
    const route = read('src/app/api/orders/clickup-drafts/[id]/route.ts')
    assert.ok(route.includes('readSavedSheet(') && route.includes('piSheet }'))
    assert.ok(route.indexOf('requireDraftsAdmin()') < route.indexOf('readSavedSheet(gate.service'), 'the Administrator check comes first')
    assert.equal(/from '[^']*clickupSheetStore'|from 'sharp'/.test(route + read('src/lib/orders/clickupSheetRead.ts')), false)
    assert.equal(read('src/app/orders/clickup/PiSheetSection.tsx').includes('useEffect'), false, 'the card does not fetch on its own')
  })

  test('what was read is kept, and a change made here throws the kept copy out of date', () => {
    for (const page of ['page.tsx', '[id]/page.tsx']) assert.ok(read(`src/app/orders/clickup/${page}`).includes('useQuery('), page)
    assert.ok(read('src/app/orders/clickup/[id]/page.tsx').includes('invalidateQueries({ queryKey: DRAFT_LIST_KEY })'))
    assert.ok(read('src/app/orders/clickup/import/page.tsx').includes('removeQueries({ queryKey: DRAFT_ORDERS_KEY })'))
  })
})
