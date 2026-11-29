import type {
  ComparisonResult,
  NormalizedProduct,
} from './normalizedTypes'

export type MatchingMode = 'same-brand-twin' | 'cross-brand-equivalent'
export type MatchClassification =
  | 'strong'
  | 'partial'
  | 'uncertain'
  | 'not-a-match'
export type QueryKind = 'original' | 'neutral' | 'gender-flipped'
export type ComparabilityVerdict =
  | 'comparable'
  | 'partly-comparable'
  | 'not-comparable'
  | 'not-enough-information'
export type ComparabilityAttribute =
  | 'brand'
  | 'category'
  | 'quantity'
  | 'ingredients'
  | 'materials'

export interface SearchQuery {
  value: string
  kind: QueryKind
}

export interface CandidateMatch {
  product: NormalizedProduct
  score: number
  classification: MatchClassification
  mode: MatchingMode
  label: string
  eligibleForReceipt: boolean
  reasons: string[]
  features: Partial<Record<MatchingFeature, number>>
}

export type MatchingFeature =
  | 'brand'
  | 'title'
  | 'category'
  | 'quantity'
  | 'ingredients'
  | 'materials'

export interface CandidateMatchingResult {
  mode: MatchingMode
  queries: SearchQuery[]
  candidates: CandidateMatch[]
  rejected: CandidateMatch[]
  noTwinFound: boolean
  reason?:
    | 'cross-brand-disabled'
    | 'no-candidates'
    | 'hard-filters'
    | 'below-minimum-score'
}

export interface ProductComparability {
  verdict: ComparabilityVerdict
  score?: number
  attributes: Partial<Record<ComparabilityAttribute, ComparisonResult>>
  reasons: string[]
}