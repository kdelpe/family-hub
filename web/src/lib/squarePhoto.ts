// The picture is the photo's centre square, at most this many pixels a side: plenty for a 96px circle on any screen.
export const pictureSide = 512

// Draws the centre square of a picked photo into a JPEG; turned upright from its camera data, and decoded by the
// browser, so an iPhone's HEIC works wherever the browser can show it. Throws when the browser can't read it.
export async function squarePhoto(file: Blob): Promise<{ picture: Blob; side: number }> {
  const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' })
  try {
    const crop = Math.min(bitmap.width, bitmap.height)
    const side = Math.min(crop, pictureSide)
    const canvas = document.createElement('canvas')
    canvas.width = side
    canvas.height = side
    const context = canvas.getContext('2d')
    if (!context) {
      throw new Error('no canvas')
    }
    // JPEG has no transparency: a see-through PNG would otherwise turn black.
    context.fillStyle = '#fff'
    context.fillRect(0, 0, side, side)
    context.drawImage(bitmap, (bitmap.width - crop) / 2, (bitmap.height - crop) / 2, crop, crop, 0, 0, side, side)
    const picture = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.9))
    if (!picture) {
      throw new Error('no picture')
    }
    return { picture, side }
  } finally {
    bitmap.close()
  }
}
