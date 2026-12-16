// SERVER ONLY (imports sharp). A product picture from an old PI workbook, shrunk to a
// JPEG that is stored beside the order (clickupSheetStore.ts).

import sharp from 'sharp'

// Drawn at 72px on the page; 480 keeps it sharp on a phone and when opened.
const SIDE = 480

export async function thumbnailJpeg(bytes: Uint8Array): Promise<Buffer | null> {
  try {
    return await sharp(bytes, { failOn: 'none' }).rotate()
      .resize({ width: SIDE, height: SIDE, fit: 'inside', withoutEnlargement: true })
      .flatten({ background: '#ffffff' }).jpeg({ quality: 75 }).toBuffer()
  } catch {
    return null
  }
}
