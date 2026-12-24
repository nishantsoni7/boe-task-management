'use client'

import { useState } from 'react'
import { ModuleMemberPicker } from '@/app/admin/control-center/ModuleMemberPicker'
import { useAdminMembers, useAppModules, useControlCenterCache } from '@/hooks/queries/useControlCenterData'
import { createClient } from '@/lib/supabase/client'
import { CcSection, cc } from './CcPrimitives'

// Control Center › Staff experience › Own payslips: who sees their OWN payslip (app_modules.payroll, src/lib/moduleAccess.ts).
// Never anybody else's: company payroll is for administrators only, and nothing here can open it.
export function OwnPayslipsSetting() {
  const modulesQ = useAppModules()
  const membersQ = useAdminMembers()
  const { setModules } = useControlCenterCache()
  const [draft, setDraft] = useState<string[] | null>(null)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [saved, setSaved] = useState('')

  const row = modulesQ.data?.find(m => m.module_key === 'payroll')
  if (modulesQ.isError || membersQ.isError || (modulesQ.data && !row)) {
    return <div className={cc.error} role="alert">The list could not be read, so it cannot be changed. Refresh the page to try again.</div>
  }
  if (!row || !membersQ.data) return <div className={cc.muted} style={{ fontSize: 12.5 }}>Loading…</div>

  // Active people only: a person who has left is dropped from the list by the next save.
  const people = membersQ.data
    .filter(m => m.is_active && !m.is_deleted)
    .map(m => ({ id: m.id, full_name: m.full_name, email: m.email, team: m.team }))
    .sort((a, b) => (a.full_name ?? '').localeCompare(b.full_name ?? ''))
  const stored = row.visibility_type === 'live' ? people.map(p => p.id)
    : row.visibility_type === 'custom' ? people.filter(p => row.allowed_user_ids?.includes(p.id)).map(p => p.id) : []
  const chosen = draft ?? stored
  const changed = chosen.length !== stored.length || chosen.some(id => !stored.includes(id))

  const change = (next: string[]) => { setDraft(next); setError(''); setSaved('') }

  const save = async () => {
    setSaving(true); setError(''); setSaved('')
    try {
      const { data: { session } } = await createClient().auth.getSession()
      if (!session) { setError('Your session has expired. Sign in again.'); return }
      const res = await fetch('/api/control-center/modules/payroll', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session.access_token}` },
        body: JSON.stringify({ visibility_type: 'custom', allowed_user_ids: chosen }),
      })
      const json = await res.json().catch(() => null) as { error?: string; allowed_user_ids?: string[] } | null
      if (!res.ok) { setError(json?.error ?? 'Not saved. Try again.'); return }
      const ids = json?.allowed_user_ids ?? chosen
      setModules(prev => prev.map(m => m.module_key === 'payroll'
        ? { ...m, visibility_type: 'custom' as const, allowed_department: null, allowed_user_ids: ids } : m))
      setDraft(null)
      setSaved(`Saved. ${ids.length} ${ids.length === 1 ? 'person sees' : 'people see'} their own payslip.`)
    } catch {
      setError('Not saved. Check the internet connection and try again.')
    } finally {
      setSaving(false)
    }
  }

  return (
    <CcSection title="Who sees their own payslip" description="Each person chosen here sees only their own payslips. Administrators see everyone’s in Payroll.">
      <ModuleMemberPicker
        members={people}
        selectedIds={chosen}
        label="People"
        onToggle={id => change(chosen.includes(id) ? chosen.filter(x => x !== id) : [...chosen, id])}
        onRemove={id => change(chosen.filter(x => x !== id))}
        describeSelection={n => (n === 0 ? 'Choose at least one person.' : `${n} ${n === 1 ? 'person' : 'people'} chosen.`)}
      />
      {error && <div className={cc.error} role="alert">{error}</div>}
      {saved && <div className={cc.success} role="status" style={{ marginTop: 10 }}>{saved}</div>}
      <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 14 }}>
        {changed && <button className="boe-btn boe-btn-ghost" disabled={saving} onClick={() => change(stored)}>Cancel</button>}
        <button className="boe-btn boe-btn-primary" disabled={!changed || saving || chosen.length === 0} onClick={() => void save()}>
          {saving ? 'Saving…' : 'Save'}
        </button>
      </div>
    </CcSection>
  )
}
