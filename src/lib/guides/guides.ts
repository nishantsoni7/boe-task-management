import { LEAD_GUIDE } from './leadGuide'
import { ORDER_GUIDE } from './orderGuide'
import type { Guide, GuideKey, GuidePicture } from './types'

// THE WORKING GUIDES — one registry for the page, the two routes and the tests.
//
// The Sales guide opens from the Sales left navigation and the Orders guide from the Orders one. Who may open a guide is
// the entry rule of its module (module_entry_open: an admin, or effective <module>:view), asked again in the routes.

export const GUIDES: Record<GuideKey, Guide> = { lead: LEAD_GUIDE, order: ORDER_GUIDE }

export const isGuideKey = (value: string): value is GuideKey => value === 'lead' || value === 'order'

/** The page of each guide, inside its own module. */
export const GUIDE_PAGE: Record<GuideKey, string> = { lead: '/sales/guide', order: '/orders/guide' }

/** Where the files sit inside the private order-files bucket. Outside `submissions/`, so no browser session can reach them. */
export const guideStorageFolder = (key: GuideKey) => `guides/${key}`
export const guidePdfStoragePath = (key: GuideKey) => `${guideStorageFolder(key)}/guide.pdf`

/** The same-origin address of the signed picture links and of the PDF download. */
export const guideFilesHref = (key: GuideKey) => `/api/guides/${key}`
export const guidePdfHref = (key: GuideKey) => `/api/guides/${key}/pdf`

/** Every picture a guide uses, once each, in reading order. */
export function guidePictures(guide: Guide): GuidePicture[] {
  const seen = new Map<string, GuidePicture>()
  for (const section of guide.sections) {
    if (section.picture) seen.set(section.picture.file, section.picture)
    for (const block of section.blocks) {
      if (block.kind !== 'compare') continue
      seen.set(block.old.picture.file, block.old.picture)
      seen.set(block.now.picture.file, block.now.picture)
    }
  }
  return [...seen.values()]
}
