'use client'

// One swatch photo in, one catalogue picture out. Everything happens on this computer: no upload, no AI, no
// picture credits. The work itself is src/lib/fabricCatalog, run in a worker.

import { useEffect, useRef, useState } from 'react'
import { Download, ImagePlus, Loader2, Sparkles } from 'lucide-react'
import { colors } from '@/lib/tokens'
import { codeFromFileName } from '@/lib/inventory/fabrics'
import { type Quad, type Report, type Spot, fromBytes } from '@/lib/fabricCatalog/engine'
import { findFabric } from '@/lib/fabricCatalog/findFabric'
import { MAX_SIDE, MIN_SIDE, catalogFileName, isFourSided, sideProblem, withSrgbProfile } from '@/lib/fabricCatalog/files'
import type { WorkerJob, WorkerReply } from '@/lib/fabricCatalog/worker'
import { MarkFabric } from './MarkFabric'

type Photo = { url: string; bitmap: ImageBitmap; w: number; h: number }
type Result = { url: string; blob: Blob; w: number; h: number; report: Report }

/** Longest side read from the photo. shortcut: a 48-megapixel photo is halved, raise it if MAX_SIDE ever grows. */
const READ_LIMIT = 6000
const SIZES = [1000, 2000] as const

const KINDS = { stripes: 'Stripes', repeat: 'Repeating pattern', plain: 'Plain or textured', print: 'Large print, no full repeat seen' }
const STATUS = {
  PASS: { label: 'Pass', badge: 'boe-badge-completed', text: 'All measured checks passed. Look once for stains, and compare it with the real fabric before you publish.' },
  'NEEDS REVIEW': { label: 'Needs review', badge: 'boe-badge-waiting', text: 'Look at it closely before you use it. The reason is below.' },
  'LOW RESOLUTION': { label: 'Low resolution', badge: 'boe-badge-waiting', text: 'The photo is too small for a sharp picture at this size.' },
}

function pixelsOf(photo: Photo, limit: number) {
  const f = Math.min(1, limit / Math.max(photo.w, photo.h)), w = Math.round(photo.w * f), h = Math.round(photo.h * f)
  const c = document.createElement('canvas')
  c.width = w; c.height = h
  // A plain canvas is sRGB, so an iPhone's wider colours are converted here.
  const ctx = c.getContext('2d', { willReadFrequently: true })!
  ctx.fillStyle = '#FFFFFF'; ctx.fillRect(0, 0, w, h)
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(photo.bitmap, 0, 0, w, h)
  return { data: ctx.getImageData(0, 0, w, h).data, w, h, f }
}

async function toJpg(bytes: Uint8ClampedArray<ArrayBuffer>, w: number, h: number): Promise<Blob> {
  const c = document.createElement('canvas')
  c.width = w; c.height = h
  c.getContext('2d')!.putImageData(new ImageData(bytes, w, h), 0, 0)
  const blob = await new Promise<Blob | null>(done => c.toBlob(done, 'image/jpeg', 0.95))
  if (!blob) throw new Error('The picture could not be saved as a JPG.')
  return new Blob([withSrgbProfile(new Uint8Array(await blob.arrayBuffer()))], { type: 'image/jpeg' })
}

export function FabricCatalogTool() {
  const [photo, setPhoto] = useState<Photo | null>(null)
  const [quad, setQuad] = useState<Quad | null>(null)
  const [guess, setGuess] = useState<Quad | null>(null)
  const [spots, setSpots] = useState<Spot[]>([])
  const [marking, setMarking] = useState(false)
  const [folded, setFolded] = useState(false)
  const [square, setSquare] = useState(true)
  const [fabric, setFabric] = useState('')
  const [shade, setShade] = useState('')
  const [own, setOwn] = useState(false)
  const [width, setWidth] = useState('1000')
  const [height, setHeight] = useState('1000')
  const [progress, setProgress] = useState<{ step: string; done: number } | null>(null)
  const [result, setResult] = useState<Result | null>(null)
  const [zoomed, setZoomed] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [over, setOver] = useState(false)
  const worker = useRef<Worker | null>(null)
  const picker = useRef<HTMLInputElement>(null)
  const resultCard = useRef<HTMLElement>(null)

  useEffect(() => () => worker.current?.terminate(), [])
  useEffect(() => () => { if (photo) { URL.revokeObjectURL(photo.url); photo.bitmap.close() } }, [photo])
  useEffect(() => {
    if (result) resultCard.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
    return () => { if (result) URL.revokeObjectURL(result.url) }
  }, [result])

  const busy = progress !== null
  const stop = () => { worker.current?.terminate(); worker.current = null; setProgress(null) }

  const choose = async (file: File | undefined) => {
    if (!file || busy) return
    setError(null)
    let bitmap: ImageBitmap
    try { bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' }) } catch { setError(`${file.name} could not be opened. Use a JPG, PNG or WebP photo.`); return }
    const next: Photo = { url: URL.createObjectURL(file), bitmap, w: bitmap.width, h: bitmap.height }
    const small = pixelsOf(next, 240)
    const found = findFabric(fromBytes(small.data, small.w, small.h, 4)).map(p => ({ x: p.x / small.f, y: p.y / small.f })) as Quad
    setGuess(found); setQuad(found); setPhoto(next); setSpots([]); setMarking(false); setFolded(false); setResult(null)
    setShade(codeFromFileName(file.name)?.code ?? '')
  }

  const W = Number(width), H = Number(height), sizeProblem = sideProblem(W) ?? sideProblem(H)

  const lie = (isFolded: boolean) => {
    if (!photo || !guess || isFolded === folded) return
    const s = Math.min(photo.w, photo.h) * 0.1, x = photo.w / 2, y = photo.h / 2
    setFolded(isFolded); setMarking(false); setSpots([])
    setQuad(isFolded ? [{ x: x - s, y: y - s }, { x: x + s, y: y - s }, { x: x + s, y: y + s }, { x: x - s, y: y + s }] : guess)
  }

  const make = () => {
    if (!photo || !quad) return
    if (!isFourSided(quad)) { setError('The corners cross each other. Put each one back on its own corner of the fabric.'); return }
    setError(null); setResult(null); setZoomed(false); setMarking(false); setProgress({ step: 'Reading the photo', done: 0 })
    const w = new Worker(new URL('../../../lib/fabricCatalog/worker.ts', import.meta.url), { type: 'module' })
    worker.current = w
    const fail = (message: string) => { stop(); setError(message) }
    w.onerror = () => fail('The picture could not be made on this computer. Try a smaller size.')
    w.onmessage = async ({ data }: MessageEvent<WorkerReply>) => {
      if ('step' in data) { setProgress(data); return }
      if ('error' in data) { fail(data.error); return }
      try {
        const blob = await toJpg(data.bytes, data.w, data.h)
        if (worker.current !== w) return
        stop(); setResult({ url: URL.createObjectURL(blob), blob, w: data.w, h: data.h, report: data.report })
      } catch (e) { fail((e as Error).message) }
    }
    try {
      const { data, w: pw, h: ph, f } = pixelsOf(photo, READ_LIMIT)
      const job: WorkerJob = {
        bytes: data, w: pw, h: ph, width: W, height: H,
        quad: quad.map(p => ({ x: p.x * f, y: p.y * f })) as Quad, folded: folded ? { square } : undefined, spots: spots.map(s => ({ x: s.x * f, y: s.y * f, r: s.r * f })),
      }
      w.postMessage(job, [data.buffer])
    } catch { fail('The photo is too big for this computer to read.') }
  }

  const save = () => {
    if (!result || !shade.trim()) return
    const a = document.createElement('a')
    a.href = result.url; a.download = catalogFileName(fabric, shade)
    a.click()
  }

  const heading = { margin: '0 0 4px', fontSize: 16, fontFamily: 'var(--boe-font-heading)' } as const
  const help = { margin: '0 0 12px', fontSize: 13, color: colors.secondary, lineHeight: 1.5 } as const
  const r = result?.report, status = r && STATUS[r.status], worst = r ? Math.max(r.colour.overall, ...r.colour.groups.map(g => g.difference)) : 0

  return (
    <div
      style={{ maxWidth: 1240 }}
      onDragOver={e => { e.preventDefault(); if (!busy) setOver(true) }}
      onDragLeave={e => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOver(false) }}
      onDrop={e => { e.preventDefault(); setOver(false); void choose(e.dataTransfer.files[0]) }}
    >
      <input ref={picker} type="file" accept="image/*" hidden onChange={e => { void choose(e.target.files?.[0]); e.target.value = '' }} />
      {error && <div className="boe-alert-red" role="alert" style={{ marginBottom: 12, fontSize: 13 }}>{error}</div>}

      {!photo || !quad ? (
        <div className="boe-card" style={{ padding: '40px 20px', textAlign: 'center', border: `2px dashed ${over ? colors.brand : colors.borderSoft}`, background: over ? colors.brandTint : undefined }}>
          <ImagePlus size={32} strokeWidth={1.6} color={colors.brand} style={{ margin: '0 auto' }} />
          <h2 style={{ ...heading, fontSize: 18, marginTop: 12 }}>Add a photo of the swatch</h2>
          <p style={help}>Drop it here, or choose it from this computer.</p>
          <button className="boe-btn boe-btn-primary" onClick={() => picker.current?.click()}>Choose photo</button>
          <ul style={{ ...help, maxWidth: 460, margin: '24px auto 0', textAlign: 'left', paddingLeft: 20, listStyle: 'disc' }}>
            <li>Lay the fabric flat and shoot straight from above, in even light.</li>
            <li>Show at least one full repeat of the pattern, with a little extra on every side.</li>
            <li>Only the real fabric in your photo is used. No AI and no picture credits.</li>
          </ul>
        </div>
      ) : (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 320px), 1fr))', gap: 16, alignItems: 'start' }}>
          <section className="boe-card" style={{ padding: 16, outline: over ? `2px dashed ${colors.brand}` : undefined }}>
            <h2 style={heading}>1. Mark the fabric</h2>
            <div role="group" aria-label="How the fabric lies" style={{ display: 'flex', gap: 8, flexWrap: 'wrap', margin: '8px 0' }}>
              {[false, true].map(v => (
                <button
                  key={String(v)} type="button" className="boe-chip" aria-pressed={folded === v} disabled={busy} onClick={() => lie(v)}
                  style={folded === v ? { borderColor: colors.brand, color: colors.brandInk, fontWeight: 600 } : undefined}
                >
                  {v ? 'Folded or draped' : 'Lies flat'}
                </button>
              ))}
            </div>
            <p style={help}>
              {folded ? 'Put the four corners round one full repeat, each on the same point of the pattern, for example the middle of four white squares. Choose the flattest, sharpest place.' : marking ? 'Tap each stain or loose thread. Tap a mark again to remove it.' : 'Drag the four corners so only clean fabric is inside. Leave out paper, labels and cut edges.'}
            </p>
            <MarkFabric url={photo.url} w={photo.w} h={photo.h} quad={quad} onQuad={setQuad} spots={spots} onSpots={setSpots} marking={marking} disabled={busy} shade={folded ? 0.15 : 0.45} />
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 12 }}>
              {folded ? (
                <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 14 }}>
                  <input type="checkbox" checked={square} disabled={busy} onChange={e => setSquare(e.target.checked)} />The repeat is square
                </label>
              ) : <button className={`boe-btn ${marking ? 'boe-btn-primary' : 'boe-btn-secondary'}`} aria-pressed={marking} disabled={busy} onClick={() => setMarking(!marking)}>
                {marking ? 'Done marking' : `Mark stains${spots.length ? ` (${spots.length})` : ''}`}
              </button>}
              <button className="boe-btn boe-btn-secondary" disabled={busy} onClick={() => picker.current?.click()}>Change photo</button>
            </div>
          </section>

          <section className="boe-card" style={{ padding: 16 }}>
            <h2 style={heading}>2. Name and size</h2>
            <p style={help}>The name goes on the file, for example SOLARA-SHADE-024.jpg.</p>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12, marginBottom: 16 }}>
              <label><span className="boe-input-label">Fabric name</span><input className="boe-input" value={fabric} maxLength={60} placeholder="Solara" onChange={e => setFabric(e.target.value)} /></label>
              <label><span className="boe-input-label">Shade code</span><input className="boe-input" value={shade} maxLength={40} placeholder="024" onChange={e => setShade(e.target.value)} /></label>
            </div>
            <div className="boe-input-label" id="fabric-size">Size in pixels</div>
            <div role="group" aria-labelledby="fabric-size" style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 12 }}>
              {[...SIZES, 0].map(s => {
                const on = s ? !own && W === s : own
                return (
                  <button
                    key={s} type="button" className="boe-chip" aria-pressed={on} disabled={busy}
                    onClick={() => { setOwn(!s); if (s) { setWidth(String(s)); setHeight(String(s)) } }}
                    style={on ? { borderColor: colors.brand, color: colors.brandInk, fontWeight: 600 } : undefined}
                  >
                    {s ? `${s} x ${s}` : 'Own size'}
                  </button>
                )
              })}
            </div>
            {own && (
              <div style={{ marginBottom: 12 }}>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
                  <label><span className="boe-input-label">Width</span><input className="boe-input" type="number" min={MIN_SIDE} max={MAX_SIDE} value={width} disabled={busy} aria-invalid={!!sideProblem(W)} onChange={e => setWidth(e.target.value)} /></label>
                  <label><span className="boe-input-label">Height</span><input className="boe-input" type="number" min={MIN_SIDE} max={MAX_SIDE} value={height} disabled={busy} aria-invalid={!!sideProblem(H)} onChange={e => setHeight(e.target.value)} /></label>
                </div>
                {sizeProblem && <div className="boe-field-error" role="alert">{sizeProblem}</div>}
              </div>
            )}
            {busy ? (
              <div>
                <div role="status" style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 14, marginBottom: 8 }}>
                  <Loader2 size={16} className="animate-spin" color={colors.brand} />{progress.step}...
                </div>
                <div style={{ height: 6, borderRadius: 3, background: colors.float, overflow: 'hidden', marginBottom: 12 }}>
                  <div style={{ width: `${Math.max(3, progress.done * 100)}%`, height: '100%', background: colors.brand, transition: 'width 400ms' }} />
                </div>
                <button className="boe-btn boe-btn-secondary" onClick={stop}>Cancel</button>
              </div>
            ) : (
              <>
                <button className="boe-btn boe-btn-primary" disabled={!!sizeProblem} onClick={make}><Sparkles />{result ? 'Make it again' : 'Make catalog image'}</button>
                <p style={{ ...help, margin: '10px 0 0' }}>Usually under a minute at 1000 x 1000. Bigger sizes take longer. Keep this page open.</p>
              </>
            )}
          </section>
        </div>
      )}

      {result && r && status && (
        <section ref={resultCard} className="boe-card" style={{ padding: 16, marginTop: 16, scrollMarginTop: 80 }}>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 320px), 1fr))', gap: 20, alignItems: 'start' }}>
            <div style={{ minWidth: 0 }}>
              <div style={{ overflow: 'auto', maxHeight: '70vh', borderRadius: 8, border: `1px solid ${colors.border}`, lineHeight: 0 }}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={result.url} alt="The finished catalog image" style={zoomed ? { maxWidth: 'none', width: result.w } : { width: '100%' }} />
              </div>
              <button className="boe-btn boe-btn-text" onClick={() => setZoomed(!zoomed)}>{zoomed ? 'Fit to screen' : 'See at full size'}</button>
            </div>
            <div>
              <h2 style={heading}>3. Check and download</h2>
              <p style={{ ...help, display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}><span className={`boe-badge ${status.badge}`}>{status.label}</span>{status.text}</p>
              {r.notes.length > 0 && <ul className="boe-alert-amber" style={{ fontSize: 13, margin: '0 0 12px', paddingLeft: 28, listStyle: 'disc' }}>{r.notes.map(n => <li key={n}>{n}</li>)}</ul>}
              <dl style={{ display: 'grid', gridTemplateColumns: 'auto 1fr', gap: '6px 16px', fontSize: 14, margin: '0 0 16px' }}>
                {[
                  ['Fabric', KINDS[r.kind]],
                  ['Size', `${result.w} x ${result.h} JPG`],
                  ['Colour', `${worst.toFixed(1)} difference from your photo (limit 2)`],
                  ['Pattern', r.alignment ? `Usually within ${Math.max(0.1, r.alignment.typical).toFixed(1)} px, worst ${r.alignment.worst.toFixed(1)} px` : 'No repeat to measure'],
                  ['Extended', r.patches ? `Yes, with ${r.patches} pieces of the same fabric` : 'No, a plain crop of your photo'],
                ].map(([k, v]) => <div key={k} style={{ display: 'contents' }}><dt style={{ color: colors.tertiary }}>{k}</dt><dd style={{ margin: 0 }}>{v}</dd></div>)}
              </dl>
              <button className="boe-btn boe-btn-primary" disabled={!shade.trim()} onClick={save}><Download />Download JPG</button>
              <p style={{ ...help, margin: '8px 0 0', overflowWrap: 'anywhere' }}>{shade.trim() ? catalogFileName(fabric, shade) : 'Type the shade code above to name the file.'}</p>
            </div>
          </div>
        </section>
      )}
    </div>
  )
}
