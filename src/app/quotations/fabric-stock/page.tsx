'use client'

// Quotations › Fabric Stock (owner, 21 Dec 2026): the same stock view as Inventory, in the Quotations menu, for salespeople who
// hold Quotations but not Inventory. The Quotations layout's gate lets them in; the rolls' own row rule admits either module.
import { LoadingScreen } from '@/components/ui/atoms'
import { FabricStock } from '@/components/inventory/FabricStockScreen'
import { QuotationsLayout } from '@/components/layout/QuotationsLayout'
import { useQuotations } from '@/hooks/useQuotations'

export default function QuotationsFabricStockPage() {
  const { supabase, profile, loading, signOut, access } = useQuotations()
  if (loading) return <LoadingScreen />
  return <FabricStock supabase={supabase} manage={false}
    frame={p => <QuotationsLayout profile={profile} access={access} onSignOut={signOut} {...p} />} />
}
