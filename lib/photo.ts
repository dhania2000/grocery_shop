/** The photo this device still keeps although the server has lost it (410). Undefined in every other case. */
export async function lostPhoto(url: string): Promise<Blob | undefined> {
  try {
    if ((await fetch(url, { method: 'HEAD', cache: 'no-store' })).status !== 410) return
    const kept = await fetch(url, { cache: 'only-if-cached', mode: 'same-origin' })
    return kept.ok ? await kept.blob() : undefined
  } catch { /* not kept here, or no internet */ }
}

/** Shrinks a phone photo (often 4–8 MB) to a small JPEG before it leaves the phone. */
export async function shrink(file: File, max = 900): Promise<Blob> {
  if (!file.type.startsWith('image/')) return file
  const bmp = await createImageBitmap(file, { imageOrientation: 'from-image' })
  const k = Math.min(1, max / Math.max(bmp.width, bmp.height))
  const c = document.createElement('canvas')
  c.width = Math.round(bmp.width * k)
  c.height = Math.round(bmp.height * k)
  const g = c.getContext('2d')!
  g.fillStyle = '#fff'
  g.fillRect(0, 0, c.width, c.height)
  g.drawImage(bmp, 0, 0, c.width, c.height)
  return new Promise((ok, no) => c.toBlob((b) => (b ? ok(b) : no(new Error('फोटो नहीं खुली'))), 'image/jpeg', 0.8))
}
