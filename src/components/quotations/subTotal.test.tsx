/**
 * The builder's totals box shows a Sub total: the products after the discount, before fabric and packing (owner, 15 Dec 2026,
 * screenshot of QT-D-01037). Shown only when there is a discount, where it would otherwise repeat Products. No database change.
 *
 * Run:
 *   npm run test:file -- src/components/quotations/subTotal.test.tsx
 */

import { describe, test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

const read = (p: string) => readFileSync(join(process.cwd(), p), 'utf8').replace(/\r/g, '')
const SCREEN = read('src/components/quotations/BuilderScreen.tsx')
const CSS = read('src/components/quotations/quotations.module.css')
const box = SCREEN.slice(SCREEN.indexOf('<table className={s.sum}>'), SCREEN.indexOf('</tbody></table>', SCREEN.indexOf('<table className={s.sum}>')))

describe('the builder totals: Sub total after the discount', () => {
  test('comes after the discount and before fabric, packing and Before GST', () => {
    const at = (t: string) => { const i = box.indexOf(t); assert.ok(i >= 0, `${t} is in the totals box`); return i }
    // the Discount label reads "Discount 11.2%" or, for a ₹ discount, "Discount (11.6%)" (20271022000000)
    assert.ok(at('<td>Products</td>') < at('<td>{discIsAmount ? `Discount') && at('<td>{discIsAmount ? `Discount') < at('<td>Sub total</td>'))
    assert.ok(at('<td>Sub total</td>') < at('<td>Fabric</td>') && at('<td>Fabric</td>') < at('<td>Packing</td>') && at('<td>Packing</td>') < at('<td>Before GST</td>'))
  })

  test('is Products − Discount, shown only when there is a discount, bold with a line above', () => {
    const row = box.split('\n').find(l => l.includes('<td>Sub total</td>')) ?? ''
    assert.match(row, /^\s*\{totals\.discount > 0 && <tr className=\{`\$\{s\.hr\} \$\{s\.strong\}`\}>/)
    assert.ok(row.includes('formatINR(totals.subtotal - totals.discount)'))
    assert.ok(CSS.includes('.sum tr.strong td { font-weight: 700; }'))
  })
})
