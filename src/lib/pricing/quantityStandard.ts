// The owner's quantity standard (2 Jan 2027): ONE price per product, set by the pieces, instead of a sampling price and a production price on every
// quotation. Small orders above the normal price, big orders below it. It is a rule he sets, not something learned: BOE's past prices for 50 or more
// chairs were no lower than for 20 to 49. To change a percentage, change it here.

export type QuantityStep = { from: number; label: string; pct: number }
/** `normal`: the quantity the fit prices the normal step at (the middle of that step). */
type Standard = { normal: number; steps: QuantityStep[] }

const CHAIR: Standard = { normal: 30, steps: [
  { from: 1, label: 'Under 12 pieces', pct: 25 }, { from: 12, label: '12 to 19 pieces', pct: 10 },
  { from: 20, label: '20 to 49 pieces', pct: 0 }, { from: 50, label: '50 or more pieces', pct: -15 }] }
const ARMCHAIR: Standard = { normal: 5, steps: [
  { from: 1, label: '1 or 2 pieces', pct: 25 }, { from: 3, label: '3 to 9 pieces', pct: 0 }, { from: 10, label: '10 or more pieces', pct: -15 }] }
const OTHER: Standard = { normal: 3, steps: [
  { from: 1, label: '1 piece', pct: 25 }, { from: 2, label: '2 to 4 pieces', pct: 0 }, { from: 5, label: '5 or more pieces', pct: -15 }] }

export const quantityStandard = (type: string): Standard => (type === 'chair' ? CHAIR : type === 'lounge_chair' ? ARMCHAIR : OTHER)
export const normalStep = (type: string): QuantityStep => quantityStandard(type).steps.find(s => s.pct === 0)!
/** The step a quantity falls in; a part piece counts as the whole pieces below it, and less than one as one. */
export const quantityStep = (type: string, qty: number): QuantityStep => quantityStandard(type).steps.findLast(s => qty >= s.from) ?? quantityStandard(type).steps[0]
