'use client'

// One swatch photo in, one catalogue picture out; several photos open the list (FabricBatch). Everything happens on
// this computer: no upload, no AI, no picture credits. The work itself is src/lib/fabricCatalog, run in a worker.

import { useEffect, useRef, useState } from 'react'
import { Download, ImagePlus, Sparkles } from 'lucide-react'
import { colors } from '@/lib/tokens'
import { codeFromFileName } from '@/lib/inventory/fabrics'
import { catalogFileName, isFourSided } from '@/lib/fabricCatalog/files'
import { type Made, type Marks, type Photo, closePhoto, download, flatMarks, makePicture, openPhoto } from '@/lib/fabricCatalog/browser'
import { Findings, Marking, Picture, SizePicker, Working, heading, help, sizeOf, startSize, twoColumns } from './parts'
import { FabricBatch, MAX_PHOTOS } from './FabricBatch'

export function FabricCatalogTool({ userId }: { userId: string }) {
  const [batch, setBatch] = useState<File[] | null>(null)
  const [photo, setPhoto] = useState<Photo | null>(null)
  const [marks, setMarks] = useState<Marks | null>(null)
  const [fabric, setFabric] = useState('')
  const [shade, setShade] = useState('')
  const [size, setSize] = useState(startSize)
  const [progress, setProgress] = useState<{ step: string; done: number } | null>(null)
  const [result, setResult] = useState<Made | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [over, setOver] = useState(false)
  const job = useRef<{ stop: () => void } | null>(null)
  const picker = useRef<HTMLInputElement>(null)
  const resultCard = useRef<HTMLElement>(null)

  useEffect(() => () => job.current?.stop(), [])
  useEffect(() => () => { if (photo) closePhoto(photo) }, [photo])
  useEffect(() => { if (result) resultCard.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }) }, [result])

  const busy = progress !== null
  const stop = () => { job.current?.stop(); job.current = null; setProgress(null) }

  const choose = async (files: File[]) => {
    if (!files.length || busy) return
    setError(null)
    if (files.length > 1) { setPhoto(null); setMarks(null); setResult(null); setBatch(files); return }
    try {
      const next = await openPhoto(files[0])
      setPhoto(next); setMarks(flatMarks(next.guess)); setResult(null)
      setShade(codeFromFileName(files[0].name)?.code ?? '')
    } catch (e) { setError((e as Error).message) }
  }

  const { w, h, problem } = sizeOf(size)

  const make = async () => {
    if (!photo || !marks) return
    if (!isFourSided(marks.quad)) { setError('The corners cross each other. Put each one back on its own corner of the fabric.'); return }
    setError(null); setResult(null); setProgress({ step: 'Reading the photo', done: 0 })
    const run = makePicture(photo, marks, w, h, setProgress)
    job.current = run
    try {
      const made = await run.made
      if (job.current === run) { stop(); setResult(made) }
    } catch (e) { if (job.current === run) { stop(); setError((e as Error).message) } }
  }

  if (batch) return <FabricBatch userId={userId} first={batch} onExit={() => setBatch(null)} />

  return (
    <div
      style={{ maxWidth: 1240 }}
      onDragOver={e => { e.preventDefault(); if (!busy) setOver(true) }}
      onDragLeave={e => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOver(false) }}
      onDrop={e => { e.preventDefault(); setOver(false); void choose([...e.dataTransfer.files]) }}
    >
      <input ref={picker} type="file" accept="image/*" multiple hidden onChange={e => { void choose([...(e.target.files ?? [])]); e.target.value = '' }} />
      {error && <div className="boe-alert-red" role="alert" style={{ marginBottom: 12, fontSize: 13 }}>{error}</div>}

      {!photo || !marks ? (
        <div className="boe-card" style={{ padding: '40px 20px', textAlign: 'center', border: `2px dashed ${over ? colors.brand : colors.borderSoft}`, background: over ? colors.brandTint : undefined }}>
          <ImagePlus size={32} strokeWidth={1.6} color={colors.brand} style={{ margin: '0 auto' }} />
          <h2 style={{ ...heading, fontSize: 18, marginTop: 12 }}>Add photos of your swatches</h2>
          <p style={help}>Drop them here, or choose them from this computer. One photo for each shade, up to {MAX_PHOTOS} at once.</p>
          <button type="button" className="boe-btn boe-btn-primary" onClick={() => picker.current?.click()}>Choose photos</button>
          <ul style={{ ...help, maxWidth: 460, margin: '24px auto 0', textAlign: 'left', paddingLeft: 20, listStyle: 'disc' }}>
            <li>Lay the fabric flat and shoot straight from above, in even light.</li>
            <li>Show at least one full repeat of the pattern, with a little extra on every side.</li>
            <li>Name each photo with its shade code (024.jpg) and the code fills itself.</li>
            <li>Only the real fabric in your photo is used. No AI and no picture credits.</li>
          </ul>
        </div>
      ) : (
        <div style={twoColumns}>
          <section className="boe-card" style={{ padding: 16, outline: over ? `2px dashed ${colors.brand}` : undefined }}>
            <h2 style={heading}>1. Mark the fabric</h2>
            <Marking key={photo.url} photo={photo} marks={marks} onMarks={setMarks} busy={busy}>
              <button type="button" className="boe-btn boe-btn-secondary" disabled={busy} onClick={() => picker.current?.click()}>Change photo</button>
            </Marking>
          </section>

          <section className="boe-card" style={{ padding: 16 }}>
            <h2 style={heading}>2. Name and size</h2>
            <p style={help}>The name goes on the file, for example SOLARA-SHADE-024.jpg.</p>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12, marginBottom: 16 }}>
              <label><span className="boe-input-label">Fabric name</span><input className="boe-input" value={fabric} maxLength={60} placeholder="Solara" onChange={e => setFabric(e.target.value)} /></label>
              <label><span className="boe-input-label">Shade code</span><input className="boe-input" value={shade} maxLength={40} placeholder="024" onChange={e => setShade(e.target.value)} /></label>
            </div>
            <SizePicker size={size} onSize={setSize} busy={busy} />
            {progress ? (
              <div>
                <Working {...progress} />
                <button type="button" className="boe-btn boe-btn-secondary" onClick={stop}>Cancel</button>
              </div>
            ) : (
              <>
                <button type="button" className="boe-btn boe-btn-primary" disabled={!!problem} onClick={() => void make()}><Sparkles />{result ? 'Make it again' : 'Make catalog image'}</button>
                <p style={{ ...help, margin: '10px 0 0' }}>Usually under a minute at 1000 x 1000. Bigger sizes take longer. Keep this page open.</p>
              </>
            )}
          </section>
        </div>
      )}

      {result && (
        <section ref={resultCard} className="boe-card" style={{ padding: 16, marginTop: 16, scrollMarginTop: 80 }}>
          <div style={{ ...twoColumns, gap: 20 }}>
            <Picture blob={result.blob} w={result.w} />
            <div>
              <h2 style={heading}>3. Check and download</h2>
              <Findings made={result} />
              <button type="button" className="boe-btn boe-btn-primary" disabled={!shade.trim()} onClick={() => download(result.blob, catalogFileName(fabric, shade))}><Download />Download JPG</button>
              <p style={{ ...help, margin: '8px 0 0', overflowWrap: 'anywhere' }}>{shade.trim() ? catalogFileName(fabric, shade) : 'Type the shade code above to name the file.'}</p>
            </div>
          </div>
        </section>
      )}
    </div>
  )
}
