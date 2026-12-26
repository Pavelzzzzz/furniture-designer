import { describe, expect, it, vi } from 'vitest'
import {
  addCanvasPageToPdf,
  canvasToJpegDataUrl,
  PDF_JPEG_QUALITY,
  pdfDocumentOptions,
} from './pdfHelpers'

describe('pdfHelpers', () => {
  it('сжимает растровые страницы как JPEG 0.82', () => {
    expect(PDF_JPEG_QUALITY).toBe(0.82)
    const toDataURL = vi.fn(() => 'data:image/jpeg;base64,abc')
    const url = canvasToJpegDataUrl({ toDataURL } as unknown as Pick<HTMLCanvasElement, 'toDataURL'>)
    expect(url).toBe('data:image/jpeg;base64,abc')
    expect(toDataURL).toHaveBeenCalledWith('image/jpeg', 0.82)
  })

  it('включает сжатие потоков jsPDF', () => {
    expect(pdfDocumentOptions()).toEqual({ unit: 'mm', format: 'a4', compress: true })
  })

  it('добавляет страницу в PDF как JPEG', async () => {
    const addImage = vi.fn()
    const canvas = {
      toDataURL: vi.fn(() => 'data:image/jpeg;base64,abc'),
    } as unknown as HTMLCanvasElement
    await addCanvasPageToPdf(
      { addImage },
      { canvas, ctx: {} as CanvasRenderingContext2D, width: 1240, height: 1754 },
    )
    expect(addImage).toHaveBeenCalledWith('data:image/jpeg;base64,abc', 'JPEG', 0, 0, 210, 297)
  })
})
