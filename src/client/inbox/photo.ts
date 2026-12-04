// Phone photos are large; the AI reads a recipe as well at 2048 px, and a
// smaller upload is faster and uses fewer tokens. A photo the browser cannot
// decode is sent as it is, and the server says what it accepts.
const MAX_SIDE = 2048

export function scaledSize(width: number, height: number, max = MAX_SIDE): { width: number, height: number } {
  const scale = Math.min(1, max / Math.max(width, height))
  return { width: Math.round(width * scale), height: Math.round(height * scale) }
}

export async function shrinkPhoto(file: Blob): Promise<Blob> {
  try {
    const bitmap = await createImageBitmap(file)
    const size = scaledSize(bitmap.width, bitmap.height)
    const canvas = document.createElement('canvas')
    canvas.width = size.width
    canvas.height = size.height
    canvas.getContext('2d')?.drawImage(bitmap, 0, 0, size.width, size.height)
    bitmap.close()
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.85))
    return blob ?? file
  } catch {
    return file
  }
}
