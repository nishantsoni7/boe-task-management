'use client'

import { useState } from 'react'
import { OPTIONS, between, byPosition, fullPage, inGroup, mainFrame, planBook, stepPosition, type Group, type Product, type Section } from '@/lib/catalogManager/catalog'
import form from '@/components/portfolio/portfolio.module.css'
import { CatalogScreen, type ScreenProps } from './CatalogLayout'
import { GroupOptions, ProductDialog } from './ProductDialog'
import { addGroup, addPagePhoto, addSection, dropFiles, moveProduct, removeStructure, saveGroup, saveSection } from './data'
import { FileButton, Thumb, useSave } from './parts'
import s from './catalogManager.module.css'

export default function ArrangeScreen() {
  return <CatalogScreen title="Arrange" subtitle="Sections, families and the order of products" body={Arrange} />
}

// The catalogue is printed in exactly this order: sections top to bottom, families top to bottom, products left to right.
export function Arrange({ cat, data }: ScreenProps) {
  const { run, busy, error } = useSave()
  const [picked, setPicked] = useState<string | null>(null) // the product the move bar acts on
  const [open, setOpen] = useState<string | null>(null) // the product in the dialog
  const [over, setOver] = useState<string | null>(null) // the family a dragged product is over
  const can = cat.canEdit
  const { supabase } = cat
  const kind = data.settings.kind
  const plan = planBook(data.sections, data.groups, data.products, data.settings)
  const unplaced = inGroup(data.products, null)
  const moving = data.products.find(p => p.id === picked && !p.removed_at)
  const move = (id: string, groupId: string | null, beforeId?: string) => run(() => moveProduct(supabase, data.products, id, groupId, beforeId))

  /** Rename in place: saved when the field is left, if it changed and is not empty. */
  const rename = (was: string, save: (name: string) => Promise<void>) => (e: React.FocusEvent<HTMLInputElement>) => {
    const name = e.target.value.trim()
    if (name && name !== was) run(() => save(name))
    else e.target.value = was
  }
  const step = <T extends Section | Group>(list: T[], i: number, by: -1 | 1, save: (id: string, patch: { position: number }) => Promise<void>) => {
    const position = stepPosition(list, i, by)
    return (
      <button className="boe-btn boe-btn-secondary" disabled={busy || position === null} aria-label={by < 0 ? 'Move up' : 'Move down'}
        onClick={() => run(() => save(list[i].id, { position: position! }))}>{by < 0 ? '↑' : '↓'}</button>
    )
  }

  const tiles = (groupId: string | null, items: Product[]) => (
    <div
      className={`${s.tiles} ${over === (groupId ?? 'none') ? s.over : ''}`}
      onDragOver={e => { if (can) { e.preventDefault(); setOver(groupId ?? 'none') } }}
      onDragLeave={() => setOver(null)}
      onDrop={e => { e.preventDefault(); setOver(null); const id = e.dataTransfer.getData('text/plain'); if (id) move(id, groupId) }}
    >
      {items.map(p => (
        <button
          key={p.id} type="button" className={`${s.tile} ${picked === p.id ? s.picked : ''} ${p.visible ? '' : s.dim}`}
          title={`${p.code} ${p.name}${p.visible ? '' : ' (hidden)'}`} aria-pressed={picked === p.id}
          draggable={can} onDragStart={e => { e.dataTransfer.setData('text/plain', p.id); e.dataTransfer.effectAllowed = 'move' }}
          // dropped on a product: it goes just before that product
          onDrop={e => { e.preventDefault(); e.stopPropagation(); setOver(null); const id = e.dataTransfer.getData('text/plain'); if (id && id !== p.id) move(id, groupId, p.id) }}
          onClick={() => (can ? setPicked(picked === p.id ? null : p.id) : setOpen(p.id))}
        >
          <Thumb product={p} url={data.url} width="100%" frame={mainFrame(kind)} />
          <span className={s.code}>{p.code}</span>
          <span className={s.tname}>{fullPage(p, kind) && '★ '}{p.name}</span>
        </button>
      ))}
      {!items.length && <span className={s.note}>{can ? 'Drop a product here.' : 'Empty.'}</span>}
    </div>
  )

  const sections = [...data.sections].sort(byPosition)
  return (
    <>
      <div className={form.filters}>
        <span className={s.note}>
          {plan.ordered.length} products print on {plan.pages.length} pages{plan.pages.length % 4 ? ' (not a multiple of 4, which matters only for a printed booklet)' : ''}.
          {can && ' Drag a product to move it, or tap it for the move buttons.'}
        </span>
        {can && (
          <button className="boe-btn boe-btn-primary" style={{ marginLeft: 'auto' }} disabled={busy}
            onClick={() => run(() => addSection(supabase, data.book.id, 'New section', between(sections.at(-1)?.position)))}>
            Add section
          </button>
        )}
      </div>
      {error && <div className={form.error} role="alert">{error}</div>}

      {moving && (() => {
        const list = inGroup(data.products, moving.group_id)
        const i = list.findIndex(p => p.id === moving.id)
        return (
          <div className={s.moveBar} role="toolbar" aria-label={`Move ${moving.code}`}>
            <strong>{moving.code} {moving.name}</strong>
            <button className="boe-btn boe-btn-secondary" disabled={busy || i === 0} onClick={() => move(moving.id, moving.group_id, list[i - 1].id)}>◀ Earlier</button>
            <button className="boe-btn boe-btn-secondary" disabled={busy || i === list.length - 1} onClick={() => move(moving.id, moving.group_id, list[i + 2]?.id)}>Later ▶</button>
            <select className="boe-input" aria-label="Move to family" value="" disabled={busy}
              onChange={e => move(moving.id, e.target.value === 'none' ? null : e.target.value)}>
              <option value="">Move to family…</option>
              <GroupOptions data={data} />
              <option value="none">Not placed (not printed)</option>
            </select>
            <button className="boe-btn boe-btn-secondary" onClick={() => setOpen(moving.id)}>Edit</button>
            <button className="boe-btn boe-btn-text" onClick={() => setPicked(null)}>Done</button>
          </div>
        )
      })()}

      {!sections.length && <div className="boe-empty">No sections yet. A section is a chapter of the catalogue, for example Rope &amp; Weave; its families are the groups of look-alike products inside it.</div>}

      {sections.map((sec, i) => {
        const groups = data.groups.filter(g => g.section_id === sec.id).sort(byPosition)
        const printed = plan.sections.find(p => p.id === sec.id)
        return (
          <section key={sec.id} className={s.section} aria-label={sec.name}>
            <div className={s.head}>
              <span className={s.num}>{printed?.num ?? '–'}</span>
              <input className={s.inline} aria-label="Section name" maxLength={80} defaultValue={sec.name} key={sec.name} disabled={!can}
                onBlur={rename(sec.name, name => saveSection(supabase, sec.id, { name }))} />
              <span className={s.note}>{printed ? `${printed.count} products · pages ${printed.page}–${printed.last}` : 'Nothing to print'}</span>
              {can && <>
                {step(sections, i, -1, (id, patch) => saveSection(supabase, id, patch))}
                {step(sections, i, 1, (id, patch) => saveSection(supabase, id, patch))}
                <button className="boe-btn boe-btn-secondary" disabled={busy}
                  onClick={() => run(() => addGroup(supabase, sec.id, 'New family', between(groups.at(-1)?.position)))}>Add family</button>
                <button className="boe-btn boe-btn-text" disabled={busy}
                  onClick={() => {
                    if (window.confirm(`Delete the section "${sec.name}" and its ${groups.length} families? Its products stay in the catalogue as Not placed.`))
                      run(async () => { await removeStructure(supabase, 'catalog_sections', sec.id); await dropFiles(supabase, [sec.photo_path]) })
                  }}>Delete section</button>
              </>}
            </div>

            <div className={`${form.form} ${s.sectionFields}`}>
              <label>Line under the section name
                <input className="boe-input" maxLength={300} defaultValue={sec.intro} key={sec.intro} disabled={!can}
                  onBlur={e => { if (e.target.value.trim() !== sec.intro) run(() => saveSection(supabase, sec.id, { intro: e.target.value.trim() })) }} />
              </label>
              {/* a tables catalogue has nothing to choose here: its tops are on the swatch pages */}
              {kind === 'tables' ? <span /> : (
                <label>Choices named on its pages
                  <select className="boe-input" value={sec.options} disabled={!can || busy} onChange={e => run(() => saveSection(supabase, sec.id, { options: e.target.value as Section['options'] }))}>
                    {OPTIONS.map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                  </select>
                </label>
              )}
              {can && (
                <div className={s.head}>
                  <FileButton label={sec.photo_path ? 'Replace opener photo' : 'Add opener photo'} disabled={busy}
                    onFile={file => run(async () => {
                      const path = await addPagePhoto(supabase, data.book.id, file)
                      await saveSection(supabase, sec.id, { photo_path: path })
                      await dropFiles(supabase, [sec.photo_path])
                    })} />
                  {sec.photo_path && (
                    <button className="boe-btn boe-btn-text" disabled={busy}
                      onClick={() => run(async () => { await saveSection(supabase, sec.id, { photo_path: null }); await dropFiles(supabase, [sec.photo_path]) })}>
                      Use first product
                    </button>
                  )}
                </div>
              )}
            </div>

            {groups.map((g, j) => {
              const items = inGroup(data.products, g.id)
              return (
                <div key={g.id} className={s.group}>
                  <div className={s.head}>
                    <input className={`${s.inline} ${s.small}`} aria-label="Family name" maxLength={80} defaultValue={g.name} key={g.name} disabled={!can}
                      onBlur={rename(g.name, name => saveGroup(supabase, g.id, { name }))} />
                    <span className={s.note}>{items.length} products{items.some(p => fullPage(p, kind)) && `, ${items.filter(p => fullPage(p, kind)).length} ${kind === 'tables' ? 'on a page of their own' : 'highlighted'}`}</span>
                    {can && <>
                      {step(groups, j, -1, (id, patch) => saveGroup(supabase, id, patch))}
                      {step(groups, j, 1, (id, patch) => saveGroup(supabase, id, patch))}
                      <button className="boe-btn boe-btn-text" disabled={busy}
                        onClick={() => {
                          if (window.confirm(`Delete the family "${g.name}"?${items.length ? ` Its ${items.length} products stay in the catalogue as Not placed.` : ''}`))
                            run(() => removeStructure(supabase, 'catalog_groups', g.id))
                        }}>Delete</button>
                    </>}
                  </div>
                  {tiles(g.id, items)}
                </div>
              )
            })}
            {!groups.length && <div className={s.note} style={{ marginTop: 8 }}>No families yet. Add one, then drop products into it.</div>}
          </section>
        )
      })}

      {(unplaced.length > 0 || sections.length > 0) && (
        <section className={s.section} aria-label="Not placed">
          <div className={form.heading}>Not placed</div>
          <div className={s.note}>These products are in the catalogue&apos;s list but are not printed until they are put in a family.</div>
          {tiles(null, unplaced)}
        </section>
      )}

      {open && <ProductDialog cat={cat} data={data} id={open} onOpen={setOpen} onClose={() => setOpen(null)} />}
    </>
  )
}
