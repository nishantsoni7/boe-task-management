'use client'

// Many swatch photos, one catalogue picture each: made one after another on this computer, checked by a person,
// then saved to the Fabric Library (its own Add shades sheet does the saving) or downloaded as one ZIP.
// Nothing is saved without a tick: the tool cannot see stains.

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { ArrowLeft, ArrowRight, Check, Download, ImagePlus, Library, Sparkles, X } from 'lucide-react'
import { colors } from '@/lib/tokens'
import { createClient } from '@/lib/supabase/client'
import { accessKey, fetchAccess } from '@/lib/inventory/api'
import { catalogsKey, codeFromFileName, fetchCatalogs, fetchShades, shadesKey } from '@/lib/inventory/fabrics'
import type { Quad } from '@/lib/fabricCatalog/engine'
import { isFourSided } from '@/lib/fabricCatalog/files'
import { type Status, codeProblems, nextUp, timeLeft, zipNames } from '@/lib/fabricCatalog/batch'
import { type Made, type Marks, type Photo, closePhoto, download, flatMarks, makePicture, openPhoto, thumbnail } from '@/lib/fabricCatalog/browser'
import { AddShadesSheet, type ReadyShade } from '@/components/inventory/FabricSheets'
import { Findings, Marking, Picture, STATUS, SizePicker, Working, heading, help, sizeOf, startSize, twoColumns } from './parts'

export const MAX_PHOTOS = 50

type Item = {
  key: string; file: File; code: string; colour: string
  status: Status; urgent: boolean; error: string
  thumb: string; guess: Quad | null; marks: Marks | null
  made: Made | null; small: string
  /** Marks were moved after the picture was made. */ changed: boolean
  /** The person looked and it is right. */ ok: boolean
  saved: boolean
  downloaded: boolean
}

const toItem = (file: File): Item => {
  const read = codeFromFileName(file.name)
  return { key: crypto.randomUUID(), file, code: read?.code ?? '', colour: read?.colour ?? '', status: 'reading', urgent: false, error: '', thumb: '', guess: null, marks: null, made: null, small: '', changed: false, ok: false, saved: false, downloaded: false }
}
const usable = (x: Item) => !!x.made && !x.changed && x.status === 'done'
const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`

export function FabricBatch({ userId, first, onExit }: { userId: string; first: File[]; onExit: () => void }) {
  const supabase = useMemo(() => createClient(), [])
  const [items, setItems] = useState<Item[]>(() => first.slice(0, MAX_PHOTOS).map(toItem))
  const [size, setSize] = useState(startSize)
  const [fabric, setFabric] = useState('')
  const [running, setRunning] = useState(false)
  const [progress, setProgress] = useState({ step: 'Reading the photo', done: 0 })
  const [took, setTook] = useState<number[]>([])
  const [open, setOpen] = useState<string | null>(null)
  const [catalogId, setCatalogId] = useState('')
  const [sending, setSending] = useState<ReadyShade[] | null>(null)
  const [message, setMessage] = useState('')
  const [error, setError] = useState(first.length > MAX_PHOTOS ? `Only the first ${MAX_PHOTOS} photos were taken. ${first.length - MAX_PHOTOS} were left out.` : '')
  const picker = useRef<HTMLInputElement>(null)

  // The two loops below outlive a render, so they read the list from here.
  const list = useRef(items), alive = useRef(false), reading = useRef(false), making = useRef(false), halt = useRef(false)
  const job = useRef<{ key: string; stop: () => void } | null>(null)
  const change = useCallback((f: (x: Item[]) => Item[]) => { list.current = f(list.current); setItems(list.current) }, [])
  const patch = useCallback((key: string, p: Partial<Item>) => change(l => l.map(x => (x.key === key ? { ...x, ...p } : x))), [change])

  /** Small copies and corners, one photo at a time: fifty at once would fill the memory. */
  const readAll = useCallback(async () => {
    if (reading.current) return
    reading.current = true
    for (;;) {
      const x = alive.current ? list.current.find(q => q.status === 'reading') : undefined
      if (!x) break
      try {
        const p = await openPhoto(x.file)
        try { patch(x.key, { thumb: URL.createObjectURL(await thumbnail(p)), guess: p.guess, status: 'waiting' }) } finally { closePhoto(p) }
      } catch (e) { patch(x.key, { status: 'failed', error: (e as Error).message }) }
    }
    reading.current = false
  }, [patch])

  useEffect(() => {
    alive.current = true
    void readAll()
    return () => { alive.current = false; job.current?.stop() }
  }, [readAll])
  useEffect(() => () => { list.current.forEach(x => { URL.revokeObjectURL(x.thumb); URL.revokeObjectURL(x.small) }) }, [])

  const { w, h, problem } = sizeOf(size)
  const make = async () => {
    halt.current = false
    if (making.current) return
    making.current = true; setRunning(true); setMessage('')
    for (;;) {
      const x = alive.current && !halt.current ? nextUp(list.current) : undefined
      if (!x) break
      const start = performance.now()
      patch(x.key, { status: 'working', urgent: false, error: '' }); setProgress({ step: 'Reading the photo', done: 0 })
      try {
        const photo = await openPhoto(x.file)
        try {
          if (halt.current || !alive.current) throw new Error('Stopped.')
          const run = makePicture(photo, x.marks ?? flatMarks(photo.guess), w, h, setProgress)
          job.current = { key: x.key, stop: run.stop }
          const made = await run.made
          const bitmap = await createImageBitmap(made.blob), small = { bitmap, w: made.w, h: made.h, url: '', guess: photo.guess }
          patch(x.key, { status: 'done', made, small: URL.createObjectURL(await thumbnail(small)), changed: false, ok: false, saved: false, downloaded: false })
          bitmap.close()
          setTook(t => [...t, (performance.now() - start) / 1000])
        } finally { closePhoto(photo) }
      } catch (e) {
        patch(x.key, halt.current ? { status: 'waiting' } : { status: 'failed', error: (e as Error).message })
      }
      job.current = null
    }
    making.current = false
    if (alive.current) setRunning(false)
  }
  const stop = () => { halt.current = true; job.current?.stop() }

  const add = (files: File[]) => {
    const room = MAX_PHOTOS - list.current.length
    setError(files.length > room ? `${MAX_PHOTOS} photos at most. ${files.length - room} were left out.` : '')
    change(l => [...l, ...files.slice(0, room).map(toItem)])
    void readAll()
  }
  const remove = (key: string) => { if (job.current?.key === key) return; change(l => l.filter(x => x.key !== key)) }

  const again = (x: Item) => {
    if (x.marks && !isFourSided(x.marks.quad)) { setError('The corners cross each other. Put each one back on its own corner of the fabric.'); return }
    setError('')
    patch(x.key, { status: 'waiting', urgent: true, ok: false })
    void make()
  }

  // ── Leaving loses the work ──
  const unsaved = items.filter(x => x.made && !x.saved && !x.downloaded).length + (running ? 1 : 0)
  useEffect(() => {
    if (!unsaved) return
    const warn = (e: BeforeUnloadEvent) => e.preventDefault()
    const ask = (e: MouseEvent) => {
      if (!(e.target as Element).closest?.('.boe-sidebar .boe-nav-item, .boe-sidebar-brand button, .boe-page-header button:not(.boe-menu-toggle), a[href]:not([download])')) return
      if (!window.confirm('Leave this page? Pictures you have not saved or downloaded will be lost.')) { e.preventDefault(); e.stopPropagation() }
    }
    window.addEventListener('beforeunload', warn)
    document.addEventListener('click', ask, true)
    return () => { window.removeEventListener('beforeunload', warn); document.removeEventListener('click', ask, true) }
  }, [unsaved])

  // ── Save and download ──
  const accessQ = useQuery({ queryKey: accessKey, queryFn: () => fetchAccess(supabase), staleTime: 60_000, retry: false })
  const manage = !!accessQ.data?.manage_fabrics
  const catsQ = useQuery({ queryKey: catalogsKey, queryFn: () => fetchCatalogs(supabase), enabled: manage, staleTime: 30_000 })
  // Always read afresh: which codes already have a photo decides what may be replaced.
  const shadesQ = useQuery({ queryKey: shadesKey(catalogId), queryFn: () => fetchShades(supabase, catalogId), enabled: manage && !!catalogId, staleTime: 0 })
  const catalog = catsQ.data?.find(c => c.id === catalogId)
  const picked = items.filter(x => x.ok && usable(x))
  const problems = codeProblems(items.map(x => x.code))
  const pickedBad = items.some((x, i) => x.ok && usable(x) && problems[i])
  const toSave = picked.filter(x => !x.saved)
  const sent = useRef(new Map<File, string>())

  const send = () => {
    sent.current = new Map()
    setMessage('')
    setSending(toSave.map(x => {
      const file = new File([x.made!.blob], `${x.code.trim().replace(/[^A-Za-z0-9._-]+/g, '-')}.jpg`, { type: 'image/jpeg' })
      sent.current.set(file, x.key)
      return { file, code: x.code.trim(), colour: x.colour }
    }))
  }
  const zip = async () => {
    setError('')
    try {
      const { zipSync } = await import('fflate')
      const names = zipNames(fabric, picked.map(x => x.code)), files: Record<string, Uint8Array> = {}
      for (const [i, x] of picked.entries()) files[names[i]] = new Uint8Array(await x.made!.blob.arrayBuffer())
      // JPGs do not shrink further, so they are only packed.
      download(new Blob([zipSync(files, { level: 0 }) as Uint8Array<ArrayBuffer>], { type: 'application/zip' }), `${names.length === 1 ? names[0].replace('.jpg', '') : fabric.trim().toUpperCase().replace(/[^A-Z0-9]+/g, '-') || 'FABRICS'}.zip`)
      const keys = new Set(picked.map(x => x.key))
      change(l => l.map(x => (keys.has(x.key) ? { ...x, downloaded: true } : x)))
    } catch { setError('The ZIP file could not be made. Try fewer pictures at once.') }
  }

  const waiting = items.filter(x => x.status === 'waiting' || x.status === 'working').length
  const finished = items.filter(x => x.status === 'done' || x.status === 'failed').length
  const at = items.findIndex(x => x.key === open), opened = items[at]
  const toCheck = items.filter(x => usable(x) && !x.ok).length

  if (opened) {
    return (
      <Review
        key={opened.key} item={opened} place={`${at + 1} of ${items.length}`} problem={problems[at]} progress={progress} error={error}
        onBack={() => { setOpen(null); setError('') }}
        onPrev={at > 0 ? () => { setOpen(items[at - 1].key); setError('') } : undefined}
        onNext={at < items.length - 1 ? () => { setOpen(items[at + 1].key); setError('') } : undefined}
        onPatch={p => patch(opened.key, p)} onAgain={() => again(opened)}
      />
    )
  }

  return (
    <div style={{ maxWidth: 1240 }} onDragOver={e => e.preventDefault()} onDrop={e => { e.preventDefault(); add([...e.dataTransfer.files]) }}>
      <input ref={picker} type="file" accept="image/*" multiple hidden onChange={e => { add([...(e.target.files ?? [])]); e.target.value = '' }} />
      {error && <div className="boe-alert-red" role="alert" style={{ marginBottom: 12, fontSize: 13 }}>{error}</div>}
      {message && <div className="boe-alert-green" role="status" style={{ marginBottom: 12, fontSize: 13 }}>{message}</div>}

      <div style={twoColumns}>
        <section className="boe-card" style={{ padding: 16 }}>
          <h2 style={heading}>1. Make the pictures</h2>
          <p style={help}>{plural(items.length, 'photo')}, one for each shade. They are made one after another: keep this page open.</p>
          <SizePicker size={size} onSize={setSize} busy={running} />
          {running ? (
            <>
              <Working step={`${finished} of ${items.length} made, ${timeLeft(waiting, took)} left. ${progress.step}`} done={(finished + progress.done) / Math.max(1, items.length)} />
              <button type="button" className="boe-btn boe-btn-secondary" onClick={stop}>Stop</button>
            </>
          ) : (
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <button type="button" className="boe-btn boe-btn-primary" disabled={!!problem || !waiting} onClick={() => void make()}><Sparkles />{waiting ? `Make ${plural(waiting, 'picture')}` : 'All made'}</button>
              <button type="button" className="boe-btn boe-btn-secondary" disabled={items.length >= MAX_PHOTOS} onClick={() => picker.current?.click()}><ImagePlus />Add photos</button>
              <button type="button" className="boe-btn boe-btn-text" onClick={() => { if (!unsaved || window.confirm('Start over? Pictures you have not saved or downloaded will be lost.')) onExit() }}>Start over</button>
            </div>
          )}
        </section>

        <section className="boe-card" style={{ padding: 16 }}>
          <h2 style={heading}>2. Save the ones you ticked</h2>
          <p style={help}>{picked.length ? `${plural(picked.length, 'picture')} ticked.` : 'Open each picture, look at it beside its photo, and tick it.'}{toCheck ? ` ${toCheck} still to check.` : ''}{pickedBad ? ' Fix the shade codes marked in red first.' : ''}</p>
          {manage && (
            <>
              <label><span className="boe-input-label">Fabric Library catalog</span>
                <select className="boe-input" value={catalogId} onChange={e => setCatalogId(e.target.value)}>
                  <option value="">{catsQ.isError ? 'The catalogs could not be read' : 'Choose a catalog'}</option>
                  {catsQ.data?.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
                </select>
              </label>
              {catalog?.shown_to_sales && <p style={{ ...help, margin: '6px 0 0' }}>Sales can see {catalog.name}: saved pictures show in Quotations at once.</p>}
              {shadesQ.isError && <div className="boe-field-error" role="alert">The shades in this catalog could not be read. Choose it again.</div>}
              <button type="button" className="boe-btn boe-btn-primary" style={{ margin: '12px 0 16px' }} disabled={!catalog || !shadesQ.isSuccess || shadesQ.isFetching || !toSave.length || pickedBad} onClick={send}>
                <Library />Save {toSave.length || ''} to Fabric Library
              </button>
            </>
          )}
          <label><span className="boe-input-label">Fabric name, for the downloaded files</span><input className="boe-input" value={fabric} maxLength={60} placeholder="Solara" onChange={e => setFabric(e.target.value)} /></label>
          <button type="button" className="boe-btn boe-btn-secondary" style={{ marginTop: 12 }} disabled={!picked.length || pickedBad} onClick={() => void zip()}><Download />Download {picked.length || ''} as ZIP</button>
        </section>
      </div>

      <ul style={{ listStyle: 'none', padding: 0, margin: '16px 0 0', display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(min(100%, 260px), 1fr))', gap: 12 }}>
        {items.map((x, i) => {
          const s = x.made && STATUS[x.made.report.status]
          return (
            <li key={x.key} className="boe-card" style={{ padding: 12, borderColor: x.ok ? colors.green : undefined }}>
              <button type="button" disabled={!x.guess} onClick={() => setOpen(x.key)} aria-label={`Open ${x.code || x.file.name}`} style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6, width: '100%', padding: 0, border: 0, background: 'none', cursor: x.guess ? 'pointer' : 'default' }}>
                {[x.thumb, x.small].map((src, k) => (
                  <span key={k} style={{ aspectRatio: '1', borderRadius: 6, background: colors.float, display: 'grid', placeItems: 'center', overflow: 'hidden', fontSize: 12, color: colors.tertiary }}>
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    {src ? <img src={src} alt={k ? 'Catalog picture' : 'Photo'} style={{ width: '100%', height: '100%', objectFit: k ? 'cover' : 'contain' }} /> : k ? 'Not made' : x.status === 'failed' ? 'No photo' : 'Reading'}
                  </span>
                ))}
              </button>
              <div style={{ display: 'flex', gap: 8, alignItems: 'center', margin: '8px 0' }}>
                <input className="boe-input" aria-label={`Shade code for ${x.file.name}`} aria-invalid={!!problems[i]} value={x.code} maxLength={40} placeholder="Shade code" onChange={e => patch(x.key, { code: e.target.value, saved: false })} style={{ minWidth: 0 }} />
                <button type="button" className="boe-btn boe-btn-text" aria-label={`Leave out ${x.file.name}`} title="Leave out" disabled={x.status === 'working'} onClick={() => remove(x.key)}><X /></button>
              </div>
              {problems[i] && <div className="boe-field-error">{problems[i]}</div>}
              <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap', fontSize: 13, minHeight: 28 }}>
                {x.status === 'done' && s ? <span className={`boe-badge ${s.badge}`}>{x.changed ? 'Marks changed' : s.label}</span>
                  : <span style={{ color: x.status === 'failed' ? colors.red : colors.secondary }}>{{ reading: 'Reading', waiting: 'Waiting', working: 'Making now', failed: x.error, done: '' }[x.status]}</span>}
                {x.saved && <span className="boe-badge boe-badge-completed">In the library</span>}
                {usable(x) && !x.saved && (x.ok
                  ? <span style={{ color: colors.green, display: 'inline-flex', gap: 4, alignItems: 'center' }}><Check size={14} />Looks right</span>
                  : <button type="button" className="boe-btn boe-btn-text" onClick={() => setOpen(x.key)}>Check it</button>)}
                {x.status === 'failed' && x.guess && <button type="button" className="boe-btn boe-btn-text" onClick={() => again(x)}>Try again</button>}
              </div>
            </li>
          )
        })}
      </ul>

      {sending && catalog && (
        <AddShadesSheet
          supabase={supabase} userId={userId} catalog={catalog} shades={shadesQ.data ?? []} ready={sending} onClose={() => setSending(null)}
          onDone={(m, saved) => {
            const keys = new Set(saved.map(f => sent.current.get(f)))
            change(l => l.map(x => (keys.has(x.key) ? { ...x, saved: true } : x)))
            setSending(null); setMessage(`${catalog.name}: ${m}`)
          }}
        />
      )}
    </div>
  )
}

function Review({ item, place, problem, progress, error, onBack, onPrev, onNext, onPatch, onAgain }: {
  item: Item; place: string; problem: string; progress: { step: string; done: number }; error: string
  onBack: () => void; onPrev?: () => void; onNext?: () => void; onPatch: (p: Partial<Item>) => void; onAgain: () => void
}) {
  const [photo, setPhoto] = useState<Photo | null>(null)
  const [failed, setFailed] = useState('')
  useEffect(() => {
    let live = true, mine: Photo | null = null
    openPhoto(item.file).then(p => { if (live) { mine = p; setPhoto(p) } else closePhoto(p) }, (e: Error) => { if (live) setFailed(e.message) })
    return () => { live = false; if (mine) closePhoto(mine) }
  }, [item.file])
  const busy = item.status === 'working', queued = item.status === 'waiting'
  return (
    <div style={{ maxWidth: 1240 }}>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center', marginBottom: 12 }}>
        <button type="button" className="boe-btn boe-btn-secondary" onClick={onBack}><ArrowLeft />All photos</button>
        <span style={{ fontSize: 14, color: colors.secondary, marginRight: 'auto' }}>{place}</span>
        <button type="button" className="boe-btn boe-btn-secondary" disabled={!onPrev} onClick={onPrev}>Previous</button>
        <button type="button" className="boe-btn boe-btn-secondary" disabled={!onNext} onClick={onNext}>Next<ArrowRight /></button>
      </div>
      {(error || failed) && <div className="boe-alert-red" role="alert" style={{ marginBottom: 12, fontSize: 13 }}>{error || failed}</div>}
      <div style={twoColumns}>
        <section className="boe-card" style={{ padding: 16 }}>
          <h2 style={heading}>The photo</h2>
          {photo ? (
            <Marking photo={photo} marks={item.marks ?? flatMarks(photo.guess)} busy={busy} onMarks={marks => onPatch({ marks, changed: !!item.made, ok: false })}>
              <button type="button" className={`boe-btn ${item.changed ? 'boe-btn-primary' : 'boe-btn-secondary'}`} disabled={busy || (queued && item.urgent)} onClick={onAgain}><Sparkles />{item.made ? 'Make it again' : 'Make this one now'}</button>
            </Marking>
          ) : <p style={help}>{failed ? '' : 'Opening the photo...'}</p>}
        </section>
        <section className="boe-card" style={{ padding: 16 }}>
          <h2 style={heading}>The catalog picture</h2>
          {busy ? <Working {...progress} /> : queued ? <p style={help}>Waiting for its turn.</p> : item.status === 'failed' ? <p style={{ ...help, color: colors.red }}>{item.error}</p> : item.made && (
            <>
              <Picture blob={item.made.blob} w={item.made.w} />
              <label style={{ display: 'block', margin: '4px 0 12px' }}><span className="boe-input-label">Shade code</span>
                <input className="boe-input" value={item.code} maxLength={40} aria-invalid={!!problem} onChange={e => onPatch({ code: e.target.value, saved: false })} />
                {problem && <span className="boe-field-error">{problem}</span>}
              </label>
              {item.changed ? <p style={help}>You moved the marks. Press Make it again to use them.</p> : (
                <button type="button" className={`boe-btn ${item.ok ? 'boe-btn-secondary' : 'boe-btn-primary'}`} aria-pressed={item.ok} style={{ marginBottom: 12 }} onClick={() => { onPatch({ ok: !item.ok }); if (!item.ok) (onNext ?? onBack)() }}>
                  <Check />{item.ok ? 'Take the tick off' : onNext ? 'Looks right, next' : 'Looks right'}
                </button>
              )}
              <Findings made={item.made} />
            </>
          )}
        </section>
      </div>
    </div>
  )
}
