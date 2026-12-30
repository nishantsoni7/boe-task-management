const MAX_UPLOAD = 4_000_000

/** The drawing as a JPEG small enough to send. */
export const toJpeg = async (canvas: HTMLCanvasElement): Promise<Blob> => {
  for (const q of [0.88, 0.75, 0.6]) {
    const blob = await new Promise<Blob | null>(done => canvas.toBlob(done, 'image/jpeg', q))
    if (blob && blob.size <= MAX_UPLOAD) return blob
  }
  throw new Error('That picture is too large. Save it as a smaller one and try again.')
}
