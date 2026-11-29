import type {
  ExtractedProductData,
  FieldValue,
  Product,
  ProductConflict,
  ProductField,
} from './types'

const sourcePriority: Record<FieldValue['source'], number> = {
  adapter: 4,
  jsonld: 3,
  meta: 2,
  dom: 1,
}

export function mergeExtractedData(
  extractions: ExtractedProductData[],
): Partial<Product> {
  const fields: ProductField[] = [
    'retailer', 'title', 'brand', 'category', 'price', 'currency',
    'startingPrice', 'startingCurrency', 'size',
    'quantity', 'quantityUnit', 'ingredients', 'materials',
    'imageUrl', 'productUrl', 'asin',
  ]
  const product: Partial<Product> = { provenance: {}, conflicts: [] }

  for (const field of fields) {
    const candidates = extractions
      .map((extraction) => extraction[field])
      .filter((candidate): candidate is FieldValue => candidate !== undefined)
      .sort((left, right) =>
        sourcePriority[right.source] - sourcePriority[left.source] ||
        right.confidence - left.confidence,
      )
    const selected = candidates[0]
    if (!selected) continue

    Object.assign(product, { [field]: selected.value })
    product.provenance![field] = {
      source: selected.source,
      confidence: selected.confidence,
    }
    const alternatives = candidates.filter((candidate) =>
      !sameValue(candidate.value, selected.value),
    )
    if (alternatives.length) {
      const conflict: ProductConflict = { field, chosen: selected, alternatives }
      product.conflicts!.push(conflict)
    }
  }

  return product
}

function sameValue(left: unknown, right: unknown): boolean {
  if (typeof left === 'number' && typeof right === 'number') {
    return Math.abs(left - right) < 0.000001
  }
  if (Array.isArray(left) && Array.isArray(right)) {
    return left.length === right.length &&
      left.every((value, index) => sameValue(value, right[index]))
  }
  if (typeof left === 'string' && typeof right === 'string') {
    return left.trim().toLowerCase() === right.trim().toLowerCase()
  }
  return left === right
}
