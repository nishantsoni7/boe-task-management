'use client'

// Hotel Catalog: the master catalogue. One ordered list of the published collections and the team's own pages (intro, middle
// and end pages are only positions in it). Tick what should be in the PDF, make it, look at it, then download or share it.

import { useCallback, useEffect, useRef, useState } from 'react'
import { ArrowDown, ArrowUp, Copy, Download, FilePlus2, FileText, Trash2 } from 'lucide-react'
import { LoadingScreen } from '@/components/ui/atoms'
import { AppLink as Link } from '@/components/ui/AppLink'
import { ImageEditorLayout } from '@/components/layout/ImageEditorLayout'
import { colors } from '@/lib/tokens'
import { MAX_NAME } from '@/lib/hotelCatalog/catalog'
import { EDITION_LINE, MAX_EXTRA_PAGES, MAX_PAGE_LABEL, QUALITIES, type MasterRow, type Quality } from '@/lib/hotelCatalog/master'
import { errorOf, useCatalogSession } from '../useCatalogSession'
import styles from './master.module.css'

type Made = { url: string; downloadUrl: string; fileName: string; bytes: number; days: number }
const API = '/api/image-editor/catalog/master'
/** A page is sent at A4's 300 dots per inch long side. */
const PAGE_LONG_EDGE = 3500
const MAX_UPLOAD = 4_000_000

/** Intro, middle or end: where the page stands among the collections. */
function kindOf(rows: readonly MasterRow[], i: number): string {
  if (rows[i].type === 'collection') return EDITION_LINE[rows[i].edition ?? 'resort']
  if (!rows.slice(0, i).some(r => r.type === 'collection')) return 'Intro page'
  return rows.slice(i).some(r => r.type === 'collection') ? 'Middle page' : 'End page'
}

const toJpeg = async (canvas: HTMLCanvasElement): Promise<Blob> => {
  for (const q of [0.88, 0.75, 0.6]) {
    const blob = await new Promise<Blob | null>(done => canvas.toBlob(done, 'image/jpeg', q))
    if (blob && blob.size <= MAX_UPLOAD) return blob
  }
  throw new Error('That page is too large. Save it as a smaller picture and try again.')
}

export default function MasterCataloguePage() {
  const { profile, canGenerate, call, signOut } = useCatalogSession()
  const [rows, setRows] = useState<MasterRow[] | null>(null)
  const [updatedAt, setUpdatedAt] = useState<string | null>(null)
  const [ticked, setTicked] = useState<ReadonlySet<string>>(new Set())
  const [quality, setQuality] = useState<Quality>('standard')
  /** The typed name; null = the name that fits what is ticked. */
  const [typedTitle, setTypedTitle] = useState<string | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [made, setMade] = useState<Made | null>(null)
  const [copied, setCopied] = useState(false)
  const fileRef = useRef<HTMLInputElement>(null)
  const insertAt = useRef(0)

  const load = useCallback(async () => {
    const res = await call(API)
    if (!res) return
    if (!res.ok) { setError(await errorOf(res, 'The master catalogue could not be loaded.')); setRows(old => old ?? []); return }
    const json = (await res.json()) as { rows: MasterRow[]; updatedAt: string | null }
    setRows(json.rows); setUpdatedAt(json.updatedAt)
    // From a collection's own page: only that one is ticked.
    const only = new URLSearchParams(window.location.search).get('only')
    setTicked(new Set(json.rows.filter(r => !r.waiting && (!only || r.id === only)).map(r => r.id)))
  }, [call])

  // A fetch is started here; every setState in load() runs after its first await (the house fetch-on-mount shape).
  useEffect(() => {
    const startFetch = () => { void load() }
    startFetch()
  }, [load])

  /** Saves the list. When it cannot be saved, the list on the server is loaded again, so the screen never shows an order that is not kept. */
  const save = async (next: MasterRow[], doing: string) => {
    setBusy(doing); setError(null)
    try {
      const res = await call(API, {
        method: 'PUT', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ updatedAt, entries: next.map(r => r.type === 'page' ? { type: r.type, id: r.id, label: r.title } : { type: r.type, id: r.id }) }),
      })
      if (!res) return
      if (!res.ok) { const words = await errorOf(res, 'The master catalogue could not be saved. Please try again.'); await load(); setError(words); return }
      setUpdatedAt(((await res.json()) as { updatedAt: string }).updatedAt)
      setRows(next); setMade(null)
    } catch {
      setError('The master catalogue could not be saved. Please try again.')
    } finally { setBusy(null) }
  }

  const move = (i: number, by: number) => {
    if (!rows) return
    const next = [...rows]
    ;[next[i], next[i + by]] = [next[i + by], next[i]]
    void save(next, 'Saving...')
  }
  const remove = (row: MasterRow) => {
    if (rows && window.confirm(`Remove the page "${row.title}"? Its picture is deleted.`)) void save(rows.filter(r => r.id !== row.id), 'Removing the page...')
  }
  const rename = (row: MasterRow, title: string) => {
    const name = title.replace(/\s+/g, ' ').trim()
    if (rows && name && name !== row.title) void save(rows.map(r => r.id === row.id ? { ...r, title: name } : r), 'Saving...')
  }
  const choosePage = (at: number) => { insertAt.current = at; fileRef.current?.click() }

  /** A picture is one page; every page of a PDF becomes a page. */
  const addFiles = async (files: File[]) => {
    if (!rows) return
    setBusy('Opening the file...'); setError(null)
    const added: MasterRow[] = []
    let problem: string | null = null
    try {
      const { filePages, scanKind } = await import('@/lib/quotations/scanPages')
      for (const file of files) {
        const kind = scanKind(file)
        if (kind !== 'pdf' && kind !== 'photo') throw new Error(`${file.name}: use a PDF or a picture (JPG, PNG, WebP).`)
        const { pages, close } = await filePages(file, 1, () => {})
        try {
          if (rows.filter(r => r.type === 'page').length + added.length + pages.length > MAX_EXTRA_PAGES) throw new Error(`The master catalogue takes up to ${MAX_EXTRA_PAGES} pages of your own.`)
          for (const [n, p] of pages.entries()) {
            setBusy(`Adding page ${n + 1} of ${pages.length}...`)
            const blob = await toJpeg(await p.draw(PAGE_LONG_EDGE))
            const res = await call(`${API}/pages`, { method: 'POST', headers: { 'Content-Type': 'image/jpeg' }, body: blob })
            if (!res) return
            if (!res.ok) throw new Error(await errorOf(res, 'The page could not be stored. Please try again.'))
            const { id } = (await res.json()) as { id: string }
            const name = file.name.replace(/\.[^.]+$/, '').slice(0, MAX_PAGE_LABEL - 9)
            const title = pages.length > 1 ? `${name}, page ${n + 1}` : name
            added.push({ type: 'page', id, label: title, title, pictureUrl: URL.createObjectURL(blob) })
          }
        } finally { close() }
      }
    } catch (e) { problem = e instanceof Error ? e.message : 'That file could not be opened.' }
    setBusy(null)
    if (added.length) {
      setTicked(old => new Set([...old, ...added.map(r => r.id)]))
      await save([...rows.slice(0, insertAt.current), ...added, ...rows.slice(insertAt.current)], 'Saving...')
    }
    if (problem) setError(added.length ? `${problem} The ${added.length} page${added.length === 1 ? '' : 's'} before it ${added.length === 1 ? 'was' : 'were'} added.` : problem)
  }

  const collections = rows?.filter(r => r.type === 'collection') ?? []
  const chosen = collections.filter(r => ticked.has(r.id))
  const all = chosen.length > 1 && chosen.length === collections.filter(r => !r.waiting).length
  const title = typedTitle ?? (chosen.length === 1 ? `${chosen[0].title} - ${EDITION_LINE[chosen[0].edition ?? 'resort']}` : all ? 'Master catalogue' : 'Hotel furniture collections')
  const tick = (id: string, on: boolean) => { setMade(null); setTicked(old => { const next = new Set(old); if (on) next.add(id); else next.delete(id); return next }) }

  const make = async () => {
    setBusy(chosen.length > 3 ? 'Making the catalogue. A large one takes a minute or two...' : 'Making the catalogue...'); setError(null); setMade(null); setCopied(false)
    try {
      const res = await call(`${API}/pdf`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ids: rows!.filter(r => ticked.has(r.id)).map(r => r.id), quality, title }),
      })
      if (!res) return
      if (!res.ok) { setError(await errorOf(res, 'The catalogue could not be made. Please try again.')); return }
      setMade((await res.json()) as Made)
    } catch {
      setError('The catalogue could not be made. Please try again.')
    } finally { setBusy(null) }
  }
  const copy = async () => {
    try { await navigator.clipboard.writeText(made!.url); setCopied(true) } catch { setError('The link could not be copied. Open the PDF and copy its address.') }
  }

  if (!profile) return <LoadingScreen message="Loading the master catalogue..." />
  const off = busy !== null
  // Where "Add intro page" and "Add end page" put theirs: after the intro pages there are, and at the very end.
  const firstCollection = rows?.findIndex(r => r.type === 'collection') ?? -1

  return (
    <ImageEditorLayout profile={profile} title="Master catalogue" subtitle="One PDF of every collection, or of the ones you tick" onSignOut={signOut}>
      {busy && <LoadingScreen message={busy} />}
      <p className={styles.back}><Link href="/image-editor/catalog" style={{ color: colors.brandInk }}>All collections</Link></p>
      {error && <div className="boe-alert-red" role="alert" style={{ marginBottom: 12, fontSize: 13 }}>{error}</div>}
      {rows === null ? <div className="boe-empty">Loading...</div> : (
        <div className={styles.page}>
          <section>
            <div className={styles.bar}>
              <span>{chosen.length} of {collections.length} collections ticked</span>
              <button className="boe-btn boe-btn-ghost" disabled={off} onClick={() => { setMade(null); setTicked(new Set(rows.filter(r => !r.waiting).map(r => r.id))) }}>Tick all</button>
              <button className="boe-btn boe-btn-ghost" disabled={off} onClick={() => { setMade(null); setTicked(new Set()) }}>Untick all</button>
              {canGenerate && <>
                <button className="boe-btn boe-btn-ghost" disabled={off} onClick={() => choosePage(firstCollection < 0 ? 0 : firstCollection)}><FilePlus2 />Add intro page</button>
                <button className="boe-btn boe-btn-ghost" disabled={off} onClick={() => choosePage(rows.length)}><FilePlus2 />Add end page</button>
              </>}
            </div>
            {collections.length === 0 && (
              <div className="boe-card boe-empty">
                <p className="boe-empty-title">No published collections yet</p>
                Open a collection and press Publish. It then shows here.
              </div>
            )}
            <ol className={styles.list}>
              {rows.map((r, i) => (
                <li key={r.id} className={`boe-card ${styles.row}`}>
                  <input type="checkbox" aria-label={`Include ${r.title}`} checked={ticked.has(r.id)} disabled={off || r.waiting} onChange={e => tick(r.id, e.target.checked)} />
                  {r.pictureUrl
                    // eslint-disable-next-line @next/next/no-img-element
                    ? <img src={r.pictureUrl} alt="" loading="lazy" decoding="async" /> : <i />}
                  <div className={styles.name}>
                    {r.type === 'page' && canGenerate
                      ? <input key={r.title} className="boe-input" aria-label="Page name (not printed)" title="Only for this list; not printed" maxLength={MAX_PAGE_LABEL} defaultValue={r.title} disabled={off} onBlur={e => rename(r, e.target.value)} />
                      : r.type === 'collection' ? <Link href={`/image-editor/catalog/${r.id}`}>{r.title}</Link> : <b>{r.title}</b>}
                    <span>{kindOf(rows, i)}{r.type === 'collection' && `, ${r.pieces} piece${r.pieces === 1 ? '' : 's'}`}{r.waiting && '. Its king bed is not locked, so it cannot be included yet'}</span>
                  </div>
                  {canGenerate && (
                    <div className={styles.tools}>
                      <button className="boe-btn boe-btn-ghost" title="Move up" aria-label={`Move ${r.title} up`} disabled={off || i === 0} onClick={() => move(i, -1)}><ArrowUp /></button>
                      <button className="boe-btn boe-btn-ghost" title="Move down" aria-label={`Move ${r.title} down`} disabled={off || i === rows.length - 1} onClick={() => move(i, 1)}><ArrowDown /></button>
                      <button className="boe-btn boe-btn-ghost" title="Add a page below" aria-label={`Add a page below ${r.title}`} disabled={off} onClick={() => choosePage(i + 1)}><FilePlus2 /></button>
                      {r.type === 'page' && <button className="boe-btn boe-btn-ghost" title="Remove this page" aria-label={`Remove ${r.title}`} disabled={off} onClick={() => remove(r)}><Trash2 /></button>}
                    </div>
                  )}
                </li>
              ))}
            </ol>
            <input
              ref={fileRef} type="file" hidden multiple accept=".pdf,.jpg,.jpeg,.png,.webp" aria-label="Pages to add"
              onChange={e => { const files = [...(e.target.files ?? [])]; e.target.value = ''; if (files.length) void addFiles(files) }}
            />
          </section>

          <aside className={`boe-card ${styles.side}`}>
            {canGenerate ? <>
              <label>
                <span className="boe-input-label">Name of the file</span>
                <input className="boe-input" maxLength={MAX_NAME} value={title} disabled={off} onChange={e => { setMade(null); setTypedTitle(e.target.value || null) }} />
              </label>
              <fieldset disabled={off}>
                <legend className="boe-input-label">Kind of file</legend>
                {(Object.keys(QUALITIES) as Quality[]).map(q => (
                  <label key={q}>
                    <input type="radio" name="quality" checked={quality === q} onChange={() => { setMade(null); setQuality(q) }} />
                    <span><b>{QUALITIES[q].label}</b> {QUALITIES[q].hint}</span>
                  </label>
                ))}
              </fieldset>
              <button className={`boe-btn ${made ? 'boe-btn-ghost' : 'boe-btn-primary'}`} disabled={off || chosen.length === 0 || !title.trim()} onClick={() => void make()}>
                <FileText />{all ? 'Make the master catalogue' : 'Make the catalogue'}
              </button>
              <p>
                {chosen.length > 1 && 'A contents page with links is added before the first collection. '}
                Your own pages work best at A4 landscape. They are added as pictures, so links inside them do not work.
              </p>
            </> : <p>Your access can look at the master catalogue but not make it. Ask an administrator for &quot;Make and change pictures&quot;.</p>}
            {made && (
              <div className={styles.made} role="status">
                <b>Ready: {(made.bytes / 1_048_576).toFixed(1)} MB</b>
                <span>{made.fileName}</span>
                <a className="boe-btn boe-btn-primary" href={made.downloadUrl}><Download />Download</a>
                <button className="boe-btn boe-btn-ghost" onClick={() => void copy()}><Copy />{copied ? 'Link copied' : 'Copy the link to share'}</button>
                <p>Anyone who has the link can open the PDF for {made.days} days.</p>
              </div>
            )}
          </aside>
          {made && <iframe className={styles.preview} src={made.url} title="Preview of the catalogue" />}
        </div>
      )}
    </ImageEditorLayout>
  )
}
