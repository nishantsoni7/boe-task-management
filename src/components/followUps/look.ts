import type { CSSProperties } from 'react'

const TINTS = [['#B9472E', '#F8E7E1'], ['#2F6B8A', '#E3EFF5'], ['#5B7A3A', '#EBF1E2'], ['#7A4E86', '#F1E8F4'], ['#8A6414', '#F8EFD9']]

/** The Talk screen's colour for a person; the board itself is plain. Keyed by user id when there is one, else box id. */
export const tintOf = (key: string) => {
  const [c, bg] = TINTS[[...key].reduce((n, ch) => (n * 31 + ch.charCodeAt(0)) >>> 0, 0) % TINTS.length]
  return { '--c': c, '--bg': bg } as CSSProperties
}
export const initials = (name: string) => name.split(/[\s·]+/).filter(Boolean).slice(0, 2).map(w => w[0]).join('').toUpperCase()
