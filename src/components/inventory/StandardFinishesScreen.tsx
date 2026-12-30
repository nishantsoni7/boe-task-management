'use client'

// Inventory, Standard finishes (20271067000000): BOE's own wood, metal, marble, rope and wicker shades. Whoever manages the Fabric Library
// adds them once, and every salesperson can offer them to a client. Fabrics stay in the Fabric Library.

import { useEffect, useMemo, useRef, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { ChevronLeft, ChevronRight, Pencil, Plus, Search } from 'lucide-react'
import { InventoryLayout } from '@/components/layout/InventoryLayout'
import { LoadingScreen } from '@/components/ui/atoms'
import { useInventory } from '@/hooks/useInventory'
import { discardUploads, uploadImage } from '@/lib/inventory/images'
import { standardPictureUrl } from '@/lib/finishes/pictureUrl'
import { FINISH_TYPES, FINISH_TYPE_LABEL, MATERIAL_LABEL, hasChair, many, type FinishType } from '@/lib/orders/finishApprovals'
import { STANDARD_BUCKET, readStandards, saveStandard, standardsKey, type StandardFinish } from '@/lib/orders/finishApprovalsApi'
import { nameFromFile } from '@/lib/orders/standardFinishNames'
import { ChairPreview, noSave } from '@/components/orders/finishes/ChairPreview'
import { Notice, Sheet } from './parts'
import s from './inventory.module.css'

const KINDS = ['wood', 'metal', 'marble', 'rope', 'wicker'] as const
type Kind = (typeof KINDS)[number]
type Row = { file: File; url: string; name: string; code: string; error?: string }

export default function StandardFinishesScreen() {
  const { supabase, profile, loading, signOut, access, pending } = useInventory()
  const manage = !!access.manage_fabrics
  const [kind, setKind] = useState<Kind>('wood')
  const [q, setQ] = useState('')
  const [type, setType] = useState<FinishType | null>(null)
  const [adding, setAdding] = useState<Row[] | null>(null)
  const [viewing, setViewing] = useState<StandardFinish | null>(null)
  const [editing, setEditing] = useState<StandardFinish | null>(null)
  const files = useRef<HTMLInputElement>(null)
  const list = useQuery({ queryKey: standardsKey, queryFn: () => readStandards(supabase), enabled: !loading, staleTime: 30_000 })
  const all = useMemo(() => list.data ?? [], [list.data])
  const needle = q.trim().toLowerCase()
  const ofKind = all.filter(x => x.material === kind)
  const types = FINISH_TYPES.filter(t => ofKind.some(x => x.finish_type === t))
  const shown = ofKind.filter(x => (!type || x.finish_type === type) && `${x.name} ${x.code}`.toLowerCase().includes(needle))
  // The shades on screen, in order: what the arrows in the details window step through.
  const listed = shown.filter(x => manage || x.is_active)
  const step = (by: number) => { const next = listed[listed.findIndex(x => x.id === viewing?.id) + by]; return next && (() => setViewing(next)) }
  if (loading) return <LoadingScreen />
  return (
    <InventoryLayout profile={profile} access={access} pending={pending} onSignOut={signOut} title="Finishes" subtitle={list.isSuccess ? many(all.filter(x => x.is_active).length, 'shade') : undefined}
      actions={manage ? <button type="button" className={`${s.btn} ${s.btnPrimary} ${s.btnSm}`} onClick={() => files.current?.click()}><Plus size={16} /> Add {MATERIAL_LABEL[kind].toLowerCase()} photos</button> : undefined}>
      <div className={s.wrap}>
        <p className={s.hint} style={{ margin: 0 }}>Add a shade once, and every salesperson can offer it to a client. Fabrics stay in the Fabric Library.</p>
        <div className={s.chipRow}>{KINDS.map(k => <button key={k} type="button" aria-pressed={k === kind} className={`${s.chip} ${k === kind ? s.chipOn : ''}`} onClick={() => { setKind(k); setType(null) }}>{MATERIAL_LABEL[k]} <span className={s.chipCount}>{all.filter(x => x.material === k && x.is_active).length}</span></button>)}</div>
        {types.length > 0 && <div className={s.chipRow} role="group" aria-label="Finish type">{[null, ...types].map(t => <button key={t ?? 'all'} type="button" aria-pressed={type === t} className={`${s.chip} ${type === t ? s.chipOn : ''}`} onClick={() => setType(t)}>{t ? FINISH_TYPE_LABEL[t] : 'All'} <span className={s.chipCount}>{t ? ofKind.filter(x => x.finish_type === t).length : ofKind.length}</span></button>)}</div>}
        <div className={s.search} style={{ maxWidth: 480 }}><Search size={18} className={s.searchIcon} aria-hidden />
          <input className={s.searchInput} type="search" autoComplete="off" placeholder="Search name or code" aria-label="Search a shade by name or code" value={q} onChange={e => setQ(e.target.value)} /></div>
        {list.isError && <Notice kind="err">{list.error.message} <button type="button" className={s.linkBtn} onClick={() => void list.refetch()}>Try again</button></Notice>}
        {list.isSuccess && shown.length === 0 && <div className={s.empty}><div className={s.emptyTitle}>{needle ? 'Nothing matches' : `No ${MATERIAL_LABEL[kind].toLowerCase()} shades yet`}</div>
          {!needle && <div className={s.emptyText}>{manage ? 'Add many photos together. Name each photo with its code and name, such as “WD-01 Java 25.jpg”, and both fill in by themselves.' : 'They appear here once the person who manages fabrics adds them.'}</div>}</div>}
        <div className={s.grid}>{shown.map(x => {
          const body = <><div className={s.cardImg}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={standardPictureUrl(x, 'thumb')} alt={x.name} loading="lazy" {...noSave} /></div>
            <div className={s.cardBody}><div className={s.cardName}>{x.name}</div><div className={s.cardCode}>{x.code}{x.finish_type ? ` · ${FINISH_TYPE_LABEL[x.finish_type]}` : ''}{x.is_active ? '' : ' · not offered now'}</div></div></>
          return (manage || x.is_active) && <div key={x.id} className={`${s.card} ${x.is_active ? '' : s.cardOut}`}>
            <button type="button" className={s.shadeOpen} aria-label={`View ${x.name}, ${x.code}`} onClick={() => setViewing(x)}>{body}</button>
            {manage && <button type="button" className={`${s.btn} ${s.btnSm} ${s.shadeEdit}`} aria-label={`Edit ${x.name}, ${x.code}`} onClick={() => setEditing(x)}><Pencil size={14} aria-hidden /> Edit</button>}</div>
        })}</div>
      </div>
      <input ref={files} hidden type="file" multiple accept="image/*" onChange={e => { const fs = Array.from(e.target.files ?? []); e.target.value = ''; if (fs.length) setAdding(fs.map(file => ({ file, url: URL.createObjectURL(file), ...nameFromFile(file.name) }))) }} />
      {adding && <AddSheet kind={kind} rows={adding} onClose={() => setAdding(null)} save={async (r, finish_type) => {
        const path = await uploadImage(supabase, profile!.id, r.file, STANDARD_BUCKET)
        try { await saveStandard(supabase, null, { material: kind, name: r.name.trim(), code: r.code.trim(), image_path: path, is_active: true, finish_type }) } catch (e) { void discardUploads(supabase, [path], STANDARD_BUCKET); throw e }
      }} done={async () => { await list.refetch(); setAdding(null) }} refresh={() => list.refetch()} />}
      {viewing && <ViewSheet item={viewing} onPrev={step(-1)} onNext={step(1)} onClose={() => setViewing(null)} onEdit={manage ? () => { setEditing(viewing); setViewing(null) } : undefined} />}
      {editing && <EditSheet item={editing} onClose={() => setEditing(null)} save={async (x, file) => {
        const image_path = file ? await uploadImage(supabase, profile!.id, file, STANDARD_BUCKET) : x.image_path
        await saveStandard(supabase, x.id, { ...x, image_path }); await list.refetch(); setEditing(null)
      }} />}
    </InventoryLayout>
  )
}

function AddSheet({ kind, rows: start, save, done, refresh, onClose }: { kind: Kind; rows: Row[]; save: (r: Row, type: FinishType | null) => Promise<void>; done: () => Promise<void>; refresh: () => unknown; onClose: () => void }) {
  const [rows, setRows] = useState(start)
  const [type, setType] = useState<FinishType | null>(null)
  const [busy, setBusy] = useState(false)
  const set = (k: number, p: Partial<Row>) => setRows(r => r.map((x, n) => (n === k ? { ...x, ...p } : x)))
  const ok = (kind !== 'metal' || !!type) && rows.length > 0 && rows.every(r => r.name.trim() && r.code.trim())
  const go = async () => {
    setBusy(true)
    const left: Row[] = []
    for (const r of rows) { try { await save(r, type) } catch (e) { left.push({ ...r, error: e instanceof Error ? e.message : 'Not saved. Please try again.' }) } }
    if (!left.length) { await done(); return }
    setRows(left); setBusy(false); void refresh()
  }
  return (
    <Sheet wide title={`Add ${MATERIAL_LABEL[kind].toLowerCase()} shades`} subtitle="Check each name and code" onClose={onClose} busy={busy} footer={<>
      <button type="button" className={s.btn} onClick={onClose} disabled={busy}>Cancel</button>
      <button type="button" className={`${s.btn} ${s.btnPrimary}`} disabled={!ok || busy} onClick={() => void go()}>{busy ? 'Saving…' : `Save ${many(rows.length, 'shade')}`}</button></>}>
      {kind === 'metal' && <TypeField label="Finish type of these shades" value={type} onChange={setType} />}
      {rows.map((r, k) => <div key={r.url} style={{ display: 'flex', gap: 12, alignItems: 'center', flexWrap: 'wrap' }}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={r.url} alt="" style={{ width: 84, height: 64, objectFit: 'cover', borderRadius: 8 }} />
        <label className={s.field} style={{ flex: '1 1 160px' }}><span className={s.label}>Name</span><input className={s.input} maxLength={120} value={r.name} onChange={e => set(k, { name: e.target.value })} /></label>
        <label className={s.field} style={{ flex: '0 1 130px' }}><span className={s.label}>Code</span><input className={s.input} maxLength={40} value={r.code} onChange={e => set(k, { code: e.target.value })} /></label>
        <button type="button" className={s.linkBtn} disabled={busy} aria-label={`Leave out ${r.name || r.file.name}`} onClick={() => setRows(x => x.filter((_, n) => n !== k))}>Leave out</button>
        {r.error && <div style={{ flexBasis: '100%' }}><Notice kind="err">{r.error}</Notice></div>}
      </div>)}
    </Sheet>
  )
}

function TypeField({ label, value, onChange }: { label: string; value: FinishType | null; onChange: (t: FinishType | null) => void }) {
  return <label className={s.field}><span className={s.label}>{label}</span><select className={s.input} value={value ?? ''} onChange={e => onChange((e.target.value || null) as FinishType | null)}><option value="">Choose</option>{FINISH_TYPES.map(t => <option key={t} value={t}>{FINISH_TYPE_LABEL[t]}</option>)}</select></label>
}

/** The pictures on the left, the details on the right. */
function ShadeLayout({ item: x, children }: { item: StandardFinish; children: React.ReactNode }) {
  const picture = standardPictureUrl(x, 'close')
  return <div className={s.shade}>
    {hasChair(x.material) ? <ChairPreview swatch={picture} chair={standardPictureUrl(x, 'chair')} name={x.name} material={x.material} />
      /* eslint-disable-next-line @next/next/no-img-element */
      : <img className={s.shadePhoto} src={picture} alt={x.name} {...noSave} />}
    <div className={s.shadeSide}>{children}</div>
  </div>
}

function ViewSheet({ item: x, onPrev, onNext, onEdit, onClose }: { item: StandardFinish; onPrev?: () => void; onNext?: () => void; onEdit?: () => void; onClose: () => void }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'ArrowLeft') onPrev?.(); if (e.key === 'ArrowRight') onNext?.() }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [onPrev, onNext])
  const facts = [['Code', x.code], ['Material', MATERIAL_LABEL[x.material]], ...(x.finish_type ? [['Finish type', FINISH_TYPE_LABEL[x.finish_type]]] : []), ['Offered to clients', x.is_active ? 'Yes' : 'No']]
  return (
    <Sheet wide="extra" title="Shade details" onClose={onClose} footer={<>
      <button type="button" className={s.btn} onClick={onPrev} disabled={!onPrev} aria-label="Previous shade"><ChevronLeft size={18} aria-hidden /> Previous</button>
      <button type="button" className={s.btn} onClick={onNext} disabled={!onNext} aria-label="Next shade">Next <ChevronRight size={18} aria-hidden /></button>
      <button type="button" className={s.btn} onClick={onClose}>Close</button>
      {onEdit && <button type="button" className={`${s.btn} ${s.btnPrimary}`} onClick={onEdit}><Pencil size={16} aria-hidden /> Edit</button>}</>}>
      <ShadeLayout item={x}>
        <h3 className={s.shadeName}>{x.name}</h3>
        <dl className={s.shadeFacts}>{facts.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
      </ShadeLayout>
    </Sheet>
  )
}

function EditSheet({ item, save, onClose }: { item: StandardFinish; save: (x: StandardFinish, file: File | null) => Promise<void>; onClose: () => void }) {
  const [x, setX] = useState(item)
  const [file, setFile] = useState<File | null>(null)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  return (
    <Sheet wide="extra" title="Edit shade" subtitle="What clients already approved does not change" onClose={onClose} busy={busy} footer={<>
      <button type="button" className={s.btn} onClick={onClose} disabled={busy}>Cancel</button>
      <button type="button" className={`${s.btn} ${s.btnPrimary}`} disabled={busy || !x.name.trim() || !x.code.trim()} onClick={() => { setBusy(true); setErr(''); save(x, file).catch((e: Error) => { setErr(e.message); setBusy(false) }) }}>{busy ? 'Saving…' : 'Save'}</button></>}>
      <ShadeLayout item={x}>
      {err && <Notice kind="err">{err}</Notice>}
      <label className={s.field}><span className={s.label}>Name</span><input className={s.input} maxLength={120} value={x.name} onChange={e => setX({ ...x, name: e.target.value })} /></label>
      <label className={s.field}><span className={s.label}>Code</span><input className={s.input} maxLength={40} value={x.code} onChange={e => setX({ ...x, code: e.target.value })} /></label>
      {x.material === 'metal' && <TypeField label="Finish type" value={x.finish_type} onChange={finish_type => setX({ ...x, finish_type })} />}
      <label className={s.field}><span className={s.label}>New photo, if it changed</span><input className={s.input} type="file" accept="image/*" onChange={e => setFile(e.target.files?.[0] ?? null)} /></label>
      <label style={{ display: 'flex', gap: 10, alignItems: 'center' }}><input type="checkbox" checked={x.is_active} onChange={e => setX({ ...x, is_active: e.target.checked })} />Offer this shade to clients</label>
      </ShadeLayout>
    </Sheet>
  )
}
