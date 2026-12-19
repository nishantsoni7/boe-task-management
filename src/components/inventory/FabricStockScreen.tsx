'use client'

import { useMemo, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { PackageSearch, RefreshCw, Search, X } from 'lucide-react'
import { InventoryLayout } from '@/components/layout/InventoryLayout'
import { LoadingScreen } from '@/components/ui/atoms'
import { useInventory } from '@/hooks/useInventory'
import {
  fetchLastSync, fetchStock, quantityText, runSync, stockKey, stockSyncKey, syncLine, type StockItem,
} from '@/lib/inventory/fabricStock'
import { Notice } from './parts'
import s from './inventory.module.css'
import f from './fabrics.module.css'

/** Inventory › Fabric Stock: the stock fabric rolls from Nitish's ERP feed, copied once a night (owner, 16 Dec 2026). */
export default function FabricStockScreen() {
  const qc = useQueryClient()
  const { supabase, profile, loading, signOut, access, pending } = useInventory()
  const manage = !!access.manage_fabrics
  const [q, setQ] = useState('')
  const [said, setSaid] = useState<{ kind: 'info' | 'warn' | 'err'; text: string } | null>(null)

  const itemsQ = useQuery({ queryKey: stockKey, queryFn: () => fetchStock(supabase), enabled: !loading, staleTime: 60_000 })
  const syncQ = useQuery({ queryKey: stockSyncKey, queryFn: () => fetchLastSync(supabase), enabled: !loading, staleTime: 60_000 })

  const sync = useMutation({
    mutationFn: () => runSync(supabase),
    onSuccess: r => {
      setSaid(r.status === 'ok' ? { kind: 'info', text: `Synced: ${r.seen} rolls, ${r.added} new, ${r.changed} changed, ${r.gone} no longer in stock.` }
        : r.status === 'not_set_up' ? { kind: 'warn', text: 'The ERP connection is not set up yet. It starts working once the ERP feed link and key are added.' }
        : r.status === 'busy' ? { kind: 'info', text: 'A sync is already running. Check again in a minute.' }
        : { kind: 'err', text: `The sync failed: ${r.error}` })
      void qc.invalidateQueries({ queryKey: stockKey })
      void qc.invalidateQueries({ queryKey: stockSyncKey })
    },
    onError: e => setSaid({ kind: 'err', text: e instanceof Error ? e.message : 'The sync failed.' }),
  })

  const needle = q.trim().toLowerCase()
  const shown = useMemo(() => (itemsQ.data ?? []).filter(x =>
    !needle || [x.code, x.name, x.colour].some(v => (v ?? '').toLowerCase().includes(needle))), [itemsQ.data, needle])

  if (loading) return <LoadingScreen />
  const connected = (itemsQ.data ?? []).length > 0 || syncQ.data?.status === 'ok'

  return (
    <InventoryLayout
      profile={profile} access={access} pending={pending} onSignOut={signOut}
      title="Fabric Stock" subtitle={syncQ.isSuccess ? syncLine(syncQ.data) : undefined}
      actions={manage ? (
        <button type="button" className={`${s.btn} ${s.btnDark} ${s.btnSm}`} onClick={() => { setSaid(null); sync.mutate() }} disabled={sync.isPending}>
          <RefreshCw size={16} /> {sync.isPending ? 'Syncing…' : 'Sync now'}
        </button>
      ) : undefined}
    >
      <div className={s.wrap}>
        <p className={s.hint} style={{ margin: 0 }}>
          Stock fabric rolls from our ERP, updated every night. The ERP is the source: change a fabric there, not here.
        </p>
        {said && <Notice kind={said.kind}>{said.text}</Notice>}
        {(itemsQ.isError || syncQ.isError) && (
          <Notice kind="err">{(itemsQ.error ?? syncQ.error)?.message} <button type="button" className={s.linkBtn} onClick={() => { void itemsQ.refetch(); void syncQ.refetch() }}>Try again</button></Notice>
        )}

        {itemsQ.isSuccess && !connected ? (
          <div className={s.empty}>
            <div className={s.emptyIcon}><PackageSearch size={26} /></div>
            <div className={s.emptyTitle}>Not connected to the ERP yet</div>
            <div className={s.emptyText}>The stock fabrics appear here once the connection to the ERP is set up. After that they update every night{manage ? ', or when you press Sync now' : ''}.</div>
          </div>
        ) : (
          <>
            <div className={s.search} style={{ maxWidth: 480 }}>
              <Search size={18} className={s.searchIcon} aria-hidden="true" />
              <input className={s.searchInput} type="search" autoComplete="off" placeholder="Search a roll ID, fabric or colour"
                aria-label="Search stock rolls" value={q} onChange={e => setQ(e.target.value)} />
              {q && <button type="button" className={s.searchClear} onClick={() => setQ('')} aria-label="Clear search"><X size={18} /></button>}
            </div>

            {itemsQ.isLoading ? (
              <div className={f.shades} aria-busy="true" aria-label="Loading stock" />
            ) : shown.length === 0 ? (
              <div className={s.empty}>
                <div className={s.emptyIcon}><Search size={26} /></div>
                <div className={s.emptyTitle}>Nothing matches</div>
                <button type="button" className={`${s.btn} ${s.btnDark}`} onClick={() => setQ('')}>Clear search</button>
              </div>
            ) : (
              <div className={f.shades}>
                {shown.map(x => <StockCard key={x.id} x={x} />)}
              </div>
            )}
          </>
        )}
      </div>
    </InventoryLayout>
  )
}

function StockCard({ x }: { x: StockItem }) {
  return (
    <div className={f.shade} style={{ cursor: 'default' }}>
      <div className={f.swatch}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        {x.photo_url && <img src={x.photo_url} alt="" loading="lazy" decoding="async" referrerPolicy="no-referrer" />}
      </div>
      <span className={f.shadeBody}>
        <span className={f.code}>{x.code ?? 'No roll ID'}</span>
        {(x.name || x.colour) && <span className={f.colour}>{[x.name, x.colour].filter(Boolean).join(' · ')}</span>}
        {/* The ERP feed sends no rate (Nitish, 18 Dec 2026). */}
        <span className={f.shadeRate}>{quantityText(x.quantity, x.unit)}</span>
      </span>
    </div>
  )
}
