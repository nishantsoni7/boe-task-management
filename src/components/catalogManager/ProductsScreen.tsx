'use client'

import { useState } from 'react'
import { useListUrlState } from '@/hooks/useListUrlState'
import { textParam } from '@/lib/listState'
import { STATUSES, filterProducts, mainFrame, missingDetails, photoIssues, positionFor, sizeText, sizesText, type Product } from '@/lib/catalogManager/catalog'
import form from '@/components/portfolio/portfolio.module.css'
import { CatalogScreen, type ScreenProps } from './CatalogLayout'
import { GroupOptions, ProductDialog } from './ProductDialog'
import { updateProducts, type ProductRow } from './data'
import { Thumb, useSave } from './parts'
import s from './catalogManager.module.css'

const PARAMS = { q: textParam(), group: textParam(), status: textParam() }

export default function ProductsScreen() {
  return <CatalogScreen title="Catalog Manager" subtitle="Products" body={Products} />
}

export function Products({ cat, data }: ScreenProps) {
  const { state: filters, setState } = useListUrlState(PARAMS, { shallow: true })
  const [open, setOpen] = useState<string | null>(null) // a product id, or 'new'
  const [picked, setPicked] = useState<Set<string> | null>(null) // null: not selecting
  const removed = filters.status === 'removed'
  const kind = data.settings.kind

  const live = data.products.filter(p => !p.removed_at)
  const shown = filterProducts(data.products, filters, kind)
  // Only what is on screen is ever changed: a filter never leaves a hidden product selected.
  const chosen = shown.filter(p => picked?.has(p.id)).map(p => p.id)
  const toggle = (id: string) => setPicked(was => {
    const next = new Set(was)
    if (!next.delete(id)) next.add(id)
    return next
  })
  const family = (p: Product) => {
    const group = data.groups.find(g => g.id === p.group_id)
    return group ? `${data.sections.find(x => x.id === group.section_id)?.name} › ${group.name}` : 'Not placed'
  }

  return (
    <>
      <div className={form.filters}>
        <input className="boe-input" type="search" aria-label="Search" placeholder="Search code, name or material"
          value={filters.q} onChange={e => setState({ q: e.target.value })} />
        <select className="boe-input" aria-label="Family" value={filters.group} onChange={e => setState({ group: e.target.value })}>
          <option value="">All families</option>
          <GroupOptions data={data} />
        </select>
        <select className="boe-input" aria-label="Show" value={filters.status} onChange={e => { setPicked(null); setState({ status: e.target.value }) }}>
          {STATUSES.map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </select>
        {cat.canEdit && !picked && <button className="boe-btn boe-btn-secondary" onClick={() => setPicked(new Set())}>Select</button>}
        {cat.canCreate && <button className="boe-btn boe-btn-primary" onClick={() => setOpen('new')}>Add product</button>}
        <span className={form.count} aria-live="polite">{shown.length} of {live.length} products</span>
      </div>

      {picked && (
        <BulkBar cat={cat} data={data} ids={chosen} shown={shown.length} removed={removed}
          onAll={() => setPicked(new Set(shown.map(p => p.id)))} onClear={() => setPicked(new Set())} onDone={() => setPicked(null)} />
      )}
      {!shown.length && (
        <div className="boe-empty">{removed ? 'Nothing has been removed.' : live.length ? 'No product matches. Clear a filter.' : 'No products yet. Add the first one; only its code and name are needed.'}</div>
      )}

      {shown.length > 0 && (
        <div className={s.rows}>
          {shown.map(p => {
            const missing = missingDetails(p, kind)
            const size = kind === 'tables' ? sizesText(p) : sizeText(p) && `${sizeText(p)} in`
            const problems = [...photoIssues(p, kind), ...(missing.length ? [`Missing ${missing.join(', ')}`] : [])]
            return (
              // a removed product is only restored, so its row only selects
              <div key={p.id} role="button" tabIndex={0} className={`${s.row} ${p.visible ? '' : s.dim}`}
                onClick={() => (picked ? toggle(p.id) : removed ? cat.canEdit && setPicked(new Set([p.id])) : setOpen(p.id))}
                onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.click() }}>
                {picked
                  ? <input type="checkbox" aria-label={`Select ${p.code}`} checked={picked.has(p.id)} onChange={() => toggle(p.id)} onClick={e => e.stopPropagation()} />
                  : <span />}
                <Thumb product={p} url={data.url} frame={mainFrame(kind)} />
                <span><span className={s.code}>{p.code}</span><br /><span className={s.name}>{p.name}</span></span>
                <span className={s.wideOnly}>{family(p)}<br /><span className={s.note}>{size || 'No size'}{p.material && ` · ${p.material}`}</span></span>
                <span className={`${s.badges} ${s.wideOnly}`}>
                  {p.hero && <span className={`boe-badge boe-badge-working ${s.plain}`}>★ Highlight</span>}
                  {!p.visible && <span className={`boe-badge boe-badge-pending ${s.plain}`}>Hidden</span>}
                  {problems.map(t => <span key={t} className={`boe-badge boe-badge-waiting ${s.plain}`}>{t}</span>)}
                </span>
              </div>
            )
          })}
        </div>
      )}

      {open && <ProductDialog cat={cat} data={data} id={open} onOpen={setOpen} onClose={() => setOpen(null)} />}
    </>
  )
}

const YES_NO = [['true', 'Yes'], ['false', 'No']] as const
const FIELDS = { group_id: 'Move to family', hero: 'Set highlight', visible: 'Set shown in the catalogue' } as const
type Field = keyof typeof FIELDS

function BulkBar({ cat, data, ids, shown, removed, onAll, onClear, onDone }: ScreenProps & {
  ids: string[]
  shown: number
  removed: boolean
  onAll: () => void
  onClear: () => void
  onDone: () => void
}) {
  const [field, setField] = useState<Field>('group_id')
  const [value, setValue] = useState('')
  const { run, busy, error } = useSave()
  const count = `${ids.length} product${ids.length === 1 ? '' : 's'}`

  async function change(patch: ProductRow, question: string) {
    if (window.confirm(question) && await run(() => updateProducts(cat.supabase, ids, patch))) onClear()
  }
  const apply = () => change(
    // moved products go to the end of the family, in code order among themselves
    field === 'group_id' ? { group_id: value, position: positionFor(data.products, '', value) } : { [field]: value === 'true' },
    `${FIELDS[field]} on ${count}?`,
  )

  return (
    <div className={form.bulk} role="toolbar" aria-label="Change selected products">
      <strong>{ids.length} selected</strong>
      <button className="boe-btn boe-btn-secondary" onClick={onAll}>Select all {shown}</button>
      {removed ? (
        <button className="boe-btn boe-btn-primary" disabled={busy || !ids.length} onClick={() => change({ removed_at: null }, `Restore ${count}?`)}>Restore</button>
      ) : (
        <>
          <select className="boe-input" aria-label="What to change" value={field} onChange={e => { setField(e.target.value as Field); setValue('') }}>
            {Object.entries(FIELDS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
          <select className="boe-input" aria-label={FIELDS[field]} value={value} onChange={e => setValue(e.target.value)}>
            <option value="">Choose…</option>
            {field === 'group_id' ? <GroupOptions data={data} /> : YES_NO.map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
          <button className="boe-btn boe-btn-primary" disabled={busy || !ids.length || !value} onClick={apply}>Apply</button>
          <button className="boe-btn boe-btn-secondary" disabled={busy || !ids.length}
            onClick={() => change({ removed_at: new Date().toISOString() }, `Remove ${count} from the catalogue? You can restore them from Show: Removed.`)}>
            Remove
          </button>
        </>
      )}
      <button className="boe-btn boe-btn-text" onClick={onDone}>Done</button>
      {error && <span className={form.error} role="alert">{error}</span>}
    </div>
  )
}
