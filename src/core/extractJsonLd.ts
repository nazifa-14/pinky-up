import type { Product } from './types'
import { extractJsonLdData } from '../content/extractors/jsonLd'

export function extractJsonLd(
  doc: Document = document,
): Partial<Product> | null {
  const extracted = extractJsonLdData(doc)
  const product: Partial<Product> = {}

  for (const [field, candidate] of Object.entries(extracted)) {
    if (candidate) Object.assign(product, { [field]: candidate.value })
  }

  return Object.keys(product).length ? product : null
}
