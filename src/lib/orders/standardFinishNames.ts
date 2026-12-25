/** "WD-01 Java 25.jpg" → code WD-01, name Java 25. A first word without a digit is part of the name: "Java 25.jpg" has no code. */
// A powder coat maker's code has digits and letters mixed, such as H8N00827A2, and always comes first.
const MAKER = /^((?=[A-Z0-9]*\d{3})[A-Z]\d[A-Z0-9]{6,10})\s+(.+)$/
export function nameFromFile(file: string): { name: string; code: string } {
  const t = file.replace(/\.[a-z0-9]+$/i, '').replace(/_/g, ' ').replace(/\s+/g, ' ').trim()
  const maker = MAKER.exec(t)
  if (maker) return { code: maker[1], name: maker[2] }
  const m = /^([A-Za-z]{1,5}[- ]?\d{1,5}[A-Za-z]?)\s*[-–,]?\s+(.+)$/.exec(t)
  return m && !/^[A-Za-z]{4,5} \d/.test(m[1]) ? { code: m[1].toUpperCase().replace(' ', '-'), name: m[2] } : { code: '', name: t }
}
