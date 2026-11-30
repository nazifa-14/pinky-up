import type {
  ExtractionSource,
  ExtractedProductData,
  ProductField,
} from '../../core/types'

export function addField(
  result: ExtractedProductData,
  field: ProductField,
  value: unknown,
  source: ExtractionSource,
  confidence: number,
  locator?: string,
): void {
  if (value == null || value === '') return
  if (typeof value === 'string' && !value.trim()) return
  if (typeof value === 'number' && !Number.isFinite(value)) return

  result[field] = {
    value: typeof value === 'string' ? value.trim() : value,
    source,
    confidence: Math.max(0, Math.min(1, confidence)),
    locator,
  }
}
