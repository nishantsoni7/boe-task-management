/**
 * Showing a stored private page inside the Incentives shell. The page is the owner's own single-file HTML, held in
 * the database. It is drawn in a SANDBOXED frame (scripts allowed for its own buttons; no same-origin, so it cannot
 * touch the app's session, storage or DOM) and told to report its height so the frame needs no inner scrollbar.
 */

/** The only attribute set the frame is allowed. Never add allow-same-origin: that would let the page read the session. */
export const FRAME_SANDBOX = 'allow-scripts'

const MESSAGE_TAG = 'boeOwnerFrame'

// Generic: reports the document height to the parent now, on resize and when a <details> opens. No page content.
const REPORTER = `<script>(function(){function s(){try{parent.postMessage({${MESSAGE_TAG}:1,height:document.documentElement.scrollHeight},'*')}catch(e){}}addEventListener('load',s);addEventListener('resize',s);document.addEventListener('toggle',s,true);if(window.ResizeObserver)new ResizeObserver(s).observe(document.documentElement);s()})()</script>`

/** The stored HTML with the height reporter added before the closing body tag (or at the end). */
export function frameHtml(body: string): string {
  const at = body.toLowerCase().lastIndexOf('</body>')
  return at === -1 ? body + REPORTER : body.slice(0, at) + REPORTER + body.slice(at)
}

const MIN = 160
const MAX = 40000

/** The height a frame reported, or null when the message is not its own (anything else posted to the window). */
export function frameHeightFrom(data: unknown): number | null {
  if (typeof data !== 'object' || data === null) return null
  const d = data as Record<string, unknown>
  if (d[MESSAGE_TAG] !== 1 || typeof d.height !== 'number' || !Number.isFinite(d.height)) return null
  return Math.min(MAX, Math.max(MIN, Math.ceil(d.height)))
}
