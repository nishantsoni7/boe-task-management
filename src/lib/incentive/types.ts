/**
 * Sales incentive engine: the shapes it is fed and the shapes it returns.
 *
 * The engine is a PURE function (no database, no clock, no network). The caller
 * loads the rows, the engine does the arithmetic, the caller stores or shows
 * the answer. Every figure it returns carries its working so a screen can
 * explain each rupee.
 *
 * Units, everywhere:
 *   - money is an integer number of PAISE (1 rupee = 100 paise). Never a float.
 *   - a rate or a multiplier is an integer number of BASIS POINTS
 *     (10 000 = 100 %, so 2.5 % = 250 and a 0.9 multiplier = 9 000).
 *   - a date is 'YYYY-MM-DD' and a sales month is 'YYYY-MM' (calendar dates,
 *     no time zone: the order's first-advance date is a date, not an instant).
 */

export type IsoDate = string
export type YearMonth = string

/** What an order earns once it is in this stage. */
export type IncentiveStatus = 'realised' | 'unrealised' | 'none'

/** A sales band. `minPaise` is inclusive, `maxPaise` exclusive, null = no upper end. */
export interface Band {
  id: string
  minPaise: number
  maxPaise: number | null
}

/** How an order stage is treated (owner-editable, per stage). */
export interface StageRule {
  countsForBand: boolean
  countsForTarget: boolean
  incentive: IncentiveStatus
}

/** Pod / assisted-order rules. All are owner-editable. */
export interface PodRules {
  /** False = the pod scheme is not in force for this month: assisted orders earn in full and credits are ignored. */
  enabled: boolean
  /** Junior's incentive multiplier on an assisted order (0.9 = 9 000). */
  juniorMultiplierBp: number
  /** Share of the order's net value credited to the assisting senior (30 % = 3 000). */
  creditShareBp: number
  creditCountsForTarget: boolean
  creditCountsForBand: boolean
  /** Does the senior also earn a % incentive on the credit? */
  seniorEarnsOnCredit: boolean
  /** true: cap first, then multiply. false: multiply, then cap. */
  multiplierAfterCap: boolean
}

/** Joining-date rule: the entry with the latest `joinedOnOrAfter` that is <= the joining date wins. null = from the beginning of time. */
export interface StructureAssignment {
  joinedOnOrAfter: IsoDate | null
  structureId: string
}

/** The rule set in force for one sales month. The caller picks the version; the engine never looks at "today". */
export interface IncentiveRules {
  structures: StructureAssignment[]
  /** Incentive % by client type id, in basis points. Deactivated types stay here so old orders still calculate. */
  clientTypePctBp: Record<string, number>
  /** Tenure year is capped here: the last year counts for every year after it. */
  maxTenureYear: number
  /** Default monthly target by tenure year (1..maxTenureYear), in paise. */
  defaultTargets: Record<number, number>
  /** Tenure is counted on the first or the last day of the sales month. */
  tenureAsOf: 'month_start' | 'month_end'
  bands: Band[]
  /** Maximum incentive PER ORDER, in paise: caps[structure][tenureYear][bandId]. */
  caps: Record<string, Record<number, Record<string, number>>>
  stages: Record<string, StageRule>
  pod: PodRules
  /** Each order's incentive is rounded half-up to a multiple of this many paise (100 = whole rupee). */
  roundToPaise: number
}

/** A custom target replaces the default for the months it covers. */
export interface CustomTarget {
  amountPaise: number
  fromMonth: YearMonth
  /** null/absent = open-ended. */
  toMonth?: YearMonth | null
}

export interface EngineEmployee {
  joiningDate: IsoDate
  /** Admin override of the structure the joining date would give. */
  structureOverride?: string | null
  customTargets?: CustomTarget[]
}

export interface EngineOrder {
  id: string
  clientTypeId: string
  /** Net value in paise: gross minus every deduction (see netOrderValue). */
  netValue: number
  /** Date of the first advance payment. Its month is the sales month, for ever. */
  firstAdvanceDate: IsoDate
  /** ISO timestamp; breaks ties between orders with the same first-advance date. */
  createdAt: string
  stage: string
  /** The junior closed this order with a senior's help (only counts while the pod rules are enabled). */
  isAssisted?: boolean
}

/**
 * A senior's credit for a junior's assisted order. It carries the PARENT's
 * figures, not a stored amount, so a changed deduction or a cancelled parent
 * can never leave a stale credit behind: the amount is worked out here.
 */
export interface EngineCredit {
  id: string
  parentOrderId: string
  parentNetValue: number
  parentClientTypeId: string
  parentStage: string
  /** The parent order's first-advance date. */
  firstAdvanceDate: IsoDate
  createdAt: string
}

export interface MonthInput {
  employee: EngineEmployee
  salesMonth: YearMonth
  orders: EngineOrder[]
  credits?: EngineCredit[]
  rules: IncentiveRules
}

/** One order or credit with its full working. */
export interface LineResult {
  id: string
  kind: 'order' | 'credit'
  parentOrderId: string | null
  stage: string
  firstAdvanceDate: IsoDate
  netValue: number
  /** False for a line that takes no part at all (a cancelled order, a credit whose parent is cancelled). */
  included: boolean
  countsForTarget: boolean
  countsForBand: boolean
  /** Part of this line's net value used up by the monthly target. */
  absorbed: number
  /** netValue - absorbed: the part that earns. */
  eligible: number
  /** 0 when the line earns no percentage. */
  pctBp: number
  /** eligible x pct, before any cap, to the nearest paisa (display; the engine itself stays exact). */
  uncapped: number
  cap: number
  capApplied: boolean
  /** 10 000 unless the pod multiplier applied. */
  multiplierBp: number
  /** Final incentive, rounded. */
  incentive: number
  status: IncentiveStatus
}

export interface MonthResult {
  structureId: string
  tenureYear: number
  target: number
  targetAchieved: number
  targetShortfall: number
  targetMet: boolean
  totalNet: number
  bandId: string
  /** Per-order cap for this structure, tenure year and band. */
  cap: number
  realised: number
  unrealised: number
  /** Every in-month order and credit, in target-consumption order. */
  lines: LineResult[]
}
