'use client'

import { useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { AppLink } from '@/components/ui/AppLink'
import { useListUrlState } from '@/hooks/useListUrlState'
import { textParam } from '@/lib/listState'
import {
  CATEGORIES, CLIENT_ALLOWS, cityOptions, coverOf, filterProjects, labelOf, metaLine,
  type Project,
} from '@/lib/portfolio/portfolio'
import { PortfolioLayout } from './PortfolioLayout'
import ProjectForm from './ProjectForm'
import { AddMany } from './AddMany'
import { BulkBar } from './BulkBar'
import { addPhotos, usePortfolio, useProjects, useRefresh } from './data'
import styles from './portfolio.module.css'

const PARAMS = { q: textParam(), city: textParam(), category: textParam(), year: textParam(), showcase: textParam(), website: textParam(), removed: textParam() }

export default function ProjectList() {
  const { supabase, profile, canCreate, canEdit, signOut } = usePortfolio()
  const { state: filters, setState } = useListUrlState(PARAMS, { shallow: true })
  const removed = !!filters.removed
  const { data, error, isPending } = useProjects(supabase, removed)
  const [picked, setPicked] = useState<Set<string> | null>(null) // null: not selecting
  const [note, setNote] = useState('')
  const many = useRef<HTMLDialogElement>(null)
  const refresh = useRefresh()
  const router = useRouter()
  const dialog = useRef<HTMLDialogElement>(null)

  const all = data?.projects ?? []
  const shown = filterProjects(all, filters)
  const years = [...new Set(all.map(p => p.year).filter(Boolean))].sort((a, b) => b! - a!)
  // Only what is on screen is ever changed: a filter never leaves a hidden project selected.
  const chosen = shown.filter(p => picked?.has(p.id)).map(p => p.id)
  const toggle = (id: string) => setPicked(was => {
    const next = new Set(was)
    if (!next.delete(id)) next.add(id)
    return next
  })

  const card = (p: Project) => {
    const cover = coverOf(p)
    return (
      <>
        <div className={styles.pic}>
          {cover && data?.urls[cover.path]
            // eslint-disable-next-line @next/next/no-img-element -- a short-lived signed link, not an optimiser host
            ? <img src={data.urls[cover.path]} alt={p.name} loading="lazy" />
            : 'No photo yet'}
          {p.showcase && <span className={styles.star}>★ Important</span>}
        </div>
        <div className={styles.body}>
          <div className={styles.name}>{p.name}</div>
          <div className={styles.meta}>{metaLine(p)}</div>
          <span className={`${styles.badge} ${styles[p.client_allows]}`}>{labelOf(CLIENT_ALLOWS, p.client_allows)}</span>
          {p.on_website && <span className={`${styles.badge} ${styles.web}`}>On website</span>}
        </div>
      </>
    )
  }

  return (
    <PortfolioLayout
      profile={profile} onSignOut={signOut} title="Portfolio" subtitle="Projects you can filter and show"
      actions={<>
        {canCreate && <button className="boe-btn boe-btn-secondary" onClick={() => many.current?.showModal()}>Add many</button>}
        {canCreate && <button className="boe-btn boe-btn-primary" onClick={() => { setNote(''); dialog.current?.showModal() }}>Add project</button>}
      </>}
    >
      <div className={styles.filters}>
        <input className="boe-input" type="search" aria-label="Search" placeholder="Search name, city or order number"
          value={filters.q} onChange={e => setState({ q: e.target.value })} />
        <select className="boe-input" aria-label="City" value={filters.city} onChange={e => setState({ city: e.target.value })}>
          <option value="">All cities</option>
          {cityOptions(all).map(c => <option key={c}>{c}</option>)}
        </select>
        <select className="boe-input" aria-label="Category" value={filters.category} onChange={e => setState({ category: e.target.value })}>
          <option value="">All categories</option>
          {CATEGORIES.map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </select>
        <select className="boe-input" aria-label="Year" value={filters.year} onChange={e => setState({ year: e.target.value })}>
          <option value="">All years</option>
          {years.map(y => <option key={y} value={String(y)}>{y}</option>)}
        </select>
        <label className={styles.check}>
          <input type="checkbox" checked={!!filters.showcase} onChange={e => setState({ showcase: e.target.checked ? '1' : '' })} />
          Important only
        </label>
        <select className="boe-input" aria-label="Website" value={filters.website} onChange={e => setState({ website: e.target.value })}>
          <option value="">Website: all</option>
          <option value="yes">On website</option>
          <option value="no">Not on website</option>
        </select>
        {canEdit && (
          <label className={styles.check}>
            <input type="checkbox" checked={removed} onChange={e => { setPicked(null); setState({ removed: e.target.checked ? '1' : '' }) }} />
            Show removed
          </label>
        )}
        {canEdit && !picked && <button className="boe-btn boe-btn-secondary" onClick={() => setPicked(new Set())}>Select</button>}
        {data && <span className={styles.count} aria-live="polite">{shown.length} of {all.length} projects</span>}
      </div>

      {picked && (
        <BulkBar supabase={supabase} ids={chosen} shown={shown.length} removed={removed}
          onAll={() => setPicked(new Set(shown.map(p => p.id)))} onClear={() => setPicked(new Set())}
          onDone={() => setPicked(null)} />
      )}
      {error && <div className={styles.error} role="alert">The projects could not be loaded. Reload the page. ({error.message})</div>}
      {isPending && <div className={styles.meta}>Loading projects…</div>}
      {data && !shown.length && (
        <div className={styles.meta}>{all.length ? 'No project matches. Clear a filter.' : removed ? 'Nothing has been removed.' : 'No projects yet. Add your first one; only the name is needed.'}</div>
      )}

      <div className={styles.grid}>
        {shown.map(p => picked || removed ? (
          // A removed project has no page of its own, so its card only selects.
          <div key={p.id} className={`${styles.card} ${styles.pickable}`}>
            {card(p)}
            {picked && (
              <label className={`${styles.tick} ${picked.has(p.id) ? styles.selected : ''}`}>
                <input type="checkbox" aria-label={`Select ${p.name}`} checked={picked.has(p.id)} onChange={() => toggle(p.id)} />
              </label>
            )}
          </div>
        ) : (
          <AppLink key={p.id} href={`/portfolio/${p.id}`} className={styles.card}>{card(p)}</AppLink>
        ))}
      </div>

      <dialog ref={dialog} className={styles.dialog} aria-label="Add project">
        <div className={styles.heading}>Add project</div>
        {note && <div className={styles.meta} role="status">{note}</div>}
        <ProjectForm
          submitLabel="Add project"
          onCancel={() => dialog.current?.close()}
          onSave={async (row, photos, another) => {
            setNote('')
            const { data: added, error: failed } = await supabase.from('portfolio_projects').insert(row).select('id').single()
            if (failed) throw new Error(failed.message)
            const problems = [
              ...await addPhotos(supabase, added.id, 'site', photos.site, setNote),
              ...await addPhotos(supabase, added.id, 'factory', photos.factory, setNote),
            ]
            // The project exists by now, so a failed photo is reported, never a reason to save it twice.
            if (problems.length) window.alert(`${row.name} was added. ${problems.join(' ')}`)
            await refresh()
            if (another) setNote(`Added ${row.name}.`)
            else { setNote(''); router.push(`/portfolio/${added.id}`) }
          }}
        />
      </dialog>

      <dialog ref={many} className={styles.dialog} aria-label="Add many projects">
        <AddMany supabase={supabase} existing={all} onClose={() => many.current?.close()} />
      </dialog>
    </PortfolioLayout>
  )
}
