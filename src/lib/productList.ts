// The product list PDF (owner, 25 Dec 2026): only the products, with the columns the person ticks, for a talk with production, sales or
// anyone else. Prices start off so they never go out by mistake. Shared by the Confirmed Order, the PI draft and the quotation.

import { fabricWords, finishWords, extraPathsOf } from '@/lib/quotations/piWorkbook'
import { groupsOf, splitCode } from '@/lib/quotations/documentPlan'
import { lineQty, sizeWithUnit, type DimensionUnit, type QuoteArea, type QuoteLine } from '@/lib/quotations/math'
import type { PersistedProduct } from '@/lib/orders/draftsView'

export type ProductListRow = {
  id: string
  /** The quotation's room type; a heading is printed where it changes. */
  group?: string
  code: string
  image: string | null
  name: string
  qty: number | null
  dimensions: string
  material: string
  customization: string
  pictures: string[]
  cost: number | null
  total: number | null
}

/** `weight`: the column's share of the page width, about its millimetres. */
export const PRODUCT_LIST_COLUMNS = [
  { key: 'code', label: 'Product code', on: true, weight: 31 },
  { key: 'image', label: 'Image', on: true, weight: 30 },
  { key: 'name', label: 'Product', on: true, weight: 30 },
  { key: 'qty', label: 'Qty', on: true, weight: 18 },
  { key: 'dimensions', label: 'Dimensions', on: true, weight: 34 },
  { key: 'material', label: 'Material', on: true, weight: 30 },
  { key: 'customization', label: 'Customization', on: true, weight: 46 },
  { key: 'pictures', label: 'Customization pictures', on: false, weight: 40 },
  { key: 'cost', label: 'Cost / piece', on: false, weight: 28 },
  { key: 'total', label: 'Line total', on: false, weight: 34 },
  { key: 'remarks', label: 'Remarks', on: true, weight: 48 },
] as const

export type ProductListColumn = (typeof PRODUCT_LIST_COLUMNS)[number]['key']

/** The ticked columns in their fixed order, each with its share of the page in %, and which way the page turns. */
export function productListLayout(picked: ReadonlySet<ProductListColumn>) {
  const columns = PRODUCT_LIST_COLUMNS.filter(c => picked.has(c.key))
  const sum = columns.reduce((s, c) => s + c.weight, 0)
  // an upright A4 page has 186 mm between the sheet's margins
  return { landscape: sum > 186, columns: columns.map(c => ({ key: c.key, label: c.label, width: (c.weight * 100) / sum })) }
}

export function orderListRows(
  products: readonly PersistedProduct[],
  image: (row: number) => string | undefined,
  pictures: (row: number) => (string | undefined)[],
): ProductListRow[] {
  return products.map(p => ({
    id: p.id,
    code: (p.orderProductCode ?? p.itemSequence ?? '').trim(),
    image: image(p.row) ?? null,
    name: (p.productName ?? '').trim(),
    qty: p.quantity,
    dimensions: (p.dimensions ?? '').trim(),
    material: (p.material ?? '').trim(),
    customization: (p.customization ?? '').trim(),
    pictures: pictures(p.row).filter((u): u is string => !!u),
    cost: p.costPerPiece,
    total: p.lineTotal,
  }))
}

/** A quotation's products, room by room; what goes under Customization is what its PI would say there. */
export function quotationListRows(
  areas: readonly QuoteArea[], lines: readonly QuoteLine[], unit: DimensionUnit, src: (path: string) => string,
): ProductListRow[] {
  return groupsOf(areas, lines).flatMap(g => g.lines.map(l => {
    const { code, name } = splitCode(l.name)
    const qty = lineQty(l, areas)
    return {
      id: l.key,
      group: g.area?.name ?? (areas.length ? 'Other products' : undefined),
      code,
      image: l.image_path ? src(l.image_path) : null,
      name: l.is_optional ? `${name} (optional)` : name,
      qty,
      dimensions: sizeWithUnit(l.size_text, unit),
      material: l.material.trim(),
      customization: [fabricWords(l), finishWords(l), l.spec.trim(), l.client_note.trim()].filter(Boolean).join('\n'),
      pictures: extraPathsOf(l).map(src),
      cost: l.unit_price,
      total: l.unit_price === null ? null : Math.round(qty * l.unit_price),
    }
  }))
}
