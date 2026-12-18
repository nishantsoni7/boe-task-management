'use client'

import { useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { LoadingScreen } from '@/components/ui/atoms'
import { HiringLayout } from '@/components/layout/HiringLayout'
import { useHiring, useHiringCatalog } from '@/hooks/useHiring'
import { saveDepartment, saveRole } from '@/lib/hiring/api'
import { HIRING_KEY, type Department, type Role } from '@/lib/hiring/constants'
import v from '@/components/vendors/vendors.module.css'
import h from './hiring.module.css'

// Departments and the roles under them. Nothing is ever deleted: a department or role is switched off, which hides
// it from new choices but keeps it on everybody who already has it, so old resumes stay findable.

export default function HiringSettingsScreen() {
  const { supabase, profile, canManage, loading, signOut } = useHiring()
  const catalog = useHiringCatalog(supabase, !!profile)
  const qc = useQueryClient()
  const [problem, setProblem] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [newDept, setNewDept] = useState('')

  if (loading || !profile || catalog.isLoading) return <LoadingScreen />
  if (!canManage) {
    return (
      <HiringLayout profile={profile} onSignOut={signOut} title="Departments & Roles">
        <div className={v.wrapWide}>
          <div className={`${v.banner} ${v.bannerWarn}`} role="alert">Only a Hiring Manager can change departments and roles.</div>
        </div>
      </HiringLayout>
    )
  }

  async function run(action: () => Promise<unknown>): Promise<boolean> {
    setBusy(true)
    setProblem(null)
    try {
      await action()
      await qc.invalidateQueries({ queryKey: [HIRING_KEY] })
      return true
    } catch (e) {
      setProblem(e instanceof Error ? e.message : 'Could not save.')
      return false
    } finally {
      setBusy(false)
    }
  }

  const departments = catalog.data?.departments ?? []
  const roles = catalog.data?.roles ?? []

  return (
    <HiringLayout profile={profile} onSignOut={signOut} title="Departments & Roles" subtitle="What a resume can be sorted into">
      <div className={v.wrap}>
        <div className={v.hint}>Switching something off hides it from new choices. People already sorted into it keep it.</div>
        {problem && <div className={`${v.banner} ${v.bannerErr}`} role="alert">{problem}</div>}
        {departments.map(d => (
          <DepartmentCard key={d.id} d={d} roles={roles.filter(r => r.department_id === d.id)} busy={busy}
                          onSaveDept={(name, active) => run(() => saveDepartment(supabase, d.id, name, active))}
                          onSaveRole={(id, name, active) => run(() => saveRole(supabase, id, id ? null : d.id, name, active))} />
        ))}
        <div className={v.card}>
          <div className={v.cardTitle}>Add a department</div>
          <div className={h.setRow}>
            <input className={v.input} value={newDept} maxLength={80} aria-label="New department" onChange={e => setNewDept(e.target.value)} />
            <button type="button" className={v.primary} disabled={busy || !newDept.trim()}
                    onClick={async () => { if (await run(() => saveDepartment(supabase, null, newDept, true))) setNewDept('') }}>Add</button>
          </div>
        </div>
      </div>
    </HiringLayout>
  )
}

function DepartmentCard({ d, roles, busy, onSaveDept, onSaveRole }: {
  d: Department
  roles: Role[]
  busy: boolean
  onSaveDept: (name: string, active: boolean) => Promise<boolean>
  onSaveRole: (id: string | null, name: string, active: boolean) => Promise<boolean>
}) {
  const [newRole, setNewRole] = useState('')
  return (
    <div className={`${v.card}${d.is_active ? '' : ` ${h.off}`}`}>
      <NameRow label={`Department ${d.name}`} name={d.name} active={d.is_active} busy={busy} onSave={onSaveDept} strong />
      {roles.map(r => (
        <NameRow key={r.id} label={`Role ${r.name}`} name={r.name} active={r.is_active} busy={busy}
                 onSave={(name, active) => onSaveRole(r.id, name, active)} />
      ))}
      <div className={h.setRow}>
        <input className={v.input} value={newRole} maxLength={80} placeholder="New role" aria-label={`New role in ${d.name}`}
               onChange={e => setNewRole(e.target.value)} />
        <button type="button" className={v.secondary} disabled={busy || !newRole.trim()}
                onClick={async () => { if (await onSaveRole(null, newRole, true)) setNewRole('') }}>Add role</button>
      </div>
    </div>
  )
}

function NameRow({ label, name, active, busy, onSave, strong }: {
  label: string; name: string; active: boolean; busy: boolean; strong?: boolean
  onSave: (name: string, active: boolean) => Promise<boolean>
}) {
  const [draft, setDraft] = useState(name)
  const changed = draft.trim() !== name
  return (
    <div className={`${h.setRow}${active ? '' : ` ${h.off}`}`}>
      <input className={v.input} value={draft} maxLength={80} aria-label={label} style={strong ? { fontWeight: 500 } : undefined}
             onChange={e => setDraft(e.target.value)} />
      {changed && <button type="button" className={v.primary} disabled={busy || !draft.trim()} onClick={() => void onSave(draft, active)}>Save</button>}
      <button type="button" className={v.linkBtn} disabled={busy} onClick={() => void onSave(name, !active)}>
        {active ? 'Switch off' : 'Switch on'}
      </button>
    </div>
  )
}
