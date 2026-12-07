// People who punch on the Minop machine and are not BOE One employees: the
// factory and operations staff. A register of names for their Machine IDs,
// read-only here. It gives nobody attendance or payroll.

import type { SupabaseClient } from '@supabase/supabase-js'
import { fetchAllRows, unwrapPagedRows } from '../supabasePaging'

export type NonSalesStaff = {
  minop_user_id: string
  full_name: string
  staff_type: string | null
  department: string | null
  is_active: boolean
}

export async function readNonSalesStaff(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  svc: SupabaseClient<any, any, any>,
): Promise<NonSalesStaff[]> {
  return unwrapPagedRows('Non Sales staff', await fetchAllRows<NonSalesStaff>((from, to) =>
    svc.from('minop_non_sales_staff')
      .select('minop_user_id, full_name, staff_type, department, is_active')
      .order('minop_user_id', { ascending: true })
      .range(from, to),
  ))
}
