import type { PreparedPhoto } from '../api/media'
import { drawJpeg } from './drawJpeg'

// The display copy's longest side (architecture §9.1): sharp on a big screen, a fraction of a camera's original.
export const displaySide = 2048

// Measures a picked photo upright and, when it's bigger than the screen needs, makes its display copy. Throws when
// the browser can't read it.
export async function preparePhoto(file: File): Promise<PreparedPhoto> {
  const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' })
  try {
    const { width, height } = bitmap
    const scale = displaySide / Math.max(width, height)
    if (scale >= 1) {
      return { name: file.name, original: file, display: null, width, height }
    }
    const to = { width: Math.round(width * scale), height: Math.round(height * scale) }
    const display = await drawJpeg(bitmap, { x: 0, y: 0, width, height }, to, 0.85)
    return { name: file.name, original: file, display, width, height }
  } finally {
    bitmap.close()
  }
}
