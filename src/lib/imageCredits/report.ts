// Small sums for the tracking page. Client-safe. (The page's totals are in usage.ts.)

/** What the fal balance reader answers (src/lib/imageCredits/falBalance.ts, server only). Lives here so the page can name it. */
export type FalBalance =
  | { connected: false }
  | { connected: true; usd: number }
  | { connected: true; usd: null; error: string }

/** Whole days the fal balance lasts at the last seven days' pace; null when there is no pace to go by. */
export function daysOfBalanceLeft(balanceUsd: number, usdPrev7: number): number | null {
  if (!(usdPrev7 > 0) || !(balanceUsd >= 0)) return null
  return Math.floor(balanceUsd / (usdPrev7 / 7))
}

export const rupees = (usd: number, inrPerUsd: number): number => Math.round(usd * inrPerUsd)

/** What is left of a person's monthly credits, never below zero (the database function says the same). */
export const creditsLeft = (monthlyCredits: number, usedThisMonth: number): number => Math.max(monthlyCredits - usedThisMonth, 0)
