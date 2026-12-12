'use client'

import { useModuleShown } from '@/lib/moduleShown'
import { PriceQueue } from './PricingDesk'
import { useMemo, useRef, useState } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { ChevronDown, FileText, FileUp, ImageIcon, Plus, Search, User } from 'lucide-react'
import { MoreActionsMenu, type MoreActionItem } from '@/app/orders/[id]/MoreActionsMenu'
import { QuotationsLayout } from '@/components/layout/QuotationsLayout'
import { LoadingScreen } from '@/components/ui/atoms'
import { useQuotations } from '@/hooks/useQuotations'
import { useSalesAccess } from '@/hooks/useSalesAccess'
import { useOpenQuotation } from './useOpenQuotation'
import { formatINR } from '@/lib/currency'
import { istDateOf } from '@/lib/istDate'
import {
  STATUS_LABEL, errorText, fetchList, fetchQuotation, mayAssign, pictureUrl, quotationKeys, saveDoc, saveQuotation, setStatus, startQuotation,
  type ListRow, type QuotationStatus,
} from '@/lib/quotations/api'
import { formatDateIN, gstModeForState } from '@/lib/quotations/math'
import { ImportDialog } from './ImportDialog'
import { DeleteQuotationDialog } from './DeleteQuotationDialog'
import { DuplicateQuotationDialog } from './DuplicateQuotationDialog'
import { RenameQuotationDialog } from './RenameQuotationDialog'
import { ChangeSalesPersonDialog } from './SalesPerson'
import { HomeCards } from './HomeCards'
import { LeadStep, leadName, type StartChoice } from './LeadStep'
import s from './quotations.module.css'
import { Pic } from './Pic'

type StatusFilter = 'open' | 'all' | QuotationStatus
const OPEN: QuotationStatus[] = ['draft', 'sent', 'negotiating']
const FILTERS: [StatusFilter, string][] = [['open', 'Open'], ['draft', 'Draft'], ['sent', 'Sent'], ['negotiating', 'Negotiating'], ['confirmed', 'Confirmed'], ['lost', 'Lost'], ['archived', 'Archived'], ['all', 'All']]

export const StatusPill = ({ status }: { status: QuotationStatus }) => <span className={`${s.pill} ${s[`st_${status}`]}`}>{STATUS_LABEL[status]}</span>

export default function ListScreen() {
  const { supabase, profile, loading, signOut, access, accessLoaded, notSetUp, accessError } = useQuotations()
  const router = useRouter()
  const { open: openQuotation, opening } = useOpenQuotation(supabase)
  const params = useSearchParams()
  // Not while the page is still hidden behind the module check: the box takes focus when it appears.
  const shown = useModuleShown()
  const [scope, setScope] = useState<'mine' | 'all'>('mine')
  const [filter, setFilter] = useState<StatusFilter>('open')
  const [q, setQ] = useState('')
  const [order, setOrder] = useState<ListOrder>('activity')
  // Every quotation starts from a Sales lead (20 Nov 2026): "file" = choose the lead, then read the client's message or file
  // (a pasted message, Excel, PDF, photo). New quotation offers the same reading first (6 Dec 2026), "Start empty" beside it.
  const [flow, setFlow] = useState<'file' | null>(null)
  const [picked, setPicked] = useState<StartChoice | null>(null)
  /** The draft the file flow has already started, so trying again does not start a second one. */
  const started = useRef<string | null>(null)
  // The row whose bin was pressed (only rows the database marked may_delete have one).
  const [toDelete, setToDelete] = useState<ListRow | null>(null)
  const [toCopy, setToCopy] = useState<string | null>(null)
  const [toRename, setToRename] = useState<ListRow | null>(null)
  const [toReassign, setToReassign] = useState<ListRow | null>(null)
  const qc = useQueryClient()
  // Holds Sales' Create right: may add a missing lead inside the New quotation window (9 Dec 2026).
  const { canCreate: canAddLead } = useSalesAccess()

  const listQ = useQuery({ queryKey: quotationKeys.list(scope), queryFn: () => fetchList(supabase, scope), enabled: accessLoaded, staleTime: 20_000 })
  const rows = useMemo(() => listQ.data ?? [], [listQ.data])
  const counts = useMemo(() => {
    const m: Record<string, number> = { all: rows.length, open: rows.filter(r => OPEN.includes(r.status)).length }
    for (const r of rows) m[r.status] = (m[r.status] ?? 0) + 1
    return m
  }, [rows])
  const visible = useMemo(() => {
    const needle = q.trim().toLowerCase()
    return rows.filter(r => (filter === 'all' ? true : filter === 'open' ? OPEN.includes(r.status) : r.status === filter))
      .filter(r => !needle || [r.quote_no, r.quote_name, r.client_name, r.project_name, r.owner_name].some(v => (v ?? '').toLowerCase().includes(needle)))
  }, [rows, filter, q])
  const openValue = useMemo(() => rows.filter(r => OPEN.includes(r.status)).reduce((t, r) => t + Number(r.value_before_gst || 0), 0), [rows])

  if (loading) return <LoadingScreen />
  const showNew = shown && params.get('new') === '1' && access.create
  // The desk (edit + see all) and Admin may put a quotation on a salesperson's page, e.g. an Excel quotation they were sent.
  const canAssign = mayAssign(access)
  const begin = async (c: StartChoice) => {
    const id = await startQuotation(supabase, c.lead.id, { name: c.name, ownerId: c.ownerId })
    await qc.invalidateQueries({ queryKey: ['quotations', 'list'] })
    router.push(`/quotations/${id}`)
  }
  // Also drops ?lead= (the lead chosen on the way back from Sales' Add lead).
  // The History API, not router.replace: on a page opened straight at ?new=1 (the menu's New quotation, a refresh),
  // router.replace left ?new=1 in the address, so Cancel and × did nothing.
  const closeNew = () => window.history.replaceState(null, '', '/quotations')

  return (
    <QuotationsLayout
      profile={profile} access={access} onSignOut={signOut}
      title="Quotations" subtitle={listQ.isSuccess ? `${counts.open} open · ${formatINR(openValue)} before GST` : undefined}
      actions={access.create ? (
        <span style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <button className={s.btn} onClick={() => setFlow('file')} disabled={!profile}><FileUp size={16} aria-hidden /> From client&apos;s message or file</button>
          <button className={`${s.btn} ${s.btnPrimary}`} onClick={() => router.push('/quotations?new=1')}><Plus size={16} /> New quotation</button>
        </span>
      ) : undefined}
    >
      <div className={s.wrap}>
        {notSetUp && <div className={`${s.notice} ${s.noticeWarn}`}><b>Quotations is being set up.</b> Its database part has not been applied yet. Once it is, this page fills in by itself.</div>}
        {!notSetUp && accessError && <div className={`${s.notice} ${s.noticeBad}`}>{errorText(accessError)}</div>}
        {!notSetUp && accessLoaded && profile && <HomeCards supabase={supabase} enabled userId={profile.id} onSeeTheirs={name => { setScope('all'); setFilter('all'); setQ(name) }} />}
        {!notSetUp && accessLoaded && (access.admin || (access.edit && access.view_all)) && <PriceQueue supabase={supabase} />}
        {!notSetUp && accessLoaded && (
          <div className={s.card}>
            {(access.view_all || access.admin) && (
              <div className={s.tabs} role="tablist">
                <button className={s.tab} role="tab" aria-selected={scope === 'mine'} onClick={() => setScope('mine')}>My quotations</button>
                <button className={s.tab} role="tab" aria-selected={scope === 'all'} onClick={() => setScope('all')}>Everyone&apos;s</button>
              </div>
            )}
            <div className={s.toolbar}>
              <label className={s.search} style={{ position: 'relative' }}>
                <Search size={15} style={{ position: 'absolute', left: 10, top: 10, color: 'var(--boe-text-muted)' }} aria-hidden />
                <input className={s.input} style={{ paddingLeft: 32 }} placeholder="Search lead, quotation or person" value={q} onChange={e => setQ(e.target.value)} aria-label="Search quotations" />
              </label>
              <div className={s.chips}>
                {/* Lost and Archived only when there is something in them. */}
                {FILTERS.filter(([k]) => (k !== 'lost' && k !== 'archived') || counts[k] || filter === k).map(([k, label]) => (
                  <button key={k} className={s.fchip} aria-pressed={filter === k} onClick={() => setFilter(k)}>{label} <span className={s.muted}>{counts[k] ?? 0}</span></button>
                ))}
              </div>
              <label className={s.lsOrder}>Order by
                <select className={s.input} value={order} onChange={e => setOrder(e.target.value as ListOrder)}>
                  {ORDERS.map(([k, label]) => <option key={k} value={k}>{label}</option>)}
                </select>
              </label>
            </div>
            {listQ.isLoading && <div className={s.empty}>Loading quotations…</div>}
            {listQ.isError && <div className={s.cardBody}><div className={`${s.notice} ${s.noticeBad}`}>{errorText(listQ.error)}</div></div>}
            {listQ.isSuccess && visible.length === 0 && (
              <div className={s.empty}>
                <FileText size={28} aria-hidden />
                <h3>{rows.length === 0 ? 'No quotations yet' : 'Nothing matches'}</h3>
                <div>{rows.length === 0 ? 'Start one from the client’s requirement: room types, products, prices.' : 'Change the search or the status filter.'}</div>
                {rows.length === 0 && access.create && <div style={{ marginTop: 12 }}><button className={`${s.btn} ${s.btnPrimary}`} onClick={() => router.push('/quotations?new=1')}><Plus size={16} /> New quotation</button></div>}
              </div>
            )}
            {visible.length > 0 && (
              <div className={s.lsWrap}>
                <table className={`${s.table} ${s.lsTable}`}>
                  <thead><tr><th>Lead</th><th aria-label="Picture" /><th className={s.lsQuote}>Quotation</th><th className={s.lsWho}>Sales person</th><th className={s.right}>Before GST</th><th className={s.lsStatus}>Status</th><th className={s.lsAct}>Last activity</th><th aria-label="Actions" /></tr></thead>
                  {byLead(sortRows(visible, order)).map(group => (
                    <tbody key={group[0].id}>{group.map((r, i) => <Row key={r.id} r={r} lead={i ? 0 : group.length} opening={opening === r.id} url={p => pictureUrl(supabase, p)} onOpen={() => openQuotation(r.id)} onDelete={() => setToDelete(r)} onDuplicate={access.create || access.admin ? () => setToCopy(r.id) : undefined} onRename={r.may_edit ? () => setToRename(r) : undefined} onSalesPerson={canAssign ? () => setToReassign(r) : undefined} />)}</tbody>
                  ))}
                </table>
              </div>
            )}
          </div>
        )}
      </div>
      {toCopy && profile && <DuplicateQuotationDialog supabase={supabase} id={toCopy} userId={profile.id} canAssign={canAssign} canAddLead={canAddLead}
        onClose={() => setToCopy(null)} onMade={newId => { setToCopy(null); openQuotation(newId) }} />}
      {toRename && <RenameQuotationDialog supabase={supabase} id={toRename.id} quoteNo={toRename.quote_no} name={toRename.quote_name ?? null}
        onClose={() => setToRename(null)} onRenamed={() => { setToRename(null); void qc.invalidateQueries({ queryKey: quotationKeys.one(toRename.id) }) }} />}
      {toReassign && profile && <ChangeSalesPersonDialog supabase={supabase} id={toReassign.id} quoteNo={toReassign.quote_no} ownerId={toReassign.owner_id} ownerName={toReassign.owner_name} userId={profile.id}
        onClose={() => setToReassign(null)} onChanged={() => setToReassign(null)} />}
      {toDelete && <DeleteQuotationDialog supabase={supabase} target={toDelete} onClose={() => setToDelete(null)} onDeleted={() => setToDelete(null)} />}
      {showNew && profile && !picked && (
        <LeadStep supabase={supabase} userId={profile.id} canAssign={canAssign} canAddLead={canAddLead} initialLeadId={params.get('lead')} title="New quotation" action="Read the client’s message or file" onClose={closeNew}
          hint="Has the client sent a message, photos or a file? Choose the lead, then let BOE read it: the products, sizes and quantities fill in by themselves."
          onPick={async c => { setPicked(c); setFlow('file'); closeNew() }} alt={{ label: 'Start empty', onPick: begin }} />
      )}
      {flow === 'file' && profile && !picked && (
        <LeadStep supabase={supabase} userId={profile.id} canAssign={canAssign} canAddLead={canAddLead} askSent={canAssign} title="Start from the client’s message or file" action="Next"
          onClose={() => setFlow(null)} onPick={async c => { setPicked(c) }} />
      )}
      {flow === 'file' && profile && picked && (
        <ImportDialog supabase={supabase} userId={profile.id} areas={[]} start lead={{ name: leadName(picked.lead) }} onClose={() => { started.current = null; setPicked(null); setFlow(null) }}
          onAdd={async (areas, lines, info) => {
            // The quotation from the lead (the client's details are the lead's), then its rooms and products in one save; the builder opens on it.
            // A retry after a failed save goes on with the draft already started: its name is taken on this lead.
            const id = (started.current ??= await startQuotation(supabase, picked.lead.id, { name: picked.name, ownerId: picked.ownerId, source: 'Client file' }))
            const q = await fetchQuotation(supabase, id)
            const header = {
              ...q.header, project_name: info.project_name.trim() || q.header.project_name, supply_state: info.supply_state || q.header.supply_state,
              gst_mode: info.supply_state ? gstModeForState(info.supply_state) : q.header.gst_mode, project_type: info.project_type || q.header.project_type,
            }
            await saveQuotation(supabase, id, saveDoc(header, areas, lines, q.updated_at))
            // A quotation that already went out as Excel: record it as Sent (the date of the first send is today; the owner can reopen it).
            if (picked.alreadySent) await setStatus(supabase, id, 'sent', 'Added from a quotation already sent to the client')
            await qc.invalidateQueries({ queryKey: ['quotations', 'list'] })
            started.current = null
            router.push(`/quotations/${id}`)
          }} />
      )}
    </QuotationsLayout>
  )
}

// Columns (owner, 12 Dec 2026, design B): Lead (the client's name, once for all of its quotations), picture, Quotation (its name, number
// and the project when it differs), Sales person, Before GST, Status, Last activity, and a ⋯ menu. On a phone the lead is a heading
// over its cards; the status, the sales person and the last activity sit under the quotation (`lsMeta`, hidden on a desktop).

/** The latest thing that happened to a quotation: it was changed, or the client opened it. */
export function lastActivity(r: ListRow): { at: number; what: string; day: string } {
  const opened = r.last_opened_at && Date.parse(r.last_opened_at) > Date.parse(r.updated_at) ? r.last_opened_at : null
  const iso = opened ?? r.updated_at
  return { at: Date.parse(iso), what: opened ? 'Opened by the client' : 'Changed', day: formatDateIN(istDateOf(iso)) }
}

// The order of the list (owner, 12 Dec 2026). The quote number's running part is after the last dash; the letters are the person.
const ORDERS = [['activity', 'Last activity: newest'], ['activity_old', 'Last activity: oldest'], ['quote', 'Quote no: newest'], ['quote_old', 'Quote no: oldest']] as const
export type ListOrder = (typeof ORDERS)[number][0]
export function sortRows(rows: ListRow[], order: ListOrder): ListRow[] {
  const key = order.startsWith('quote') ? (r: ListRow) => Number(r.quote_no.slice(r.quote_no.lastIndexOf('-') + 1)) : (r: ListRow) => lastActivity(r).at
  const newest = order.endsWith('_old') ? 1 : -1
  return [...rows].sort((a, b) => newest * (key(a) - key(b)))
}

/** A lead's quotations sit together, where its first one in the chosen order is. A different client name keeps its own group, so no row is shown under another's name. */
export function byLead(rows: ListRow[]): ListRow[][] {
  const groups = new Map<string, ListRow[]>()
  for (const r of rows) {
    const key = r.lead_id ? `${r.lead_id} ${r.client_name}` : r.id
    const g = groups.get(key)
    if (g) g.push(r)
    else groups.set(key, [r])
  }
  return [...groups.values()]
}

type MenuKey = 'rename' | 'duplicate' | 'delete'

/** `lead`: how many quotations share the lead cell this row draws; 0 = the row above draws it. */
export function Row({ r, lead = 1, opening, url, onOpen, onDelete, onDuplicate, onRename, onSalesPerson }: { r: ListRow; lead?: number; opening: boolean; url: (p: string) => string; onOpen: () => void; onDelete: () => void; onDuplicate?: () => void; onRename?: () => void; onSalesPerson?: () => void }) {
  const project = r.project_name && r.project_name !== r.client_name ? r.project_name : ''
  const { what, day } = lastActivity(r)
  // The date stays whole when the column is narrow.
  const activity = <>{what} <span className={s.lsNoWrap}>{day}</span></>
  const actions: MoreActionItem<MenuKey>[] = []
  if (onRename) actions.push({ key: 'rename', label: 'Rename…' })
  if (onDuplicate) actions.push({ key: 'duplicate', label: 'Duplicate…' })
  if (r.may_delete) actions.push({ key: 'delete', label: 'Delete…', danger: true })
  return (
    <tr onClick={onOpen} onKeyDown={e => { if (e.key === 'Enter') onOpen() }} tabIndex={0} className={opening ? s.rowOpening : undefined} aria-busy={opening || undefined}>
      {lead > 0 && (
        // With several quotations beside it the name opens none of them.
        <td className={`${s.lsLead} ${lead > 1 ? s.lsLeadMany : ''}`} rowSpan={lead} onClick={lead > 1 ? e => e.stopPropagation() : undefined}>
          <div className={s.name}>{r.client_name}</div>
          {lead > 1 && <div className={s.sub}>{lead} quotations</div>}
        </td>
      )}
      <td className={s.lsPic}>{r.first_image ? <Pic className={s.thumb} src={url(r.first_image)} alt="" lazy /> : <span className={s.thumbEmpty}><ImageIcon size={16} aria-hidden /></span>}</td>
      <td className={s.lsQuote}>
        {r.quote_name ? <div className={s.name}>{r.quote_name}</div> : onRename ? (
          <button type="button" className={s.addName} aria-label={`Add a name to ${r.quote_no}`}
            onClick={e => { e.stopPropagation(); onRename() }} onKeyDown={e => e.stopPropagation()}>Add name</button>
        ) : <div className={`${s.small} ${s.muted}`}>No name yet</div>}
        <div className={`${s.sub} ${s.num}`}><span className={s.lsNoWrap}>{r.quote_no}</span>{project && ` · ${project}`}{opening && <span className={s.chip} style={{ marginLeft: 8 }} role="status">Opening…</span>}</div>
        <div className={s.lsMeta}>
          <StatusPill status={r.status} />
          <span className={s.lsWho2}><User size={14} aria-hidden /> {r.owner_name ?? '—'}</span>
          <span className={s.sub}>{activity}</span>
        </div>
      </td>
      <td className={s.lsWho}>{onSalesPerson ? (
        <button type="button" className={s.whoBtn} aria-label={`Change the sales person of ${r.quote_no}`} title="Change sales person"
          onClick={e => { e.stopPropagation(); onSalesPerson() }} onKeyDown={e => e.stopPropagation()}>{r.owner_name ?? '—'} <ChevronDown size={14} aria-hidden /></button>
      ) : (r.owner_name ?? '—')}</td>
      <td className={`${s.right} ${s.num} ${s.lsVal}`}><b>{formatINR(Number(r.value_before_gst || 0))}</b></td>
      <td className={s.lsStatus}><StatusPill status={r.status} /></td>
      <td className={`${s.small} ${s.muted} ${s.lsAct}`}>{activity}</td>
      <td className={`${s.right} ${s.lsMore}`} onClick={e => e.stopPropagation()} onKeyDown={e => e.stopPropagation()}>
        <MoreActionsMenu items={actions} ariaLabel={`Actions for ${r.quote_no}`} triggerClassName={s.iconBtn}
          onSelect={k => (k === 'rename' ? onRename?.() : k === 'duplicate' ? onDuplicate?.() : onDelete())} />
      </td>
    </tr>
  )
}
