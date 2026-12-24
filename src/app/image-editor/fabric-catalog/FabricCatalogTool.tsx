'use client'

// A photo of a shade card in, one catalogue picture for every shade out, in three steps: name the shades, check each
// picture beside the photo, save. All on this computer: no upload, no AI, no picture credits. Nothing is saved
// without a person's tick, because the tool cannot see stains. The work itself is src/lib/fabricCatalog, in a worker.

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Check, Crop, Download, ImagePlus, Library, Plus, Sparkles, X } from 'lucide-react'
import { createClient } from '@/lib/supabase/client'
import { accessKey, fetchAccess } from '@/lib/inventory/api'
import { catalogsKey, codeFromFileName, fetchCatalogs, fetchShades, shadesKey } from '@/lib/inventory/fabrics'
import type { Quad } from '@/lib/fabricCatalog/engine'
import { isFourSided } from '@/lib/fabricCatalog/files'
import { type Status, codeProblems, continueCodes, nextUp, timeLeft, zipNames } from '@/lib/fabricCatalog/batch'
import { type Box, type Made, type Marks, boxOf, cardSpan, download, findShades, flatMarks, makePicture, openPhoto, thumbnail } from '@/lib/fabricCatalog/browser'
import { AddShadesSheet, type ReadyShade } from '@/components/inventory/FabricSheets'
import { CardStage } from './CardStage'
import { EmptyState, Fix, STATUS, SizePicker, Spinner, Why, sizeOf, startSize, useBlobUrl } from './pieces'
import s from './fabricCatalog.module.css'

const MAX_SHADES = 60

type Snap = { key: string; file: File; url: string; w: number; h: number; status: 'reading' | 'ready' | 'failed'; error: string }
type Shade = {
  key: string; photo: string; code: string; colour: string
  /** The box as it was found or drawn. */ first: Quad; marks: Marks; thumb: string
  status: Status; urgent: boolean; error: string; made: Made | null; small: string
  /** The card's yardstick when the picture was made. */ span?: number
  /** Marks were moved after the picture was made. */ changed: boolean
  /** The person looked and it is right. */ ok: boolean
  saved: boolean; downloaded: boolean
}
type Step = 'shades' | 'check' | 'save'
const STEPS: { id: Step; name: string }[] = [{ id: 'shades', name: 'Shades' }, { id: 'check', name: 'Check' }, { id: 'save', name: 'Save' }]

const usable = (x: Shade) => !!x.made && !x.changed && x.status === 'done'
const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`

export function FabricCatalogTool({ userId }: { userId: string }) {
  const supabase = useMemo(() => createClient(), [])
  const [snaps, setSnaps] = useState<Snap[]>([])
  const [shades, setShades] = useState<Shade[]>([])
  const [step, setStep] = useState<Step>('shades')
  const [shown, setShown] = useState<string | null>(null) // the photo on step 1
  const [current, setCurrent] = useState<string | null>(null) // the shade in hand
  const [fixing, setFixing] = useState(false)
  const [size, setSize] = useState(startSize)
  const [fabric, setFabric] = useState('')
  const [running, setRunning] = useState(false)
  const [progress, setProgress] = useState({ step: 'Reading the photo', done: 0 })
  const [took, setTook] = useState<number[]>([])
  const [catalogId, setCatalogId] = useState('')
  const [sending, setSending] = useState<ReadyShade[] | null>(null)
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const [over, setOver] = useState(false)
  const picker = useRef<HTMLInputElement>(null)

  // The loops below outlive a render, so they read the lists from here.
  const photos = useRef(snaps), list = useRef(shades), alive = useRef(false), reading = useRef(false), making = useRef(false), halt = useRef(false)
  const job = useRef<{ key: string; stop: () => void } | null>(null)
  const change = useCallback((f: (x: Shade[]) => Shade[]) => { list.current = f(list.current); setShades(list.current) }, [])
  const patch = useCallback((key: string, p: Partial<Shade>) => change(l => l.map(x => (x.key === key ? { ...x, ...p } : x))), [change])
  const changeSnaps = useCallback((f: (x: Snap[]) => Snap[]) => { photos.current = f(photos.current); setSnaps(photos.current) }, [])

  const shadeOf = async (snap: Snap, p: Awaited<ReturnType<typeof openPhoto>>, quad: Quad): Promise<Shade> => ({
    key: crypto.randomUUID(), photo: snap.key, code: '', colour: '', first: quad, marks: flatMarks(quad), thumb: URL.createObjectURL(await thumbnail(p, boxOf(quad, p, 0), 240)),
    status: 'waiting', urgent: false, error: '', made: null, small: '', changed: false, ok: false, saved: false, downloaded: false,
  })

  /** Opens each photo and finds its shades, one photo at a time: many at once would fill the memory. */
  const readAll = useCallback(async () => {
    if (reading.current) return
    reading.current = true
    for (;;) {
      const snap = alive.current ? photos.current.find(x => x.status === 'reading') : undefined
      if (!snap) break
      try {
        const p = await openPhoto(snap.file)
        try {
          const found = await findShades(p), fresh: Shade[] = [], room = MAX_SHADES - list.current.length
          for (const q of found.slice(0, room)) fresh.push(await shadeOf(snap, p, q))
          if (found.length > room) setError(`${MAX_SHADES} shades at most in one go. ${found.length - room} on ${snap.file.name} were left out.`)
          // A photo of one swatch may carry its code in the file name.
          const read = fresh.length === 1 ? codeFromFileName(snap.file.name) : null
          if (read) { fresh[0].code = read.code; fresh[0].colour = read.colour ?? '' }
          changeSnaps(l => l.map(x => (x.key === snap.key ? { ...x, w: p.w, h: p.h, status: 'ready' } : x)))
          change(l => [...l, ...fresh])
        } finally { p.bitmap.close() }
      } catch (e) { changeSnaps(l => l.map(x => (x.key === snap.key ? { ...x, status: 'failed', error: (e as Error).message } : x))) }
    }
    reading.current = false
  }, [change, changeSnaps])

  useEffect(() => {
    alive.current = true
    void readAll()
    return () => { alive.current = false; job.current?.stop() }
  }, [readAll])
  useEffect(() => () => {
    photos.current.forEach(x => URL.revokeObjectURL(x.url))
    list.current.forEach(x => { URL.revokeObjectURL(x.thumb); URL.revokeObjectURL(x.small) })
  }, [])

  const add = (files: File[]) => {
    if (!files.length) return
    setError('')
    const fresh = files.slice(0, 30).map((file): Snap => ({ key: crypto.randomUUID(), file, url: URL.createObjectURL(file), w: 0, h: 0, status: 'reading', error: '' }))
    if (files.length > 30) setError(`30 photos at a time. ${files.length - 30} were left out.`)
    changeSnaps(l => [...l, ...fresh])
    setShown(fresh[0].key); setStep('shades'); setFixing(false)
    void readAll()
  }
  const removeSnap = (key: string) => {
    if (list.current.some(x => x.photo === key && x.made && !x.saved && !x.downloaded) && !window.confirm('Remove this photo and the pictures made from it?')) return
    if (list.current.some(x => x.photo === key && x.key === job.current?.key)) stop()
    changeSnaps(l => l.filter(x => x.key !== key)); change(l => l.filter(x => x.photo !== key))
    setShown(photos.current[0]?.key ?? null); setCurrent(null); setFixing(false)
    if (!photos.current.length) { setStep('shades'); setTook([]) }
  }
  const remove = (key: string) => {
    if (job.current?.key === key) return
    const at = list.current.findIndex(x => x.key === key)
    change(l => l.filter(x => x.key !== key)); setFixing(false)
    setCurrent((list.current[at] ?? list.current[at - 1])?.key ?? null)
  }

  /** A box drawn round a missed shade: tightened to the cloth inside it when that can be found. */
  const draw = async (snap: Snap, box: Box, fix: boolean) => {
    if (list.current.length >= MAX_SHADES) { setError(`${MAX_SHADES} shades at most in one go.`); return }
    try {
      const p = await openPhoto(snap.file)
      try {
        const size = (q: Quad) => { const b = boxOf(q, p, 0); return b.w * b.h }
        const best = fix ? undefined : (await findShades(p, box)).sort((a, b) => size(b) - size(a))[0]
        const drawn: Quad = [{ x: box.x, y: box.y }, { x: box.x + box.w, y: box.y }, { x: box.x + box.w, y: box.y + box.h }, { x: box.x, y: box.y + box.h }]
        const x = await shadeOf(snap, p, best && size(best) > 0.4 * box.w * box.h ? best : drawn)
        // Put where it stands on the card, so the numbering runs on.
        change(l => {
          const a = boxOf(x.first, p, 0), next = l.findIndex(y => { if (y.photo !== snap.key) return false; const b = boxOf(y.first, p, 0), down = b.y + b.h / 2 - a.y - a.h / 2; return Math.abs(down) < 0.5 * Math.min(a.h, b.h) ? b.x > a.x : down > 0 })
          const at = next >= 0 ? next : l.findLastIndex(y => y.photo === snap.key) + 1 || l.length
          return [...l.slice(0, at), x, ...l.slice(at)]
        })
        setCurrent(x.key); setFixing(fix)
      } finally { p.bitmap.close() }
    } catch (e) { setError((e as Error).message) }
  }

  // ── Making ──
  const { w, h, problem } = sizeOf(size)
  const spanOf = (l: Shade[], x: Shade) => (x.marks.folded ? undefined : cardSpan(l.filter(y => y.photo === x.photo).map(y => y.marks), w / h))
  // Also when the widest swatch of its card was added, moved or left out since.
  const otherSize = (x: Shade) => usable(x) && (x.made!.w !== w || x.made!.h !== h || Math.abs((spanOf(shades, x) ?? 1) / (x.span ?? 1) - 1) > 0.05)
  const toMake = problem ? 0 : shades.filter(x => x.status === 'waiting' || x.changed || otherSize(x)).length
  const make = async () => {
    halt.current = false
    if (making.current) return
    making.current = true; setRunning(true); setMessage('')
    for (;;) {
      const x = alive.current && !halt.current ? nextUp(list.current) : undefined
      const snap = x && photos.current.find(p => p.key === x.photo)
      if (!x || !snap) break
      const start = performance.now()
      patch(x.key, { status: 'working', urgent: false, error: '' }); setProgress({ step: 'Reading the photo', done: 0 })
      try {
        const photo = await openPhoto(snap.file)
        try {
          if (halt.current || !alive.current) throw new Error('Stopped.')
          const span = spanOf(list.current, x), run = makePicture(photo, x.marks, w, h, span, setProgress)
          job.current = { key: x.key, stop: run.stop }
          const made = await run.made, bitmap = await createImageBitmap(made.blob)
          patch(x.key, { status: 'done', made, span, small: URL.createObjectURL(await thumbnail({ bitmap, w: made.w, h: made.h })), changed: false, ok: false, saved: false, downloaded: false })
          bitmap.close()
          setTook(t => [...t, (performance.now() - start) / 1000])
        } finally { photo.bitmap.close() }
      } catch (e) {
        patch(x.key, halt.current ? { status: 'waiting' } : { status: 'failed', error: (e as Error).message })
      }
      job.current = null
    }
    making.current = false
    if (alive.current) setRunning(false)
  }
  const stop = () => { halt.current = true; job.current?.stop() }
  const crossed = (x: Shade) => { if (isFourSided(x.marks.quad)) return false; setError('The corners cross each other. Put each one back on its own corner of the fabric.'); return true }

  const makeAll = () => {
    const bad = shades.find(x => !isFourSided(x.marks.quad))
    if (bad) { setCurrent(bad.key); setShown(bad.photo); setFixing(true); crossed(bad); return }
    setError('')
    change(l => l.map(x => (x.changed || otherSize(x) ? { ...x, status: 'waiting', ok: false } : x)))
    setCurrent(list.current.find(x => x.status === 'waiting')?.key ?? null); setFixing(false); setStep('check')
    void make()
  }
  const again = (x: Shade) => {
    if (crossed(x)) return
    setError(''); setFixing(false)
    patch(x.key, { status: 'waiting', urgent: true, ok: false })
    void make()
  }
  const mark = (x: Shade, marks: Marks) => patch(x.key, { marks, changed: !!x.made, ok: false })

  // ── Checking ──
  const go = (to: Step) => {
    setStep(to); setFixing(false); setError('')
    if (to === 'check' && !shades.some(x => x.key === current)) setCurrent((shades.find(x => usable(x) && !x.ok) ?? shades[0])?.key ?? null)
  }
  const approve = (x: Shade) => {
    patch(x.key, { ok: !x.ok })
    if (x.ok) return
    const l = list.current, from = l.findIndex(y => y.key === x.key), rest = [...l.slice(from + 1), ...l.slice(0, from)]
    const next = rest.find(y => usable(y) && !y.ok) ?? rest.find(y => !y.ok && y.status !== 'failed') ?? rest.find(y => !y.ok)
    if (next) setCurrent(next.key); else setStep('save')
  }

  // The shade in hand stays in sight in a long list.
  useEffect(() => { if (current) document.getElementById(`shade-${current}`)?.scrollIntoView({ block: 'nearest', inline: 'nearest' }) }, [current, step])

  // ── Leaving loses the work ──
  const unsaved = running || shades.some(x => x.made && !x.saved && !x.downloaded)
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

  // ── Saving ──
  const accessQ = useQuery({ queryKey: accessKey, queryFn: () => fetchAccess(supabase), staleTime: 60_000, retry: false })
  const manage = !!accessQ.data?.manage_fabrics
  const catsQ = useQuery({ queryKey: catalogsKey, queryFn: () => fetchCatalogs(supabase), enabled: manage, staleTime: 30_000 })
  // Always read afresh: which codes already have a photo decides what may be replaced.
  const shadesQ = useQuery({ queryKey: shadesKey(catalogId), queryFn: () => fetchShades(supabase, catalogId), enabled: manage && !!catalogId, staleTime: 0 })
  const catalog = catsQ.data?.find(c => c.id === catalogId)
  const problems = codeProblems(shades.map(x => x.code)), problemOf = (x: Shade) => problems[shades.indexOf(x)] ?? ''
  const picked = shades.filter(x => x.ok && usable(x)), pickedBad = picked.filter(problemOf), toSave = picked.filter(x => !x.saved)
  const sent = useRef(new Map<File, string>())
  const send = () => {
    sent.current = new Map(); setMessage('')
    setSending(toSave.map(x => {
      const file = new File([x.made!.blob], `${x.code.trim().replace(/[^A-Za-z0-9._-]+/g, '-')}.jpg`, { type: 'image/jpeg' })
      sent.current.set(file, x.key)
      return { file, code: x.code.trim(), colour: x.colour }
    }))
  }
  const save = async () => {
    setError('')
    try {
      const names = zipNames(fabric, picked.map(x => x.code))
      if (picked.length === 1) download(picked[0].made!.blob, names[0])
      else {
        const { zipSync } = await import('fflate'), files: Record<string, Uint8Array> = {}
        for (const [i, x] of picked.entries()) files[names[i]] = new Uint8Array(await x.made!.blob.arrayBuffer())
        // JPGs do not shrink further, so they are only packed.
        download(new Blob([zipSync(files, { level: 0 }) as Uint8Array<ArrayBuffer>], { type: 'application/zip' }), `${fabric.trim().toUpperCase().replace(/[^A-Z0-9]+/g, '-') || 'FABRICS'}.zip`)
      }
      const keys = new Set(picked.map(x => x.key))
      change(l => l.map(x => (keys.has(x.key) ? { ...x, downloaded: true } : x)))
    } catch { setError('The ZIP file could not be made. Try fewer pictures at once.') }
  }

  // ── The page ──
  const snap = snaps.find(x => x.key === shown) ?? snaps[0], item = shades.find(x => x.key === current), onSnap = shades.filter(x => x.photo === snap?.key)
  const done = shades.filter(x => x.status === 'done' || x.status === 'failed').length, left = shades.filter(x => x.status === 'waiting' || x.status === 'working').length
  const toCheck = shades.filter(x => usable(x) && !x.ok).length, filled = continueCodes(shades.map(x => x.code)), looking = snaps.some(x => x.status === 'reading')
  const notes: Record<Step, string> = {
    shades: shades.length ? `${shades.length} found` : '', check: done ? (toCheck ? `${toCheck} to check` : left ? '' : 'all checked') : '', save: picked.length ? `${picked.length} ready` : '',
  }
  const snapOf = (x: Shade) => snaps.find(p => p.key === x.photo)

  return (
    <div
      className={s.work}
      onDragOver={e => { e.preventDefault(); setOver(true) }} onDragLeave={e => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOver(false) }}
      onDrop={e => { e.preventDefault(); setOver(false); add([...e.dataTransfer.files]) }}
    >
      <input ref={picker} type="file" accept="image/*" multiple hidden onChange={e => { add([...(e.target.files ?? [])]); e.target.value = '' }} />
      {snaps.length > 0 && (
        <nav className={s.steps} aria-label="Steps">
          {STEPS.map((x, i) => (
            <span key={x.id} style={{ display: 'contents' }}>
              {i > 0 && <span className={s.line} aria-hidden />}
              <button type="button" className={`${s.step}${step === x.id ? ` ${s.stepOn}` : ''}`} aria-current={step === x.id ? 'step' : undefined} disabled={x.id === 'check' ? !running && !done : x.id === 'save' ? !picked.length : false} onClick={() => go(x.id)}>
                <span className={s.stepNo}>{i + 1}</span><b>{x.name}</b>{notes[x.id] && <span className={s.stepNote}>{notes[x.id]}</span>}
              </button>
            </span>
          ))}
          {running && (
            <div className={s.making} role="status">
              <div><span>{done} of {shades.length} made, {timeLeft(left, took)} left</span><button type="button" className={s.linkBtn} onClick={stop}>Stop</button></div>
              <div className={s.bar}><span style={{ width: `${Math.max(3, ((done + progress.done) / Math.max(1, shades.length)) * 100)}%` }} /></div>
            </div>
          )}
        </nav>
      )}
      {error && <div className="boe-alert-red" role="alert" style={{ marginBottom: 12, fontSize: 13 }}>{error}</div>}
      {message && <div className="boe-alert-green" role="status" style={{ marginBottom: 12, fontSize: 13 }}>{message}</div>}

      {!snap && <EmptyState over={over} onChoose={() => picker.current?.click()} />}

      {snap && step === 'shades' && (
        <div className={s.shades}>
          <section className={`${s.panel} ${s.stage}`} aria-label="Your photo">
            <div className={s.photos}>
              {snaps.map(x => <button key={x.key} type="button" className={`${s.photoTab}${x.key === snap.key ? ` ${s.photoOn}` : ''}`} aria-pressed={x.key === snap.key} title={x.file.name} onClick={() => { setShown(x.key); setFixing(false); setCurrent(null) }}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                {x.status === 'reading' ? <i /> : <img src={x.url} alt="" />}<span>{x.file.name}</span>
              </button>)}
              <button type="button" className="boe-btn boe-btn-text" onClick={() => picker.current?.click()}><ImagePlus />Add photos</button>
            </div>
            {fixing && item && item.photo === snap.key ? (
              <Fix key={item.key} url={snap.url} w={snap.w} h={snap.h} marks={item.marks} first={item.first} busy={item.status === 'working'} onMarks={m => mark(item, m)}>
                <button type="button" className="boe-btn boe-btn-primary" onClick={() => { if (!crossed(item)) { setError(''); setFixing(false) } }}>Done</button>
              </Fix>
            ) : snap.status === 'ready' ? (
              <>
                <CardStage
                  url={snap.url} w={snap.w} h={snap.h} current={current} shades={onSnap.map(x => ({ key: x.key, label: x.code.trim() || String(shades.indexOf(x) + 1), named: !!x.code.trim(), quad: x.marks.quad }))}
                  onPick={k => { setCurrent(k); document.getElementById(`code-${k}`)?.focus() }} onDraw={b => draw(snap, b, false)}
                />
                <div className={s.stageFoot}>
                  <p className={s.stageHint}>{onSnap.length ? 'Click a shade to name it. Missed one? Draw a box round it.' : 'No shade was found. Draw a box round each one.'}</p>
                  <span>
                    <button type="button" className="boe-btn boe-btn-text" onClick={() => void draw(snap, { x: snap.w * 0.3, y: snap.h * 0.4, w: snap.w * 0.4, h: snap.h * 0.2 }, true)}><Plus />Add a shade</button>
                    <button type="button" className="boe-btn boe-btn-text" onClick={() => removeSnap(snap.key)}><X />Remove photo</button>
                  </span>
                </div>
              </>
            ) : (
              <div className={s.busy} style={{ minHeight: 'var(--stage-h)', alignContent: 'center' }} role="status">
                {snap.status === 'failed' ? <><span className={s.bad}>{snap.error}</span><button type="button" className="boe-btn boe-btn-secondary" onClick={() => removeSnap(snap.key)}>Remove photo</button></> : <><Spinner size={24} />Looking for the shades in this photo...</>}
              </div>
            )}
          </section>

          <section className={`${s.panel} ${s.side}`} aria-label="Shade codes">
            <div className={s.sideHead}><h2>Name the shades</h2>{looking && <Spinner />}</div>
            <ul className={s.rows}>
              {shades.map((x, i) => (
                <li key={x.key} id={`shade-${x.key}`} className={`${s.row}${x.key === current ? ` ${s.rowOn}` : ''}`}>
                  <button type="button" className={s.rowPic} aria-label={`Show shade ${i + 1} on the photo`} onClick={() => { setCurrent(x.key); setShown(x.photo); setFixing(false) }}>
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={x.thumb} alt="" />
                  </button>
                  <input id={`code-${x.key}`} className="boe-input" aria-label={`Code of shade ${i + 1}`} aria-invalid={!!problems[i] && !!x.code.trim()} value={x.code} maxLength={40} placeholder={`Shade ${i + 1} code`}
                    onFocus={() => { setCurrent(x.key); if (x.photo !== snap.key) { setShown(x.photo); setFixing(false) } else if (x.key !== current) setFixing(false) }} onChange={e => patch(x.key, { code: e.target.value, saved: false })}
                    onKeyDown={e => { if (e.key === 'Enter' && shades[i + 1]) document.getElementById(`code-${shades[i + 1].key}`)?.focus() }} />
                  <span className={s.rowEnd}>
                    <button type="button" className={s.icon} title="Adjust the box or mark stains" aria-label={`Adjust shade ${i + 1}`} disabled={x.status === 'working'} onClick={() => { setCurrent(x.key); setShown(x.photo); setFixing(true) }}><Crop size={18} /></button>
                    <button type="button" className={s.icon} title="Leave out" aria-label={`Leave out shade ${i + 1}`} disabled={x.status === 'working'} onClick={() => remove(x.key)}><X size={18} /></button>
                  </span>
                  {problems[i] && x.code.trim() && <span className={s.rowBad}>{problems[i]}</span>}
                </li>
              ))}
            </ul>
            {filled && <button type="button" className={`boe-btn boe-btn-secondary ${s.fill}`} onClick={() => change(l => l.map((x, i) => ({ ...x, code: filled[i] ?? x.code })))}>Number the rest: {filled.filter((c, i) => c !== shades[i].code).slice(0, 2).join(', ')}{filled.filter((c, i) => c !== shades[i].code).length > 2 ? '...' : ''}</button>}
            <div className={s.sideFoot}>
              <SizePicker size={size} onSize={setSize} busy={running} />
              <button type="button" className={`boe-btn boe-btn-primary ${s.big} ${s.wide}`} disabled={!running && (!toMake || looking)} onClick={() => (running || !toMake ? go('check') : makeAll())}>
                {running ? 'See the pictures' : <><Sparkles />{looking ? 'Looking for shades...' : toMake ? `Make ${plural(toMake, 'picture')}` : shades.length ? 'All made' : 'No shades yet'}</>}
              </button>
            </div>
          </section>
        </div>
      )}

      {snap && step === 'check' && (
        <div className={s.check}>
          <ul className={`${s.panel} ${s.rail}`} aria-label="Shades">
            {shades.map((x, i) => {
              const state = x.saved ? ['good', 'In the library'] : x.status === 'working' ? ['', 'Making now'] : x.status === 'waiting' ? ['', 'Waiting'] : x.status === 'failed' ? ['bad', 'Could not be made'] : x.changed ? ['warn', 'Make it again'] : x.ok ? ['good', 'Approved'] : x.made?.report.status === 'PASS' ? ['', 'To check'] : ['warn', STATUS[x.made!.report.status].label]
              return (
                <li key={x.key} id={`shade-${x.key}`}>
                  <button type="button" className={s.railItem} aria-current={x.key === current} onClick={() => { setCurrent(x.key); setFixing(false); setError('') }}>
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={x.small || x.thumb} alt="" style={x.small ? undefined : { opacity: 0.45 }} />
                    <span style={{ minWidth: 0 }}><b>{x.code.trim() || `Shade ${i + 1}`}</b><span className={`${s.state} ${state[0] ? s[state[0]] : ''}`}>{x.ok && usable(x) && <Check size={13} aria-hidden />}{x.status === 'working' && <Spinner size={13} />}{state[1]}</span></span>
                  </button>
                </li>
              )
            })}
          </ul>
          <section className={`${s.panel} ${s.compare}`} aria-label="Compare">
            {item && fixing ? (
              <Fix key={item.key} url={snapOf(item)!.url} w={snapOf(item)!.w} h={snapOf(item)!.h} marks={item.marks} first={item.first} busy={item.status === 'working'} onMarks={m => mark(item, m)}>
                <button type="button" className="boe-btn boe-btn-secondary" onClick={() => { setFixing(false); setError('') }}>Close</button>
                <button type="button" className="boe-btn boe-btn-primary" onClick={() => again(item)}><Sparkles />Make it again</button>
              </Fix>
            ) : item ? (
              <Compare
                key={item.key} item={item} snap={snapOf(item)!} problem={problemOf(item)} progress={progress} last={toCheck <= 1 && !left}
                onCode={code => patch(item.key, { code, saved: false })} onFix={() => setFixing(true)} onAgain={() => again(item)} onApprove={() => approve(item)} onRemove={() => remove(item.key)}
              />
            ) : <p className={s.stageHint}>Choose a shade on the left.</p>}
          </section>
        </div>
      )}

      {snap && step === 'save' && (
        <div className={s.save}>
          <section className={s.panel} aria-label="Approved pictures">
            <div className={s.sideHead}><h2>{plural(picked.length, 'approved picture')}</h2>{toCheck + left > 0 && <button type="button" className={s.linkBtn} onClick={() => { setCurrent(shades.find(x => usable(x) && !x.ok)?.key ?? current); go('check') }}>{toCheck + left} still to check</button>}</div>
            <ul className={s.grid}>
              {picked.map(x => (
                <li key={x.key}>
                  <button type="button" title="Look at it again" onClick={() => { setCurrent(x.key); setFixing(false); setStep('check') }}>
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={x.small} alt="" />{x.code.trim() || 'No code'}
                    <span className={`${s.state} ${problemOf(x) ? s.bad : x.saved ? s.good : ''}`}>{problemOf(x) || (x.saved ? 'In the library' : x.downloaded ? 'Downloaded' : 'Not saved yet')}</span>
                  </button>
                </li>
              ))}
            </ul>
          </section>
          <section className={s.panel} aria-label="Save">
            {pickedBad.length > 0 && <div className={s.saveCard}><div className="boe-alert-amber" style={{ fontSize: 13 }}>Each picture needs its own shade code first. <button type="button" className={s.linkBtn} onClick={() => { const x = pickedBad[0]; setCurrent(x.key); setShown(x.photo); setFixing(false); setStep('shades') }}>Name the shades</button></div></div>}
            {manage && (
              <div className={s.saveCard}>
                <h2>Fabric Library</h2>
                <p>{catalog?.shown_to_sales ? `Sales can see ${catalog.name}: saved pictures show in Quotations at once.` : 'For Quotations and the fabric pages. A shade that already has a photo keeps it unless you tick replace.'}</p>
                <label><span className="boe-input-label">Catalog</span>
                  <select className="boe-input" value={catalogId} onChange={e => setCatalogId(e.target.value)}>
                    <option value="">{catsQ.isError ? 'The catalogs could not be read' : 'Choose a catalog'}</option>
                    {catsQ.data?.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
                  </select>
                </label>
                {shadesQ.isError && <div className="boe-field-error" role="alert">The shades in this catalog could not be read. Choose it again.</div>}
                <button type="button" className={`boe-btn boe-btn-primary ${s.big} ${s.wide}`} disabled={!catalog || !shadesQ.isSuccess || shadesQ.isFetching || !toSave.length || pickedBad.length > 0} onClick={send}>
                  <Library />{toSave.length ? `Save ${toSave.length} to the library` : 'All saved'}
                </button>
              </div>
            )}
            <div className={s.saveCard}>
              <h2>Download</h2>
              <p>Full size JPG{picked.length > 1 ? 's in one ZIP file' : ''}, named like {zipNames(fabric || 'Solara', [picked[0]?.code || '024'])[0]}</p>
              <label><span className="boe-input-label">Fabric name</span><input className="boe-input" value={fabric} maxLength={60} placeholder="Solara" onChange={e => setFabric(e.target.value)} /></label>
              <button type="button" className={`boe-btn ${manage ? 'boe-btn-secondary' : 'boe-btn-primary'} ${s.big} ${s.wide}`} disabled={!picked.length || pickedBad.length > 0} onClick={() => void save()}><Download />Download {plural(picked.length, 'picture')}</button>
            </div>
          </section>
        </div>
      )}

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

/** The photo and the picture side by side, and the decision. */
function Compare({ item: x, snap, problem, progress, last, onCode, onFix, onAgain, onApprove, onRemove }: {
  item: Shade; snap: Snap; problem: string; progress: { step: string; done: number }; last: boolean
  onCode: (c: string) => void; onFix: () => void; onAgain: () => void; onApprove: () => void; onRemove: () => void
}) {
  const [zoomed, setZoomed] = useState(false)
  const url = useBlobUrl(x.made?.blob), b = boxOf(x.first, snap, 0.03), wide = b.w >= b.h, st = x.made && STATUS[x.made.report.status]
  const making = x.status === 'working', waiting = x.status === 'waiting', ready = usable(x)
  return (
    <div className={s.judge}>
      <div className={s.pair}>
        <div className={s.pane}>
          <div className={s.paneHead}>Your photo</div>
          <div className={`${s.view}${wide ? ` ${s.photoView}` : ''}`}>
            <div style={{ position: 'relative', overflow: 'hidden', aspectRatio: b.w / b.h, [wide ? 'width' : 'height']: '100%' }}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={snap.url} alt={`${x.code || 'The shade'} in your photo`} style={{ position: 'absolute', maxWidth: 'none', left: `${(-b.x / b.w) * 100}%`, top: `${(-b.y / b.h) * 100}%`, width: `${(snap.w / b.w) * 100}%`, height: `${(snap.h / b.h) * 100}%` }} />
            </div>
          </div>
        </div>
        <div className={s.pane}>
          <div className={s.paneHead}>Catalog picture{ready && <button type="button" className={s.linkBtn} aria-pressed={zoomed} onClick={() => setZoomed(!zoomed)}>{zoomed ? 'Fit' : 'Full size'}</button>}</div>
          <div className={`${s.view}${zoomed && ready ? ` ${s.zoomed}` : ''}`} tabIndex={zoomed ? 0 : undefined}>
            {making ? <div className={s.busy} role="status"><Spinner size={24} />{progress.step}...</div>
              : waiting ? <div className={s.busy}>Waiting for its turn</div>
              : x.status === 'failed' ? <div className={s.busy}><span className={s.bad}>{x.error}</span></div>
              // eslint-disable-next-line @next/next/no-img-element
              : url && <img src={url} alt={`Catalog picture of ${x.code || 'the shade'}`} style={x.changed ? { opacity: 0.4 } : undefined} />}
          </div>
        </div>
      </div>
      <div className={s.verdict}>
        <label><span className="boe-input-label">Shade code</span>
          <input className="boe-input" value={x.code} maxLength={40} aria-invalid={!!problem} onChange={e => onCode(e.target.value)} />
          {problem && <span className="boe-field-error">{problem}</span>}
        </label>
        <div style={{ minWidth: 0 }}>
          {x.changed ? <p className={s.why}>The box or stains changed. Make the picture again to use them.</p> : ready && st && <><span className={`boe-badge ${st.badge}`} style={{ marginBottom: 6 }}>{st.label}</span><Why made={x.made!} /></>}
        </div>
        <div className={s.acts}>
          {x.changed || x.status === 'failed'
            ? <button type="button" className={`boe-btn boe-btn-primary ${s.big}`} disabled={making} onClick={onAgain}><Sparkles />Make it again</button>
            : <button type="button" className={`boe-btn ${x.ok ? 'boe-btn-secondary' : 'boe-btn-primary'} ${s.big}`} disabled={!ready} aria-pressed={x.ok} onClick={onApprove}><Check />{x.ok ? 'Approved. Undo' : last ? 'Looks right' : 'Looks right, next'}</button>}
          <button type="button" className={`boe-btn boe-btn-secondary ${s.big}`} disabled={making} onClick={onFix}><Crop />Fix edges or stains</button>
          <button type="button" className="boe-btn boe-btn-text" disabled={making} onClick={onRemove}>Leave out</button>
        </div>
      </div>
    </div>
  )
}
