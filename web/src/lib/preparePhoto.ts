import type { PreparedPhoto } from '../api/media'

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
    const canvas = document.createElement('canvas')
    canvas.width = Math.round(width * scale)
    canvas.height = Math.round(height * scale)
    const context = canvas.getContext('2d')
    if (!context) {
      throw new Error('no canvas')
    }
    // JPEG has no transparency: a see-through PNG would otherwise turn black.
    context.fillStyle = '#fff'
    context.fillRect(0, 0, canvas.width, canvas.height)
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
    const display = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.85))
    if (!display) {
      throw new Error('no display copy')
    }
    return { name: file.name, original: file, display, width, height }
  } finally {
    bitmap.close()
  }
}
