// fontkit ships no types; this is the little of it the watermark uses.
declare module 'fontkit' {
  export function openSync(path: string): {
    unitsPerEm: number
    layout(text: string): { glyphs: { path: { toSVG(): string } }[]; positions: { xAdvance: number }[] }
  }
}
