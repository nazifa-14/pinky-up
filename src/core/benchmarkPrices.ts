import { calculateUnitPrice, isKnownCurrencyCode } from './comparison'
import { normalizeProduct } from './normalizeProduct'
import type {
  EvidenceConflict,
  EvidenceRecord,
  PriceBenchmark,
  PriceObservation,
  PriceUnavailableReason,
  ProductSnapshot,
} from './evidenceTypes'

const defaultStaleAfterMs = 5 * 60 * 1000

export function benchmarkPrices(
  source: ProductSnapshot,
  candidate: ProductSnapshot,
  evidenceRecords: EvidenceRecord[],
  conflicts: EvidenceConflict[],
  reportCreatedAt: string,
  staleAfterMs = defaultStaleAfterMs,
): PriceBenchmark {
  const sourceRaw = source.rawProduct
  const candidateRaw = candidate.rawProduct
  const reasons = new Set<PriceUnavailableReason>()
  const flags = new Set<string>()
  const sourceFreshness = assessFreshness(
    source.capturedAt,
    source.captureTimestampSource === 'product-extraction',
    reportCreatedAt,
    staleAfterMs,
  )
  const candidateFreshness = assessFreshness(
    candidate.capturedAt,
    candidate.captureTimestampSource === 'product-extraction',
    reportCreatedAt,
    staleAfterMs,
  )
  if (sourceFreshness === 'unknown') flags.add('source-capture-time-unavailable')
  if (candidateFreshness === 'unknown') flags.add('candidate-capture-time-unavailable')
  if (sourceFreshness === 'stale-at-report') flags.add('source-price-stale-at-report')
  if (candidateFreshness === 'stale-at-report') flags.add('candidate-price-stale-at-report')

  const hasSourcePriceConflict = hasPriceConflict(source.id, conflicts)
  const hasCandidatePriceConflict = hasPriceConflict(candidate.id, conflicts)
  const sourceHasQuantityConflict = hasQuantityConflict(source)
  const candidateHasQuantityConflict = hasQuantityConflict(candidate)
  const sourceUnitPrice = getUnitPrice(
    source,
    hasSourcePriceConflict,
    sourceHasQuantityConflict,
  )
  const candidateUnitPrice = getUnitPrice(
    candidate,
    hasCandidatePriceConflict,
    candidateHasQuantityConflict,
  )
  if (hasSourcePriceConflict) flags.add('source-price-conflict')
  if (hasCandidatePriceConflict) flags.add('candidate-price-conflict')

  if (sourceRaw.startingPrice != null && sourceRaw.price == null) {
    reasons.add('starting-price-only')
    flags.add('source-starting-price-not-used')
  }
  if (candidateRaw.startingPrice != null && candidateRaw.price == null) {
    reasons.add('starting-price-only')
    flags.add('candidate-starting-price-not-used')
  }

  const sourceValidPrice = validActualPrice(sourceRaw.price) &&
    !hasSourcePriceConflict &&
    source.normalizedProduct.priceCertainty !== 'uncertain'
  const candidateValidPrice = validActualPrice(candidateRaw.price) &&
    !hasCandidatePriceConflict &&
    candidate.normalizedProduct.priceCertainty !== 'uncertain'
  if (!sourceValidPrice || !candidateValidPrice) {
    if (hasSourcePriceConflict || hasCandidatePriceConflict) {
      reasons.add('conflicting-price')
    } else if (
      source.normalizedProduct.priceCertainty === 'uncertain' ||
      candidate.normalizedProduct.priceCertainty === 'uncertain'
    ) {
      reasons.add('uncertain-price')
    } else if (
      sourceRaw.price == null && sourceRaw.startingPrice == null ||
      candidateRaw.price == null && candidateRaw.startingPrice == null
    ) {
      reasons.add('missing-price')
    }
  }

  const sourceCurrency = normalizeCurrency(sourceRaw.currency)
  const candidateCurrency = normalizeCurrency(candidateRaw.currency)
  const currenciesKnown = Boolean(
    sourceCurrency &&
    candidateCurrency &&
    isKnownCurrencyCode(sourceCurrency) &&
    isKnownCurrencyCode(candidateCurrency),
  )
  if (!currenciesKnown) {
    reasons.add('unknown-currency')
    flags.add('currency-code-unverified')
  } else if (sourceCurrency !== candidateCurrency) {
    reasons.add('currency-incompatible')
    flags.add('currency-codes-differ')
  }

  const quantityCompatibility = getQuantityCompatibility(source, candidate)
  if (quantityCompatibility === 'unknown') {
    reasons.add('quantity-unknown')
    flags.add('quantity-compatibility-unknown')
  } else if (quantityCompatibility === 'conflicting') {
    reasons.add('conflicting-quantity')
    flags.add('quantity-source-conflict')
  } else if (quantityCompatibility === 'incompatible') {
    reasons.add('quantity-incompatible')
    flags.add('quantity-dimensions-incompatible')
  }

  const canComparePrices =
    sourceValidPrice &&
    candidateValidPrice &&
    currenciesKnown &&
    sourceCurrency === candidateCurrency &&
    quantityCompatibility === 'compatible'
  let sourceActualPrice: PriceObservation | undefined
  let candidateActualPrice: PriceObservation | undefined
  let actualPriceDifference: PriceBenchmark['actualPriceDifference']
  let unitPriceDifference: PriceBenchmark['unitPriceDifference']

  if (sourceValidPrice && sourceCurrency) {
    sourceActualPrice = {
      amount: sourceRaw.price!,
      currency: sourceCurrency,
      evidenceIds: getPriceEvidenceIds(source.id, evidenceRecords),
    }
  }
  if (candidateValidPrice && candidateCurrency) {
    candidateActualPrice = {
      amount: candidateRaw.price!,
      currency: candidateCurrency,
      evidenceIds: getPriceEvidenceIds(candidate.id, evidenceRecords),
    }
  }

  if (canComparePrices && sourceActualPrice && candidateActualPrice) {
    const signed = roundToPrecision(
      candidateActualPrice.amount - sourceActualPrice.amount,
    )
    actualPriceDifference = {
      signed,
      absolute: roundToPrecision(Math.abs(signed)),
      percentageOfSource: sourceActualPrice.amount
        ? roundToPrecision(signed / sourceActualPrice.amount * 100)
        : undefined,
      percentageUnavailableReason: sourceActualPrice.amount
        ? undefined
        : 'zero-baseline-price',
      currency: sourceCurrency!,
    }
    if (
      sourceUnitPrice.available &&
      candidateUnitPrice.available &&
      sourceUnitPrice.dimension === candidateUnitPrice.dimension
    ) {
      const standard = getStandardQuantity(source)
      const signedUnitDifference = roundToPrecision(
        candidateUnitPrice.amount - sourceUnitPrice.amount,
      )
      const standardizedDifference = roundToPrecision(
        signedUnitDifference * standard.multiplier,
      )
      unitPriceDifference = {
        signed: standardizedDifference,
        absolute: Math.abs(standardizedDifference),
        percentageOfSource: sourceUnitPrice.amount
          ? roundToPrecision(signedUnitDifference / sourceUnitPrice.amount * 100)
          : undefined,
        percentageUnavailableReason: sourceUnitPrice.amount
          ? undefined
          : 'zero-baseline-price',
        currency: sourceCurrency!,
        standardQuantity: standard.quantity,
        standardUnit: standard.unit,
      }
    } else {
      reasons.add('unit-price-unavailable')
    }
  }

  if (
    !sourceRaw.provenance?.price?.confidence &&
    sourceRaw.price != null
  ) flags.add('source-price-confidence-unavailable')
  if (
    !candidateRaw.provenance?.price?.confidence &&
    candidateRaw.price != null
  ) flags.add('candidate-price-confidence-unavailable')

  return {
    status: actualPriceDifference ? 'available' : 'unavailable',
    sourceActualPrice,
    candidateActualPrice,
    actualPriceDifference,
    sourceUnitPrice,
    candidateUnitPrice,
    unitPriceDifference,
    derivedEvidenceIds: [],
    unavailableReasons: [...reasons],
    freshness: {
      source: sourceFreshness,
      candidate: candidateFreshness,
      staleAfterMs,
    },
    dataQualityFlags: [...flags],
  }
}

function roundToPrecision(value: number): number {
  const rounded = Number(value.toFixed(8))
  return Object.is(rounded, -0) ? 0 : rounded
}

function validActualPrice(value: number | undefined): value is number {
  return value != null && Number.isFinite(value) && value >= 0
}

function normalizeCurrency(value: string | undefined): string | undefined {
  return value?.trim().toUpperCase() || undefined
}

function hasPriceConflict(
  snapshotId: string,
  conflicts: EvidenceConflict[],
): boolean {
  return conflicts.some((conflict) =>
    conflict.productSnapshotId === snapshotId &&
    (conflict.attribute === 'price' || conflict.attribute === 'currency'),
  )
}

function getPriceEvidenceIds(
  snapshotId: string,
  evidenceRecords: EvidenceRecord[],
): string[] {
  return evidenceRecords
    .filter((record) =>
      record.productSnapshotId === snapshotId &&
      (record.attribute === 'price' || record.attribute === 'currency'),
    )
    .map(({ id }) => id)
}

function getQuantityCompatibility(
  source: ProductSnapshot,
  candidate: ProductSnapshot,
): 'compatible' | 'incompatible' | 'unknown' | 'conflicting' {
  if (
    hasQuantityConflict(source) ||
    hasQuantityConflict(candidate)
  ) {
    return 'conflicting'
  }
  const sourceQuantity = source.normalizedProduct.quantity
  const candidateQuantity = candidate.normalizedProduct.quantity
  if (
    !sourceQuantity ||
    !candidateQuantity ||
    sourceQuantity.certainty === 'uncertain' ||
    candidateQuantity.certainty === 'uncertain'
  ) {
    return 'unknown'
  }
  if (sourceQuantity.dimension !== candidateQuantity.dimension) {
    return 'incompatible'
  }
  if (
    sourceQuantity.dimension === 'count' &&
    sourceQuantity.countUnit !== candidateQuantity.countUnit
  ) {
    return 'incompatible'
  }
  return 'compatible'
}

function hasQuantityConflict(snapshot: ProductSnapshot): boolean {
  return Boolean(snapshot.rawProduct.conflicts?.some((conflict) =>
    ['size', 'quantity', 'quantityUnit'].includes(conflict.field),
  ))
}

function getUnitPrice(
  snapshot: ProductSnapshot,
  hasPriceConflict: boolean,
  hasQuantityConflict: boolean,
): ReturnType<typeof calculateUnitPrice> {
  if (hasPriceConflict) return { available: false, reason: 'conflicting-price' }
  if (hasQuantityConflict) return { available: false, reason: 'conflicting-quantity' }
  return calculateUnitPrice(normalizeProduct(snapshot.rawProduct))
}

function getStandardQuantity(
  snapshot: ProductSnapshot,
): { quantity: number; multiplier: number; unit: string } {
  const quantity = snapshot.normalizedProduct.quantity!
  if (quantity.dimension === 'mass') {
    return { quantity: 100, multiplier: 100, unit: '100 g' }
  }
  if (quantity.dimension === 'volume') {
    return { quantity: 100, multiplier: 100, unit: '100 ml' }
  }
  const countUnit = quantity.countUnit || 'unit'
  return { quantity: 1, multiplier: 1, unit: `per ${countUnit}` }
}

function assessFreshness(
  capturedAt: string,
  sourceTimestampKnown: boolean,
  reportCreatedAt: string,
  staleAfterMs: number,
): 'current-at-report' | 'stale-at-report' | 'unknown' {
  if (!sourceTimestampKnown) return 'unknown'
  const capturedTime = Date.parse(capturedAt)
  const reportTime = Date.parse(reportCreatedAt)
  if (!Number.isFinite(capturedTime) || !Number.isFinite(reportTime)) return 'unknown'
  const age = reportTime - capturedTime
  if (age < 0) return 'unknown'
  return age > staleAfterMs ? 'stale-at-report' : 'current-at-report'
}

