'use client'

// Hotel Catalog: making a catalogue. Intro pages, then the chosen collections with pages of the team's own among them, then
// end pages; make it, look at it, then download or share it.
//
// The address holds what goes in and its order (?ids=), so leaving to add a collection or a client's name loses nothing.
// Without it every collection with a locked bed goes in: the master catalogue. Only the team's own pages are saved.

import { useCallback, useEffect, useRef, useState } from 'react'
import { ArrowDown, ArrowLeft, ArrowRight, ArrowUp, Copy, Download, FilePlus2, FileText, GripVertical, Images, Plus, Trash2, Undo2, X } from 'lucide-react'
import { LoadingScreen } from '@/components/ui/atoms'
import { AppLink as Link } from '@/components/ui/AppLink'
import { HotelCatalogLayout } from '@/components/catalogManager/CatalogLayout'
import { BOE_PAGES, BOE_PHOTOS, boePageOf, linksToContents, type BoePage, type BoePhotoNow } from '@/lib/hotelCatalog/boePages'
import { MAX_NAME } from '@/lib/hotelCatalog/catalog'
import {
  arrange, contentsPagesFor, EDITION_LINE, MAX_EXTRA_PAGES, MAX_PAGE_LABEL, QUALITIES,
  type MasterCollection, type MasterPage, type Place, type Quality,
} from '@/lib/hotelCatalog/master'
import { errorOf, useCatalogSession } from '../useCatalogSession'
import { PhotosModal } from './PhotosModal'
import { toJpeg } from './toJpeg'
import styles from './master.module.css'

type Data = { pages: MasterPage[]; collections: MasterCollection[]; photos: BoePhotoNow[]; updatedAt: string | null }
type Made = { url: string; downloadUrl: string; fileName: string; bytes: number; days: number }
const API = '/api/image-editor/catalog/master'
/** A page is sent at A4's 300 dots per inch long side. */
const PAGE_LONG_EDGE = 3500
/** The whole order: BOE's own pages open and close the catalogue, always in their design's order. */
const whole = (parts: Record<Place, string[]>) => [
  ...BOE_PAGES.filter(p => p.place === 'intro').map(p => p.id), ...parts.intro, ...parts.middle, ...parts.end, ...BOE_PAGES.filter(p => p.place === 'end').map(p => p.id),
]
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`

export default function CreateCataloguePage() {
  const { profile, canGenerate, canApprove, call, signOut } = useCatalogSession()
  const [data, setData] = useState<Data | null>(null)
  /** What goes in, in order: collections and own pages. */
  const [ids, setIds] = useState<string[]>([])
  const [quality, setQuality] = useState<Quality>('standard')
  /** The typed name; null = the name that fits what is chosen. */
  const [typedTitle, setTypedTitle] = useState<string | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [made, setMade] = useState<Made | null>(null)
  const [copied, setCopied] = useState(false)
  const [dragged, setDragged] = useState<string | null>(null)
  /** The page of BOE's own whose photos are open. */
  const [photosOf, setPhotosOf] = useState<BoePage | null>(null)
  const fileRef = useRef<HTMLInputElement>(null)
  /** Where the next added page goes: its part, and the row it stands behind. */
  const target = useRef<{ place: Place; after: string | null; behind: string | null }>({ place: 'intro', after: null, behind: null })

  const load = useCallback(async () => {
    const res = await call(API)
    if (!res) return
    if (!res.ok) { setError(await errorOf(res, 'The catalogue could not be loaded.')); setData(old => old ?? { pages: [], collections: [], photos: [], updatedAt: null }); return }
    const json = (await res.json()) as Data
    const query = new URLSearchParams(window.location.search)
    const asked = (query.get('ids') ?? '').split(',').filter(id => boePageOf(id) || json.collections.some(c => c.id === id) || json.pages.some(p => p.id === id))
    const parts = arrange(json.pages, query.has('ids') ? asked.filter(id => !boePageOf(id)) : json.collections.map(c => c.id))
    setData(json)
    // An address made by this screen (set=1) also says which own pages were left out; any other starts with all of them.
    setIds(whole(parts).filter(id => !query.has('set') || asked.includes(id)))
  }, [call])

  // A fetch is started here; every setState in load() runs after its first await (the house fetch-on-mount shape).
  useEffect(() => {
    const startFetch = () => { void load() }
    startFetch()
  }, [load])

  const choose = (next: string[]) => {
    setIds(next); setMade(null)
    window.history.replaceState(null, '', `${window.location.pathname}?ids=${next.join(',')}&set=1`)
  }

  /** Saves the team's pages. When they cannot be saved the server's are loaded again, so the screen never shows a page that is not kept. */
  const savePages = async (pages: MasterPage[], doing: string): Promise<boolean> => {
    setBusy(doing); setError(null)
    try {
      const res = await call(API, {
        method: 'PUT', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ updatedAt: data!.updatedAt, pages: pages.map(({ id, label, place, after }) => ({ id, label, place, after })) }),
      })
      if (!res) return false
      if (!res.ok) { const words = await errorOf(res, 'The pages could not be saved. Please try again.'); await load(); setError(words); return false }
      const { updatedAt } = (await res.json()) as { updatedAt: string }
      setData(old => old && { ...old, pages, updatedAt })
      return true
    } catch {
      setError('The pages could not be saved. Please try again.')
      return false
    } finally { setBusy(null) }
  }
  const rename = (page: MasterPage, typed: string) => {
    const label = typed.replace(/\s+/g, ' ').trim()
    if (data && label && label !== page.label) void savePages(data.pages.map(p => p.id === page.id ? { ...p, label } : p), 'Saving...')
  }
  const remove = async (page: MasterPage) => {
    if (!data || !window.confirm(`Delete the page "${page.label}" for good? It is removed for everyone, from every new catalogue.`)) return
    if (await savePages(data.pages.filter(p => p.id !== page.id), 'Deleting the page...')) choose(ids.filter(id => id !== page.id))
  }
  const addPage = (place: Place, after: string | null = null, behind: string | null = null) => { target.current = { place, after, behind }; fileRef.current?.click() }

  /** A picture is one page; every page of a PDF becomes a page. */
  const addFiles = async (files: File[]) => {
    if (!data) return
    const { place, after, behind } = target.current
    setBusy('Opening the file...'); setError(null)
    const added: MasterPage[] = []
    let problem: string | null = null
    try {
      const { filePages, scanKind } = await import('@/lib/quotations/scanPages')
      for (const file of files) {
        const kind = scanKind(file)
        if (kind !== 'pdf' && kind !== 'photo') throw new Error(`${file.name}: use a PDF or a picture (JPG, PNG, WebP).`)
        const { pages, close } = await filePages(file, 1, () => {})
        try {
          if (data.pages.length + added.length + pages.length > MAX_EXTRA_PAGES) throw new Error(`You can keep up to ${MAX_EXTRA_PAGES} pages of your own.`)
          for (const [n, p] of pages.entries()) {
            setBusy(`Adding page ${n + 1} of ${pages.length}...`)
            const blob = await toJpeg(await p.draw(PAGE_LONG_EDGE))
            const res = await call(`${API}/pages`, { method: 'POST', headers: { 'Content-Type': 'image/jpeg' }, body: blob })
            if (!res) return
            if (!res.ok) throw new Error(await errorOf(res, 'The page could not be stored. Please try again.'))
            const { id } = (await res.json()) as { id: string }
            const name = file.name.replace(/\.[^.]+$/, '').slice(0, MAX_PAGE_LABEL - 9)
            added.push({ id, label: pages.length > 1 ? `${name}, page ${n + 1}` : name, place, after, pictureUrl: URL.createObjectURL(blob) })
          }
        } finally { close() }
      }
    } catch (e) { problem = e instanceof Error ? e.message : 'That file could not be opened.' }
    setBusy(null)
    if (added.length) {
      const at = behind ? ids.indexOf(behind) + 1 : ids.length
      const saved = await savePages([...data.pages, ...added], 'Saving...')
      if (!saved) return
      choose([...ids.slice(0, at), ...added.map(p => p.id), ...ids.slice(at)])
    }
    if (problem) setError(added.length ? `${problem} The ${added.length} page${added.length === 1 ? '' : 's'} before it ${added.length === 1 ? 'was' : 'were'} added.` : problem)
  }

  const make = async () => {
    setBusy(chosen.length > 3 ? 'Making the catalogue. A large one takes a minute or two...' : 'Making the catalogue...'); setError(null); setMade(null); setCopied(false)
    try {
      const res = await call(`${API}/pdf`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ids: order, quality, title }),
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

  if (!profile) return <LoadingScreen message="Loading the catalogue..." />
  const off = busy !== null || !canGenerate
  const pageOf = new Map(data?.pages.map(p => [p.id, p]))
  const collectionOf = new Map(data?.collections.map(c => [c.id, c]))
  const parts = arrange(data?.pages ?? [], ids.filter(id => !boePageOf(id)))
  const inIt = (id: string) => ids.includes(id)
  const order = whole(parts).filter(inIt)
  const chosen = order.flatMap(id => collectionOf.get(id) ?? [])
  const rest = (data?.collections.length ?? 0) - chosen.length
  const title = typedTitle ?? (chosen.length === 1 ? `${chosen[0].title} - ${EDITION_LINE[chosen[0].edition]}` : chosen.length > 1 && rest === 0 ? 'Master catalogue' : 'Hotel furniture collections')
  const used = (place: Place) => order.filter(id => (boePageOf(id) ?? pageOf.get(id))?.place === place).length
  const contents = contentsPagesFor(chosen.length, BOE_PAGES.some(p => inIt(p.id) && linksToContents(p.key)))
  const sheets = chosen.reduce((n, c) => n + c.sheets, 0)

  /** Puts a row where another stands, inside its own part. */
  const moveTo = (place: Place, id: string, to: string) => {
    const part = parts[place].filter(inIt), at = part.indexOf(to)
    if (id === to || at < 0 || !part.includes(id)) return
    const moved = part.filter(x => x !== id)
    moved.splice(at, 0, id)
    const next = { ...parts, [place]: moved }
    choose(whole(next).filter(inIt))
  }
  const step = (place: Place, id: string, by: number) => { const part = parts[place].filter(inIt); const to = part[part.indexOf(id) + by]; if (to) moveTo(place, id, to) }
  const isLast = (place: Place, id: string, by: number) => { const part = parts[place].filter(inIt); return !part[part.indexOf(id) + by] }
  const drag = (place: Place, id: string) => off || !inIt(id) ? {} : {
    draggable: true, onDragStart: (e: React.DragEvent) => { e.dataTransfer.effectAllowed = 'move'; setDragged(id) }, onDragEnd: () => setDragged(null),
    onDragOver: (e: React.DragEvent) => { if (dragged && parts[place].includes(dragged)) e.preventDefault() },
    onDrop: (e: React.DragEvent) => { e.preventDefault(); if (dragged) moveTo(place, dragged, id); setDragged(null) },
  }
  const Move = (place: Place, id: string, name: string, back: boolean) => {
    const by = back ? -1 : 1, across = place !== 'middle'
    const word = across ? (back ? 'earlier' : 'later') : (back ? 'up' : 'down')
    const Icon = across ? (back ? ArrowLeft : ArrowRight) : (back ? ArrowUp : ArrowDown)
    return <button className="boe-btn boe-btn-ghost" title={`Move ${word}`} aria-label={`Move ${name} ${word}`} disabled={off || isLast(place, id, by)} onClick={() => step(place, id, by)}><Icon /></button>
  }
  /** Leave a page out and put it back; a page left out can also be deleted for good. */
  const pageTools = (page: MasterPage) => inIt(page.id) ? <>
    {Move(page.place, page.id, page.label, true)}{Move(page.place, page.id, page.label, false)}
    <button className="boe-btn boe-btn-ghost" title="Leave out of this catalogue" aria-label={`Leave out ${page.label}`} disabled={off} onClick={() => choose(order.filter(id => id !== page.id))}><X /></button>
  </> : <>
    <button className="boe-btn boe-btn-ghost" title="Put back" aria-label={`Put back ${page.label}`} disabled={off} onClick={() => {
      choose(whole(parts).filter(id => id === page.id || inIt(id)))
    }}><Undo2 /></button>
    <button className="boe-btn boe-btn-ghost" title="Delete for good" aria-label={`Delete ${page.label} for good`} disabled={off} onClick={() => void remove(page)}><Trash2 /></button>
  </>
  const pageName = (page: MasterPage) => (
    <input key={page.label} className="boe-input" aria-label="Page name (not printed)" title="Only for this list; not printed" maxLength={MAX_PAGE_LABEL} defaultValue={page.label} disabled={off} onBlur={e => rename(page, e.target.value)} />
  )
  const picture = (url: string | null) => url
    // eslint-disable-next-line @next/next/no-img-element
    ? <img src={url} alt="" loading="lazy" decoding="async" draggable={false} /> : <i />

  /** A page of BOE's own: its place is fixed, it can be left out, and its photos can be replaced. */
  const boePage = (page: BoePage) => {
    const slot = BOE_PHOTOS.find(p => p.page === page.key)!, now = data?.photos.find(p => p.key === slot.key), on = inIt(page.id)
    return (
      <li key={page.id} data-out={!on} data-boe>
        {picture(now?.url ?? null)}
        {!on && <span>Left out</span>}
        <b className={styles.fixed}>{page.label}</b>
        <div className={styles.buttons}>
          {canApprove && <button className={`boe-btn boe-btn-ghost ${styles.photosButton}`} disabled={off} aria-label={`Photos on ${page.label}`} onClick={() => setPhotosOf(page)}><Images />Photos</button>}
          {on
            ? <button className="boe-btn boe-btn-ghost" title="Leave out of this catalogue" aria-label={`Leave out ${page.label}`} disabled={off} onClick={() => choose(order.filter(id => id !== page.id))}><X /></button>
            : <button className="boe-btn boe-btn-ghost" title="Put back" aria-label={`Put back ${page.label}`} disabled={off} onClick={() => choose(whole(parts).filter(id => id === page.id || inIt(id)))}><Undo2 /></button>}
        </div>
      </li>
    )
  }

  const ownPages = (place: 'intro' | 'end', heading: string, hint: string, button: string) => (
    <section className={styles.part}>
      <h2>{heading}</h2>
      <p>{hint}</p>
      <ul className={styles.thumbs}>
        {place === 'intro' && BOE_PAGES.filter(p => p.place === place).map(boePage)}
        {parts[place].map(id => {
          const page = pageOf.get(id)!
          return (
            <li key={id} data-out={!inIt(id)} data-dragged={dragged === id} {...drag(place, id)}>
              {picture(page.pictureUrl)}
              {!inIt(id) && <span>Left out</span>}
              {pageName(page)}
              <div className={styles.buttons}>{pageTools(page)}</div>
            </li>
          )
        })}
        {canGenerate && <li><button className={styles.add} disabled={off} onClick={() => addPage(place)}><FilePlus2 /><b>{button}</b>PDF or picture</button></li>}
        {place === 'end' && BOE_PAGES.filter(p => p.place === place).map(boePage)}
      </ul>
    </section>
  )

  return (
    <HotelCatalogLayout profile={profile} title="Create catalogue" subtitle="Arrange the pages, then make one PDF" onSignOut={signOut}>
      {busy && <LoadingScreen message={busy} />}
      {photosOf && <PhotosModal page={photosOf} photos={data?.photos ?? []} call={call} onClose={() => setPhotosOf(null)} onChanged={async () => { setMade(null); await load() }} />}
      {error && <div className="boe-alert-red" role="alert" style={{ marginBottom: 12, fontSize: 13 }}>{error}</div>}
      {data === null ? <div className="boe-empty">Loading...</div> : (
        <div className={styles.page}>
          <div>
            {ownPages('intro', '1. Intro pages', 'BOE\'s own four pages come first, then any you add. Best at A4 landscape.', 'Add intro pages')}

            <section className={styles.part}>
              <h2>2. Collections</h2>
              <p>Drag to change the order, or use the arrows.{contents > 0 && ' A contents page with links is added before them.'}</p>
              {chosen.length === 0 && <div className="boe-card boe-empty">No collection is chosen yet.</div>}
              <ol className={styles.list}>
                {parts.middle.map(id => {
                  const c = collectionOf.get(id), page = pageOf.get(id)
                  if (!c && !page) return null
                  const behind = parts.middle.slice(0, parts.middle.indexOf(id) + 1).findLast(x => collectionOf.has(x)) ?? null
                  return (
                    <li key={id}>
                      <div className={`boe-card ${styles.row}`} data-own={!!page} data-out={!inIt(id)} data-dragged={dragged === id} {...drag('middle', id)}>
                        <GripVertical aria-hidden />
                        {picture((c ?? page)!.pictureUrl)}
                        <div className={styles.name}>
                          {c ? <>
                            <b>{c.title}</b>
                            <span>{EDITION_LINE[c.edition]}, {plural(c.pieces, 'piece')}, {plural(c.sheets, 'page')}</span>
                            {c.pending.length > 0 && <span className={styles.warn}>{plural(c.pending.length, 'pending piece')} left out: {c.pending.join(', ')}</span>}
                            {!c.detailed && <span>The client reads the name above, and no finishes. {canApprove && <Link href={`/catalog-manager/hotel/${c.id}?details=1`}>Add client details</Link>}</span>}
                          </> : <>{pageName(page!)}<span>{inIt(id) ? 'Your own page' : 'Your own page, left out'}</span></>}
                        </div>
                        <div className={styles.buttons}>
                          {page ? pageTools(page) : <>
                            {Move('middle', id, c!.title, true)}{Move('middle', id, c!.title, false)}
                            <button className="boe-btn boe-btn-ghost" title="Take out of this catalogue" aria-label={`Take out ${c!.title}`} disabled={off} onClick={() => choose(order.filter(x => x !== id))}><X /></button>
                          </>}
                        </div>
                      </div>
                      {canGenerate && inIt(id) && <button className={styles.insert} disabled={off} onClick={() => addPage('middle', behind, id)}><span><Plus />Add a page here</span></button>}
                    </li>
                  )
                })}
              </ol>
              {rest > 0 && <Link className="boe-btn boe-btn-ghost" href={`/catalog-manager/hotel?ids=${order.join(',')}&set=1`}><Plus />Add more collections</Link>}
            </section>

            {ownPages('end', '3. End pages', 'Any you add, then Project enquiries, always the last page.', 'Add end pages')}
            <input
              ref={fileRef} type="file" hidden multiple accept=".pdf,.jpg,.jpeg,.png,.webp" aria-label="Pages to add"
              onChange={e => { const files = [...(e.target.files ?? [])]; e.target.value = ''; if (files.length) void addFiles(files) }}
            />
          </div>

          <aside className={`boe-card ${styles.side}`}>
            {canGenerate ? <>
              <label>
                <span className="boe-input-label">Name of the catalogue</span>
                <input className="boe-input" maxLength={MAX_NAME} value={title} disabled={off} onChange={e => { setMade(null); setTypedTitle(e.target.value) }} onBlur={() => { if (!title.trim()) setTypedTitle(null) }} />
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
              <dl className={styles.sum}>
                {([['Intro pages', used('intro')], ['Contents', contents], [plural(chosen.length, 'collection'), sheets], ['Middle pages', used('middle')], ['End pages', used('end')]] as const)
                  .map(([name, n]) => <div key={name}><dt>{name}</dt><dd>{n}</dd></div>)}
                <div><dt>Total pages</dt><dd>{used('intro') + contents + sheets + used('middle') + used('end')}</dd></div>
              </dl>
              <button className={`boe-btn ${made ? 'boe-btn-ghost' : 'boe-btn-primary'}`} disabled={off || chosen.length === 0 || !title.trim()} onClick={() => void make()}>
                <FileText />Make the PDF
              </button>
              {!made && <p>You see the PDF here first, then download it or copy a link. Pages you add go in as pictures, so links inside them do not work.</p>}
            </> : <p>Your access can look at this but not make a catalogue. Ask an administrator for &quot;Make and change pictures&quot;.</p>}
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
    </HotelCatalogLayout>
  )
}
