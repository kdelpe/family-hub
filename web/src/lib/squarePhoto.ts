import { drawJpeg } from './drawJpeg'

// The picture is the photo's centre square, at most this many pixels a side: plenty for a 96px circle on any screen.
export const pictureSide = 512

// Draws the centre square of a picked photo into a JPEG; turned upright from its camera data, and decoded by the
// browser, so an iPhone's HEIC works wherever the browser can show it. Throws when the browser can't read it.
export async function squarePhoto(file: Blob): Promise<{ picture: Blob; side: number }> {
  const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' })
  try {
    const crop = Math.min(bitmap.width, bitmap.height)
    const side = Math.min(crop, pictureSide)
    const from = { x: (bitmap.width - crop) / 2, y: (bitmap.height - crop) / 2, width: crop, height: crop }
    const picture = await drawJpeg(bitmap, from, { width: side, height: side }, 0.9)
    return { picture, side }
  } finally {
    bitmap.close()
  }
}
