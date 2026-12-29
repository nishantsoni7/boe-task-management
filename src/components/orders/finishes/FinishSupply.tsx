'use client'

// "The client is sending this": asked for one choice, offered for the same shade on other products too.

import { useState } from 'react'
import { CLIENT_SENDS, optionNames, type FinishItem } from '@/lib/orders/finishApprovals'
import { Dialog } from './parts'
import s from './finishes.module.css'

export function FinishSupply({ item, others, name, onSave, onClose }: { item: FinishItem; others: FinishItem[]; name: (i: FinishItem) => string; onSave: (ids: string[]) => Promise<void>; onClose: () => void }) {
  const [ids, setIds] = useState([item.id])
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const title = item.client_supplies_at ? 'BOE is supplying it' : CLIENT_SENDS
  return (
    <Dialog narrow title={title} sub={optionNames(item)} onClose={onClose} busy={busy} foot={<><span className={s.grow} />{err && <span role="alert" className={s.err}>{err}</span>}
      <button type="button" className={`${s.btn} ${s.pri}`} disabled={busy || !ids.length} onClick={() => { setBusy(true); onSave(ids).then(onClose, (e: Error) => { setErr(e.message); setBusy(false) }) }}>Save</button></>}>
      <div className={s.main}>
        <div className={s.mut}>The same shade is on other products. Tick the ones this is true for.</div>
        {[item, ...others].map(i => <label key={i.id} className={s.check}><input type="checkbox" checked={ids.includes(i.id)} onChange={e => setIds(x => (e.target.checked ? [...x, i.id] : x.filter(y => y !== i.id)))} />{name(i)}</label>)}
      </div>
    </Dialog>
  )
}
