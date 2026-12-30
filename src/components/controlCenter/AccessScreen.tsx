'use client'

// Control Center › Access.
//
// Pick a module, see who has it, open a person, switch on the sections they need (owner, 24 Dec 2026). "By person" is
// the same screen turned round: pick a person, see their modules. One sheet is open at a time and nothing is stored
// until Save. What is offered and what each choice writes: src/lib/permissions/accessCatalog.ts.

import { Suspense, useEffect, useMemo, useState } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import { AppLink as Link } from '@/components/ui/AppLink'
import { Avatar } from '@/components/ui/atoms'
import { ControlCenterSkeleton } from '@/components/layout/ControlCenterSkeleton'
import { ModuleIcon } from '@/components/modules/ModuleIcons'
import { TeamAccessCard } from '@/components/controlCenter/TeamAccessCard'
import { heldFrom, sameAccess, saveAccess, setByText } from '@/components/controlCenter/accessEdits'
import { MAIN_PATH } from '@/lib/controlCenter/navModel'
import {
  accessSummary, desiredEverything, desiredOff, desiredWithSection, desiredWithTick, isModuleOfferedTo, joinWords,
  moduleWords, openSections, resultSentence, sectionsFor, takenAway, ticksOf, type AccessSection,
} from '@/lib/permissions/accessCatalog'
import {
  useAccessMatrix, useApplySavedAccess, useDepartments, NO_DEPARTMENTS, type AccessMatrixEmployee, type PermissionModuleRef,
} from '@/hooks/queries/useControlCenterData'
import styles from '@/app/admin/control-center/permissions/permissions.module.css'

const UNSAVED_PROMPT = 'You have unsaved access changes. Leave without saving?'
const HREF = { module: `${MAIN_PATH}/permissions/modules`, person: `${MAIN_PATH}/permissions` }

type Held = Record<string, boolean>
/** One line of the list: one person in one module, whichever way round the screen is. */
type Pair = { id: string; emp: AccessMatrixEmployee; mod: PermissionModuleRef; keys: string[]; sections: AccessSection[]; held: Held }

export function AccessScreen({ by }: { by: 'module' | 'person' }) {
  return <Suspense fallback={<ControlCenterSkeleton />}><AccessInner by={by} /></Suspense>
}

function AccessInner({ by }: { by: 'module' | 'person' }) {
  const router = useRouter()
  const param = by === 'module' ? 'module' : 'employee'
  const wanted = useSearchParams().get(param)
  const matrixQuery = useAccessMatrix()
  const applySaved = useApplySavedAccess()
  const depts = useDepartments().data ?? NO_DEPARTMENTS
  const matrix = matrixQuery.data

  const [open, setOpen] = useState<string | null>(null)
  const [draft, setDraft] = useState<Held>({})
  const [adding, setAdding] = useState(false)
  const [search, setSearch] = useState('')
  const [find, setFind] = useState('')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [said, setSaid] = useState('')

  const modules = useMemo(() => (matrix?.modules ?? []).filter(m => isModuleOfferedTo(m.moduleKey, 'member')).sort((a, b) => a.displayName.localeCompare(b.displayName)), [matrix])
  const people = matrix?.employees ?? []
  const chosen = by === 'module' ? modules.find(m => m.moduleKey === wanted) : undefined
  const person = by === 'person' ? people.find(e => e.id === wanted) : undefined

  const pair = (emp: AccessMatrixEmployee, mod: PermissionModuleRef): Pair => {
    const keys = mod.actions.map(a => a.actionKey)
    const all = sectionsFor(mod.moduleKey, mod.displayName, keys)
    // An Administrator's access is their role; only what is granted per person even to them can be changed.
    const sections = emp.role === 'admin' ? all.map(s => ({ ...s, ticks: s.ticks.filter(t => t.perPerson) })) : all
    return { id: `${emp.id}:${mod.moduleKey}`, emp, mod, keys, sections, held: heldFrom(emp.modules[mod.moduleKey] ?? []) }
  }
  const hasAccess = (p: Pair) => openSections(p.sections, p.keys, p.held).length > 0
  const editable = (p: Pair) => p.emp.role !== 'admin' || ticksOf(p.sections).length > 0

  const pairs = (chosen ? people.map(e => pair(e, chosen)) : person ? modules.map(m => pair(person, m)) : []).filter(editable)
  const opened = pairs.find(p => p.id === open)
  const dirty = !!opened && !sameAccess(draft, opened.held)
  // Somebody being added opens at the top, in view, not at their place down a long list.
  const shown = [...pairs.filter(p => p.id === open && !hasAccess(p)), ...pairs.filter(hasAccess)]
  const rest = pairs.filter(p => !hasAccess(p) && p.id !== open)

  useEffect(() => {
    if (!dirty) return
    const warn = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = '' }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [dirty])

  if (matrixQuery.isPending) return <ControlCenterSkeleton />
  if (!matrix) return <p className={styles.error} role="alert">{(matrixQuery.error as Error | null)?.message ?? 'Access could not be loaded.'}</p>

  const first = (e: AccessMatrixEmployee) => e.name.split(' ')[0]
  const team = (e: AccessMatrixEmployee) => depts.find(d => d.department_key === e.team)?.department_name ?? ''
  const nameOf = (p: Pair) => by === 'module' ? p.emp.name : p.mod.displayName

  /** True when there is nothing to lose, or the administrator chose to lose it. */
  const mayLeave = () => !dirty || window.confirm(UNSAVED_PROMPT)
  const close = () => { setOpen(null); setAdding(false); setError('') }
  const pick = (id: string) => {
    if (id === wanted || !mayLeave()) return
    close(); setSaid('')
    router.replace(`${HREF[by]}?${param}=${id}`)
  }
  const edit = (p: Pair) => {
    if (!mayLeave()) return
    close(); setSaid(''); setFind('')
    setOpen(p.id); setDraft(p.held)
  }
  const save = async (p: Pair) => {
    setSaving(true); setError('')
    try {
      applySaved(p.emp.id, p.mod.moduleKey, await saveAccess(p.emp, p.mod.moduleKey, draft))
      void matrixQuery.refetch() // not awaited: it only refreshes "Set by" and anything derived
      setSaid(`Saved. ${resultSentence(first(p.emp), p.mod.displayName, p.sections, p.keys, draft)}`)
      close()
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setSaving(false)
    }
  }

  const options = by === 'module'
    ? modules.map(m => ({ id: m.moduleKey, name: m.displayName, note: String(people.filter(e => e.role !== 'admin' && hasAccess(pair(e, m))).length) }))
    : people.map(e => ({ id: e.id, name: e.is_active ? e.name : `${e.name} (inactive)`, note: e.role === 'admin' ? 'Admin' : team(e) }))
  const q = search.trim().toLowerCase()
  const listed = options.filter(o => !q || `${o.name} ${o.note}`.toLowerCase().includes(q))
  const picked = chosen ?? person
  const words = chosen ? moduleWords(chosen.moduleKey) : null
  const admins = people.filter(e => e.role === 'admin' && e.is_active).map(e => e.name)

  const row = (p: Pair) => {
    const isOpen = p.id === open
    const admin = p.emp.role === 'admin'
    const perPerson = ticksOf(p.sections).filter(t => p.held[t.actionKey]).map(t => t.label)
    const summary = admin ? `Administrator${perPerson.length ? `. ${joinWords(perPerson)}` : ''}` : accessSummary(p.sections, p.keys, p.held)
    const byTeam = admin || p.held.view_all ? undefined : moduleWords(p.mod.moduleKey)?.sections?.find(s => p.held[s.key] && s.everyoneIn?.team === p.emp.team)?.everyoneIn?.says
    return (
      <div key={p.id} className={`${styles.person}${isOpen ? ` ${styles.personOpen}` : ''}`}>
        <div className={styles.summary}>
          {by === 'module' ? <Avatar name={p.emp.name} size={36} /> : <span className={styles.icon}><ModuleIcon moduleKey={p.mod.moduleKey} size={18} /></span>}
          <div>
            <b>{nameOf(p)}</b>
            {by === 'module' && <small>{team(p.emp)}{p.emp.is_active ? '' : ' · Inactive'}</small>}
          </div>
          <div className={styles.what}>{isOpen ? `Now: ${summary}` : summary}{byTeam && <small>{byTeam}</small>}</div>
          {!isOpen && <button type="button" className="boe-btn boe-btn-ghost" onClick={() => edit(p)} aria-label={`Change ${p.emp.name}’s access to ${p.mod.displayName}`}>Change</button>}
        </div>
        {isOpen && sheet(p)}
      </div>
    )
  }

  const sheet = (p: Pair) => {
    const admin = p.emp.role === 'admin'
    const lost = takenAway(p.sections, p.held, draft)
    return (
      <div className={styles.sheet}>
        <div className={styles.sheetTop}>
          <span>What can {first(p.emp)} use in {p.mod.displayName}?</span>
          {!admin && (
            <span>
              <button type="button" className="boe-btn boe-btn-text" onClick={() => setDraft(desiredEverything(p.sections, p.keys, draft))}>Switch on everything</button>
              <button type="button" className="boe-btn boe-btn-text" onClick={() => setDraft(desiredOff(p.keys))}>Remove all</button>
            </span>
          )}
        </div>
        <div className={styles.sections}>
          {p.sections.map(s => {
            const on = admin || openSections([s], p.keys, draft).length > 0
            return (
              <div key={s.key} className={styles.section}>
                <button
                  type="button" role="switch" aria-checked={on} className={styles.switch} disabled={admin}
                  onClick={() => setDraft(desiredWithSection(p.sections, p.keys, s.key, !on, draft))}
                >
                  <i aria-hidden="true" />
                  <span><b>{s.label}</b><small>{admin ? 'Administrators open everything by role' : s.meaning}</small></span>
                </button>
                {on && s.ticks.length > 0 && (
                  <div className={styles.ticks}>
                    {s.ticks.map(t => (
                      <label key={t.actionKey}>
                        <input
                          type="checkbox" checked={draft[t.actionKey] === true}
                          onChange={e => setDraft(desiredWithTick(p.sections, p.keys, t.actionKey, e.target.checked, draft))}
                        />
                        <span><b>{t.label}</b>{t.tag && <em>{t.tag}</em>}<small>{t.meaning}</small></span>
                      </label>
                    ))}
                  </div>
                )}
              </div>
            )
          })}
        </div>
        <div className={styles.foot}>
          <div aria-live="polite">
            <p>{admin ? `${first(p.emp)} is an Administrator and opens everything.` : resultSentence(first(p.emp), p.mod.displayName, p.sections, p.keys, draft)}</p>
            {lost.length > 0 && <p className={styles.lost}>Takes away: {joinWords(lost)}.</p>}
            {!dirty && <small>{setByText(p.emp.modules[p.mod.moduleKey] ?? [])}</small>}
          </div>
          <div className={styles.footButtons}>
            <button type="button" className="boe-btn boe-btn-ghost" onClick={close} disabled={saving}>Cancel</button>
            <button type="button" className="boe-btn boe-btn-primary" onClick={() => void save(p)} disabled={!dirty || saving}>{saving ? 'Saving…' : 'Save'}</button>
          </div>
        </div>
        {error && <p className={styles.error} role="alert">{error}</p>}
      </div>
    )
  }

  const found = rest.filter(p => nameOf(p).toLowerCase().includes(find.trim().toLowerCase()))
  const label = by === 'module' ? 'Module' : 'Person'
  return (
    <>
      <nav className={styles.tabs} aria-label="Start from">
        {(['module', 'person'] as const).map(k => (
          <Link
            key={k} href={HREF[k]} aria-current={by === k ? 'page' : undefined}
            onClick={e => { if (by === k || !mayLeave()) e.preventDefault() }}
          >By {k}</Link>
        ))}
      </nav>
      <div className={styles.layout}>
        {/* A phone picks from one field; a computer keeps the whole list beside the work. */}
        <label className={styles.phonePick}>
          {label}
          <select value={picked ? wanted ?? '' : ''} onChange={e => pick(e.target.value)}>
            <option value="" disabled>Choose a {by}</option>
            {options.map(o => <option key={o.id} value={o.id}>{o.name}</option>)}
          </select>
        </label>
        <div className={styles.panel}>
          <h2>{label}</h2>
          {by === 'person' && <input type="search" className={styles.find} placeholder="Search name or team" aria-label="Search people" value={search} onChange={e => setSearch(e.target.value)} />}
          <div className={styles.panelList}>
            {listed.map(o => (
              <button key={o.id} type="button" className={styles.pick} aria-pressed={o.id === wanted} onClick={() => pick(o.id)}>
                {o.name}<span>{o.note}</span>
              </button>
            ))}
            {listed.length === 0 && <p className={styles.note}>No matches.</p>}
          </div>
        </div>

        <section className={styles.work}>
          {said && <div className={styles.saved} role="status">{said}</div>}
          {!picked ? (
            <div className={styles.empty}>Pick a {by} to see {by === 'module' ? 'who can use it' : 'what they can use'}.</div>
          ) : (
            <>
              <div className={styles.top}>
                <div>
                  <h2>{chosen?.displayName ?? person?.name}</h2>
                  <p>{chosen ? words?.blurb ?? chosen.description : [person && team(person), `${shown.filter(hasAccess).length} of ${modules.length} modules`].filter(Boolean).join(' · ')}</p>
                </div>
                {rest.length > 0 && (
                  <button type="button" className="boe-btn boe-btn-primary" aria-expanded={adding} onClick={() => { if (mayLeave()) { const next = !adding; close(); setSaid(''); setFind(''); setAdding(next) } }}>
                    {chosen ? 'Give access to someone' : 'Add a module'}
                  </button>
                )}
              </div>
              {adding && (
                <div className={styles.add}>
                  <input type="search" autoFocus className={styles.find} placeholder={chosen ? 'Type a name' : 'Type a module'} aria-label={chosen ? 'Find a person' : 'Find a module'} value={find} onChange={e => setFind(e.target.value)} />
                  <div className={styles.names}>
                    {found.map(p => <button key={p.id} type="button" onClick={() => edit(p)}>{nameOf(p)}{chosen && !p.emp.is_active ? ' (inactive)' : ''}</button>)}
                    {found.length === 0 && <span className={styles.note}>No matches.</span>}
                  </div>
                </div>
              )}
              {person?.role === 'admin' && <p className={styles.note}>{first(person)} is an Administrator and opens every module. Only what is granted per person shows here.</p>}
              <div className={styles.card}>
                {shown.map(row)}
                {shown.length === 0 && <div className={styles.empty}>{chosen ? 'Nobody has access yet.' : 'No modules yet.'}</div>}
              </div>
              {chosen && <p className={styles.note}>Administrators ({joinWords(admins)}) open every module.</p>}
              {person?.role === 'manager' && <p className={styles.note}>The Manager role adds four things no switch here shows: the All Tasks page, creating attendance-only employees, reading every EOD log, and recording fabric and finish approvals on orders.</p>}
              {person && <p className={styles.note}>Attendance and Payroll are not listed: people see their own record, and only administrators manage them.</p>}
              {words?.note && <p className={styles.note}>{words.note}</p>}
              {words?.related?.map(r => <p key={r.href} className={styles.note}>{r.label}: <Link href={r.href}>{r.where}</Link></p>)}
              {/* A team rule opens the module's one door, so it is offered only where the module is one switch. */}
              {chosen && !words?.sections && (
                <details key={chosen.moduleKey} className={styles.team}>
                  <summary>Give a whole team access</summary>
                  <TeamAccessCard moduleKey={chosen.moduleKey} moduleName={chosen.displayName} onSaved={() => { void matrixQuery.refetch() }} />
                </details>
              )}
            </>
          )}
        </section>
      </div>
    </>
  )
}
