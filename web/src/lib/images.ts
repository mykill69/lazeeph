/**
 * Phone cameras make 5–12 MB photos. Before an upload, big photos are redrawn at most 2000 px wide as JPEG:
 * still sharp enough to read a licence or a plate, about 10x smaller, and the GPS/EXIF data is dropped too.
 * PDFs, small files and anything the browser can't decode are sent unchanged.
 */
async function shrink(file: File, maxSide = 2000, quality = 0.85): Promise<File> {
  if (!file.type.startsWith('image/') || file.type === 'image/gif' || file.size < 700_000) return file
  try {
    const bmp = await createImageBitmap(file, { imageOrientation: 'from-image' })
    const k = Math.min(1, maxSide / Math.max(bmp.width, bmp.height))
    const c = document.createElement('canvas')
    c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k)
    c.getContext('2d')!.drawImage(bmp, 0, 0, c.width, c.height)
    bmp.close()
    const blob = await new Promise<Blob | null>((r) => c.toBlob(r, 'image/jpeg', quality))
    if (!blob || blob.size >= file.size) return file
    return new File([blob], file.name.replace(/\.[^.]+$/, '') + '.jpg', { type: 'image/jpeg' })
  } catch {
    return file
  }
}

/** A copy of the form data with every big photo shrunk (field order and names kept). */
export async function shrinkPhotos(fd: FormData): Promise<FormData> {
  const out = new FormData()
  for (const [k, v] of Array.from(fd.entries())) {
    if (v instanceof File && v.size > 0) out.append(k, await shrink(v), v.name)
    else if (!(v instanceof File)) out.append(k, v)
  }
  return out
}
