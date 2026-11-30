import type {
  ComparisonResult,
  NormalizedProduct,
  UnitPriceResult,
} from './normalizedTypes'
import type {
  MatchClassification,
  MatchingMode,
  ProductComparability,
  SearchQuery,
} from './matchingTypes'
import type {
  EvidenceFieldName,
  ExtractionSource,
  Product,
  ProductConflict,
  ProductField,
} from './types'

export type EvidenceAttribute = EvidenceFieldName
export type EvidenceComparisonState =
  | ComparisonResult['state']
  | 'conflicting'
  | 'not-applicable'
export type EvidenceMateriality = 'potentially-meaningful' | 'contextual' | 'unknown'
export type EvidenceSourceType = ExtractionSource | 'calculation' | 'unknown'

export interface SourceReliability {
  status: 'unassessed' | 'validated' | 'limited' | 'unreliable'
  score?: number
  policyVersion?: string
  rationale?: string
}

export interface EvidenceRecord {
  id: string
  productSnapshotId: string
  attribute: ProductField | 'unitPrice' | 'priceDifference'
  rawValue: unknown
  normalizedValue?: unknown
  source: {
    type: EvidenceSourceType
    retailer?: string
    url?: string
    locator?: string
  }
  extractionConfidence?: number
  sourceReliability?: SourceReliability
  capturedAt: string
  captureTimestampSource: 'product-extraction' | 'report-generation-fallback'
  derivedFromEvidenceIds: string[]
  calculation?: {
    name: string
    version: string
  }
  conflictGroupIds: string[]
}

export interface EvidenceConflict {
  id: string
  productSnapshotId: string
  attribute: ProductField
  selectedEvidenceId: string
  alternativeEvidenceIds: string[]
  observationEvidenceIds: string[]
}

export type NormalizedProductSnapshot = Omit<NormalizedProduct, 'raw'>

export interface ProductSnapshot {
  id: string
  capturedAt: string
  captureTimestampSource: 'product-extraction' | 'report-generation-fallback'
  rawProduct: Readonly<Partial<Product>>
  normalizedProduct: NormalizedProductSnapshot
  evidenceRecordIds: string[]
  conflictIds: string[]
}

export interface EvidenceLinkedComparison {
  attribute: EvidenceAttribute
  state: EvidenceComparisonState
  sourceEvidenceIds: string[]
  candidateEvidenceIds: string[]
  reason?: string
  materiality: EvidenceMateriality
}

export interface PriceObservation {
  amount: number
  currency: string
  evidenceIds: string[]
}

export type PriceUnavailableReason =
  | 'missing-price'
  | 'starting-price-only'
  | 'uncertain-price'
  | 'conflicting-price'
  | 'unknown-currency'
  | 'currency-incompatible'
  | 'quantity-unknown'
  | 'quantity-incompatible'
  | 'conflicting-quantity'
  | 'unit-price-unavailable'
  | 'zero-baseline-price'

export interface PriceBenchmark {
  status: 'available' | 'unavailable'
  sourceActualPrice?: PriceObservation
  candidateActualPrice?: PriceObservation
  actualPriceDifference?: {
    signed: number
    absolute: number
    percentageOfSource?: number
    percentageUnavailableReason?: 'zero-baseline-price'
    currency: string
  }
  sourceUnitPrice: UnitPriceResult
  candidateUnitPrice: UnitPriceResult
  unitPriceDifference?: {
    signed: number
    absolute: number
    percentageOfSource?: number
    percentageUnavailableReason?: 'zero-baseline-price'
    currency: string
    standardQuantity: number
    standardUnit: string
  }
  derivedEvidenceIds: string[]
  unavailableReasons: PriceUnavailableReason[]
  freshness: {
    source: 'current-at-report' | 'stale-at-report' | 'unknown'
    candidate: 'current-at-report' | 'stale-at-report' | 'unknown'
    staleAfterMs: number
  }
  dataQualityFlags: string[]
}

export type EvidenceAssessmentVerdict =
  | 'evidence-supports'
  | 'insufficient-evidence'
  | 'no-supporting-difference-found'

export interface EvidenceAssessment {
  verdict: EvidenceAssessmentVerdict
  explanation: string
  supportingEvidenceIds: string[]
  relevantDifferences: EvidenceAttribute[]
  missingInformation: string[]
  limitations: string[]
}

export interface ReportCandidate {
  id: string
  mode: MatchingMode | 'manual-comparison'
  productSnapshotId: string
  selectedVariant?: {
    asin?: string
    productUrl?: string
    size?: string
  }
  match?: {
    score: number
    classification: MatchClassification
    label: string
    reasons: string[]
  }
  comparability: ProductComparability
  attributeComparisons: EvidenceLinkedComparison[]
  priceBenchmark: PriceBenchmark
  assessment: EvidenceAssessment
}

export interface ComparisonReport {
  id: string
  schemaVersion: number
  requestId: string
  createdAt: string
  sourceProductSnapshotId: string
  productSnapshots: ProductSnapshot[]
  sameBrandCandidates: ReportCandidate[]
  crossBrandCandidates: ReportCandidate[]
  manualComparison?: ReportCandidate
  matching: {
    queries: SearchQuery[]
    matchingModes: MatchingMode[]
    sameBrandNoTwinFound: boolean
    crossBrandNoTwinFound: boolean
    sameBrandReason?: string
    crossBrandReason?: string
    sourceRetailer?: string
    sourceProductUrl?: string
    sourceProductIdentifier?: string
    sourcePageUrl?: string
  }
  discoveryStatus: 'candidates-found' | 'no-twin-found'
  missingInformation: string[]
  limitations: string[]
  evidenceRecords: EvidenceRecord[]
  conflicts: EvidenceConflict[]
}

export interface ReportHistoryEntry {
  id: string
  requestId: string
  createdAt: string
  sourceProductTitle?: string
  sourceProductIdentifier?: string
  discoveryStatus: ComparisonReport['discoveryStatus']
  sameBrandCandidateCount: number
  crossBrandCandidateCount: number
}

export type DeepReadonly<T> =
  T extends (...args: never[]) => unknown ? T
    : T extends readonly (infer U)[] ? readonly DeepReadonly<U>[]
      : T extends object ? { readonly [K in keyof T]: DeepReadonly<T[K]> }
        : T

export interface EvidenceObservation {
  value: unknown
  source: EvidenceSourceType
  confidence?: number
  locator?: string
}

export interface EvidenceBuildContext {
  capturedAt: string
  createId: () => string
}

export interface ProductEvidenceBuildResult {
  snapshot: ProductSnapshot
  evidenceRecords: EvidenceRecord[]
  conflicts: EvidenceConflict[]
}

export type ProductConflictInput = ProductConflict

