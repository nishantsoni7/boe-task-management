'use client'

// The choices shared by the employee's report and the admin's decision: what
// happened, and whether it was a company reason or a personal one.

import { colors } from '@/lib/tokens'
import {
  ISSUE_KINDS, ISSUE_KIND_LABEL, ISSUE_REASONS, reasonsOf,
  type IssueKind, type IssueReason,
} from '@/lib/attendance/issues'

export const fieldLabel: React.CSSProperties = {
  fontSize: 12, fontWeight: 600, color: colors.muted, textTransform: 'uppercase', letterSpacing: '0.05em',
}
export const fieldBox: React.CSSProperties = { display: 'flex', flexDirection: 'column', gap: 5, minWidth: 0, flex: '1 1 160px' }
export const fieldInput: React.CSSProperties = { fontSize: 14, padding: '9px 11px', minHeight: 44 }

export function KindAndReason({
  kind, reason, onKind, onReason,
}: {
  kind: IssueKind | ''
  reason: IssueReason | ''
  onKind: (k: IssueKind) => void
  onReason: (r: IssueReason) => void
}) {
  return (
    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12, flexShrink: 0 }}>
      <label style={fieldBox}>
        <span style={fieldLabel}>What happened?</span>
        <select className="boe-input" style={fieldInput} value={kind} onChange={e => onKind(e.target.value as IssueKind)}>
          <option value="" disabled>Choose…</option>
          {ISSUE_KINDS.map(k => <option key={k} value={k}>{ISSUE_KIND_LABEL[k]}</option>)}
        </select>
      </label>
      <label style={fieldBox}>
        <span style={fieldLabel}>Whose reason?</span>
        <select className="boe-input" style={fieldInput} value={reason} onChange={e => onReason(e.target.value as IssueReason)}>
          <option value="" disabled>Choose…</option>
          <optgroup label="Company reason">
            {reasonsOf('company').map(r => <option key={r} value={r}>{ISSUE_REASONS[r].label}</option>)}
          </optgroup>
          <optgroup label="Personal reason">
            {reasonsOf('personal').map(r => <option key={r} value={r}>{ISSUE_REASONS[r].label}</option>)}
          </optgroup>
        </select>
      </label>
    </div>
  )
}

export function MinutesField({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }) {
  return (
    <label style={{ ...fieldBox, flex: '0 0 auto' }}>
      <span style={fieldLabel}>{label}</span>
      <input
        type="number" inputMode="numeric" min={1} max={720} className="boe-input"
        style={{ ...fieldInput, width: 140 }} value={value} onChange={e => onChange(e.target.value)}
      />
    </label>
  )
}

export function TimesField({
  inTime, outTime, onIn, onOut,
}: { inTime: string; outTime: string; onIn: (v: string) => void; onOut: (v: string) => void }) {
  return (
    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12, flexShrink: 0 }}>
      <label style={fieldBox}>
        <span style={fieldLabel}>Actual time in</span>
        <input type="time" className="boe-input" style={fieldInput} value={inTime} onChange={e => onIn(e.target.value)} />
      </label>
      <label style={fieldBox}>
        <span style={fieldLabel}>Actual time out</span>
        <input type="time" className="boe-input" style={fieldInput} value={outTime} onChange={e => onOut(e.target.value)} />
      </label>
    </div>
  )
}
