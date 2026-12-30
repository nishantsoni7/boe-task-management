'use client'

// The Fabric Library inside the panel: its catalogs, or the shades a search finds. Either opens the library window on it, with its rate and photo.

import { useState } from 'react'
import { fabricUseLabel, fitsUse, type UseFilterValue } from '@/lib/inventory/fabrics'
import { useFabricLibrary } from '@/components/quotations/FabricPicker'
import { cx } from './parts'
import s from './finishes.module.css'

const USES: [UseFilterValue, string][] = [['all', 'All'], ['indoor', 'Indoor'], ['outdoor', 'Outdoor']]
const MOST = 60

export function FabricCatalogs({ onOpen }: { onOpen: (at: { catId: string; shadeId?: string }) => void }) {
  const { cats, byCat, search, loading, failed, url } = useFabricLibrary()
  const [q, setQ] = useState('')
  const [where, setWhere] = useState<UseFilterValue>('all')
  const needle = q.trim().toLowerCase()
  const found = needle ? search(needle, where) : []
  const tiles = needle
    ? found.slice(0, MOST).map(({ sh, cat }) => ({ key: sh.id, photo: sh.photo_path, name: cat.name, line: [sh.code, sh.colour].filter(Boolean).join(' · '), sub: '', at: { catId: cat.id, shadeId: sh.id } }))
    : cats.filter(c => fitsUse(c.use_for, where)).map(c => ({ key: c.id, photo: byCat.get(c.id)?.[0]?.photo_path, name: c.name, line: fabricUseLabel(c.use_for), sub: `${byCat.get(c.id)?.length ?? 0} shades`, at: { catId: c.id } }))
  return (
    <>
      <div className={s.filt}><input className={s.in} type="search" aria-label="Search any fabric code" placeholder="Search any fabric code" value={q} onChange={e => setQ(e.target.value)} />
        <div className={s.filtTabs} role="group" aria-label="Indoor or outdoor">{USES.map(([k, t]) => <button key={k} type="button" aria-pressed={where === k} className={cx(s.tab, where === k && s.tabOn)} onClick={() => setWhere(k)}>{t} {cats.filter(c => fitsUse(c.use_for, k)).length}</button>)}</div></div>
      {failed ? <div role="alert" className={s.err}>The Fabric Library could not be read. Please close this and try again.</div>
        : loading ? <p className={s.mut} role="status">Loading the fabrics…</p>
          : tiles.length === 0 ? <p className={s.mut}>{needle ? 'No fabric matches.' : 'No fabrics here yet. They are added in Stock & Materials, Fabric Library.'}</p>
            : <div className={s.cats}>{tiles.map(t => (
              <button key={t.key} type="button" className={s.card} onClick={() => onOpen(t.at)}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                {t.photo ? <img className={s.pic} src={url(t.photo)} alt="" loading="lazy" /> : <span className={s.pic} />}
                <span className={s.cardText}><span className={s.name}>{t.name}</span><br />{t.line}{t.sub && <><br /><span className={s.mut}>{t.sub}</span></>}</span>
              </button>))}</div>}
      {found.length > MOST && <p className={s.mut}>Showing {MOST} of {found.length}. Type more of the code to narrow it.</p>}
    </>
  )
}
