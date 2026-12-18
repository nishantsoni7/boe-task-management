import { formatWhen } from '@/components/vendors/VendorBits'
import { whatsappHref } from '@/lib/exhibitionLeads/phone'
import { DECISIONS, PLACES, ROUNDS, SCORE_POINTS, labelOf, type Interview, type Scorecard } from '@/lib/hiring/constants'
import v from '@/components/vendors/vendors.module.css'
import h from './hiring.module.css'

// Small pieces shared by the candidate page's Interviews section and the interviewer's own pages.

export const roundLine = (i: Pick<Interview, 'interview_no' | 'round' | 'scheduled_at' | 'place' | 'place_detail'>) =>
  `#${i.interview_no} ${labelOf(ROUNDS, i.round)} · ${formatWhen(i.scheduled_at)} · ${labelOf(PLACES, i.place)}${i.place_detail ? `, ${i.place_detail}` : ''}`

/** The invite opened in WhatsApp on Jasvi's phone, ready to send (sending stays a person's tap). */
export function inviteHref(phone: string, name: string, i: Interview): string {
  const ask = i.panel[0]?.full_name
  const text = [
    `Hello ${name}, this is Best of Exports.`,
    `Your ${labelOf(ROUNDS, i.round).toLowerCase()} is on ${formatWhen(i.scheduled_at)}.`,
    `Place: ${labelOf(PLACES, i.place)}${i.place_detail ? `, ${i.place_detail}` : ''}.`,
    ask ? `Please ask for ${ask}.` : '',
    'Kindly reply to confirm.',
  ].filter(Boolean).join('\n')
  return `${whatsappHref(phone)}?text=${encodeURIComponent(text)}`
}

const average = (c: Scorecard) => SCORE_POINTS.reduce((sum, p) => sum + c[p.value], 0) / SCORE_POINTS.length

/** The cards a reader may see, one line each, remarks below. */
export function CardList({ cards }: { cards: Scorecard[] }) {
  if (cards.length === 0) return null
  return (
    <div className={h.list}>
      {cards.map(c => (
        <div key={c.interviewer_id} className={v.card}>
          <div><strong>{c.interviewer_name ?? 'Interviewer'}</strong> · {labelOf(DECISIONS, c.decision)} · {average(c).toFixed(1)} of 5</div>
          <div className={v.muted}>{SCORE_POINTS.map(p => `${p.label} ${c[p.value]}`).join(' · ')}</div>
          {c.remarks && <div style={{ whiteSpace: 'pre-wrap' }}>{c.remarks}</div>}
        </div>
      ))}
    </div>
  )
}
