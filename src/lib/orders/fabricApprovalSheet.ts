// The client's fabric approval sheet of a PI or an Order (owner, 21 Dec 2026, fabric selection plan step 4): every product with at least
// one fabric or finish entry on its Approvals tab, and under it each entry with its picture, name, code and where it comes from, in the
// client's words. Pure: the page (src/app/orders/fabric-sheet/[submissionId]/page.tsx) reads the data and draws this.
// Client-safe by construction: only heading, value, code, source and picture are read. Never a stock reference, metres, rack, price or note.
// A custom catalogue's name is shown with its code: the client chose from it.

import { SOURCE_WORDS } from '@/lib/quotations/choicesDoc'
import { effectiveFinish, finishHeadingKey, finishHeadings, finishIsDone, type FabricFinishData } from './fabricFinishCost'

export type SheetArea = {
  heading: string
  /** The choice's name, or null while nothing is chosen (blank or the workbook's "PENDING"). */
  name: string | null
  code: string | null
  /** "From BOE stock", "Client’s own"…, or null when nobody said. */
  from: string | null
  imagePath: string | null
}

export type SheetProduct = {
  itemSequence: string
  itemId: string | null
  name: string
  code: string | null
  quantity: number
  areas: SheetArea[]
}

/**
 * A product is on the sheet once something is chosen for it; it then lists every heading the PI uses (as its Approvals tab does), the ones
 * still open as "Not chosen yet", so the client sees what is left. A heading marked NA for the product is left off.
 */
/** The workbook's way of saying a heading does not apply to a product ("NA" on 58 entries on 21 Dec 2026): left off the client's sheet. */
export const notApplicable = (value: string): boolean => /^(n\/?a|not applicable)$/i.test(value.trim())

export function approvalSheetProducts(data: Pick<FabricFinishData, 'lines'>): SheetProduct[] {
  const headings = finishHeadings(data.lines)
  return data.lines.flatMap(line => {
    const finish = effectiveFinish(line)
    const of = (h: string) => finish.find(f => finishHeadingKey(f.entry.heading) === finishHeadingKey(h))?.entry
    const areas = headings.filter(h => !notApplicable(of(h)?.value ?? '')).map((heading): SheetArea => {
      const entry = of(heading) ?? { heading, value: '', imagePath: null }
      const chosen = finishIsDone(entry.value) || entry.imagePath !== null
      return {
        heading,
        name: chosen ? entry.value.trim() || null : null,
        // a custom catalogue is the client's own pick, so its name goes with the code
        code: chosen ? [entry.source === 'code' ? entry.supplier?.trim() : null, entry.code?.trim()].filter(Boolean).join(' · ') || null : null,
        from: chosen && entry.source ? SOURCE_WORDS[entry.source] : null,
        imagePath: entry.imagePath,
      }
    })
    if (!areas.some(x => x.name !== null || x.imagePath !== null)) return []
    return [{ itemSequence: line.itemSequence, itemId: line.itemId, name: line.productName ?? line.itemSequence, code: line.productCode, quantity: line.quantity, areas }]
  })
}

/** "Fabric approval sheet Order 612" / "... PI draft", the PDF's file name. */
export function approvalSheetFileName(orderNumber: string | null): string {
  return `Fabric approval sheet ${orderNumber ? `Order ${orderNumber}` : 'PI draft'}`
}
