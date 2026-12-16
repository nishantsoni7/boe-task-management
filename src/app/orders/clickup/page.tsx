'use client'

// DRAFT ORDERS (CLICKUP) — owner, 2026-11-13. ClickUp's "Running Orders" list is
// being copied into BOE One before the subscription ends: kept here as DRAFTS,
// apart from Confirmed Orders, so they can be tested and
// read. Administrators only; the routes ask for the role again.
//
// The list itself is drawn by ./DraftsList (the Finance list design, redesigned
// 2026-11-17). This page reads the data and keeps the status card and the search in
// the address, so Back from an order returns to the same view.

import { Suspense, useMemo, useState } from 'react'
import { useRouter } from 'next/navigation'
import { useQuery } from '@tanstack/react-query'
import { createClient } from '@/lib/supabase/client'
import { OrdersLayout } from '@/components/layout/OrdersLayout'
import { OrdersRouteFallback } from '@/components/layout/ModuleRouteFallback'
import { usePermissionContext } from '@/hooks/queries/usePermissionContext'
import { useListUrlState, useUrlSearchInput } from '@/hooks/useListUrlState'
import { enumParam, textParam } from '@/lib/listState'
import { downloadWorkbook } from '@/lib/finance/expenseReimbursementExport'
import { DRAFT_ALL, DRAFT_STATUS_TABS, draftWorkbook, type DraftListRow, type DraftOrder, type DraftSort } from '@/lib/orders/clickupDrafts'
import { callDrafts, DRAFT_KEEP_MS, DRAFT_LIST_KEY, isRefusal, readDrafts } from './callDrafts'
import { DraftsList } from './DraftsList'

const DEFAULT_TAB = 'running orders'
const TABS = [...DRAFT_STATUS_TABS.map(t => t.key as string), DRAFT_ALL]
const LIST_PARAMS = { status: enumParam<string>(TABS, DEFAULT_TAB), q: textParam(), sort: enumParam<DraftSort>(['number_desc', 'number_asc', 'value_desc', 'value_asc'], 'number_desc') }

function ClickupDraftsList() {
  const router = useRouter()
  const supabase = useMemo(() => createClient(), [])
  const { profile } = usePermissionContext()
  const [downloadProblem, setProblem] = useState<string | null>(null)
  const list = useQuery({ queryKey: DRAFT_LIST_KEY, queryFn: () => readDrafts<{ rows: DraftListRow[] }>('/api/orders/clickup-drafts'), gcTime: DRAFT_KEEP_MS })
  const rows = isRefusal(list.error) ? null : list.data?.rows ?? null
  const problem = downloadProblem ?? list.error?.message ?? null
  const [downloading, setDownloading] = useState(false)

  // The data is read here in the browser, so a card or a search changes the address without asking the server again.
  const { state, setState, resetState } = useListUrlState(LIST_PARAMS, { shallow: true })
  const [searchInput, setSearchInput, flushSearch] = useUrlSearchInput(state.q, next => setState({ q: next }))

  const handleSignOut = async () => { await supabase.auth.signOut(); router.replace('/login') }

  const downloadExcel = async () => {
    setDownloading(true)
    const all = await callDrafts<{ rows: DraftOrder[] }>('/api/orders/clickup-drafts?full=1')
    if (all.ok) await downloadWorkbook('Old Orders ClickUp.xlsx', draftWorkbook(all.body.rows.sort((a, b) => Number(b.order_no ?? 0) - Number(a.order_no ?? 0))))
    else setProblem(all.message)
    setDownloading(false)
  }

  return (
    <OrdersLayout profile={profile} title="Old Orders ClickUp" onSignOut={handleSignOut} showRefresh={false}
      phoneSubtitle={rows ? `${rows.length} orders copied from ClickUp` : undefined}>
      <div className="opp-page">
        <p className="opp-sub">
          Orders copied from ClickUp, with the products of their PI, client details, comments and files. They are not
          Confirmed Orders. Open an order to change its status or run its payments and dispatch.
        </p>

        {problem && <p className="opp-warn" role="alert">{problem}</p>}
        {rows === null && !problem && <p className="opp-note" role="status">Loading…</p>}

        {rows && (
          <DraftsList
            rows={rows} tab={state.status} query={searchInput} sort={state.sort} onSort={sort => setState({ sort })}
            onTab={status => setState({ status })} onQuery={setSearchInput} onQueryBlur={flushSearch}
            onClear={() => { setSearchInput(''); resetState() }}
            onOpen={id => router.push(`/orders/clickup/${id}`)}
            onDownload={() => void downloadExcel()} downloading={downloading}
          />
        )}
      </div>
    </OrdersLayout>
  )
}

// useSearchParams (the address state) needs a Suspense boundary.
export default function ClickupDraftsPage() {
  return <Suspense fallback={<OrdersRouteFallback />}><ClickupDraftsList /></Suspense>
}
