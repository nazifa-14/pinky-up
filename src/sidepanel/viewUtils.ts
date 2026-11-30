import type {
  ComparisonReport,
  DeepReadonly,
  PriceBenchmark,
  ProductSnapshot,
  ReportCandidate,
} from '../core/evidenceTypes'
import type { Product } from '../core/types'

export function getSourceSnapshot(
  report: DeepReadonly<ComparisonReport> | undefined,
): DeepReadonly<ProductSnapshot> | undefined {
  if (!report) return undefined
  return report.productSnapshots.find(
    ({ id }) => id === report.sourceProductSnapshotId,
  )
}

export function getCandidateSnapshot(
  report: DeepReadonly<ComparisonReport>,
  candidate: DeepReadonly<ReportCandidate>,
): DeepReadonly<ProductSnapshot> | undefined {
  return report.productSnapshots.find(
    ({ id }) => id === candidate.productSnapshotId,
  )
}

export function formatPrice(
  amount: number | undefined,
  currency: string | undefined,
): string {
  if (amount == null || !Number.isFinite(amount)) return 'Price unavailable'
  if (currency && /^[A-Z]{3}$/.test(currency)) {
    try {
      return new Intl.NumberFormat(undefined, {
        style: 'currency',
        currency,
      }).format(amount)
    } catch {
      return `${currency} ${formatDecimalAmount(amount)}`
    }
  }
  if (currency && /^[€£₹₩₽₺₫¥$]+$/.test(currency)) {
    return `${currency}${formatDecimalAmount(amount)} · currency unconfirmed`
  }
  return `${formatDecimalAmount(amount)} · currency unavailable`
}

export function formatObservedProductPrice(
  product: DeepReadonly<Partial<Product>> | undefined,
): string {
  if (product?.price != null) return formatPrice(product.price, product.currency)
  if (product?.startingPrice != null) {
    return `From ${formatPrice(product.startingPrice, product.startingCurrency)}`
  }
  return 'Price unavailable'
}

export function formatPercent(value: number): string {
  return new Intl.NumberFormat(undefined, {
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
  }).format(value)
}

export function formatSignedPercent(value: number): string {
  return `${value > 0 ? '+' : ''}${formatPercent(value)}`
}

export function describePriceComparison(
  benchmark: DeepReadonly<PriceBenchmark>,
): { status: 'available' | 'limited' | 'unavailable'; message: string } {
  if (benchmark.actualPriceDifference) {
    const hasQualityWarning = benchmark.dataQualityFlags.some((flag) =>
      flag.includes('stale') ||
      flag.includes('confidence-unavailable') ||
      flag.includes('capture-time-unavailable'),
    )
    return {
      status: hasQualityWarning ? 'limited' : 'available',
      message: hasQualityWarning
        ? 'A price difference is available, but one or more captured prices may be old or have limited source confidence. Check the original listings.'
        : 'Actual product prices use the same currency and compatible package quantities.',
    }
  }
  const messages: Record<string, string> = {
    'missing-price': 'An actual product price is missing from one or both listings.',
    'starting-price-only': 'A “from” price is not the selected product’s actual price, so it is not compared.',
    'uncertain-price': 'A product price could not be confirmed.',
    'conflicting-price': 'The available price sources disagree.',
    'unknown-currency': 'The currency could not be confirmed.',
    'currency-incompatible': 'The listings use different currencies. PinkyUp does not convert them.',
    'quantity-unknown': 'A package size is missing, so a like-for-like comparison is not possible.',
    'quantity-incompatible': 'The package sizes use different kinds of units and cannot be compared.',
    'conflicting-quantity': 'The available package-size information disagrees.',
    'unit-price-unavailable': 'A unit-price comparison is unavailable for these listings.',
    'zero-baseline-price': 'A percentage difference is unavailable because the original price is zero.',
  }
  const message = benchmark.unavailableReasons
    .map((value) => messages[value])
    .find(Boolean)
  return {
    status: 'unavailable',
    message: message ||
      'The available price and package-size details are not enough for a reliable comparison.',
  }
}

function formatDecimalAmount(amount: number): string {
  return new Intl.NumberFormat(undefined, {
    maximumFractionDigits: 2,
  }).format(amount)
}

export function formatProductQuantity(
  product: DeepReadonly<Partial<Product>> | undefined,
  snapshot?: DeepReadonly<ProductSnapshot>,
): string {
  const quantity = snapshot?.normalizedProduct.quantity
  if (!quantity) return product?.size || 'Quantity unavailable'
  if (quantity.certainty === 'uncertain') {
    return quantity.original.size || product?.size || 'Quantity unclear'
  }
  const originalQuantity = formatOriginalQuantity(
    quantity.original.size || product?.size,
    quantity.packCount,
  )
  if (originalQuantity) return originalQuantity
  const individual = formatMeasure(quantity.individual.value, quantity.individual.unit)
  const total = formatMeasure(quantity.total.value, quantity.total.unit)
  if (quantity.packCount > 1) {
    return `${individual} per unit · pack of ${quantity.packCount} · ${total} total`
  }
  return `${product?.size || individual} · ${total} total`
}

function formatOriginalQuantity(
  original: string | undefined,
  packCount: number,
): string | undefined {
  if (!original) return undefined
  const match = /(\d+(?:[.,]\d+)?)\s*(fl\s*\.?\s*oz|millilit(?:er|re)s?|ml|lit(?:er|re)s?|l|kilograms?|kg|grams?|g|ounces?|oz|tablets?|capsules?|pieces?|pcs?|units?|count|ct)\b/i.exec(original)
  if (!match) return undefined
  const amount = Number(match[1].replace(',', '.'))
  if (!Number.isFinite(amount) || amount <= 0) return undefined
  const unit = match[2].replace(/\s+/g, ' ').toLowerCase()
  const individual = `${formatMeasure(amount, unit)}`
  if (packCount > 1) {
    return `${individual} per unit · pack of ${packCount} · ${formatMeasure(amount * packCount, unit)} total`
  }
  return `${individual} · ${formatMeasure(amount, unit)} total`
}

export function formatMeasure(value: number, unit: string): string {
  const rounded = Number(value.toFixed(value < 10 ? 2 : 1))
  return `${rounded} ${unit}`
}

export function formatLabel(value: string): string {
  return value
    .replace(/-/g, ' ')
    .replace(/^\w/, (letter) => letter.toUpperCase())
}

export function formatSourceType(value: string): string {
  const names: Record<string, string> = {
    jsonld: 'Structured product data',
    meta: 'Product metadata',
    dom: 'Product page',
    adapter: 'Retailer adapter',
    calculation: 'Calculated from captured values',
    unknown: 'Source unavailable',
  }
  return names[value] || formatLabel(value)
}

export function formatTimestamp(value: string): string {
  const timestamp = Date.parse(value)
  return Number.isFinite(timestamp)
    ? new Date(timestamp).toLocaleString()
    : 'timestamp unavailable'
}

export function selectedReportCandidate(
  report: DeepReadonly<ComparisonReport> | undefined,
  candidateId?: string,
): DeepReadonly<ReportCandidate> | undefined {
  if (!report) return undefined
  const candidates = [
    ...report.sameBrandCandidates,
    ...report.crossBrandCandidates,
    ...(report.manualComparison ? [report.manualComparison] : []),
  ]
  return candidates.find(({ id }) => id === candidateId) ||
    report.manualComparison ||
    report.sameBrandCandidates[0] ||
    report.crossBrandCandidates[0]
}
