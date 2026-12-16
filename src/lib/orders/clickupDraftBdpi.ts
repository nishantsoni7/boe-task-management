// A Draft Order's Excel (ClickUp) as a BDPI, or what is wrong in it, in words for the owner. Nothing is guessed: a
// quantity, a price or a total that is missing, or totals that do not add up, refuse it, because they decide what the
// client owes. (Order 418's newest Excel prints ₹1.4 lakh before GST over ₹12.9 lakh of goods: found on the real files.)

import { parseBoePiWorkbook } from '@/lib/pi/masterSheetParser'
import { readQuotationWorkbook } from '@/lib/pi/quotationSheet'
import type { PiParseResult } from '@/lib/pi/types'
import { BDPI_TOLERATED_BLOCKING, bdpiFromQuotation, bdpiFromWorkbook, withoutUnorderedLines, type BdpiFromWorkbook } from './bdpiImport'

type Typed = { oldOrderNo: string | null; clientName: string | null; workbookName: string }

const refuse = (reason: string): BdpiFromWorkbook => ({ ok: false, reason })
const NOT_A_PI = 'This Excel is not laid out as a BOE PI, so payments cannot be started from it.'

const MISSING: Record<string, string> = {
  PRODUCT_NAME_MISSING: 'has no product name',
  PRODUCT_QUANTITY_INVALID: 'has no quantity',
  PRODUCT_COST_INVALID: 'has no price',
}

export function draftBdpiFromPi(read: PiParseResult, typed: Typed): BdpiFromWorkbook {
  const parsed = withoutUnorderedLines(read)
  if (!read.ok || !parsed.ok) return refuse(NOT_A_PI)
  const gaps = parsed.blockingIssues.filter(i => !BDPI_TOLERATED_BLOCKING.has(i.code))
  if (gaps.length > 0) {
    const lines = gaps.filter(i => MISSING[i.code]).slice(0, 3).map(i => `row ${i.row} ${MISSING[i.code]}`)
    return refuse(lines.length > 0 ? `In this Excel ${lines.join(', ')}.` : 'The totals of this Excel could not be found.')
  }
  if (parsed.warnings.some(w => w.code.endsWith('_MISMATCH'))) return refuse('The totals of this Excel do not add up.')
  const built = bdpiFromWorkbook(parsed, typed)
  const left = read.data.products.length - parsed.data.products.length
  return built.ok && left > 0
    ? { ...built, notes: [...built.notes, `${left} line(s) with no quantity were left out.`] }
    : built
}

export async function readDraftBdpi(bytes: Uint8Array, typed: Typed): Promise<BdpiFromWorkbook> {
  if (!typed.oldOrderNo) return refuse('This order has no order number.')
  try {
    const read = await parseBoePiWorkbook(bytes, { oldOrder: true })
    if (read.ok || !read.errors.some(e => e.code === 'MASTER_SHEET_MISSING')) return draftBdpiFromPi(read, typed)
    const quotation = await readQuotationWorkbook(bytes)
    return quotation.ok ? bdpiFromQuotation(quotation.data, typed) : refuse(NOT_A_PI)
  } catch {
    return refuse('This Excel could not be opened.')
  }
}
