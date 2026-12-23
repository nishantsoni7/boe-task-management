// GET /api/image-credits/report   (administrators only)
//
// Everything the tracking page shows: fal's balance, the settings, the allowances, and every ledger row (the page
// does the sums, src/lib/imageCredits/usage.ts). Reads only; spends nothing. The fal balance needs FAL_BILLING_KEY and is "not connected" without it.

import { NextResponse } from 'next/server'
import { creditCaller } from '@/lib/imageCredits/caller'
import { readFalBalance } from '@/lib/imageCredits/falBalance'
import type { HotelPicture, LedgerRow } from '@/lib/imageCredits/usage'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

type Answer = { data: unknown[] | null; error: { code?: string; message: string } | null }

/** Every row, a thousand at a time (the API's ceiling).
 *  shortcut: sends the whole history to the page; sum in the database once it passes about 20,000 presses. */
async function every(page: (from: number, to: number) => PromiseLike<Answer>): Promise<Answer> {
  const rows: unknown[] = []
  for (let from = 0; ; from += 1000) {
    const { data, error } = await page(from, from + 999)
    if (error) return { data: null, error }
    rows.push(...(data ?? []))
    if ((data?.length ?? 0) < 1000) return { data: rows, error: null }
  }
}

const COLUMNS = 'id, user_id, tool, credits, usd_estimate, status, created_at'

export async function GET(req: Request) {
  const caller = await creditCaller(req, true)
  if (!caller.ok) return caller.response
  const { svc } = caller

  const ledger = (columns: string) => every((from, to) => svc.from('image_credit_ledger').select(columns).order('created_at').order('id').range(from, to))

  const [detailed, pictures, locks, collections, settings, allowances, users, balance] = await Promise.all([
    ledger(`${COLUMNS}, action, subject`),
    every((from, to) => svc.from('hotel_catalog_pictures').select('id, collection_id, piece, created_by, created_at, parent_id, instruction, locked_at')
      .eq('kind', 'generated').order('created_at').order('id').range(from, to)),
    svc.from('hotel_catalog_collections').select('locked_picture_id').not('locked_picture_id', 'is', null),
    svc.from('hotel_catalog_collections').select('id, name'),
    svc.from('image_credit_settings').select('enabled, enforce, monthly_pool, daily_cap, inr_per_usd').eq('id', true).single(),
    svc.from('image_credit_allowances').select('user_id, monthly_credits'),
    svc.from('users').select('id, full_name, is_active'),
    readFalBalance(),
  ])
  // 42703: the two detail columns are not there yet (migration 20271053000000). The page still works without them.
  const rows = detailed.error?.code === '42703' ? await ledger(COLUMNS) : detailed

  const failed = rows.error ?? pictures.error ?? locks.error ?? collections.error ?? settings.error ?? allowances.error ?? users.error
  if (failed) {
    console.error('[image-credits/report] read failed:', failed.message)
    return NextResponse.json({ error: 'The picture credit numbers could not be loaded.' }, { status: 500 })
  }

  // The king bed's lock is on its collection; every other lock is on the picture.
  const lockedBeds = new Set((locks.data ?? []).map(l => l.locked_picture_id as string))
  const staff = (users.data ?? []) as { id: string; full_name: string | null; is_active: boolean | null }[]
  return NextResponse.json({
    rows: (rows.data as (Omit<LedgerRow, 'usd' | 'action' | 'subject'> & { usd_estimate: number; action?: LedgerRow['action']; subject?: string | null })[])
      .map(({ usd_estimate, ...r }): LedgerRow => ({ ...r, usd: Number(usd_estimate), action: r.action ?? null, subject: r.subject ?? null })),
    pictures: (pictures.data as (Omit<HotelPicture, 'locked'> & { id: string; locked_at: string | null })[])
      .map(({ id, locked_at, ...p }): HotelPicture => ({ ...p, locked: !!locked_at || lockedBeds.has(id) })),
    collections: Object.fromEntries((collections.data ?? []).map(x => [x.id as string, x.name as string])),
    settings: settings.data,
    allowances: allowances.data ?? [],
    // Names for everyone who appears; the dropdown offers active staff only.
    names: Object.fromEntries(staff.map(u => [u.id, u.full_name ?? 'Unnamed'])),
    staff: staff.filter(u => u.is_active).map(u => ({ id: u.id, name: u.full_name ?? 'Unnamed' }))
      .sort((a, b) => a.name.localeCompare(b.name)),
    balance,
  })
}
