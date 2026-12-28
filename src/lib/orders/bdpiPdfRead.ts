// SERVER ONLY. One old PI's PDF sent to the model (the same key and models as dispatch papers). It returns what is
// printed; bdpiFromPdfReading decides whether it is kept.

import { BDPI_PDF_SYSTEM_PROMPT, BDPI_PDF_TOOL } from './bdpiPdf'

// Tried in order: a model name the account does not have (404) falls through to the next.
const MODELS = ['claude-opus-5-5', 'claude-sonnet-5-5']

export async function readBdpiPdf(
  bytes: Uint8Array,
): Promise<{ ok: true; reading: unknown } | { ok: false; status: number; message: string }> {
  const no = (status: number, message: string) => ({ ok: false as const, status, message })
  const apiKey = process.env.ANTHROPIC_API_KEY
  if (!apiKey) return no(503, 'Reading PDFs is not switched on. Upload the Excel instead.')

  for (const model of MODELS) {
    let res: Response
    try {
      res = await fetch('https://api.anthropic.com/v1/messages', {
        method: 'POST',
        signal: AbortSignal.timeout(100_000),
        headers: { 'content-type': 'application/json', 'x-api-key': apiKey, 'anthropic-version': '2023-06-01' },
        body: JSON.stringify({
          model,
          max_tokens: 16000,
          output_config: { effort: 'medium' },
          system: BDPI_PDF_SYSTEM_PROMPT,
          tools: [BDPI_PDF_TOOL],
          messages: [{
            role: 'user',
            content: [
              { type: 'document', source: { type: 'base64', media_type: 'application/pdf', data: Buffer.from(bytes).toString('base64') } },
              { type: 'text', text: 'Record this PI with the record_pi tool.' },
            ],
          }],
        }),
      })
    } catch {
      return no(504, 'Reading took too long. Try again, or upload the Excel.')
    }
    if (res.ok) {
      const answer = await res.json().catch(() => null) as { stop_reason?: string; content?: { type: string; input?: unknown }[] } | null
      // A cut-off answer would drop product lines.
      if (answer?.stop_reason === 'max_tokens') return no(400, 'This PI is too long to read from a PDF. Upload the Excel instead.')
      const reading = answer?.content?.find(c => c.type === 'tool_use')?.input
      return reading ? { ok: true, reading } : no(400, 'This PDF could not be read. Upload the Excel instead.')
    }
    const detail = await res.json().catch(() => null) as { error?: { type?: string; message?: string } } | null
    console.error('bdpi pdf: provider refused', { model, status: res.status, type: detail?.error?.type, message: detail?.error?.message })
    if (res.status !== 404) break
  }
  return no(502, 'The PDF could not be read right now. Try again, or upload the Excel.')
}
