// Order packaging (20271086000000): how each product line of a PI is packed.
// Two kinds only (owner, 2026-12-29). Wooden pallets for marble are standard and never recorded.

import { formatOrderOperationalNumber } from './orderProductCodes'

export type Packaging = 'bcf' | 'carton'
export const PACKAGING_LABEL: Record<Packaging, string> = { bcf: 'BCF', carton: 'Carton' }
export const BCF_MEANS = 'BCF = bubble + foam + corrugate'

export interface PackagingLine {
  key: string
  name: string | null
  code: string | null
  quantity: number
  dimensions: string | null
  image_path: string | null
  packaging: Packaging | null
  carton_charged: boolean | null
  quoted_per_piece: number | null
  quoted_type: string | null
}

export interface PackagingData {
  can_edit: boolean
  submission: {
    id: string
    order_id: string | null
    order_number: string | null
    client_name: string | null
    due_date: string | null
    packing_cost: number | null
    packing_cost_meaning: string | null
  }
  lines: PackagingLine[]
}

export type ListLine = Pick<PackagingLine, 'name' | 'code' | 'quantity' | 'dimensions' | 'packaging'>
export interface PackagingOrder {
  submission_id: string
  order_number: string | null
  client_name: string | null
  due_date: string | null
  lines: ListLine[]
}

export type PackagingKind = 'bcf' | 'carton' | 'mix' | 'none'
export const KIND_LABEL: Record<PackagingKind, string> = {
  bcf: 'Fully BCF',
  carton: 'Fully Carton',
  mix: 'Part BCF, part Carton',
  none: 'Not filled yet',
}

/** Pieces by type, and the one answer for the whole order: any line without a type means not filled. */
export function packagingSummary(lines: readonly { quantity: number; packaging: Packaging | null }[]) {
  const pieces = (p: Packaging | null) => lines.filter(l => l.packaging === p).reduce((sum, l) => sum + Number(l.quantity), 0)
  const bcf = pieces('bcf')
  const carton = pieces('carton')
  const pending = pieces(null)
  const kind: PackagingKind = pending > 0 || lines.length === 0 ? 'none' : bcf && carton ? 'mix' : carton ? 'carton' : 'bcf'
  return { bcf, carton, pending, kind }
}

/** A line is done when it has a type and, for a carton, the cost question is answered. */
export const lineDone = (l: Pick<PackagingLine, 'packaging' | 'carton_charged'>) =>
  l.packaging === 'bcf' || (l.packaging === 'carton' && l.carton_charged !== null)

/** What the cost sheet quoted for packing over all lines; null when it gave no figure. */
export function quotedPackingTotal(lines: readonly Pick<PackagingLine, 'quantity' | 'quoted_per_piece'>[]): number | null {
  const given = lines.filter(l => l.quoted_per_piece !== null)
  return given.length ? Math.round(given.reduce((sum, l) => sum + Number(l.quantity) * Number(l.quoted_per_piece), 0)) : null
}

export const orderTitle = (displayNumber: string | null) => {
  const n = formatOrderOperationalNumber(displayNumber)
  return n ? `Order ${n}` : 'PI draft'
}
