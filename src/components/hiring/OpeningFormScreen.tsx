'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { AppLink as Link } from '@/components/ui/AppLink'
import { LoadingScreen } from '@/components/ui/atoms'
import { HiringLayout } from '@/components/layout/HiringLayout'
import { Field } from '@/components/vendors/VendorBits'
import { useHiring, useHiringCatalog } from '@/hooks/useHiring'
import { fetchOpening, saveOpening, type OpeningInput } from '@/lib/hiring/api'
import { HIRING_KEY, OPENING_STATUSES, type Opening, type OpeningStatus } from '@/lib/hiring/constants'
import v from '@/components/vendors/vendors.module.css'

// Open a vacancy (no id) or change one (an id), Manager only. Every field is sent on a save: the database replaces
// the row and checks everything again.

const EMPTY: OpeningInput = {
  role_id: '', title: '', seats: '1', urgent: false, salary_min: '', salary_max: '', must_haves: [],
  target_date: '', notes: '', status: 'open',
}

const fromOpening = (o: Opening): OpeningInput => ({
  role_id: o.role_id, title: o.title ?? '', seats: String(o.seats), urgent: o.urgent,
  salary_min: o.salary_min === null ? '' : String(o.salary_min), salary_max: o.salary_max === null ? '' : String(o.salary_max),
  must_haves: o.must_haves, target_date: o.target_date ?? '', notes: o.notes ?? '', status: o.status,
})

export default function OpeningFormScreen({ openingId }: { openingId?: string }) {
  const { supabase, profile, canManage, loading, signOut } = useHiring()
  const catalog = useHiringCatalog(supabase, !!profile)
  const editing = !!openingId
  const existing = useQuery({
    queryKey: [HIRING_KEY, 'opening', openingId],
    queryFn: () => fetchOpening(supabase, openingId as string),
    enabled: !!profile && editing,
  })
  const router = useRouter()
  const qc = useQueryClient()
  const [form, setForm] = useState<OpeningInput | null>(editing ? null : EMPTY)
  // The five must-haves are typed one per line; kept as typed and split on save.
  const [mustText, setMustText] = useState<string | null>(editing ? null : '')
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)

  if (editing && form === null && existing.data) {
    setForm(fromOpening(existing.data))
    setMustText(existing.data.must_haves.join('\n'))
  }
  if (loading || !profile) return <LoadingScreen />
  const title = editing ? 'Change Opening' : 'New Opening'
  if (!canManage) {
    return (
      <HiringLayout profile={profile} onSignOut={signOut} title={title}>
        <div className={v.wrapWide}>
          <div className={`${v.banner} ${v.bannerWarn}`} role="alert">Only a Manager opens and changes vacancies. Ask an administrator for Manager access to Hiring.</div>
        </div>
      </HiringLayout>
    )
  }
  if (!form || mustText === null) {
    return existing.error
      ? <HiringLayout profile={profile} onSignOut={signOut} title={title}><div className={v.wrapWide}><div className={`${v.banner} ${v.bannerErr}`} role="alert">{existing.error instanceof Error ? existing.error.message : 'Could not load the opening.'}</div></div></HiringLayout>
      : <LoadingScreen />
  }

  const departments = catalog.data?.departments ?? []
  const roles = catalog.data?.roles ?? []
  const set = (patch: Partial<OpeningInput>) => setForm(f => (f ? { ...f, ...patch } : f))
  const must = mustText.split('\n').map(x => x.trim()).filter(Boolean)

  async function save() {
    if (!form || busy) return
    if (!form.role_id) { setProblem('Choose the role this opening is for.'); return }
    if (must.length > 5) { setProblem('Keep it to five must-haves.'); return }
    setBusy(true)
    setProblem(null)
    try {
      const res = await saveOpening(supabase, openingId ?? null, { ...form, must_haves: must })
      await qc.invalidateQueries({ queryKey: [HIRING_KEY] })
      router.push(`/hiring/openings/${res.id}`)
    } catch (err) {
      setProblem(err instanceof Error ? err.message : 'Could not save. Try again.')
      setBusy(false)
    }
  }

  return (
    <HiringLayout profile={profile} onSignOut={signOut} title={title}>
      <div className={v.wrap}>
        <div className={v.formStack}>
          <section className={v.section}>
            <h2 className={v.sectionTitle}>The vacancy</h2>
            <Field label="Role" required htmlFor="o-role">
              <select id="o-role" className={v.select} value={form.role_id} onChange={e => set({ role_id: e.target.value })}>
                <option value="">Choose a role</option>
                {departments.map(d => {
                  const opts = roles.filter(r => r.department_id === d.id && ((r.is_active && d.is_active) || r.id === form.role_id))
                  return opts.length === 0 ? null : (
                    <optgroup key={d.id} label={d.name}>{opts.map(r => <option key={r.id} value={r.id}>{r.name}</option>)}</optgroup>
                  )
                })}
              </select>
            </Field>
            <Field label="Title (optional)" hint="Only when the role name is not enough, for example “Carpenter – modular kitchens”." htmlFor="o-title">
              <input id="o-title" className={v.input} value={form.title} maxLength={120} onChange={e => set({ title: e.target.value })} />
            </Field>
            <div className={v.grid2}>
              <Field label="Seats" htmlFor="o-seats">
                <input id="o-seats" className={v.input} inputMode="numeric" value={form.seats} onChange={e => set({ seats: e.target.value })} />
              </Field>
              <Field label="Fill by" htmlFor="o-date">
                <input id="o-date" className={v.input} type="date" value={form.target_date} onChange={e => set({ target_date: e.target.value })} />
              </Field>
            </div>
            <label style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
              <input type="checkbox" checked={form.urgent} onChange={e => set({ urgent: e.target.checked })} /> Urgent
            </label>
          </section>

          <section className={v.section}>
            <h2 className={v.sectionTitle}>Salary a month (rupees)</h2>
            <div className={v.grid2}>
              <Field label="From" htmlFor="o-min">
                <input id="o-min" className={v.input} inputMode="numeric" value={form.salary_min} placeholder="18000" onChange={e => set({ salary_min: e.target.value })} />
              </Field>
              <Field label="Up to" htmlFor="o-max">
                <input id="o-max" className={v.input} inputMode="numeric" value={form.salary_max} placeholder="25000" onChange={e => set({ salary_max: e.target.value })} />
              </Field>
            </div>
          </section>

          <section className={v.section}>
            <h2 className={v.sectionTitle}>Must-haves</h2>
            <Field label="One per line, up to five" hint="For a 3D visualiser: 3ds Max, 2 years, furniture renders." htmlFor="o-must"
                   error={must.length > 5 ? 'Keep it to five.' : undefined}>
              <textarea id="o-must" className={v.textarea} rows={5} value={mustText} onChange={e => setMustText(e.target.value)} />
            </Field>
            <Field label="Notes" htmlFor="o-notes">
              <textarea id="o-notes" className={v.textarea} rows={3} maxLength={2000} value={form.notes} onChange={e => set({ notes: e.target.value })} />
            </Field>
          </section>

          {editing && (
            <section className={v.section}>
              <h2 className={v.sectionTitle}>Status</h2>
              <select className={v.select} aria-label="Status" value={form.status} onChange={e => set({ status: e.target.value as OpeningStatus })}>
                {OPENING_STATUSES.map(s => <option key={s.value} value={s.value}>{s.label}</option>)}
              </select>
              <div className={v.hint}>A closed opening takes nobody new; the people on it stay on it.</div>
            </section>
          )}
        </div>

        {problem && <div className={`${v.banner} ${v.bannerErr}`} role="alert">{problem}</div>}
        <div className={`${v.submitBar} ${v.submitBarEnd}`}>
          <Link className={v.secondary} href={editing ? `/hiring/openings/${openingId}` : '/hiring/openings'}>Cancel</Link>
          <button type="button" className={v.primary} disabled={busy} onClick={() => void save()}>
            {busy ? 'Saving…' : editing ? 'Save changes' : 'Open vacancy'}
          </button>
        </div>
      </div>
    </HiringLayout>
  )
}
