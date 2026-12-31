'use client'

import { ChevronDown, Plus } from 'lucide-react'
import { useQuery } from '@tanstack/react-query'
import { useListUrlState } from '@/hooks/useListUrlState'
import { textParam } from '@/lib/listState'
import { SKILLS, readVendor } from '@/lib/repairs/repairs'
import { formatFullDate } from '@/lib/ui'
import { RepairsLayout } from './RepairsLayout'
import { FormDialog, Tel } from './parts'
import { VendorFields } from './VendorFields'
import { REPAIRS_KEY, act, useLayer, useRefresh, useRepairs, useVendors } from './data'
import styles from './repairs.module.css'

const PARAMS = { city: textParam(), skill: textParam() }
type Work = { vendor_id: string; label: string; plan: string | null; resolved_at: string }

export default function VendorList() {
  const { supabase, profile, canReport, canHandle, signOut } = useRepairs()
  const { state, setState } = useListUrlState(PARAMS, { shallow: true })
  const { data, error, isPending } = useVendors(supabase)
  const work = useQuery({
    queryKey: [REPAIRS_KEY, 'vendor-work'],
    queryFn: async () => (await act(supabase, 'repair_vendor_work', {})) as Work[],
  })
  const layer = useLayer('vendor')
  const refresh = useRefresh()
  const mayChange = canReport || canHandle
  const vendors = data ?? []
  const cities = [...new Set(vendors.map(v => v.city))].sort()
  const shown = vendors.filter(v => (!state.city || v.city === state.city) && (!state.skill || v.skills.includes(state.skill)))
  const editing = vendors.find(v => v.id === layer.value)

  return (
    <RepairsLayout supabase={supabase} canReport={canReport} profile={profile} onSignOut={signOut}
      title="Repair vendors" subtitle="People we can call in each city"
      actions={mayChange && <button type="button" className="boe-btn boe-btn-primary" onClick={() => layer.open('new')}><Plus size={18} aria-hidden="true" />Add a vendor</button>}
    >
      <div className={styles.tools}>
        <select className="boe-input" aria-label="City" value={state.city} onChange={e => setState({ city: e.target.value })}>
          <option value="">All cities</option>
          {cities.map(c => <option key={c}>{c}</option>)}
        </select>
        <select className="boe-input" aria-label="Good at" value={state.skill} onChange={e => setState({ skill: e.target.value })}>
          <option value="">Good at anything</option>
          {SKILLS.map(s => <option key={s} value={s}>Good at {s.toLowerCase()}</option>)}
        </select>
      </div>
      {error && <div className={styles.error} role="alert">The vendors could not be loaded. Reload the page. ({error.message})</div>}
      {work.error && <div className={styles.error} role="alert">Their past repairs could not be read. Reload the page.</div>}
      {isPending && <div className={styles.muted}>Loading vendors…</div>}
      {data && !shown.length && (
        <div className={`${styles.panel} ${styles.empty}`}>{vendors.length ? 'Nobody saved for this yet.' : 'No vendor saved yet. Add the first person who did good work for us.'}</div>
      )}
      {cities.filter(c => shown.some(v => v.city === c)).map(c => (
        <section key={c}>
          <h2 className={styles.city}>{c} <span>{shown.filter(v => v.city === c).length}</span></h2>
          <div className={styles.panel}>
            {shown.filter(v => v.city === c).map(v => {
              const past = (work.data ?? []).filter(w => w.vendor_id === v.id)
              return (
                <details key={v.id} className={styles.vendor}>
                  <summary>
                    <div>
                      <b>{v.name}</b>
                      {v.brief && <p>{v.brief}</p>}
                      <div className={styles.tags}>{v.skills.map(s => <span key={s}>{s}</span>)}</div>
                    </div>
                    <div>
                      <Tel phone={v.phone} />
                      <div className={styles.more}>{past.length ? `${past.length} ${past.length === 1 ? 'repair' : 'repairs'} for us` : 'No repair yet'}<ChevronDown size={15} aria-hidden="true" /></div>
                    </div>
                  </summary>
                  <ul>{past.map((w, n) => <li key={n}>{w.plan}<div className={styles.muted}>{w.label}, {formatFullDate(w.resolved_at)}</div></li>)}</ul>
                  <div className={styles.vendorEnd}>
                    <span className={styles.muted}>Added by {v.added?.full_name ?? 'a past member'}</span>
                    {mayChange && <button type="button" className="boe-btn boe-btn-secondary" onClick={() => layer.open(v.id)}>Edit</button>}
                  </div>
                </details>
              )
            })}
          </div>
        </section>
      ))}

      {mayChange && (layer.value === 'new' || editing) && (
        <FormDialog title={editing ? 'Edit vendor' : 'Add a vendor'} onClose={layer.close} buttons={[{ label: 'Save', value: 'save' }]}
          onSend={async form => {
            const v = readVendor(form)
            if (typeof v === 'string') throw new Error(v)
            const same = vendors.find(x => x.phone === v.phone && x.id !== editing?.id)
            if (same) throw new Error(`${same.name} in ${same.city} already has this number.`)
            const { error: failed } = editing
              ? await supabase.from('repair_vendors').update(v).eq('id', editing.id)
              : await supabase.from('repair_vendors').insert(v)
            if (failed) throw new Error(failed.code === '23505' ? 'A vendor with this phone number is already saved.' : failed.message)
            await refresh()
            layer.close()
          }}>
          <VendorFields vendor={editing} cities={cities} />
        </FormDialog>
      )}
    </RepairsLayout>
  )
}
