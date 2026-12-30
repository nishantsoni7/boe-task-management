'use client'

// Hotel Catalog: the standard sizes. Every NEW picture (bed, room piece) is made at these sizes: its grey size guide,
// its words and its catalog PDF page. A picture made earlier keeps its own sizes and is marked "old size" on the
// collection page. Everyone with the Hotel Catalog can read them; "Lock designs" (and administrators) can change them.

import { useCallback, useEffect, useState } from 'react'
import { LoadingScreen } from '@/components/ui/atoms'
import { AppLink as Link } from '@/components/ui/AppLink'
import { HotelCatalogLayout } from '@/components/catalogManager/CatalogLayout'
import { colors } from '@/lib/tokens'
import { DEFAULT_SIZES, fieldLabel, MAX_INCHES, MIN_INCHES, SIZE_GROUPS, sizesProblem, type Sizes } from '@/lib/hotelCatalog/sizes'
import { errorOf, useCatalogSession } from '../useCatalogSession'

type Form = Record<string, Record<string, string>>

const toForm = (sizes: Sizes): Form =>
  Object.fromEntries(Object.entries(sizes).map(([k, g]) => [k, Object.fromEntries(Object.entries(g).map(([f, v]) => [f, String(v)]))]))
const fromForm = (form: Form): Sizes =>
  Object.fromEntries(Object.entries(form).map(([k, g]) => [k, Object.fromEntries(Object.entries(g).map(([f, v]) => [f, v.trim() === '' ? NaN : Number(v)]))]))
const same = (a: Form, b: Form) => JSON.stringify(a) === JSON.stringify(b)
const when = (iso: string) => new Date(iso).toLocaleString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' })

export default function HotelCatalogSizesPage() {
  const { profile, canApprove, call, signOut } = useCatalogSession()
  const [saved, setSaved] = useState<Form | null>(null)
  const [form, setForm] = useState<Form | null>(null)
  const [changed, setChanged] = useState<{ at: string | null; by: string | null }>({ at: null, by: null })
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)

  const load = useCallback(async () => {
    const res = await call('/api/image-editor/catalog/sizes')
    if (!res) return
    if (!res.ok) { setError(await errorOf(res, 'The sizes could not be loaded.')); return }
    const json = (await res.json()) as { sizes: Sizes; updatedAt: string | null; updatedByName: string | null }
    setSaved(toForm(json.sizes))
    setForm(toForm(json.sizes))
    setChanged({ at: json.updatedAt, by: json.updatedByName })
  }, [call])

  // A fetch is started here; every setState in load() runs after its first await (the house fetch-on-mount shape).
  useEffect(() => {
    const startFetch = () => { void load() }
    startFetch()
  }, [load])

  const save = async () => {
    if (!form) return
    const sizes = fromForm(form)
    const problem = sizesProblem(sizes)
    if (problem) { setError(problem); setNotice(null); return }
    setSaving(true); setError(null); setNotice(null)
    const res = await call('/api/image-editor/catalog/sizes', {
      method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ sizes }),
    })
    setSaving(false)
    if (!res) return
    if (!res.ok) { setError(await errorOf(res, 'The sizes could not be saved.')); return }
    await load()
    setNotice('Saved. Every new picture is made at these sizes.')
  }

  if (!profile) return <LoadingScreen message="Loading the standard sizes..." />

  const dirty = !!form && !!saved && !same(form, saved)
  const atOwners = !!form && same(form, toForm(DEFAULT_SIZES))

  return (
    <HotelCatalogLayout
      profile={profile}
      title="Standard sizes"
      subtitle="The sizes every new catalog picture is made at"
      onSignOut={signOut}
    >
      <div style={{ maxWidth: 880 }}>
        <p style={{ margin: '0 0 12px', fontSize: 13 }}>
          <Link href="/catalog-manager/hotel" style={{ color: colors.brandInk }}>All collections</Link>
        </p>

        <div className="boe-card" style={{ padding: 14, marginBottom: 12, fontSize: 13, color: colors.secondary, lineHeight: 1.5 }}>
          All sizes are in inches: width x depth x height. A new picture of a piece follows these sizes: its size guide,
          the words sent with it and its page in the catalog PDF. Pictures already made keep the sizes they were made at,
          and are marked &quot;old size&quot; so you can make a fresh one.
          {changed.at && <> Last changed {when(changed.at)}{changed.by ? ` by ${changed.by}` : ''}.</>}
          {!canApprove && <> Only people with &quot;Lock designs and delete a collection&quot; can change them.</>}
        </div>

        {error && <div className="boe-alert-red" role="alert" style={{ marginBottom: 12, fontSize: 13 }}>{error}</div>}
        {notice && <div className="boe-alert-green" role="status" style={{ marginBottom: 12, fontSize: 13 }}>{notice}</div>}

        {!form && !error && <div className="boe-empty">Loading...</div>}

        {form && (
          <form
            className="boe-card"
            style={{ padding: 14 }}
            onSubmit={e => { e.preventDefault(); void save() }}
          >
            <div style={{ display: 'grid', gap: 10 }}>
              {SIZE_GROUPS.map(group => (
                <fieldset key={group.key} style={{ border: 'none', padding: 0, margin: 0, display: 'flex', gap: 10, alignItems: 'flex-end', flexWrap: 'wrap' }}>
                  <legend style={{ float: 'left', width: 220, padding: '0 0 8px', fontSize: 13, fontWeight: 600, color: colors.primary }}>{group.label}</legend>
                  {group.fields.map(f => (
                    <label key={f} style={{ width: 104 }}>
                      <span className="boe-input-label">{fieldLabel(f)}</span>
                      <input
                        className="boe-input" type="number" inputMode="decimal" step={0.5} min={MIN_INCHES} max={MAX_INCHES}
                        value={form[group.key][f]} disabled={!canApprove || saving}
                        // Scrolling over a focused number box changes it (a 30 was saved as 17, 3 Dec 2026): let the page scroll instead.
                        onWheel={e => e.currentTarget.blur()}
                        onChange={e => {
                          const value = e.target.value
                          setForm(old => old && { ...old, [group.key]: { ...old[group.key], [f]: value } })
                          setNotice(null)
                        }}
                      />
                    </label>
                  ))}
                </fieldset>
              ))}
            </div>

            {canApprove && (
              <div style={{ display: 'flex', gap: 10, marginTop: 16, flexWrap: 'wrap' }}>
                <button type="submit" className="boe-btn boe-btn-primary" disabled={saving || !dirty}>
                  {saving ? 'Saving...' : 'Save sizes'}
                </button>
                <button type="button" className="boe-btn boe-btn-ghost" disabled={saving || !dirty} onClick={() => { setForm(saved); setError(null) }}>
                  Undo changes
                </button>
                <button type="button" className="boe-btn boe-btn-ghost" disabled={saving || atOwners} onClick={() => { setForm(toForm(DEFAULT_SIZES)); setError(null); setNotice(null) }}>
                  Fill in the original sizes
                </button>
              </div>
            )}
          </form>
        )}
      </div>
    </HotelCatalogLayout>
  )
}
