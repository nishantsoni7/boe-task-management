// The Dispatch plan's database doors (migrations 20271027000000, 20271029000000, 20271031000000). Each
// function asks for the Orders entry gate and its own action, so the page
// calls them directly as the signed-in person; nothing here decides access.

import type { SupabaseClient } from '@supabase/supabase-js'
import type { SheetData } from './sheet'
import { checkSheetData } from './sheet'
import type { Found, PlanState, Sales } from './model'

export type SheetInfo = {
  id: string
  uploaded_at: string
  file_name: string
  generated_at: string | null
  order_count: number
  line_count: number
  value_rupees: number
  uploaded_by: string | null
}

export type PlanRead = {
  version: number
  sharedVersion: number
  updatedAt: string
  canPlan: boolean
  state: unknown
  sheet: { id: string; uploadedAt: string; fileName: string; generatedAt: string | null; data: SheetData } | null
  sheets: SheetInfo[]
  startPacked: Record<string, number>
  gone: SheetData
}

type DbError = { code?: string; message?: string } | null

/** A sentence for the person, from the function's own error words. */
export function planErrorText(error: DbError): string {
  const m = error?.message ?? ''
  if (error?.code === 'PGRST202' || error?.code === '42883' || error?.code === '42P01') {
    return 'The Dispatch plan is not set up on this database yet. Ask the owner to apply migration 20271027000000.'
  }
  if (m.includes('DISPATCH_PLAN_FORBIDDEN')) return 'You do not have access to the Dispatch plan. An administrator can give it in Control Center.'
  if (m.includes('DISPATCH_PLAN_STALE')) return 'Someone else changed the plan a moment ago. It has been loaded again; please make your change once more.'
  if (m.includes('DISPATCH_PLAN_BAD_SHEET')) return 'This sheet could not be stored: some of its rows are not in the expected form.'
  if (m.includes('DISPATCH_PLAN_BAD_STATE')) return 'The plan could not be saved in this form. Please reload the page.'
  return 'Something went wrong. Please check the connection and try again.'
}

export const isStale = (error: DbError) => !!error?.message?.includes('DISPATCH_PLAN_STALE')

export async function readPlan(db: SupabaseClient): Promise<{ ok: true; plan: PlanRead } | { ok: false; error: string }> {
  const { data, error } = await db.rpc('dispatch_plan_read')
  if (error || !data) return { ok: false, error: planErrorText(error) }
  return { ok: true, plan: data as PlanRead }
}

export async function savePlan(
  db: SupabaseClient,
  version: number,
  state: PlanState,
  shared: { changed: boolean; notice: string | null },
): Promise<{ ok: true; version: number } | { ok: false; stale: boolean; error: string }> {
  const { data, error } = await db.rpc('dispatch_plan_save', {
    p_version: version,
    p_state: state,
    p_shared_changed: shared.changed,
    p_notice: shared.notice,
  })
  if (error || typeof data !== 'number') return { ok: false, stale: isStale(error), error: planErrorText(error) }
  return { ok: true, version: data }
}

export async function addSheet(
  db: SupabaseClient,
  fileName: string,
  generatedAt: string | null,
  data: SheetData,
): Promise<{ ok: true; id: string } | { ok: false; error: string }> {
  const clean = checkSheetData(data)
  if (!clean) return { ok: false, error: 'This sheet could not be stored: some of its rows are not in the expected form.' }
  const { data: id, error } = await db.rpc('dispatch_plan_sheet_add', { p_file_name: fileName, p_generated_at: generatedAt, p_data: clean })
  if (error || typeof id !== 'string') return { ok: false, error: planErrorText(error) }
  return { ok: true, id }
}

/** Fair share: each salesperson's Confirmed Orders in the two months before `month` ("2026-12"). Planners only. */
export async function readSales(db: SupabaseClient, month: string): Promise<{ ok: true; sales: Sales } | { ok: false; error: string }> {
  const { data, error } = await db.rpc('dispatch_plan_sales', { p_month: month })
  if (error?.code === 'PGRST202' || error?.code === '42883') return { ok: false, error: 'Sales could not be read: migration 20271029000000 is not applied yet.' }
  if (error || !data) return { ok: false, error: planErrorText(error) }
  return { ok: true, sales: data as Sales }
}

/** Confirmed Orders and Old Orders ClickUp matching a number or client, with their products (migration 20271031000000). Planners only. */
export async function findOrders(db: SupabaseClient, q: string): Promise<{ ok: true; found: Found[] } | { ok: false; error: string }> {
  const { data, error } = await db.rpc('dispatch_plan_find_orders', { p_q: q })
  if (error?.code === 'PGRST202' || error?.code === '42883') return { ok: false, error: 'Search is not available yet: migration 20271031000000 is not applied.' }
  if (error || !data) return { ok: false, error: planErrorText(error) }
  return { ok: true, found: ((data as { results?: Found[] }).results ?? []) }
}

/** Reads the chosen Excel file in the browser (about 20 MB, mostly pictures). */
export async function readSheetFile(file: File) {
  const XLSX = await import('xlsx')
  const { readPendingSheet } = await import('./sheet')
  const wb = XLSX.read(await file.arrayBuffer(), { type: 'array', cellStyles: false })
  const tabs: Record<string, unknown[][]> = {}
  for (const n of wb.SheetNames) tabs[n] = XLSX.utils.sheet_to_json(wb.Sheets[n], { header: 1, raw: true, defval: null }) as unknown[][]
  return readPendingSheet(tabs, wb.SheetNames)
}
