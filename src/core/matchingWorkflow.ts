import type { CandidateSearchAdapter } from '../adapters/types'
import { evaluateComparability } from './comparability'
import {
  discoverCandidateProducts,
  rankCandidates,
} from './findCandidates'
import {
  resolveMatchingConfig,
  type MatchingConfigOverrides,
} from './matchingConfig'
import { normalizeProduct } from './normalizeProduct'
import type { Product } from './types'
import type {
  CandidateMatch,
  MatchingMode,
  ProductComparability,
  SearchQuery,
} from './matchingTypes'

export interface ComparableCandidate extends CandidateMatch {
  comparability: ProductComparability
}

export interface ProductMatchingWorkflowResult {
  queries: SearchQuery[]
  sameBrand: ComparableCandidate[]
  crossBrand: ComparableCandidate[]
  sameBrandNoTwinFound: boolean
  crossBrandNoTwinFound: boolean
  sameBrandReason?: string
  crossBrandReason?: string
}

export type MatchingPanelState =
  | { status: 'idle' | 'searching'; requestId: string }
  | {
      status: 'success' | 'empty'
      requestId: string
      result: ProductMatchingWorkflowResult
      reportId?: string
      reportPersistenceError?: string
    }
  | {
      status: 'error'
      requestId: string
      error: { code: string; message: string }
    }

export interface ProductMatchingWorkflowOptions {
  config?: MatchingConfigOverrides
  adapters?: readonly CandidateSearchAdapter[]
  signal?: AbortSignal
  sourcePageUrl?: string
  includeCrossBrand?: boolean
}

export async function runProductMatching(
  product: Partial<Product>,
  options: ProductMatchingWorkflowOptions = {},
): Promise<ProductMatchingWorkflowResult> {
  const source = normalizeProduct(product)
  const config = resolveMatchingConfig(options.config)
  const discovery = await discoverCandidateProducts(source, options)
  const sameBrandMatches = rankCandidates(source, discovery.candidates, {
    mode: 'same-brand-twin',
    config,
  })
  const includeCrossBrand = options.includeCrossBrand !== false
  const crossBrandMatches = includeCrossBrand
    ? rankCandidates(source, discovery.candidates, {
        mode: 'cross-brand-equivalent',
        config: { ...config, crossBrandEnabled: true },
      })
    : undefined

  const sameBrand = addComparability(
    source,
    sameBrandMatches.candidates,
    'same-brand-twin',
    config,
  )
  const crossBrand = crossBrandMatches
    ? addComparability(
        source,
        crossBrandMatches.candidates,
        'cross-brand-equivalent',
        config,
      )
    : []

  return {
    queries: discovery.queries,
    sameBrand,
    crossBrand,
    sameBrandNoTwinFound: sameBrandMatches.noTwinFound,
    crossBrandNoTwinFound: crossBrandMatches?.noTwinFound ?? true,
    sameBrandReason: sameBrandMatches.reason,
    crossBrandReason: crossBrandMatches?.reason || (
      includeCrossBrand ? undefined : 'cross-brand-disabled'
    ),
  }
}

function addComparability(
  source: ReturnType<typeof normalizeProduct>,
  matches: CandidateMatch[],
  mode: MatchingMode,
  config: MatchingConfigOverrides,
): ComparableCandidate[] {
  return matches.map((match) => ({
    ...match,
    comparability: evaluateComparability(source, match.product, {
      mode,
      config,
    }),
  }))
}
