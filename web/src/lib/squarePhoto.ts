import { drawJpeg } from './drawJpeg'

// The picture is the photo's centre square, at most this many pixels a side: plenty for a 96px circle on any screen.
export const pictureSide = 512

// How a photo sits in the crop circle: zoom from 1 (its short side fills the circle) and how far it's moved, as
// fractions of the circle's width (+x right, +y down).
export type Placement = { zoom: number; x: number; y: number }

// Draws a square of a picked photo into a JPEG, its centre square unless placed; turned upright from its camera data,
// and decoded by the browser, so an iPhone's HEIC works wherever the browser can show it. Throws when it can't read it.
export async function squarePhoto(file: Blob, place: Placement = { zoom: 1, x: 0, y: 0 }): Promise<{ picture: Blob; side: number }> {
  const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' })
  try {
    const crop = Math.min(bitmap.width, bitmap.height) / place.zoom
    const side = Math.round(Math.min(crop, pictureSide))
    const centre = { x: bitmap.width / 2 - place.x * crop, y: bitmap.height / 2 - place.y * crop }
    const from = { x: centre.x - crop / 2, y: centre.y - crop / 2, width: crop, height: crop }
    const picture = await drawJpeg(bitmap, from, { width: side, height: side }, 0.9)
    return { picture, side }
  } finally {
    bitmap.close()
  }
}

// A photo's size as it'll be drawn: turned upright, so the crop circle and the saved square agree.
export async function photoSize(file: Blob): Promise<{ width: number; height: number }> {
  const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' })
  const size = { width: bitmap.width, height: bitmap.height }
  bitmap.close()
  return size
}
