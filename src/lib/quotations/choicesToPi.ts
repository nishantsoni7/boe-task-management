// A quotation's client choices carried onto its new PI (owner, 21 Dec 2026, fabric selection step 3): when "Make PI draft" has made the
// draft, each product's choices (Fabric, Seat, Back, Piping...) become that PI line's fabric / finish entries on the Approvals tab, with
// their picture, source, code, catalogue and stock reference, so nobody types them twice. Later changes to the quotation do not follow: from
// then on the PI is the record. The team's note stays on the quotation. Each picture is copied from the quotation's originals into the PI's
// own fabric-finish key; a product whose picture or save fails is counted, and the PI is still made.

import type { SupabaseClient } from '@supabase/supabase-js'
import { storeFabricFinishPicture } from '@/lib/orders/fabricFinishPicture'
import { choiceKeys, choiceLabel, type QuoteLine } from './math'
import { piLines } from './piWorkbook'
import { ORIGINALS_BUCKET } from './pictureStore'

export type CarriedChoice = {
  heading: string
  value: string
  source: string
  code: string | null
  supplier: string | null
  ref: string | null
  /** The picture in the quotation's originals bucket, if any. */
  photo: string | null
}

const text = (v: string | null | undefined) => (v ?? '').trim() || null

/** Per PI line number (B001, B002... the order piWorkbook gives them), the choices to carry. Lines without any are left out. */
export function choicesForPi(lines: readonly Pick<QuoteLine, 'is_optional' | 'choices'>[]): { sequence: string; choices: CarriedChoice[] }[] {
  return piLines(lines as QuoteLine[]).flatMap((l, i) => {
    const choices = choiceKeys(l.choices).flatMap(k => {
      const v = l.choices![k]!
      const value = text(v.name) ?? text(v.code) ?? (v.source === 'client' ? 'Client’s own' : '')
      const photo = text(v.photo)
      if (!value && !photo) return []
      return [{
        heading: choiceLabel(k, v), value, source: v.source, code: text(v.code),
        supplier: v.source === 'code' ? text(v.supplier) : null, ref: v.source === 'stock' ? text(v.ref) : null, photo,
      }]
    })
    return choices.length ? [{ sequence: `B${String(i + 1).padStart(3, '0')}`, choices }] : []
  })
}

/** Carries the choices onto the PI as the signed-in person; returns how many products did not carry in full. */
export async function carryChoicesToPi(s: SupabaseClient, lines: readonly QuoteLine[], submissionId: string): Promise<number> {
  let leftOut = 0
  for (const { sequence, choices } of choicesForPi(lines)) {
    let whole = true
    const finish = []
    for (const c of choices) {
      let image: { image_path: string; image_sha256: string } | null = null
      if (c.photo) {
        const { data: blob } = await s.storage.from(ORIGINALS_BUCKET).download(c.photo)
        const stored = blob ? await storeFabricFinishPicture(s, submissionId, sequence, new Uint8Array(await blob.arrayBuffer())) : null
        if (stored?.ok) image = { image_path: stored.storagePath, image_sha256: stored.sha256 }
        else whole = false
      }
      if (!c.value && !image) continue
      finish.push({ heading: c.heading, value: c.value, source: c.source, code: c.code, supplier: c.supplier, ref: c.ref, ...image })
    }
    const saved = finish.length
      ? await s.rpc('order_submission_fabric_finish_save_typed', { p_submission_id: submissionId, p_item_sequence: sequence, p_values: { finish } })
      : { error: null }
    if (saved.error || !whole) leftOut += 1
  }
  return leftOut
}
