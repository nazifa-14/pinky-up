import type {
  ComparisonResult,
  NormalizedCategory,
  NormalizedIngredient,
  NormalizedMaterial,
  NormalizedProduct,
  NormalizedQuantity,
  NormalizedText,
  UnitPriceResult,
} from './normalizedTypes'

const fallbackCurrencies = new Set([
  'USD', 'EUR', 'GBP', 'CAD', 'AUD', 'NZD', 'JPY', 'CNY', 'INR',
  'KRW', 'CHF', 'SEK', 'NOK', 'DKK', 'PLN', 'CZK', 'HUF', 'RUB',
  'TRY', 'BRL', 'MXN', 'ZAR', 'SGD', 'HKD', 'TWD', 'THB', 'IDR',
  'MYR', 'PHP', 'ILS', 'AED', 'SAR', 'VND', 'EGP', 'UAH',
])

export function compareBrands(
  left?: NormalizedText,
  right?: NormalizedText,
): ComparisonResult {
  return compareTextValues(left, right, 'brand')
}

export function compareCategories(
  left?: NormalizedCategory,
  right?: NormalizedCategory,
): ComparisonResult {
  if (!left || !right || left.value === 'unknown' || right.value === 'unknown') {
    return { state: 'unknown', reason: 'category-missing-or-unclassified' }
  }
  if (left.certainty === 'uncertain' || right.certainty === 'uncertain') {
    return { state: 'unknown', reason: 'category-uncertain' }
  }
  return { state: left.value === right.value ? 'match' : 'mismatch' }
}

export function compareQuantities(
  left?: NormalizedQuantity,
  right?: NormalizedQuantity,
): ComparisonResult {
  if (!left || !right) return { state: 'unknown', reason: 'quantity-missing' }
  if (left.certainty === 'uncertain' || right.certainty === 'uncertain') {
    return { state: 'unknown', reason: 'quantity-uncertain' }
  }
  if (left.dimension !== right.dimension) {
    return { state: 'mismatch', reason: 'quantity-dimension-differs' }
  }
  if (
    left.dimension === 'count' &&
    left.countUnit !== right.countUnit
  ) {
    return { state: 'unknown', reason: 'count-units-are-not-equivalent' }
  }

  const leftTotal = left.total.value
  const rightTotal = right.total.value
  const roundingTolerance = left.dimension === 'count'
    ? 0
    : Math.min(
        (left.totalResolution + right.totalResolution) / 2,
        Math.min(leftTotal, rightTotal) * 0.005,
      )
  const state = Math.abs(leftTotal - rightTotal) <= roundingTolerance
    ? 'match'
    : 'mismatch'
  return { state }
}

export function compareIngredients(
  left: NormalizedIngredient[],
  right: NormalizedIngredient[],
): ComparisonResult {
  if (!left.length || !right.length) {
    return { state: 'unknown', reason: 'ingredients-missing' }
  }
  if (hasUncertain(left) || hasUncertain(right)) {
    return { state: 'unknown', reason: 'ingredients-uncertain' }
  }
  return compareSets(
    left.map((ingredient) => ingredient.identity.canonicalName),
    right.map((ingredient) => ingredient.identity.canonicalName),
  )
}

export function compareMaterials(
  left: NormalizedMaterial[],
  right: NormalizedMaterial[],
): ComparisonResult {
  if (!left.length || !right.length) {
    return { state: 'unknown', reason: 'materials-missing' }
  }
  if (hasUncertain(left) || hasUncertain(right)) {
    return { state: 'unknown', reason: 'materials-uncertain' }
  }
  return compareSets(
    left.map((material) => material.value),
    right.map((material) => material.value),
  )
}

export function calculateUnitPrice(product: NormalizedProduct): UnitPriceResult {
  const raw = product.raw
  if (raw.price == null || !Number.isFinite(raw.price) || raw.price < 0) {
    return {
      available: false,
      reason: raw.startingPrice != null ? 'starting-price-only' : 'missing-price',
    }
  }
  if (
    product.priceCertainty === 'uncertain' ||
    raw.provenance?.price?.confidence === 0
  ) {
    return { available: false, reason: 'uncertain-price' }
  }

  const currency = raw.currency?.trim().toUpperCase()
  if (!currency || !isKnownCurrencyCode(currency)) {
    return { available: false, reason: 'unknown-currency' }
  }

  const quantity = product.quantity
  if (!quantity) return { available: false, reason: 'missing-quantity' }
  if (quantity.certainty === 'uncertain') {
    return { available: false, reason: 'uncertain-quantity' }
  }
  if (quantity.total.value <= 0) {
    return { available: false, reason: 'missing-quantity' }
  }

  return {
    available: true,
    amount: raw.price / quantity.total.value,
    currency,
    dimension: quantity.dimension,
    perUnit: quantity.total.unit,
  }
}

export function isKnownCurrencyCode(currency: string): boolean {
  if (!/^[A-Z]{3}$/.test(currency)) return false
  const intl = Intl as typeof Intl & {
    supportedValuesOf?: (key: 'currency') => string[]
  }
  const supported = intl.supportedValuesOf?.('currency')
  if (supported) return supported.includes(currency)

  return fallbackCurrencies.has(currency)
}

function compareTextValues(
  left: NormalizedText | undefined,
  right: NormalizedText | undefined,
  label: string,
): ComparisonResult {
  if (!left || !right || !left.value || !right.value) {
    return { state: 'unknown', reason: `${label}-missing` }
  }
  if (left.certainty === 'uncertain' || right.certainty === 'uncertain') {
    return { state: 'unknown', reason: `${label}-uncertain` }
  }
  return { state: left.value === right.value ? 'match' : 'mismatch' }
}

function compareSets(left: string[], right: string[]): ComparisonResult {
  const leftSet = new Set(left)
  const rightSet = new Set(right)
  if (leftSet.size !== rightSet.size) return { state: 'mismatch' }
  for (const value of leftSet) {
    if (!rightSet.has(value)) return { state: 'mismatch' }
  }
  return { state: 'match' }
}

function hasUncertain(
  values: Array<NormalizedIngredient | NormalizedMaterial>,
): boolean {
  return values.some((value) => value.certainty === 'uncertain')
}
