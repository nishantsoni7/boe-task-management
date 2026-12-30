'use client'

import { useState } from 'react'
import type { Pair, Settings } from '@/lib/catalogManager/catalog'
import form from '@/components/portfolio/portfolio.module.css'
import { CatalogScreen, NewBook, type ScreenProps } from './CatalogLayout'
import { addPagePhoto, dropFiles, saveBook } from './data'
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

export function SettingsForm({ cat, data }: ScreenProps) {
  const [name, setName] = useState(data.book.name)
  const [v, setV] = useState<Settings>(data.settings)
  const [saved, setSaved] = useState(false)
  const { run, busy, error } = useSave()
  const can = cat.canEdit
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

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    const settings: Settings = {
      ...v, contacts: tidy(v.contacts), address: tidy(v.address),
      about: { ...v.about, headline: tidy(v.about.headline), paragraphs: tidy(v.about.paragraphs), stats: full(v.about.stats) },
      frame_colours: full(v.frame_colours), weave_colours: full(v.weave_colours), order_steps: full(v.order_steps), terms: v.terms.filter(([k]) => k.trim()),
    }
    if (await run(() => saveBook(cat.supabase, data.book.id, { name: name.trim() || data.book.name, settings }))) { setV(settings); setSaved(true) }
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
            <div className={form.drops}>
              <div className={s.field}><span>Frame colours</span><Pairs colour value={v.frame_colours} onChange={frame_colours => set({ frame_colours })} labels={['Colour', 'Name']} /></div>
              <div className={s.field}><span>Weave colours</span><Pairs colour value={v.weave_colours} onChange={weave_colours => set({ weave_colours })} labels={['Colour', 'Name']} /></div>
            </div>
          </div>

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
          <div className={s.note} style={{ marginBottom: 8 }}>For a different range, for example tables. It starts empty, with its own sections, products and settings.</div>
          <NewBook cat={cat} label="Add catalogue" />
        </div>
      )}
    </>
  )
}
