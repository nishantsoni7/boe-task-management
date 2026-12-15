/**
 * The quotation print page's top (owner, 15 Dec 2026): Back alone on the top row, then one panel with what the client
 * sees on the left and every download on the right; Add GST to the total starts unticked. No database change.
 *
 * Run:
 *   npm run test:file -- src/components/quotations/printPanel.test.ts
 */

import { describe, test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

const read = (p: string) => readFileSync(join(process.cwd(), p), 'utf8')
const src = read('src/components/quotations/DocumentScreens.tsx')
const css = read('src/components/quotations/screens.module.css')
const print = src.slice(src.indexOf('export function PrintScreen()'), src.indexOf('export function PublicScreen()'))

describe('the print page top area', () => {
  test('Add GST to the total starts unticked', () => {
    assert.ok(print.includes('const [withGst, setWithGst] = useState(false)'))
    assert.equal(print.split('useState(true)').length - 1, 1, 'only Show prices starts ticked')
    assert.ok(print.includes('const [prices, setPrices] = useState(true)'))
  })
  test('the choices come first, then every download, the quotation PDF as the main button, then the print tip', () => {
    const at = (s: string) => { const i = print.indexOf(s); assert.ok(i >= 0, s); return i }
    assert.ok(at('className={p.printPanel}') < at('className={p.printOpts}'))
    assert.ok(at('Add GST to the total') < at('className={p.printDownloads}'))
    assert.ok(at('className={p.printDownloads}') < at('<PdfButtons first={p.btnPrimary}') && at('<PdfButtons first={p.btnPrimary}') < at("'Download Excel'") && at("'Download Excel'") < at('{PRINT_HINT}'))
    assert.ok(!print.includes('<Bar '), 'the print page no longer uses the one-row bar')
  })
  test('the client link keeps its one-row bar', () => {
    assert.ok(src.slice(src.indexOf('export function PublicScreen()')).includes('<Bar lines={q.data.lines}'))
  })
  test('two columns on a computer, one on a phone, and none of it printed', () => {
    assert.ok(css.includes('grid-template-columns: minmax(0, 1fr) 270px'))
    assert.ok(css.includes('.printPanel { margin: 0 12px 12px; grid-template-columns: minmax(0, 1fr); }'))
    assert.ok(css.includes('.bar, .printPanel, .privacy { display: none; }'))
  })
})
