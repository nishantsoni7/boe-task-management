// The browser's own Save as PDF over what is on the page, shared by every printed document. The file takes the page title, so it is set while
// the dialog is open; the fonts and pictures are waited for first, or the PDF would be made from fallback type and empty frames.

export async function savePdf(fileName: string, sheet = false) {
  const old = document.title
  document.title = fileName
  if (sheet) document.documentElement.dataset.printDoc = 'sheet'
  window.addEventListener('afterprint', () => { document.title = old; delete document.documentElement.dataset.printDoc }, { once: true })
  try {
    await document.fonts?.ready
    // the pictures below the first screen are lazy: ask for all of them now, and give them 20 s at most
    for (const i of document.images) i.loading = 'eager'
    const later = new Promise<void>(r => setTimeout(r, 20_000))
    await Promise.race([Promise.all(Array.from(document.images, i => i.decode().catch(() => undefined))), later])
  } catch { /* print anyway: a missing font or picture is better than no PDF */ }
  window.print()
}
