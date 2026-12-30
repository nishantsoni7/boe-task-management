'use client'

import { useState } from 'react'
import { KINDS, type Finish, type Pair, type Settings } from '@/lib/catalogManager/catalog'
import form from '@/components/portfolio/portfolio.module.css'
import { CatalogScreen, NewBook, type ScreenProps } from './CatalogLayout'
import { addPagePhoto, dropFiles, saveBook, type Loaded } from './data'
import { FileButton, useSave } from './parts'
import s from './catalogManager.module.css'

export default function SettingsScreen() {
  return <CatalogScreen title="Settings" subtitle="Cover, contacts, colours and terms" body={SettingsForm} />
}

/** A list of two-part rows: a colour and its name, a step and its text, a label and its value. */
function Pairs({ value, onChange, colour, labels }: { value: Pair[]; onChange: (next: Pair[]) => void; colour?: boolean; labels: [string, string] }) {
  const set = (i: number, part: 0 | 1, text: string) => onChange(value.map((row, j) => (j === i ? (part ? [row[0], text] : [text, row[1]]) : row)))
  return (
    <div className={s.pairs}>
      {value.map((row, i) => (
        <div key={i} className={`${s.pair} ${colour ? s.colour : ''}`}>
          {colour
            ? <input type="color" aria-label={`${labels[0]} ${i + 1}`} value={/^#[0-9a-f]{6}$/i.test(row[0]) ? row[0] : '#888888'} onChange={e => set(i, 0, e.target.value)} />
            : <input className="boe-input" aria-label={`${labels[0]} ${i + 1}`} placeholder={labels[0]} maxLength={80} value={row[0]} onChange={e => set(i, 0, e.target.value)} />}
          <input className="boe-input" aria-label={`${labels[1]} ${i + 1}`} placeholder={labels[1]} maxLength={200} value={row[1]} onChange={e => set(i, 1, e.target.value)} />
          <button type="button" className="boe-btn boe-btn-text" aria-label={`Remove row ${i + 1}`} onClick={() => onChange(value.filter((_, j) => j !== i))}>×</button>
        </div>
      ))}
      <div><button type="button" className="boe-btn boe-btn-secondary" onClick={() => onChange([...value, [colour ? '#888888' : '', '']])}>Add row</button></div>
    </div>
  )
}

/** A swatch is a small square on paper: 600 pixels is twice what the page needs. */
const SWATCH_EDGE = 600
const swatchName = (file: File) => file.name.replace(/\.[^.]+$/, '').replace(/[-_]+/g, ' ').trim().slice(0, 40)
const swatchPaths = (finishes: Finish[]) => finishes.flatMap(f => f.items.map(([, path]) => path))

/**
 * The top materials of a tables catalogue: groups (Wood, Stone, Terrazzo) of named swatch photos, printed on the
 * finishes pages in this order. Typing changes the form; `onAdd` stores new photos at once.
 */
function Finishes({ value, onChange, onAdd, url, busy }: {
  value: Finish[]; onChange: (next: Finish[]) => void; onAdd: (group: number, files: File[]) => void; url: Loaded['url']; busy: boolean
}) {
  const set = (i: number, patch: Partial<Finish>) => onChange(value.map((f, j) => (j === i ? { ...f, ...patch } : f)))
  return (
    <div className={s.pairs}>
      {value.map((f, i) => (
        <div key={i} className={s.group}>
          <div className={s.pair}>
            <input className="boe-input" aria-label={`Group ${i + 1} name`} placeholder="Group, for example Stone" maxLength={40} value={f.title} onChange={e => set(i, { title: e.target.value })} />
            <input className="boe-input" aria-label={`Group ${i + 1} note`} placeholder="A short note beside it, for example Acacia is standard" maxLength={80} value={f.note} onChange={e => set(i, { note: e.target.value })} />
            <button type="button" className="boe-btn boe-btn-text" aria-label={`Remove group ${i + 1}`}
              onClick={() => { if (!f.items.length || window.confirm(`Remove the group "${f.title}" and its ${f.items.length} swatches? It is gone when you save the settings.`)) onChange(value.filter((_, j) => j !== i)) }}>×</button>
          </div>
          <div className={s.swatches}>
            {f.items.map(([name, path], j) => (
              <div key={path} className={s.swatch}>
                {/* eslint-disable-next-line @next/next/no-img-element -- a short-lived signed link, not an optimiser host */}
                <img src={url(path)} alt="" loading="lazy" />
                <input className="boe-input" aria-label={`Name of swatch ${j + 1} in group ${i + 1}`} maxLength={40} value={name}
                  onChange={e => set(i, { items: f.items.map((item, k): Pair => (k === j ? [e.target.value, path] : item)) })} />
                <button type="button" className="boe-btn boe-btn-text" aria-label={`Remove swatch ${name || j + 1}`} onClick={() => set(i, { items: f.items.filter((_, k) => k !== j) })}>×</button>
              </div>
            ))}
          </div>
          <FileButton label={busy ? 'Working…' : 'Add swatch photos'} disabled={busy} onFiles={files => onAdd(i, files)} />
        </div>
      ))}
      <div><button type="button" className="boe-btn boe-btn-secondary" onClick={() => onChange([...value, { title: '', note: '', items: [] }])}>Add group</button></div>
    </div>
  )
}

export function SettingsForm({ cat, data }: ScreenProps) {
  const [name, setName] = useState(data.book.name)
  const [v, setV] = useState<Settings>(data.settings)
  const [saved, setSaved] = useState(false)
  const { run, busy, error } = useSave()
  const can = cat.canEdit
  const tables = v.kind === 'tables'
  const set = (patch: Partial<Settings>) => { setSaved(false); setV(was => ({ ...was, ...patch })) }
  const about = (patch: Partial<Settings['about']>) => set({ about: { ...v.about, ...patch } })
  const text = (key: 'year' | 'title' | 'tagline' | 'whatsapp', label: string, max: number) => (
    <label>{label}<input className="boe-input" maxLength={max} value={v[key]} onChange={e => set({ [key]: e.target.value })} /></label>
  )
  const lines = (label: string, value: string[], save: (next: string[]) => void, rows = 3) => (
    <label>{label}<textarea className="boe-input" rows={rows} maxLength={1500} value={value.join('\n')} onChange={e => save(e.target.value.split('\n'))} /></label>
  )
  const tidy = (list: string[]) => list.map(t => t.trim()).filter(Boolean)
  const full = (list: Pair[]) => list.map(([a, b]): Pair => [a.trim(), b.trim()]).filter(([a, b]) => a || b)
  const tidyFinishes = (list: Finish[]) => list
    .map(f => ({ title: f.title.trim(), note: f.note.trim(), items: f.items.map(([name, path]): Pair => [name.trim(), path]) }))
    .filter(f => f.title || f.items.length)

  // New swatches are stored at once, with the swatch groups as they are typed: a photo that is uploaded but not saved
  // would be lost. The other fields on this screen may still be half typed, so they wait for Save settings.
  const addSwatches = (group: number, files: File[]) => run(async () => {
    const items: Pair[] = []
    for (const file of files) items.push([swatchName(file), await addPagePhoto(cat.supabase, data.book.id, file, SWATCH_EDGE)])
    const finishes = v.finishes.map((f, i) => (i === group ? { ...f, items: [...f.items, ...items] } : f))
    await saveBook(cat.supabase, data.book.id, { settings: { ...data.book.settings, finishes: tidyFinishes(finishes) } })
    setV(was => ({ ...was, finishes }))
  })

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    const settings: Settings = {
      ...v, contacts: tidy(v.contacts), address: tidy(v.address),
      about: { ...v.about, headline: tidy(v.about.headline), paragraphs: tidy(v.about.paragraphs), stats: full(v.about.stats) },
      frame_colours: full(v.frame_colours), weave_colours: full(v.weave_colours), order_steps: full(v.order_steps), terms: v.terms.filter(([k]) => k.trim()),
      finishes: tidyFinishes(v.finishes), guide_rules: full(v.guide_rules),
    }
    const kept = new Set(swatchPaths(settings.finishes))
    if (await run(async () => {
      await saveBook(cat.supabase, data.book.id, { name: name.trim() || data.book.name, settings })
      // the photo of a swatch that was removed goes with it
      await dropFiles(cat.supabase, swatchPaths(data.settings.finishes).filter(path => !kept.has(path)))
    })) { setV(settings); setSaved(true) }
  }

  return (
    <>
      <form className={form.form} onSubmit={submit}>
        <fieldset disabled={!can} style={{ border: 0, padding: 0, margin: 0, minWidth: 0 }}>
          <div className={`${s.block} ${form.form}`}>
            <div className={form.heading}>Catalogue</div>
            <div className={form.fields}>
              <label>Name in the app<input className="boe-input" maxLength={120} required value={name} onChange={e => { setSaved(false); setName(e.target.value) }} /></label>
              {text('year', 'Year on the cover', 10)}
              {text('title', 'Title on the cover', 60)}
              <label>Product on the cover
                <select className="boe-input" value={v.cover_code} onChange={e => set({ cover_code: e.target.value })}>
                  <option value="">The first product</option>
                  {data.products.filter(p => !p.removed_at).map(p => <option key={p.id} value={p.code}>{p.code} {p.name}</option>)}
                </select>
              </label>
            </div>
            {text('tagline', 'Line under the title', 200)}
            <div className={s.note}>This is a catalogue of {KINDS.find(([k]) => k === v.kind)![1].toLowerCase()}. That was chosen when it was created and cannot be changed.</div>
            <label className={form.chip} style={{ alignSelf: 'flex-start' }}>
              <input type="checkbox" checked={v.draft} onChange={e => set({ draft: e.target.checked })} />
              Draft: every page carries a &quot;Draft, not for circulation&quot; strip, and missing details print as [BRACKETS]
            </label>
          </div>

          <div className={`${s.block} ${form.form}`}>
            <div className={form.heading}>Contacts</div>
            <div className={form.fields}>
              {text('whatsapp', 'WhatsApp number on product pages', 30)}
            </div>
            <div className={form.drops}>
              {lines('Sales contacts, one per line', v.contacts, contacts => set({ contacts }))}
              {lines('Address, one line per line', v.address, address => set({ address }))}
            </div>
          </div>

          <div className={`${s.block} ${form.form}`}>
            <div className={form.heading}>About page</div>
            <div className={form.drops}>
              {lines('Headline, one line per line', v.about.headline, headline => about({ headline }), 2)}
              {lines('Paragraphs, one per line', v.about.paragraphs, paragraphs => about({ paragraphs }), 4)}
            </div>
            <label>Line of markets<input className="boe-input" maxLength={120} value={v.about.markets} onChange={e => about({ markets: e.target.value })} /></label>
            <div className={s.field}><span>Figures</span><Pairs value={v.about.stats} onChange={stats => about({ stats })} labels={['Figure', 'What it counts']} /></div>
            {can && (
              <div className={form.filters} style={{ marginBottom: 0 }}>
                <FileButton label={v.about.photo ? 'Replace workshop photo' : 'Add workshop photo'} disabled={busy}
                  onFile={file => run(async () => {
                    // saved at once, on what is stored: the fields on this screen may still be half typed
                    const photo = await addPagePhoto(cat.supabase, data.book.id, file)
                    await saveBook(cat.supabase, data.book.id, { settings: { ...data.book.settings, about: { ...data.settings.about, photo } } })
                    await dropFiles(cat.supabase, [data.settings.about.photo])
                    setV(was => ({ ...was, about: { ...was.about, photo } }))
                  })} />
                <span className={s.note}>{v.about.photo ? 'A workshop photo is set. It fills the left of the About page.' : 'Fills the left of the About page. Upright works best.'}</span>
              </div>
            )}
          </div>

          <div className={`${s.block} ${form.form}`}>
            <div className={form.heading}>Finishes</div>
            {tables ? (
              <div className={form.drops}>
                <div className={s.field}><span>Base colours</span><Pairs colour value={v.frame_colours} onChange={frame_colours => set({ frame_colours })} labels={['Colour', 'Name']} /></div>
                <div className={s.field}><span>Seating guide: rules of thumb</span><Pairs value={v.guide_rules} onChange={guide_rules => set({ guide_rules })} labels={['What', 'How much']} /></div>
              </div>
            ) : (
              <div className={form.drops}>
                <div className={s.field}><span>Frame colours</span><Pairs colour value={v.frame_colours} onChange={frame_colours => set({ frame_colours })} labels={['Colour', 'Name']} /></div>
                <div className={s.field}><span>Weave colours</span><Pairs colour value={v.weave_colours} onChange={weave_colours => set({ weave_colours })} labels={['Colour', 'Name']} /></div>
              </div>
            )}
          </div>

          {tables && (
            <div className={`${s.block} ${form.form}`}>
              <div className={form.heading}>Tops: swatches</div>
              <div className={s.note}>Printed on the Tops and finishes pages, four to a row, in this order. Add many photos at once; each takes its file&apos;s name, which you can change here.</div>
              <Finishes value={v.finishes} onChange={finishes => set({ finishes })} onAdd={addSwatches} url={data.url} busy={busy} />
            </div>
          )}

          <div className={`${s.block} ${form.form}`}>
            <div className={form.heading}>How to order</div>
            <div className={form.drops}>
              <div className={s.field}><span>Steps</span><Pairs value={v.order_steps} onChange={order_steps => set({ order_steps })} labels={['Step', 'What happens']} /></div>
              <div className={s.field}><span>Trade terms (an empty value prints as [TO CONFIRM] in a draft)</span><Pairs value={v.terms} onChange={terms => set({ terms })} labels={['Term', 'Value']} /></div>
            </div>
          </div>
        </fieldset>

        {error && <div className={form.error} role="alert">{error}</div>}
        {can && (
          <div className={form.actions}>
            {saved && <span className={s.note} role="status">Saved.</span>}
            <button type="submit" className="boe-btn boe-btn-primary" disabled={busy}>{busy ? 'Saving…' : 'Save settings'}</button>
          </div>
        )}
      </form>

      {can && (
        <div className={s.block} style={{ marginTop: 16 }}>
          <div className={form.heading}>Another catalogue</div>
          <div className={s.note} style={{ marginBottom: 8 }}>For a different range. Choose what it holds, chairs or tables: that sets its product form, photo frames and pages. It starts empty, with its own sections, products and settings.</div>
          <NewBook cat={cat} label="Add catalogue" />
        </div>
      )}
    </>
  )
}
