'use client'

import { useMemo, useState, type ReactNode } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { PackageSearch, RefreshCw, Search, X } from 'lucide-react'
import { InventoryLayout } from '@/components/layout/InventoryLayout'
import { LoadingScreen } from '@/components/ui/atoms'
import { useInventory } from '@/hooks/useInventory'
import {
  COLOUR_FAMILIES, fetchLastSync, fetchStock, filterStock, groupStock, libraryRates, metresText, needMetres, rateFor, runSync,
  stockCatalogues, stockKey, stockSyncKey, syncLine, type StockFabric, type StockFilter,
} from '@/lib/inventory/fabricStock'
import { catalogsKey, fetchCatalogs, fetchShades, rupees, shadesKey } from '@/lib/inventory/fabrics'
import { Notice } from './parts'
import { StockDetail } from './StockDetail'
import s from './inventory.module.css'
import f from './fabrics.module.css'

/**
 * Inventory › Fabric Stock: the stock fabric rolls from Nitish's ERP feed, copied once a night (owner, 16 Dec 2026).
 * Since 20 Dec 2026 a sales view: one card per fabric with its rolls added up, filters for type, catalogue and colour,
 * and "I need N pieces × m per piece" that shows only fabrics with enough metres.
 */
export default function FabricStockScreen() {
  const { supabase, profile, loading, signOut, access, pending } = useInventory()
  if (loading) return <LoadingScreen />
  return <FabricStock supabase={supabase} manage={!!access.manage_fabrics}
    frame={p => <InventoryLayout profile={profile} access={access} pending={pending} onSignOut={signOut} {...p} />} />
}

type Frame = { title: string; subtitle?: string; actions?: ReactNode; children: ReactNode }

/**
 * The stock view itself, inside whichever module's frame opens it: Inventory, or Quotations (owner, 21 Dec 2026: salespeople open
 * Fabric Stock from their own menu). The database decides what each reader sees: the rolls for Inventory or Quotations, the library
 * rates only where the library shows them, the sync log for Inventory only.
 */
export function FabricStock({ supabase, manage, frame }: { supabase: ReturnType<typeof useInventory>['supabase']; manage: boolean; frame: (p: Frame) => ReactNode }) {
  const qc = useQueryClient()
  const [q, setQ] = useState('')
  const [material, setMaterial] = useState<StockFilter['material']>('all')
  const [stock, setStock] = useState<StockFilter['stock']>('all')
  const [catalogue, setCatalogue] = useState<string | null>(null)
  const [family, setFamily] = useState<string | null>(null)
  const [pieces, setPieces] = useState('')
  const [perPiece, setPerPiece] = useState('')
  const [openKey, setOpenKey] = useState<string | null>(null)
  const [said, setSaid] = useState<{ kind: 'info' | 'warn' | 'err'; text: string } | null>(null)

  const itemsQ = useQuery({ queryKey: stockKey, queryFn: () => fetchStock(supabase), staleTime: 60_000 })
  const syncQ = useQuery({ queryKey: stockSyncKey, queryFn: () => fetchLastSync(supabase), staleTime: 60_000 })
  // The library rate of the same catalogue and code (only what this reader may see in the library).
  const catsQ = useQuery({ queryKey: catalogsKey, queryFn: () => fetchCatalogs(supabase), staleTime: 60_000 })
  const shadesQ = useQuery({ queryKey: shadesKey('all'), queryFn: () => fetchShades(supabase, 'all'), staleTime: 60_000 })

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

  const fabrics = useMemo(() => groupStock(itemsQ.data ?? []), [itemsQ.data])
  const rates = useMemo(() => libraryRates(catsQ.data ?? [], shadesQ.data ?? []), [catsQ.data, shadesQ.data])
  const need = needMetres(pieces, perPiece)
  const { shown, short, near } = useMemo(() => filterStock(fabrics, { q, material, stock, catalogue, family, need }), [fabrics, q, material, stock, catalogue, family, need])
  const catalogues = useMemo(() => stockCatalogues(fabrics), [fabrics])
  const metres = shown.reduce((a, g) => a + g.metres, 0)
  const rolls = shown.reduce((a, g) => a + g.rolls.length, 0)
  const filtered = !!(q || material !== 'all' || stock !== 'all' || family || need)
  const clear = () => { setQ(''); setMaterial('all'); setStock('all'); setCatalogue(null); setFamily(null); setPieces(''); setPerPiece('') }

  const open = fabrics.find(g => g.key === openKey)
  const connected = (itemsQ.data ?? []).length > 0 || syncQ.data?.status === 'ok'

  return (
    frame({
      title: 'Fabric Stock',
      // A Quotations reader cannot read the sync log, so no log beside rolls says nothing rather than "Not synced yet".
      subtitle: syncQ.isSuccess && (syncQ.data || !(itemsQ.data ?? []).length) ? syncLine(syncQ.data) : undefined,
      actions: manage ? (
        <button type="button" className={`${s.btn} ${s.btnDark} ${s.btnSm}`} onClick={() => { setSaid(null); sync.mutate() }} disabled={sync.isPending}>
          <RefreshCw size={16} /> {sync.isPending ? 'Syncing…' : 'Sync now'}
        </button>
      ) : undefined,
      children: (
      <div className={s.wrap}>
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
            <div className={f.stockTools}>
              <div className={f.stockFilters}>
                <div className={s.search}>
                  <Search size={18} className={s.searchIcon} aria-hidden="true" />
                  <input className={s.searchInput} type="search" autoComplete="off" placeholder="Search: grey leatherette, SULA 114, a roll ID"
                    aria-label="Search the stock" value={q} onChange={e => setQ(e.target.value)} />
                  {q && <button type="button" className={s.searchClear} onClick={() => setQ('')} aria-label="Clear search"><X size={18} /></button>}
                </div>
                <div className={f.stockSegs}>
                  <Seg label="Type" value={material} onChange={setMaterial} options={[['all', 'All'], ['Fabric', 'Fabric'], ['Leatherette', 'Leatherette']]} />
                  <Seg label="Catalogue" value={stock} onChange={v => { setStock(v); setCatalogue(null) }} options={[['all', 'All'], ['regular', 'Regular'], ['other', 'Other']]} />
                </div>
                {stock === 'regular' && catalogues.length > 1 && (
                  <div className={f.catRow} role="group" aria-label="Which catalogue">
                    {[null, ...catalogues].map(c => (
                      <button key={c ?? 'all'} type="button" className={`${f.catPill}${catalogue === c ? ` ${f.catPillOn}` : ''}`} aria-pressed={catalogue === c} onClick={() => setCatalogue(c)}>{c ?? 'All catalogues'}</button>
                    ))}
                  </div>
                )}
                <div className={f.dots} role="group" aria-label="Colour">
                  {COLOUR_FAMILIES.map(c => (
                    <button key={c.name} type="button" className={`${f.dot}${family === c.name ? ` ${f.dotOn}` : ''}`} style={{ background: c.dot }}
                      aria-pressed={family === c.name} aria-label={c.name} title={c.name} onClick={() => setFamily(family === c.name ? null : c.name)} />
                  ))}
                  <span className={f.dotsText}>{family ? `${family}, then near colours` : 'Any colour'}</span>
                </div>
              </div>

              <div className={f.stockSide}>
              <div className={f.metresCard} aria-live="polite">
                <span className={f.metresLabel}>Metres available</span>
                <span className={f.metresBig}>{itemsQ.isLoading ? '…' : `${metresText(metres)} m`}</span>
                <span className={s.hint}>{shown.length} fabric{shown.length === 1 ? '' : 's'} · {rolls} roll{rolls === 1 ? '' : 's'}</span>
              </div>
              <div className={f.need}>
                <div className={f.needTitle}>I need fabric for</div>
                <div className={f.needRow}>
                  <label className={f.needField}>
                    <span>Pieces</span>
                    <input className={s.input} inputMode="numeric" placeholder="30" value={pieces} onChange={e => setPieces(e.target.value)} />
                  </label>
                  <span className={f.needTimes} aria-hidden="true">×</span>
                  <label className={f.needField}>
                    <span>Metres per piece</span>
                    <input className={s.input} inputMode="decimal" placeholder="1.5" value={perPiece} onChange={e => setPerPiece(e.target.value)} />
                  </label>
                </div>
                <div className={s.hint}>{need ? `= ${metresText(need)} m. Only fabrics with at least that much are shown, closest fit first.` : 'Fill both to see only fabrics with enough metres.'}</div>
              </div>
              </div>
            </div>

            {itemsQ.isLoading ? (
              <div className={f.shades} aria-busy="true" aria-label="Loading stock" />
            ) : shown.length === 0 ? (
              <div className={s.empty}>
                <div className={s.emptyIcon}><Search size={26} /></div>
                <div className={s.emptyTitle}>{need && short ? `No fabric has ${metresText(need)} m` : 'Nothing matches'}</div>
                {need > 0 && short > 0 && <div className={s.emptyText}>{short} fabric{short === 1 ? '' : 's'} match but have less. Try fewer pieces, or pick a catalogue fabric in the Fabric Library.</div>}
                <button type="button" className={`${s.btn} ${s.btnDark}`} onClick={clear}>Clear filters</button>
              </div>
            ) : (
              <>
                <div className={f.stockCount}>
                  <span>{shown.length} fabric{shown.length === 1 ? '' : 's'}{need && short ? ` · ${short} more with less than ${metresText(need)} m` : ''}</span>
                  {filtered && <button type="button" className={s.linkBtn} onClick={clear}>Clear filters</button>}
                </div>
                <div className={f.shades}>
                  {shown.map(g => <StockCard key={g.key} g={g} need={need} pieces={pieces} rate={rateFor(g, rates)} near={near.has(g.key)} onOpen={() => setOpenKey(g.key)} />)}
                </div>
              </>
            )}
          </>
        )}
        {open && <StockDetail key={open.key} supabase={supabase} g={open} manage={manage} catalogs={catsQ.data ?? []} shades={shadesQ.data ?? []} onClose={() => setOpenKey(null)} />}
      </div>
      ),
    })
  )
}

function Seg<T extends string>({ label, value, onChange, options }: { label: string; value: T; onChange: (v: T) => void; options: [T, string][] }) {
  return (
    <div className={f.segWrap}>
      <span className={f.segLabel}>{label}</span>
      <div className={s.seg} role="group" aria-label={label}>
        {options.map(([v, text]) => (
          <button key={v} type="button" className={`${s.segBtn}${value === v ? ` ${s.segOn}` : ''}`} aria-pressed={value === v} onClick={() => onChange(v)}>{text}</button>
        ))}
      </div>
    </div>
  )
}

function StockCard({ g, need, pieces, rate, near, onOpen }: { g: StockFabric; need: number; pieces: string; rate: number | null; near: boolean; onOpen: () => void }) {
  const sub = g.regular ? [g.colour, g.material].filter(Boolean).join(' · ') : [g.material, `roll ${g.rolls[0]?.code?.split('-')[0] ?? ''}`].filter(Boolean).join(' · ')
  const split = g.rolls.length > 1 ? `${g.rolls.length} rolls: ${g.rolls.map(r => `${metresText(r.metres)} m`).join(' + ')}` : `1 roll${g.rolls[0]?.code ? ` · ${g.rolls[0].code}` : ''}`
  return (
    <button type="button" className={f.shade} onClick={onOpen}>
      <span className={f.swatch} style={g.hex ? { background: g.hex } : undefined}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        {g.photo_url && <img src={g.photo_url} alt="" loading="lazy" decoding="async" referrerPolicy="no-referrer" />}
      </span>
      <span className={f.shadeBody}>
        <span className={`${f.pill} ${g.regular ? f.pillLive : f.pillHidden} ${f.stockKind}`}>{g.regular ? 'Regular catalogue' : 'Other catalogue'}</span>
        <span className={f.code}>{g.title}</span>
        {sub && <span className={f.colour}>{sub}</span>}
        {near && <span className={f.nearTag}>Near match</span>}
        <span className={f.stockMetres}>{metresText(g.metres)} {g.unit}</span>
        <span className={f.colour}>{split}</span>
        {rate !== null && <span className={f.shadeRate}>Library rate {rupees(rate)} / m</span>}
        {need > 0 && <span className={f.stockFit}>Enough for {pieces.trim()} · {metresText(g.metres - need)} m spare</span>}
      </span>
    </button>
  )
}
