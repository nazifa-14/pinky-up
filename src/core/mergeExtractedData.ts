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
    'formulation', 'features', 'packaging',
    'imageUrl', 'productUrl', 'asin',
  ]
  const product: Partial<Product> = {
    provenance: {},
    conflicts: [],
    observations: {},
  }

  for (const field of fields) {
    const candidates = extractions
      .map((extraction) => extraction[field])
      .filter((candidate): candidate is FieldValue => candidate !== undefined)
      .sort((left, right) =>
        sourcePriority[right.source] - sourcePriority[left.source] ||
        right.confidence - left.confidence,
      )
    if (candidates.length) {
      product.observations![field] = candidates.map((candidate) => ({ ...candidate }))
    }
    const selected = candidates[0]
    if (!selected) continue

    Object.assign(product, { [field]: selected.value })
    product.provenance![field] = {
      source: selected.source,
      confidence: selected.confidence,
    }
    const alternativesWithIndexes = candidates.flatMap((candidate, index) =>
      sameFieldValue(field, candidate.value, selected.value, selected.source)
        ? []
        : [{ candidate, index }],
    )
    const alternatives = alternativesWithIndexes.map(({ candidate }) => candidate)
    if (alternatives.length) {
      const conflict: ProductConflict = {
        field,
        chosen: selected,
        alternatives,
        observationIndexes: {
          chosen: 0,
          alternatives: alternativesWithIndexes.map(({ index }) => index),
        },
      }
      product.conflicts!.push(conflict)
    }
  }

  return product
}

function sameFieldValue(
  field: ProductField,
  left: unknown,
  right: unknown,
  selectedSource: FieldValue['source'],
): boolean {
  if (sameValue(left, right)) return true
  if (
    field === 'currency' &&
    selectedSource === 'adapter' &&
    typeof left === 'string' &&
    typeof right === 'string' &&
    isCurrencySymbol(left) &&
    isCompatibleCurrencyCode(right, left)
  ) return true
  return field === 'title' &&
    typeof left === 'string' &&
    typeof right === 'string' &&
    isShortenedTitle(left, right)
}

function isCurrencySymbol(value: string): boolean {
  return /^[€£₹₩₽₺₫¥$]$/.test(value.trim())
}

function isCompatibleCurrencyCode(code: string, symbol: string): boolean {
  const dollarCurrencies = new Set([
    'USD', 'CAD', 'AUD', 'NZD', 'SGD', 'HKD', 'TWD', 'BND', 'FJD',
    'XCD', 'BBD', 'BSD', 'JMD', 'TTD', 'UYU', 'ARS', 'CLP', 'COP',
    'MXN', 'PEN', 'DOP', 'KYD',
  ])
  const compatible: Record<string, ReadonlySet<string>> = {
    '$': dollarCurrencies,
    '€': new Set(['EUR']),
    '£': new Set(['GBP']),
    '₹': new Set(['INR']),
    '₩': new Set(['KRW']),
    '₽': new Set(['RUB']),
    '₺': new Set(['TRY']),
    '₫': new Set(['VND']),
    '¥': new Set(['JPY', 'CNY']),
  }
  return compatible[symbol]?.has(code.trim().toUpperCase()) || false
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
