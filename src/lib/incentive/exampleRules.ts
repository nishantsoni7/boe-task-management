/**
 * A FICTIONAL incentive rule set, for tests and demos. It is NOT the owner's scheme.
 *
 * The owner's real numbers (rates, per-order caps, band edges, targets, pod
 * values, cut-off date) are kept out of git because this repository is public.
 * This set has the same SHAPE as a real one (two structures, five bands, five
 * tenure years, four client types, the four stages) so the engine is exercised
 * exactly as it will be used, but every figure is invented and deliberately
 * unlike the real ones. Never "correct" it towards the real scheme.
 */

import type { Band, IncentiveRules } from './types'

const RUPEE = 100
const LAKH = 100_000 * RUPEE

const BANDS: Band[] = [
  { id: 'A', minPaise: 0, maxPaise: 10 * LAKH },
  { id: 'B', minPaise: 10 * LAKH, maxPaise: 20 * LAKH },
  { id: 'C', minPaise: 20 * LAKH, maxPaise: 40 * LAKH },
  { id: 'D', minPaise: 40 * LAKH, maxPaise: 80 * LAKH },
  { id: 'E', minPaise: 80 * LAKH, maxPaise: null },
]

/** Cap in rupees = base + 3,000 per tenure year + 5,000 per band step (A = 0), as paise. */
function capTable(baseRupees: number): Record<number, Record<string, number>> {
  const byYear: Record<number, Record<string, number>> = {}
  for (let year = 1; year <= 5; year++) {
    byYear[year] = {}
    BANDS.forEach((band, step) => {
      byYear[year][band.id] = (baseRupees + 3_000 * year + 5_000 * step) * RUPEE
    })
  }
  return byYear
}

export const EXAMPLE_RULES: IncentiveRules = {
  // Joined before 1 Jul 2024 = S1; on or after = S2.
  structures: [
    { joinedOnOrAfter: null, structureId: 'S1' },
    { joinedOnOrAfter: '2024-07-01', structureId: 'S2' },
  ],
  clientTypePctBp: {
    alpha_new: 200,
    alpha_repeat: 120,
    beta_new: 160,
    beta_repeat: 80,
  },
  maxTenureYear: 5,
  defaultTargets: {
    1: 3 * LAKH,
    2: 4_50_000 * RUPEE,
    3: 6 * LAKH,
    4: 8 * LAKH,
    5: 9_50_000 * RUPEE,
  },
  tenureAsOf: 'month_start',
  bands: BANDS,
  caps: {
    S1: capTable(9_400),
    S2: capTable(7_100),
  },
  stages: {
    running: { countsForBand: true, countsForTarget: true, incentive: 'unrealised' },
    on_hold: { countsForBand: true, countsForTarget: true, incentive: 'unrealised' },
    dispatched: { countsForBand: true, countsForTarget: true, incentive: 'realised' },
    cancelled: { countsForBand: false, countsForTarget: false, incentive: 'none' },
  },
  pod: {
    enabled: true,
    juniorMultiplierBp: 8_000,
    creditShareBp: 4_000,
    creditCountsForTarget: true,
    creditCountsForBand: true,
    seniorEarnsOnCredit: false,
    multiplierAfterCap: true,
  },
  roundToPaise: RUPEE,
}
