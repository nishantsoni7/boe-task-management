'use client'

// The two views of the Picture credits page and the tabs between them.

import { useState } from 'react'
import { CreditLimits, type LimitsData } from './CreditLimits'
import { UsageReport, type UsageData } from './UsageReport'
import s from './usage.module.css'

export type CreditsData = UsageData & LimitsData

export function CreditsView({ data, loads, saving, send }: {
  data: CreditsData
  /** Counts the loads: the Limits boxes start again from what was saved. */
  loads: number
  saving: boolean
  send: (path: string, body: unknown) => Promise<void>
}) {
  const [view, setView] = useState<'usage' | 'limits'>('usage')
  return (
    <>
      <div className={s.tabs} role="tablist" aria-label="Picture credits">
        {([['usage', 'Usage'], ['limits', 'Limits']] as const).map(([key, label]) => (
          <button key={key} type="button" role="tab" aria-selected={view === key} className={s.tab} onClick={() => setView(key)}>{label}</button>
        ))}
      </div>
      {view === 'usage' ? <UsageReport data={data} inrPerUsd={data.settings.inr_per_usd} /> : <CreditLimits key={loads} data={data} saving={saving} send={send} />}
    </>
  )
}
