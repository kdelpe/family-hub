// Draws part of a decoded photo onto a white canvas as a JPEG. White, since JPEG has no transparency and a
// see-through PNG would otherwise turn black.
export async function drawJpeg(
  bitmap: ImageBitmap,
  from: { x: number; y: number; width: number; height: number },
  to: { width: number; height: number },
  quality: number,
): Promise<Blob> {
  const canvas = document.createElement('canvas')
  canvas.width = to.width
  canvas.height = to.height
  const context = canvas.getContext('2d')
  if (!context) {
    throw new Error('no canvas')
  }
  context.fillStyle = '#fff'
  context.fillRect(0, 0, to.width, to.height)
  context.drawImage(bitmap, from.x, from.y, from.width, from.height, 0, 0, to.width, to.height)
  const jpeg = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', quality))
  if (!jpeg) {
    throw new Error('no jpeg')
  }
  return jpeg
}
