'use client'

import { useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { FileSpreadsheet, FileUp } from 'lucide-react'
import { AppLink as Link } from '@/components/ui/AppLink'
import { LoadingScreen } from '@/components/ui/atoms'
import { HiringLayout } from '@/components/layout/HiringLayout'
import { Field } from '@/components/vendors/VendorBits'
import { useHiring, useHiringCatalog } from '@/hooks/useHiring'
import { newSubmissionId } from '@/lib/exhibitionLeads/draft'
import { importCandidates, readResume, readResumeNote, saveCandidate, type ImportResult } from '@/lib/hiring/api'
import { HIRING_KEY, SOURCES, type Source } from '@/lib/hiring/constants'
import { HIRING_FILE_ACCEPT, HIRING_FILE_TYPES_LABEL, nameFromFileName, refuseFile, uploadCandidateFiles } from '@/lib/hiring/files'
import { FIELD_NAMES, readSheet, type SheetField } from '@/lib/hiring/importSheet'
import v from '@/components/vendors/vendors.module.css'
import h from './hiring.module.css'

// Two ways to bring in many people at once:
//   1. A pile of resumes (the Gmail label, a Drive folder): each file becomes a candidate named from its file name,
//      marked "Needs details" until someone reads it and adds the phone number. Since piece 5 the AI reads each one
//      straight after it is added and fills the name, phone and the rest (only boxes still empty).
//   2. A job portal's Excel or CSV export: one candidate a row. A number already in the bank is named, not added again.

type Item = { file: File; key: string; state: 'waiting' | 'done' | 'failed'; id?: string; why?: string; ai?: string }
type Sheet = { fileName: string; sheetName: string; read: Extract<ReturnType<typeof readSheet>, { ok: true }> }

export default function UploadScreen() {
  const { supabase, profile, canCreate, loading, signOut } = useHiring()
  const catalog = useHiringCatalog(supabase, !!profile)
  const qc = useQueryClient()
  const [source, setSource] = useState<Source>('email')
  const [detail, setDetail] = useState('')
  const [roleId, setRoleId] = useState('')
  const [items, setItems] = useState<Item[]>([])
  const [running, setRunning] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  const [sheet, setSheet] = useState<Sheet | null>(null)
  const [result, setResult] = useState<ImportResult | null>(null)

  if (loading || !profile) return <LoadingScreen />
  if (!canCreate) {
    return (
      <HiringLayout profile={profile} onSignOut={signOut} title="Upload Resumes">
        <div className={v.wrapWide}>
          <div className={`${v.banner} ${v.bannerWarn}`} role="alert">Your access level cannot add candidates. Ask an administrator for Contributor access.</div>
        </div>
      </HiringLayout>
    )
  }

  const departments = catalog.data?.departments ?? []
  const roles = (catalog.data?.roles ?? []).filter(r => r.is_active)

  function pickResumes(list: FileList | null) {
    const picked = Array.from(list ?? [])
    const refused = picked.map(refuseFile).filter(Boolean)
    setProblem(refused.length > 0 ? `Left out: ${refused.join('. ')}.` : null)
    setItems(old => [...old.filter(i => i.state !== 'done'),
      ...picked.filter(f => !refuseFile(f)).map(file => ({ file, key: newSubmissionId(), state: 'waiting' as const }))].slice(0, 200))
  }

  async function uploadAll() {
    setRunning(true)
    setProblem(null)
    // One at a time: a phone on shop Wi-Fi, and each file is its own candidate (a retry reuses the same key).
    for (const item of items) {
      if (item.state === 'done') continue
      let next: Item
      try {
        const res = await saveCandidate(supabase, item.key, null, {
          full_name: nameFromFileName(item.file.name), source, source_detail: detail, role_ids: roleId ? [roleId] : [],
        })
        await uploadCandidateFiles(supabase, res.id, [{ file: item.file, kind: 'resume' }])
        // A failed reading never fails the upload: the person is in the bank either way.
        next = { ...item, state: 'done', id: res.id, ai: readResumeNote(await readResume(supabase, res.id)) }
      } catch (e) {
        next = { ...item, state: 'failed', why: e instanceof Error ? e.message : 'Did not upload.' }
      }
      setItems(list => list.map(i => (i.key === item.key ? next : i)))
    }
    await qc.invalidateQueries({ queryKey: [HIRING_KEY] })
    setRunning(false)
  }

  async function pickSheet(file: File | undefined) {
    setSheet(null)
    setResult(null)
    setProblem(null)
    if (!file) return
    try {
      const XLSX = await import('xlsx')
      const wb = XLSX.read(await file.arrayBuffer(), { cellDates: false })
      for (const name of wb.SheetNames) {
        const grid = XLSX.utils.sheet_to_json<unknown[]>(wb.Sheets[name], { header: 1, defval: '', raw: false })
        const read = readSheet(grid)
        if (read.ok && read.rows.length > 0) { setSheet({ fileName: file.name, sheetName: name, read }); return }
      }
      setProblem(`${file.name}: no sheet has a column for the name and the phone number in its first 10 rows.`)
    } catch {
      setProblem(`${file.name} could not be read. Save it as .xlsx or .csv and try again.`)
    }
  }

  async function importSheet() {
    if (!sheet) return
    setRunning(true)
    setProblem(null)
    const total: ImportResult = { created: 0, duplicates: [], refused: [] }
    try {
      for (let i = 0; i < sheet.read.rows.length; i += 500) {
        const r = await importCandidates(supabase, source, detail || sheet.fileName, sheet.read.rows.slice(i, i + 500))
        total.created += r.created
        total.duplicates.push(...r.duplicates)
        total.refused.push(...r.refused)
      }
      setResult(total)
      setSheet(null)
      await qc.invalidateQueries({ queryKey: [HIRING_KEY] })
    } catch (e) {
      setProblem(`${e instanceof Error ? e.message : 'The import stopped.'}${total.created > 0 ? ` ${total.created} were added before it stopped; importing the file again adds only the rest.` : ''}`)
      if (total.created > 0) setResult(total)
    } finally {
      setRunning(false)
    }
  }

  const done = items.filter(i => i.state === 'done').length
  const failed = items.filter(i => i.state === 'failed').length
  const mapped = sheet ? (Object.keys(sheet.read.map) as SheetField[]) : []

  return (
    <HiringLayout profile={profile} onSignOut={signOut} title="Upload Resumes" subtitle="Many people at once">
      <div className={v.wrap}>
        <section className={v.section}>
          <h2 className={v.sectionTitle}>Where they came from</h2>
          <div className={v.grid2}>
            <Field label="Source" htmlFor="u-source">
              <select id="u-source" className={v.select} value={source} onChange={e => setSource(e.target.value as Source)}>
                {SOURCES.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
              </select>
            </Field>
            <Field label="Which ad, post or portal" htmlFor="u-detail">
              <input id="u-detail" className={v.input} value={detail} maxLength={120} placeholder="Instagram ad, Dec 2026"
                     onChange={e => setDetail(e.target.value)} />
            </Field>
          </div>
          <div className={v.hint}>This is saved on everyone you add below. Choose it first.</div>
        </section>

        <section className={v.section}>
          <h2 className={v.sectionTitle}>1. Resume files</h2>
          <Field label="All applied for (optional)" htmlFor="u-role">
            <select id="u-role" className={v.select} value={roleId} onChange={e => setRoleId(e.target.value)}>
              <option value="">Not sorted yet</option>
              {departments.map(d => (
                <optgroup key={d.id} label={d.name}>
                  {roles.filter(r => r.department_id === d.id).map(r => <option key={r.id} value={r.id}>{r.name}</option>)}
                </optgroup>
              ))}
            </select>
          </Field>
          <label className={h.drop}>
            <FileUp size={18} aria-hidden="true" />
            <span>Choose resumes (up to 200 at a time)</span>
            <span className={v.hint}>{HIRING_FILE_TYPES_LABEL}, up to 10 MB each. Each file becomes one candidate, named from the file name.</span>
            <input className="boe-sr-only" type="file" multiple accept={HIRING_FILE_ACCEPT} disabled={running}
                   onChange={e => { pickResumes(e.target.files); e.target.value = '' }} />
          </label>
          {items.length > 0 && (
            <>
              <div className={h.progress} aria-hidden="true"><div className={h.progressBar} style={{ width: `${(done / items.length) * 100}%` }} /></div>
              <div className={v.muted} aria-live="polite">
                {done} of {items.length} added{failed > 0 ? `, ${failed} did not upload` : ''}.
                {done > 0 && !running && <> <Link className={v.linkBtn} href="/hiring?needs=1">See them in the bank</Link></>}
              </div>
              <div>
                {items.map(i => (
                  <div key={i.key} className={h.fileRow}>
                    <span className={h.fileName}>
                      {i.id ? <Link className={v.linkBtn} href={`/hiring/${i.id}`}>{nameFromFileName(i.file.name)}</Link> : nameFromFileName(i.file.name)}
                      <span className={h.fileMeta}> {i.file.name}</span>
                      {i.why && <div className={v.err}>{i.why}</div>}
                      {i.ai && <div className={h.fileMeta}>{i.ai}</div>}
                    </span>
                    <span className={h.fileMeta}>{i.state === 'done' ? 'Added' : i.state === 'failed' ? 'Failed' : 'Waiting'}</span>
                  </div>
                ))}
              </div>
              <div className={`${v.submitBar} ${v.submitBarEnd}`}>
                <button type="button" className={v.secondary} disabled={running} onClick={() => setItems([])}>Clear the list</button>
                <button type="button" className={v.primary} disabled={running || done === items.length} onClick={() => void uploadAll()}>
                  {running ? `Uploading and reading ${done + failed + 1} of ${items.length}…` : failed > 0 ? `Try the ${failed} again` : `Add ${items.length - done} candidate${items.length - done === 1 ? '' : 's'}`}
                </button>
              </div>
            </>
          )}
        </section>

        <section className={v.section}>
          <h2 className={v.sectionTitle}>2. A job portal&apos;s Excel or CSV</h2>
          <label className={h.drop}>
            <FileSpreadsheet size={18} aria-hidden="true" />
            <span>Choose the file downloaded from Indeed, WorkIndia, a Google Form or a Meta lead form</span>
            <span className={v.hint}>It needs a column for the name and one for the phone. Numbers already in the bank are not added twice.</span>
            <input className="boe-sr-only" type="file" accept=".xlsx,.xls,.csv" disabled={running}
                   onChange={e => { void pickSheet(e.target.files?.[0]); e.target.value = '' }} />
          </label>
          {sheet && (
            <div className={v.card}>
              <div className={v.cardTitle}>{sheet.read.rows.length} people found in {sheet.fileName} ({sheet.sheetName}, headings on row {sheet.read.headerRow})</div>
              <div className={v.muted}>Read: {mapped.map(f => FIELD_NAMES[f]).join(', ')}. Other columns are left out.</div>
              <div className={v.tableScroll}>
                <table className={v.table}>
                  <thead><tr><th>Row</th>{mapped.map(f => <th key={f}>{FIELD_NAMES[f]}</th>)}</tr></thead>
                  <tbody>
                    {sheet.read.rows.slice(0, 5).map(r => (
                      <tr key={r.row}><td>{r.row}</td>{mapped.map(f => <td key={f}>{String(r[f] ?? '')}</td>)}</tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div className={`${v.submitBar} ${v.submitBarEnd}`}>
                <button type="button" className={v.secondary} disabled={running} onClick={() => setSheet(null)}>Cancel</button>
                <button type="button" className={v.primary} disabled={running} onClick={() => void importSheet()}>
                  {running ? 'Importing…' : `Import ${sheet.read.rows.length}`}
                </button>
              </div>
            </div>
          )}
          {result && (
            <div className={v.card} role="status">
              <div className={v.cardTitle}>{result.created} added</div>
              {result.duplicates.length > 0 && (
                <div>
                  <div className={v.muted}>{result.duplicates.length} already in the bank (nothing changed):</div>
                  {result.duplicates.slice(0, 50).map(d => (
                    <div key={`${d.row}-${d.id}`} className={v.muted}>Row {d.row}: <Link className={v.linkBtn} href={`/hiring/${d.id}`}>{d.full_name}</Link></div>
                  ))}
                </div>
              )}
              {result.refused.length > 0 && (
                <div>
                  <div className={v.err}>{result.refused.length} left out:</div>
                  {result.refused.slice(0, 50).map(r => <div key={r.row} className={v.muted}>Row {r.row}: {r.why}</div>)}
                </div>
              )}
            </div>
          )}
        </section>

        {problem && <div className={`${v.banner} ${v.bannerErr}`} role="alert">{problem}</div>}
      </div>
    </HiringLayout>
  )
}
