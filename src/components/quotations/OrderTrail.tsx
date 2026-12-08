// The progress trail of a quotation the client confirmed: five steps and one sentence (lib/quotations/trail.ts).
// Drawn on the lead and on the quotation. Information only, no buttons: the screens around it hold the actions.

import { buildTrail, type TrailRow } from '@/lib/quotations/trail'

const MARK = { done: '✓', now: '', todo: '', stopped: '✕' } as const
const SAYS = { done: 'done', now: 'current step', todo: 'not yet', stopped: 'stopped here' } as const

export function OrderTrail({ row, showQuote = false }: { row: TrailRow; /** Name the quotation, where more than one can show. */ showQuote?: boolean }) {
  const t = buildTrail(row)
  return (
    <div className="q2o-trail" role="group" aria-label={`Progress of ${row.quote_no}`} data-trail={row.pi_status}>
      <ol className="q2o-steps">
        {t.steps.map(st => (
          <li key={st.key} className="q2o-step" data-state={st.state} aria-current={st.state === 'now' ? 'step' : undefined}>
            <span className="q2o-dot" aria-hidden="true">{MARK[st.state]}</span>
            <span>{st.label}</span>
            <span className="boe-sr-only">, {SAYS[st.state]}</span>
          </li>
        ))}
      </ol>
      <p className="q2o-now" data-tone={t.tone}>{showQuote ? `${row.quote_no}: ` : ''}{t.now}</p>
    </div>
  )
}
