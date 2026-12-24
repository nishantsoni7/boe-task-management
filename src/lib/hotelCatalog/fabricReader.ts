// Hotel Catalog: the fabric of a locked bed in words, read from its picture. SERVER ONLY.
//
// WHY WORDS (owner, 24 Dec 2026): the picture model follows words over pictures. With the brief's old fabric named, every
// seat came in it; with no fabric named, a sofa took the colour of the marble in the brief. So the words must be there,
// and they must be those of the bed that was locked.

import { cleanFabric } from './library'

// Tried in order: a model name this account does not have (404) falls through to the next, as in the brief writer.
const MODELS = ['claude-opus-5-5', 'claude-sonnet-5-5']
const TIMEOUT_MS = 25_000

export const FABRIC_QUESTION =
  'This is a studio photograph of a hotel bed set. Name the ONE fabric its chairs and sofa must be upholstered in. If the bed itself is upholstered (headboard or base), that is the upholstery of the bed. If the bed is all wood or cane, that is the fabric of the runner across the foot and the small cushions on it. Never the white linen or the white pillows. Answer with one line of 8 to 20 words and nothing else: its material, its weave and its exact colour in plain words, precise enough to pick it from a shade card (say how light or dark it is and which way it leans, for example "a flat-woven cotton in deep rust brown, reddish, medium dark"). Name one colour, not a range, as the fabric is in even light, not its shadows or highlights.'

/** Null when it could not be read: the caller says so, and the brief keeps the line it has. */
export async function readFabric(picture: Buffer): Promise<string | null> {
  const apiKey = process.env.ANTHROPIC_API_KEY
  if (!apiKey) return null
  try {
    for (const model of MODELS) {
      const res = await fetch('https://api.anthropic.com/v1/messages', {
        method: 'POST',
        signal: AbortSignal.timeout(TIMEOUT_MS),
        headers: { 'content-type': 'application/json', 'x-api-key': apiKey, 'anthropic-version': '2023-06-01' },
        body: JSON.stringify({
          model, max_tokens: 2000,
          messages: [{ role: 'user', content: [
            { type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: picture.toString('base64') } },
            { type: 'text', text: FABRIC_QUESTION },
          ] }],
        }),
      })
      if (res.ok) {
        const answer = (await res.json()) as { content?: { type: string; text?: string }[] }
        return cleanFabric((answer.content ?? []).filter(c => c.type === 'text').map(c => c.text ?? '').join(' '))
      }
      console.error('[hotel-catalog] fabric: provider refused', { model, status: res.status })
      if (res.status !== 404) return null
    }
  } catch (e) {
    console.error('[hotel-catalog] fabric could not be read:', e instanceof Error ? e.message : e)
  }
  return null
}
