// Sales performance's one database door (migration 20271033000000). The
// function asks for the Orders entry gate and orders.view_sales_performance, so
// the page calls it as the signed-in person; nothing here decides access.

import type { SupabaseClient } from '@supabase/supabase-js'
import type { SalesRead } from './model'

type DbError = { code?: string; message?: string } | null

export function salesErrorText(error: DbError): string {
  if (error?.code === 'PGRST202' || error?.code === '42883') {
    return 'Sales performance is not set up on this database yet. Ask the owner to apply migration 20271033000000.'
  }
  if (error?.message?.includes('SALES_PERFORMANCE_FORBIDDEN') || error?.code === '42501') {
    return 'You do not have access to Sales performance. An administrator can give it in Control Center.'
  }
  return 'Something went wrong. Please check the connection and try again.'
}

export async function readSalesPerformance(db: SupabaseClient): Promise<{ ok: true; read: SalesRead } | { ok: false; error: string }> {
  const { data, error } = await db.rpc('sales_performance_read')
  if (error || !data) return { ok: false, error: salesErrorText(error) }
  return { ok: true, read: data as SalesRead }
}
