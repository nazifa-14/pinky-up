import Fuse from 'fuse.js'
import type {
  CandidateSearchAdapter,
  CandidateSearchContext,
} from '../adapters/types'
import { CandidateSearchError } from '../adapters/types'
import { getCandidateSearchAdaptersForUrl } from '../adapters/registry'
import {
  compareBrands,
  compareCategories,
  isKnownCurrencyCode,
} from './comparison'
import {
  resolveMatchingConfig,
  type MatchingConfigOverrides,
} from './matchingConfig'
import { normalizeProduct } from './normalizeProduct'
import type { NormalizedProduct } from './normalizedTypes'
import type { Product } from './types'
import { neutralizeGenderTerms } from './genderDetection'
import { generateSearchQueries } from './searchQuery'
import type {
  CandidateMatch,
  CandidateMatchingResult,
  MatchingFeature,
  MatchingMode,
} from './matchingTypes'

export interface FindCandidatesOptions {
  mode?: MatchingMode
  config?: MatchingConfigOverrides
  adapters?: readonly CandidateSearchAdapter[]
  signal?: AbortSignal
  sourcePageUrl?: string
}

export interface CandidateDiscoveryResult {
  queries: ReturnType<typeof generateSearchQueries>
  candidates: Partial<Product>[]
}

export async function discoverCandidateProducts(
  source: NormalizedProduct,
  options: Pick<FindCandidatesOptions, 'adapters' | 'signal' | 'sourcePageUrl'> = {},
): Promise<CandidateDiscoveryResult> {
  const queries = generateSearchQueries(source)
  const productUrl = source.raw.productUrl || options.sourcePageUrl
  const adapters = options.adapters ||
    getCandidateSearchAdaptersForUrl(productUrl)
  if (queries.length && !adapters.length) {
    throw new CandidateSearchError(
      'unsupported',
      'PinkyUp does not have a candidate search adapter for this retailer yet.',
    )
  }
  const context: CandidateSearchContext = {
    productUrl,
    brand: source.raw.brand,
  }
  const candidates: Partial<Product>[] = []
  for (const adapter of adapters) {
    for (const query of queries) {
      if (options.signal?.aborted) {
        throw options.signal.reason || new DOMException(
          'Candidate discovery was cancelled',
          'AbortError',
        )
      }
      candidates.push(
        ...(await adapter.searchProducts(query.value, context, options.signal)),
      )
    }
  }
  const uniqueCandidates = deduplicateCandidates(candidates)
  return {
    queries,
    candidates: uniqueCandidates.filter((candidate) =>
      !isSourceProduct(source.raw, candidate),
    ),
  }
}

export function rankCandidates(
  source: NormalizedProduct,
  candidates: readonly Partial<Product>[],
  options: Pick<FindCandidatesOptions, 'mode' | 'config'> = {},
): CandidateMatchingResult {
  const config = resolveMatchingConfig(options.config)
  const mode = options.mode || config.defaultMode
  const baseResult = {
    mode,
    queries: [],
    candidates: [],
    rejected: [],
  } satisfies Omit<CandidateMatchingResult, 'noTwinFound' | 'reason'>

  if (mode === 'cross-brand-equivalent' && !config.crossBrandEnabled) {
    return { ...baseResult, noTwinFound: true, reason: 'cross-brand-disabled' }
  }
  const distinctCandidates = candidates.filter((candidate) =>
    !isSourceProduct(source.raw, candidate),
  )
  if (!distinctCandidates.length) {
    return { ...baseResult, noTwinFound: true, reason: 'no-candidates' }
  }

  const normalizedCandidates = distinctCandidates.map((candidate) =>
    normalizeProduct(candidate),
  )
  const ranked: CandidateMatch[] = []
  const rejected: CandidateMatch[] = []
  const prepared = normalizedCandidates.map((product, index) => ({
    product,
    index,
    hardFilterReasons: getHardFilterReasons(source, product, mode, config),
  }))
  const eligible = prepared.filter((entry) => {
    if (!entry.hardFilterReasons.length) return true
    rejected.push({
      product: entry.product,
      score: 0,
      classification: 'not-a-match',
      mode,
      label: mode === 'cross-brand-equivalent'
        ? 'Cross-brand equivalent'
        : 'Same-brand twin',
      eligibleForReceipt: mode === 'same-brand-twin',
      reasons: entry.hardFilterReasons,
      features: {},
    })
    return false
  })

  const sourceTitle = source.title?.certainty === 'known'
    ? neutralizeGenderTerms(source.title.value)
    : ''
  const fuseRows = eligible.flatMap(({ product, index }) =>
    product.title?.certainty === 'known'
      ? [{
          index,
          title: neutralizeGenderTerms(product.title.value),
        }]
      : [],
  )
  const fuseScores = new Map<number, number>()
  if (sourceTitle && fuseRows.length) {
    const fuse = new Fuse(fuseRows, {
      keys: ['title'],
      includeScore: true,
      ignoreLocation: true,
      ignoreFieldNorm: true,
      threshold: 1,
    })
    for (const result of fuse.search(sourceTitle)) {
      fuseScores.set(result.item.index, 1 - (result.score ?? 1))
    }
  }

  eligible.forEach(({ product: candidate, index }) => {
    const features: Partial<Record<MatchingFeature, number>> = {}
    const reasons: string[] = []
    const brandWeight = mode === 'cross-brand-equivalent'
      ? config.crossBrandBrandWeight
      : config.weights.brand

    if (source.brand && candidate.brand) {
      features.brand = mode === 'same-brand-twin'
        ? 1
        : tokenSimilarity(source.brand.value, candidate.brand.value)
      reasons.push(
        mode === 'same-brand-twin'
          ? 'brand-matches'
          : `cross-brand-similarity-${features.brand.toFixed(2)}`,
      )
    }

    if (sourceTitle && candidate.title?.certainty === 'known') {
      const tokenScore = tokenSimilarity(sourceTitle, neutralizeGenderTerms(candidate.title.value))
      const fuseScore = fuseScores.get(index) ?? 0
      features.title = (tokenScore + fuseScore) / 2
      reasons.push(`title-similarity-${features.title.toFixed(2)}`)
    }

    if (
      source.category.value !== 'unknown' &&
      candidate.category.value !== 'unknown' &&
      source.category.certainty === 'known' &&
      candidate.category.certainty === 'known'
    ) {
      features.category = 1
      reasons.push('category-matches')
    }

    const quantityScore = getQuantityScore(source, candidate, config)
    if (quantityScore != null) {
      features.quantity = quantityScore
      reasons.push(`quantity-similarity-${quantityScore.toFixed(2)}`)
    }

    const ingredientComparison = compareSetFeature(
      source.ingredients,
      candidate.ingredients,
      (left, right) => left.identity.canonicalName === right.identity.canonicalName,
    )
    if (ingredientComparison != null) {
      features.ingredients = ingredientComparison
      reasons.push(`ingredients-${ingredientComparison ? 'match' : 'differ'}`)
    }

    const materialComparison = compareSetFeature(
      source.materials,
      candidate.materials,
      (left, right) => left.value === right.value,
    )
    if (materialComparison != null) {
      features.materials = materialComparison
      reasons.push(`materials-${materialComparison ? 'match' : 'differ'}`)
    }

    const weightedFeatures = Object.entries(features) as [MatchingFeature, number][]
    let totalWeight = 0
    let weightedScore = 0
    for (const [feature, value] of weightedFeatures) {
      const weight = feature === 'brand'
        ? brandWeight
        : config.weights[feature]
      totalWeight += weight
      weightedScore += weight * value
    }
    const score = totalWeight > 0 ? weightedScore / totalWeight : 0
    const evidenceCount = weightedFeatures.filter(([, value]) => value >= 0).length
    const classification = features.title == null
      ? score < config.minimumMatchScore
        ? 'not-a-match'
        : 'uncertain'
      : classifyScore(score, evidenceCount, config)
    const match: CandidateMatch = {
      product: candidate,
      score,
      classification,
      mode,
      label: mode === 'cross-brand-equivalent'
        ? 'Cross-brand equivalent'
        : 'Same-brand twin',
      eligibleForReceipt: mode === 'same-brand-twin',
      reasons,
      features,
    }

    if (classification === 'not-a-match') {
      rejected.push(match)
    } else {
      ranked.push(match)
    }
  })

  ranked.sort((left, right) => right.score - left.score)
  const selected = ranked.slice(0, config.candidateTopK)
  if (selected.length > 1) {
    const topScore = selected[0].score
    for (const candidate of selected) {
      if (topScore - candidate.score <= config.nearTieThreshold) {
        candidate.reasons.push('within-near-tie-threshold')
      }
    }
  }

  const noTwinFound = selected.length === 0
  const reason = noTwinFound
    ? ranked.length === 0 && rejected.some((item) =>
        Object.keys(item.features).length === 0,
      )
      ? 'hard-filters'
      : rejected.length
        ? 'below-minimum-score'
        : 'no-candidates'
    : undefined
  return {
    mode,
    queries: [],
    candidates: selected,
    rejected,
    noTwinFound,
    reason,
  }
}

export async function findCandidates(
  source: NormalizedProduct,
  options: FindCandidatesOptions = {},
): Promise<CandidateMatchingResult> {
  const config = resolveMatchingConfig(options.config)
  const mode = options.mode || config.defaultMode
  const queries = generateSearchQueries(source)
  if (mode === 'cross-brand-equivalent' && !config.crossBrandEnabled) {
    return {
      mode,
      queries,
      candidates: [],
      rejected: [],
      noTwinFound: true,
      reason: 'cross-brand-disabled',
    }
  }
  const discovery = await discoverCandidateProducts(source, options)
  const result = rankCandidates(source, discovery.candidates, { mode, config })
  return { ...result, queries: discovery.queries }
}

function getHardFilterReasons(
  source: NormalizedProduct,
  candidate: NormalizedProduct,
  mode: MatchingMode,
  config: ReturnType<typeof resolveMatchingConfig>,
): string[] {
  const reasons: string[] = []
  const brandState = compareBrands(source.brand, candidate.brand).state
  if (brandState === 'unknown') {
    reasons.push('brand-unknown')
  } else if (mode === 'same-brand-twin' && brandState === 'mismatch') {
    reasons.push('brand-mismatch')
  } else if (
    mode === 'cross-brand-equivalent' &&
    brandState === 'match'
  ) {
    reasons.push('brand-is-not-cross-brand')
  }

  const categoryState = compareCategories(source.category, candidate.category).state
  if (categoryState === 'mismatch') reasons.push('category-mismatch')
  if (
    mode === 'cross-brand-equivalent' &&
    (categoryState === 'unknown' || source.category.value === 'unknown' ||
      candidate.category.value === 'unknown')
  ) {
    reasons.push('category-unknown')
  }

  const leftQuantity = source.quantity
  const rightQuantity = candidate.quantity
  const hasReliableQuantities =
    leftQuantity?.certainty === 'known' &&
    rightQuantity?.certainty === 'known'
  if (!hasReliableQuantities) {
    if (mode === 'cross-brand-equivalent') reasons.push('quantity-unknown')
  } else if (leftQuantity.dimension !== rightQuantity.dimension) {
    reasons.push('quantity-dimension-mismatch')
  } else if (
    leftQuantity.dimension === 'count' &&
    leftQuantity.countUnit !== rightQuantity.countUnit
  ) {
    reasons.push('count-unit-mismatch')
  } else if (
    !Number.isFinite(leftQuantity.total.value) ||
    !Number.isFinite(rightQuantity.total.value) ||
    leftQuantity.total.value <= 0 ||
    rightQuantity.total.value <= 0
  ) {
    reasons.push('quantity-invalid')
  } else {
    const ratio = rightQuantity.total.value / leftQuantity.total.value
    if (
      ratio < config.minimumQuantityRatio ||
      ratio > config.maximumQuantityRatio
    ) {
      reasons.push(
        `quantity-ratio-${ratio.toFixed(2)}-outside-configured-limits`,
      )
    }
  }

  const leftCurrency = source.raw.provenance?.currency?.confidence === 0
    ? undefined
    : knownCurrency(source.raw.currency)
  const rightCurrency = candidate.raw.provenance?.currency?.confidence === 0
    ? undefined
    : knownCurrency(candidate.raw.currency)
  if (leftCurrency && rightCurrency && leftCurrency !== rightCurrency) {
    reasons.push('currency-mismatch')
  }
  return reasons
}

function getQuantityScore(
  source: NormalizedProduct,
  candidate: NormalizedProduct,
  config: ReturnType<typeof resolveMatchingConfig>,
): number | undefined {
  const left = source.quantity
  const right = candidate.quantity
  if (
    !left || !right ||
    left.certainty === 'uncertain' ||
    right.certainty === 'uncertain' ||
    left.dimension !== right.dimension ||
    (left.dimension === 'count' && left.countUnit !== right.countUnit)
  ) {
    return undefined
  }
  const ratio = right.total.value / left.total.value
  if (!Number.isFinite(ratio) || ratio <= 0) return undefined
  const extent = Math.max(
    Math.abs(Math.log(config.minimumQuantityRatio)),
    Math.abs(Math.log(config.maximumQuantityRatio)),
  )
  return Math.max(0, 1 - Math.abs(Math.log(ratio)) / extent)
}

function compareSetFeature<T extends { certainty: string }>(
  left: T[],
  right: T[],
  equal: (leftValue: T, rightValue: T) => boolean,
): number | undefined {
  if (
    !left.length || !right.length ||
    left.some((item) => item.certainty === 'uncertain') ||
    right.some((item) => item.certainty === 'uncertain')
  ) {
    return undefined
  }
  const sameSize = left.length === right.length
  const allFound = left.every((leftItem) =>
    right.some((rightItem) => equal(leftItem, rightItem)),
  )
  return sameSize && allFound ? 1 : 0
}

function classifyScore(
  score: number,
  evidenceCount: number,
  config: ReturnType<typeof resolveMatchingConfig>,
): CandidateMatch['classification'] {
  if (score < config.minimumMatchScore) return 'not-a-match'
  if (evidenceCount < config.minimumMatchEvidence) return 'uncertain'
  if (score >= config.strongScore) return 'strong'
  if (score >= config.partialScore) return 'partial'
  return 'uncertain'
}

function tokenSimilarity(left: string, right: string): number {
  const leftTokens = new Set(left.match(/[\p{L}\p{N}%+]+/gu) || [])
  const rightTokens = new Set(right.match(/[\p{L}\p{N}%+]+/gu) || [])
  if (!leftTokens.size || !rightTokens.size) return 0
  const intersection = [...leftTokens].filter((token) => rightTokens.has(token)).length
  return intersection / new Set([...leftTokens, ...rightTokens]).size
}

function knownCurrency(currency?: string): string | undefined {
  const normalized = currency?.trim().toUpperCase()
  return normalized && isKnownCurrencyCode(normalized) ? normalized : undefined
}

function deduplicateCandidates(
  candidates: readonly Partial<Product>[],
): Partial<Product>[] {
  const seen = new Set<string>()
  const result: Partial<Product>[] = []
  for (const candidate of candidates) {
    const identity = candidate.asin
      ? `${candidate.retailer || ''}:asin:${candidate.asin}`.toLowerCase()
      : candidate.productUrl
        ? `url:${candidate.productUrl.toLowerCase()}`
        : candidate.title && candidate.brand
          ? `${candidate.retailer || ''}:${candidate.brand}:${candidate.title}:${candidate.size || ''}`
            .toLowerCase()
          : undefined
    if (identity && seen.has(identity)) continue
    if (identity) seen.add(identity)
    result.push(candidate)
  }
  return result
}

function isSourceProduct(
  source: Readonly<Partial<Product>>,
  candidate: Partial<Product>,
): boolean {
  const sourceIdentifiers = getProductIdentifiers(source)
  const candidateIdentifiers = getProductIdentifiers(candidate)
  for (const identifier of sourceIdentifiers) {
    if (candidateIdentifiers.has(identifier)) return true
  }

  const sourceUrl = normalizeProductUrl(source.productUrl)
  const candidateUrl = normalizeProductUrl(candidate.productUrl)
  return Boolean(sourceUrl && candidateUrl && sourceUrl === candidateUrl)
}

function getProductIdentifiers(
  product: Readonly<Partial<Product>>,
): Set<string> {
  const identifiers = new Set<string>()
  const explicitIdentifier = product.asin?.trim()
  if (explicitIdentifier) identifiers.add(explicitIdentifier.toUpperCase())
  if (product.productUrl) {
    try {
      const url = new URL(product.productUrl)
      if (
        url.hostname === 'amazon.com' ||
        url.hostname.endsWith('.amazon.com')
      ) {
        const asin = url.pathname.match(/\/(?:dp|gp\/product)\/([a-z0-9]{10})(?:\/|$)/i)?.[1]
        if (asin) identifiers.add(asin.toUpperCase())
      }
    } catch {
      return identifiers
    }
  }
  return identifiers
}

function normalizeProductUrl(value?: string): string | undefined {
  if (!value) return undefined
  try {
    const url = new URL(value)
    const hostname = url.hostname.toLowerCase().replace(/^www\./, '')
    const asin = getAmazonAsin(url)
    if (asin && (hostname === 'amazon.com' || hostname.endsWith('.amazon.com'))) {
      return `amazon.com/dp/${asin}`
    }

    const pathname = url.pathname.replace(/\/{2,}/g, '/').replace(/\/+$/, '') || '/'
    const retainedParams = Array.from(url.searchParams.entries())
      .filter(([name]) => !isTrackingParameter(name))
      .sort(([leftName, leftValue], [rightName, rightValue]) =>
        leftName.localeCompare(rightName) || leftValue.localeCompare(rightValue),
      )
    const search = new URLSearchParams(retainedParams).toString()
    const port = url.port ? `:${url.port}` : ''
    return `${hostname}${port}${pathname}${search ? `?${search}` : ''}`
  } catch {
    return undefined
  }
}

function getAmazonAsin(url: URL): string | undefined {
  if (
    url.hostname !== 'amazon.com' &&
    !url.hostname.endsWith('.amazon.com')
  ) {
    return undefined
  }
  return url.pathname.match(/\/(?:dp|gp\/product)\/([a-z0-9]{10})(?:\/|$)/i)?.[1]
    ?.toUpperCase()
}

function isTrackingParameter(name: string): boolean {
  return /^utm_/i.test(name) || /^(?:ref(?:_.+)?|pd_.+|pf_.+|dib_.+|qid|sr|tag|linkcode|camp|creative|gclid|fbclid|msclkid|sprefix|crid)$/i
    .test(name)
}
