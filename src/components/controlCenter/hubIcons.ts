import { Building2, DatabaseZap, Hash, Monitor, ShieldCheck, TrendingUp, Users } from 'lucide-react'
import type { HubId } from '@/lib/controlCenter/navModel'

// One icon per area of the sidebar.
export const HUB_ICON: Record<HubId, typeof Users> = {
  access: ShieldCheck, employees: Users, departments: Building2, orders: Hash, sales: TrendingUp, staff: Monitor, data: DatabaseZap,
}
