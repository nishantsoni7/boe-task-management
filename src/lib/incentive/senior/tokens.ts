/**
 * Placeholders in a page's stored words. A sentence that quotes a figure is stored with the NAME of the figure, for
 * example "Minimum {target} of net sales", and the page fills it from the figures in use, so it changes when the owner
 * adjusts a figure. The names are a fixed list; a name that is not on it makes the page refuse to load (in words), so a
 * typo can never reach the screen as raw braces.
 *
 * No figure is here: this file only says which names exist and fills them.
 */
import { SeniorRulesError } from './rules'

export const TOKEN_NAMES = [
  // the scheme as set
  'target', 'oldTarget', 'newFixed', 'oldFixed', 'deduction', 'newInHandFixed', 'fixedGain',
  'flatRate', 'stepRate', 'stepAbove', 'teamRate', 'teamMin', 'teamOrderMin', 'teamCap', 'teamCapAbove', 'capLow', 'capTop',
  // illustrations, worked by the engine from the figures in use
  'stepLowTotal', 'stepLow', 'stepHighTotal', 'stepHigh', 'teamAtLine', 'teamAtDouble', 'teamTwoAtLine',
  // the typical year (when the page gives its weights)
  'typicalOld', 'typicalNew', 'typicalTeam', 'typicalGain', 'typicalGainPct', 'avgMonth',
] as const

export type TokenName = (typeof TOKEN_NAMES)[number]
export type Tokens = Record<TokenName, string>

const KNOWN = new Set<string>(TOKEN_NAMES)
const PLACEHOLDER = /\{([A-Za-z][A-Za-z0-9]*)\}/g

/** The names a text uses. */
export const tokensIn = (text: string): string[] => [...text.matchAll(PLACEHOLDER)].map(m => m[1])

/** A stored sentence, checked once when the page is read: every placeholder must be a known name. Returns it unchanged. */
export function checkedText(text: string, where: string): string {
  for (const name of tokensIn(text)) {
    if (!KNOWN.has(name)) throw new SeniorRulesError(`${where} uses {${name}}, which is not a figure the page knows`)
  }
  return text
}

/** Fill every placeholder from the figures in use. An unknown name (already refused when the page was read) is left as it is. */
export const fillTokens = (text: string, tokens: Tokens): string =>
  text.replace(PLACEHOLDER, (whole, name: string) => (KNOWN.has(name) ? tokens[name as TokenName] : whole))
