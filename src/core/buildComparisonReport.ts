import { assessEvidence } from './assessEvidence'
import { benchmarkPrices } from './benchmarkPrices'
import { buildProductEvidence } from './buildProductEvidence'
import { compareEvidenceAttributes } from './compareEvidenceAttributes'
import { compareBrands } from './comparison'
import { evaluateComparability } from './comparability'
import { normalizeProduct } from './normalizeProduct'
import type {
  ComparisonReport,
  DeepReadonly,
  EvidenceBuildContext,
  EvidenceRecord,
  PriceBenchmark,
  ProductSnapshot,
  ReportCandidate,
} from './evidenceTypes'
import type {
  ComparableCandidate,
  ProductMatchingWorkflowResult,
} from './matchingWorkflow'
import type { Product } from './types'

export interface ComparisonReportBuildOptions {
  requestId: string
  createdAt?: string
  sourcePageUrl?: string
  manualCandidate?: Partial<Product>
  createId?: () => string
}

export const comparisonReportSchemaVersion = 1

export function buildComparisonReport(
  sourceProduct: Partial<Product>,
  matchingResult: ProductMatchingWorkflowResult,
  options: ComparisonReportBuildOptions,
): DeepReadonly<ComparisonReport> {
  const createdAt = validTimestamp(options.createdAt) || new Date().toISOString()
  const createId = options.createId || createUniqueId
  const sourceSnapshotId = createId()
  const buildContext: EvidenceBuildContext = { capturedAt: createdAt, createId }
  const sourceEvidence = buildProductEvidence(
    sourceProduct,
    sourceSnapshotId,
    buildContext,
  )
  const snapshots: ProductSnapshot[] = [sourceEvidence.snapshot]
  const evidenceRecords = [...sourceEvidence.evidenceRecords]
  const conflicts = [...sourceEvidence.conflicts]

  const buildCandidates = (
    candidates: ComparableCandidate[],
    manual = false,
  ): ReportCandidate[] => candidates.map((candidate) => {
    const snapshotId = createId()
    const candidateEvidence = buildProductEvidence(
      candidate.product.raw,
      snapshotId,
      buildContext,
    )
    snapshots.push(candidateEvidence.snapshot)
    evidenceRecords.push(...candidateEvidence.evidenceRecords)
    conflicts.push(...candidateEvidence.conflicts)

    const attributeComparisons = compareEvidenceAttributes(
      sourceEvidence.snapshot,
      candidateEvidence.snapshot,
      evidenceRecords,
      conflicts,
    )
    const priceBenchmark = benchmarkPrices(
      sourceEvidence.snapshot,
      candidateEvidence.snapshot,
      evidenceRecords,
      conflicts,
      createdAt,
    )
    const derivedEvidence = buildPriceCalculationEvidence(
      sourceEvidence.snapshot,
      candidateEvidence.snapshot,
      priceBenchmark,
      evidenceRecords,
      createdAt,
      createId,
    )
    evidenceRecords.push(...derivedEvidence)
    priceBenchmark.derivedEvidenceIds = derivedEvidence.map(({ id }) => id)
    const assessment = assessEvidence(
      candidate.comparability,
      attributeComparisons,
      priceBenchmark,
      evidenceRecords,
    )
    const raw = candidate.product.raw
    const reportCandidate: ReportCandidate = {
      id: createId(),
      mode: manual ? 'manual-comparison' : candidate.mode,
      productSnapshotId: snapshotId,
      selectedVariant: {
        asin: raw.asin,
        productUrl: raw.productUrl,
        size: raw.size,
      },
      ...(manual ? {} : {
        match: {
          score: candidate.score,
          classification: candidate.classification,
          label: candidate.label,
          reasons: [...candidate.reasons],
        },
      }),
      comparability: cloneValue(candidate.comparability),
      attributeComparisons,
      priceBenchmark,
      assessment,
    }
    return reportCandidate
  })

  const sameBrandCandidates = buildCandidates(matchingResult.sameBrand)
  const crossBrandCandidates = buildCandidates(matchingResult.crossBrand)
  const manualComparison = options.manualCandidate
    ? buildCandidates([
        createManualCandidate(sourceProduct, options.manualCandidate),
      ], true)[0]
    : undefined
  const matchingModes = matchingResult.crossBrandReason === 'cross-brand-disabled'
    ? ['same-brand-twin' as const]
    : ['same-brand-twin' as const, 'cross-brand-equivalent' as const]
  const sourceUrl = sourceProduct.productUrl
  const report: ComparisonReport = {
    id: createId(),
    schemaVersion: comparisonReportSchemaVersion,
    requestId: options.requestId,
    createdAt,
    sourceProductSnapshotId: sourceSnapshotId,
    productSnapshots: snapshots,
    sameBrandCandidates,
    crossBrandCandidates,
    manualComparison,
    matching: {
      queries: matchingResult.queries.map((query) => ({ ...query })),
      matchingModes,
      sameBrandNoTwinFound: matchingResult.sameBrandNoTwinFound,
      crossBrandNoTwinFound: matchingResult.crossBrandNoTwinFound,
      sameBrandReason: matchingResult.sameBrandReason,
      crossBrandReason: matchingResult.crossBrandReason,
      sourceRetailer: sourceProduct.retailer,
      sourceProductUrl: sourceUrl,
      sourceProductIdentifier: sourceProduct.asin || sourceUrl,
      sourcePageUrl: options.sourcePageUrl,
    },
    discoveryStatus: sameBrandCandidates.length || crossBrandCandidates.length
      ? 'candidates-found'
      : 'no-twin-found',
    missingInformation: getReportMissingInformation(
      sameBrandCandidates,
      crossBrandCandidates,
      matchingResult,
    ),
    limitations: [
      'Retailer search results may be incomplete or temporarily unavailable.',
      'Product attributes reflect the captured page and may change later.',
      'Extraction confidence is not an independently calibrated source-reliability score.',
      ...(manualComparison
        ? ['The manual pair was selected by the user; it is not an automatically discovered match.']
        : []),
    ],
    evidenceRecords,
    conflicts,
  }
  return freezeComparisonReport(report)
}

function createManualCandidate(
  sourceProduct: Partial<Product>,
  candidateProduct: Partial<Product>,
): ComparableCandidate {
  const source = normalizeProduct(sourceProduct)
  const candidate = normalizeProduct(candidateProduct)
  const mode = compareBrands(source.brand, candidate.brand).state === 'mismatch'
    ? 'cross-brand-equivalent'
    : 'same-brand-twin'
  return {
    product: candidate,
    score: 0,
    classification: 'uncertain',
    mode,
    label: 'Manual comparison',
    eligibleForReceipt: false,
    reasons: ['manually-selected-pair'],
    features: {},
    comparability: evaluateComparability(source, candidate, { mode }),
  }
}

function buildPriceCalculationEvidence(
  source: ProductSnapshot,
  candidate: ProductSnapshot,
  benchmark: PriceBenchmark,
  existingEvidence: EvidenceRecord[],
  capturedAt: string,
  createId: () => string,
): EvidenceRecord[] {
  const records: EvidenceRecord[] = []
  const sourceUnitId = appendUnitPriceEvidence(
    source,
    benchmark.sourceUnitPrice,
    existingEvidence,
    records,
    capturedAt,
    createId,
  )
  const candidateUnitId = appendUnitPriceEvidence(
    candidate,
    benchmark.candidateUnitPrice,
    existingEvidence,
    records,
    capturedAt,
    createId,
  )

  if (benchmark.actualPriceDifference) {
    records.push(calculationRecord(
      candidate,
      'priceDifference',
      benchmark.actualPriceDifference,
      [
        ...priceInputEvidenceIds(source, existingEvidence),
        ...priceInputEvidenceIds(candidate, existingEvidence),
      ],
      'actual-price-difference',
      capturedAt,
      createId,
    ))
  }
  if (benchmark.unitPriceDifference && sourceUnitId && candidateUnitId) {
    records.push(calculationRecord(
      candidate,
      'priceDifference',
      benchmark.unitPriceDifference,
      [sourceUnitId, candidateUnitId],
      'unit-price-difference',
      capturedAt,
      createId,
    ))
  }
  return records
}

function appendUnitPriceEvidence(
  snapshot: ProductSnapshot,
  unitPrice: PriceBenchmark['sourceUnitPrice'],
  existingEvidence: EvidenceRecord[],
  records: EvidenceRecord[],
  capturedAt: string,
  createId: () => string,
): string | undefined {
  if (
    !unitPrice.available ||
    snapshot.rawProduct.conflicts?.some((conflict) =>
      ['price', 'currency', 'size', 'quantity', 'quantityUnit']
        .includes(conflict.field),
    )
  ) return undefined
  const record = calculationRecord(
    snapshot,
    'unitPrice',
    unitPrice,
    priceAndQuantityInputEvidenceIds(snapshot, existingEvidence),
    'calculate-unit-price',
    capturedAt,
    createId,
  )
  records.push(record)
  return record.id
}

function calculationRecord(
  snapshot: ProductSnapshot,
  attribute: 'unitPrice' | 'priceDifference',
  value: unknown,
  derivedFromEvidenceIds: string[],
  calculationName: string,
  capturedAt: string,
  createId: () => string,
): EvidenceRecord {
  return {
    id: createId(),
    productSnapshotId: snapshot.id,
    attribute,
    rawValue: cloneValue(value),
    normalizedValue: cloneValue(value),
    source: {
      type: 'calculation',
      retailer: snapshot.rawProduct.retailer,
      url: snapshot.rawProduct.productUrl,
    },
    capturedAt,
    captureTimestampSource: 'report-generation-fallback',
    derivedFromEvidenceIds,
    calculation: { name: calculationName, version: '1' },
    conflictGroupIds: [],
  }
}

function priceAndQuantityInputEvidenceIds(
  snapshot: ProductSnapshot,
  records: EvidenceRecord[],
): string[] {
  return records
    .filter((record) =>
      record.productSnapshotId === snapshot.id &&
      ['price', 'currency', 'size', 'quantity', 'quantityUnit'].includes(record.attribute),
    )
    .map(({ id }) => id)
}

function priceInputEvidenceIds(
  snapshot: ProductSnapshot,
  records: EvidenceRecord[],
): string[] {
  return records
    .filter((record) =>
      record.productSnapshotId === snapshot.id &&
      (record.attribute === 'price' || record.attribute === 'currency'),
    )
    .map(({ id }) => id)
}

function getReportMissingInformation(
  sameBrand: ReportCandidate[],
  crossBrand: ReportCandidate[],
  result: ProductMatchingWorkflowResult,
): string[] {
  if (sameBrand.length || crossBrand.length) {
    return [
      ...sameBrand.flatMap(({ assessment }) => assessment.missingInformation),
      ...crossBrand.flatMap(({ assessment }) => assessment.missingInformation),
    ].filter((value, index, values) => values.indexOf(value) === index)
  }
  const reasons = [result.sameBrandReason, result.crossBrandReason]
    .filter((reason): reason is string => Boolean(reason))
  return [
    'No candidate products were returned for comparison.',
    ...reasons.map((reason) => `Candidate discovery ended with: ${reason.replace(/-/g, ' ')}.`),
  ]
}

export function freezeComparisonReport(
  report: ComparisonReport,
): DeepReadonly<ComparisonReport> {
  return deepFreeze(report)
}

function createUniqueId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID()
  }
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`
}

function validTimestamp(value: string | undefined): string | undefined {
  return value && Number.isFinite(Date.parse(value))
    ? new Date(value).toISOString()
    : undefined
}

function cloneValue<T>(value: T): T {
  if (Array.isArray(value)) return value.map(cloneValue) as T
  if (!value || typeof value !== 'object') return value
  const cloned: Record<string, unknown> = {}
  for (const [key, child] of Object.entries(value)) cloned[key] = cloneValue(child)
  return cloned as T
}

function deepFreeze<T>(value: T): DeepReadonly<T> {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) {
    for (const child of Object.values(value)) deepFreeze(child)
    Object.freeze(value)
  }
  return value as DeepReadonly<T>
}

