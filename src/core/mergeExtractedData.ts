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
      !sameFieldValue(field, candidate.value, selected.value),
    )
    if (alternatives.length) {
      const conflict: ProductConflict = { field, chosen: selected, alternatives }
      product.conflicts!.push(conflict)
    }
  }

  return product
}

function sameFieldValue(field: ProductField, left: unknown, right: unknown): boolean {
  if (sameValue(left, right)) return true
  return field === 'title' &&
    typeof left === 'string' &&
    typeof right === 'string' &&
    isShortenedTitle(left, right)
}

function isShortenedTitle(left: string, right: string): boolean {
  const leftTokens = titleTokens(left)
  const rightTokens = titleTokens(right)
  if (leftTokens.length < 2 || rightTokens.length < 2) return false
  if (!compatibleTitleDetails(left, right)) return false
  const shorter = leftTokens.length < rightTokens.length ? leftTokens : rightTokens
  const longer = leftTokens.length < rightTokens.length ? rightTokens : leftTokens
  if (shorter.length === longer.length) return false

  let nextLongerIndex = 0
  for (const token of shorter) {
    const matchIndex = longer.indexOf(token, nextLongerIndex)
    if (matchIndex === -1) return false
    nextLongerIndex = matchIndex + 1
  }
  return true
}

function compatibleTitleDetails(left: string, right: string): boolean {
  const leftQuantities = titleQuantitySignatures(left)
  const rightQuantities = titleQuantitySignatures(right)
  if (
    leftQuantities.length &&
    rightQuantities.length &&
    !sameStringList(leftQuantities, rightQuantities)
  ) {
    return false
  }

  const leftConcentrations = titleConcentrations(left)
  const rightConcentrations = titleConcentrations(right)
  return !(
    leftConcentrations.length &&
    rightConcentrations.length &&
    !sameStringList(leftConcentrations, rightConcentrations)
  )
}

function titleQuantitySignatures(value: string): string[] {
  const pattern =
    /(\d+(?:[.,]\d+)?)\s*(fl\s*\.?\s*oz|millilit(?:er|re)s?|ml|lit(?:er|re)s?|l|kilograms?|kg|grams?|g|ounces?|oz|tablets?|capsules?|pieces?|pcs?|units?|count|ct)\b/gi
  return Array.from(value.matchAll(pattern), (match) => {
    const amount = match[1].replace(',', '.')
    const rawUnit = match[2].toLowerCase().replace(/[.\s]/g, '')
    const unit = rawUnit.startsWith('fl') ? 'floz'
      : /^(?:ounce|ounces|oz)$/.test(rawUnit) ? 'oz'
        : /^(?:milliliter|milliliters|millilitre|millilitres|ml)$/.test(rawUnit) ? 'ml'
          : /^(?:liter|liters|litre|litres|l)$/.test(rawUnit) ? 'l'
            : rawUnit
    return `${amount}:${unit}`
  })
}

function titleConcentrations(value: string): string[] {
  return Array.from(
    value.matchAll(/(\d+(?:[.,]\d+)?)\s*%/g),
    (match) => match[1].replace(',', '.'),
  )
}

function sameStringList(left: string[], right: string[]): boolean {
  return left.length === right.length &&
    left.every((value, index) => value === right[index])
}

function titleTokens(value: string): string[] {
  return value
    .normalize('NFKC')
    .toLowerCase()
    .match(/[\p{L}\p{N}]+/gu) || []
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
