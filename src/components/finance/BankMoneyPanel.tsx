'use client'

// ── Add payment › "Already in the bank" ──────────────────────────────────────
//
// Owner, 15 Dec 2026. The search starts on the PI's client name, so the money
// usually shows at once; a name, an amount or a UTR can be typed instead. Each
// row reads Date · Paid by · Account · UTR · Amount, with a tag saying whether
// it is a bank credit nobody recorded or a Not identified payment. Picking a
// row shows what will happen; the form's own button puts it on the PI.
//
// The parent supplies the database call; this component asks, draws and lets
// the person pick. It never decides who may do what: the database does.

import { useEffect, useRef, useState } from 'react'
import { colors } from '@/lib/tokens'
import {
  bankMoneyConfirmText,
  canSearchBankMoney,
  describeBankMoneyRow,
  type BankMoneyRow,
} from '@/lib/finance/bankMoneyClaim'

export const BANK_MONEY_SEARCH_LABEL = 'Search the bank'
export const BANK_MONEY_HINT = 'Type the client’s name, the amount or the UTR. Shows money in the bank that is not tied to any client yet, from the last 12 months.'

/** How long the query must stay still before the search runs. */
const SEARCH_DELAY_MS = 350

type Found =
  | { state: 'idle' }
  | { state: 'searching' }
  | { state: 'failed' }
  | { state: 'done'; query: string; rows: BankMoneyRow[] }

export function BankMoneyPanel({ initialQuery, search, picked, onPick, disabled = false }: {
  initialQuery: string
  /** Resolves to the rows, or null when the search failed. */
  search: (query: string) => Promise<BankMoneyRow[] | null>
  picked: BankMoneyRow | null
  onPick: (row: BankMoneyRow | null) => void
  disabled?: boolean
}) {
  const [query, setQuery] = useState(initialQuery)
  const [found, setFound] = useState<Found>({ state: 'idle' })
  // The answer to an older question is thrown away: only the latest one draws.
  const askedRef = useRef(0)
  const ready = canSearchBankMoney(query)

  useEffect(() => {
    const asked = ++askedRef.current
    if (!ready) return
    const timer = setTimeout(() => {
      setFound({ state: 'searching' })
      void search(query).then(rows => {
        if (askedRef.current !== asked) return
        setFound(rows === null ? { state: 'failed' } : { state: 'done', query: query.trim(), rows })
      })
    }, SEARCH_DELAY_MS)
    return () => clearTimeout(timer)
  }, [ready, query, search])

  const typed = (value: string) => {
    setQuery(value)
    onPick(null)
  }

  const shown: Found = ready ? found : { state: 'idle' }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
      <div>
        <label htmlFor="bank-money-query" style={{
          display: 'block', fontSize: '12px', fontWeight: 600, color: colors.muted, marginBottom: '4px',
          textTransform: 'uppercase', letterSpacing: '0.05em',
        }}>
          {BANK_MONEY_SEARCH_LABEL}
        </label>
        <input
          id="bank-money-query"
          type="search"
          className="boe-input"
          style={{ width: '100%' }}
          value={query}
          onChange={e => typed(e.target.value)}
          placeholder="Name, amount or UTR"
          autoComplete="off"
          disabled={disabled}
        />
        <div style={{ fontSize: '12px', color: colors.muted, marginTop: '6px' }}>{BANK_MONEY_HINT}</div>
      </div>

      <div aria-live="polite" style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
        {shown.state === 'searching' && (
          <div style={{ fontSize: '13px', color: colors.muted }}>Searching…</div>
        )}
        {shown.state === 'failed' && (
          <div role="alert" style={{ fontSize: '13px', color: colors.red }}>The search did not work. Check your connection and try again.</div>
        )}
        {shown.state === 'done' && shown.rows.length === 0 && (
          <div style={{
            fontSize: '13px', color: colors.tertiary, background: colors.raised,
            border: `1px solid ${colors.border}`, borderRadius: '8px', padding: '10px 12px',
          }}>
            Nothing in the bank matches “{shown.query}”. Try part of the name, the exact amount or the UTR.
          </div>
        )}
        {shown.state === 'done' && shown.rows.length > 0 && (
          <>
            <div style={{ fontSize: '12px', color: colors.muted }}>
              {shown.rows.length === 20 ? 'The 20 most recent matches. Type more to narrow them.' : `${shown.rows.length} found. Pick the client’s payment.`}
            </div>
            <ul aria-label="Money in the bank" style={{ margin: 0, padding: 0, listStyle: 'none', display: 'flex', flexDirection: 'column', gap: '8px' }}>
              {shown.rows.map(row => {
                const d = describeBankMoneyRow(row)
                const on = picked?.id === row.id && picked.kind === row.kind
                return (
                  <li key={`${row.kind}:${row.id}`}>
                    <button
                      type="button"
                      aria-pressed={on}
                      disabled={disabled}
                      onClick={() => onPick(on ? null : row)}
                      style={{
                        all: 'unset', boxSizing: 'border-box', width: '100%', cursor: disabled ? 'default' : 'pointer',
                        display: 'flex', flexDirection: 'column', gap: '4px',
                        background: on ? colors.brandTint : colors.base,
                        border: `1px solid ${on ? colors.brand : colors.border}`,
                        boxShadow: on ? `inset 0 0 0 1px ${colors.brand}` : 'none',
                        borderRadius: '8px', padding: '10px 12px',
                      }}
                    >
                      <span style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: '8px' }}>
                        <span style={{ fontSize: '12.5px', color: colors.tertiary, fontVariantNumeric: 'tabular-nums' }}>{d.date}</span>
                        <span style={{ fontSize: '15px', fontWeight: 700, color: colors.primary, fontVariantNumeric: 'tabular-nums' }}>{d.amount}</span>
                      </span>
                      <span style={{ fontSize: '13px', color: colors.primary, overflowWrap: 'anywhere' }}>{d.payer}</span>
                      <span style={{ fontSize: '12px', color: colors.tertiary, overflowWrap: 'anywhere' }}>
                        {d.account}{d.utr ? ` · UTR ${d.utr}` : ''}
                      </span>
                      <span style={{
                        alignSelf: 'flex-start', fontSize: '11.5px', fontWeight: 600, borderRadius: '999px', padding: '2px 8px',
                        color: row.kind === 'credit' ? '#335A86' : '#805B0D',
                        background: row.kind === 'credit' ? colors.blueTint : colors.amberTint,
                      }}>
                        {d.tag}
                      </span>
                    </button>
                    {on && (
                      <div style={{
                        fontSize: '12.5px', color: colors.primary, background: colors.raised,
                        border: `1px solid ${colors.border}`, borderTop: 'none', borderRadius: '0 0 8px 8px',
                        padding: '8px 12px', marginTop: '-4px',
                      }}>
                        {bankMoneyConfirmText(row)}
                      </div>
                    )}
                  </li>
                )
              })}
            </ul>
          </>
        )}
      </div>
    </div>
  )
}
