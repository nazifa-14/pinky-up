import {
  compareBrands,
  compareCategories,
  compareIngredients,
  compareMaterials,
  compareQuantities,
} from './comparison'
import {
  resolveMatchingConfig,
  type MatchingConfigOverrides,
} from './matchingConfig'
import type { NormalizedProduct } from './normalizedTypes'
import type {
  ComparabilityAttribute,
  MatchingMode,
  ProductComparability,
} from './matchingTypes'

export function evaluateComparability(
  original: NormalizedProduct,
  candidate: NormalizedProduct,
  options: {
    mode?: MatchingMode
    config?: MatchingConfigOverrides
  } = {},
): ProductComparability {
  const mode = options.mode || 'same-brand-twin'
  const config = resolveMatchingConfig(options.config).comparability
  const attributes = {
    brand: compareBrands(original.brand, candidate.brand),
    category: compareCategories(original.category, candidate.category),
    quantity: compareQuantities(original.quantity, candidate.quantity),
    ingredients: compareIngredients(original.ingredients, candidate.ingredients),
    materials: compareMaterials(original.materials, candidate.materials),
  } satisfies Record<ComparabilityAttribute, ReturnType<typeof compareBrands>>
  const reasons = Object.entries(attributes).map(([attribute, result]) =>
    `${attribute}-${result.state}${result.reason ? `: ${result.reason}` : ''}`,
  )

  if (
    attributes.category.state === 'mismatch' ||
    attributes.quantity.reason === 'quantity-dimension-differs' ||
    (mode === 'same-brand-twin' && attributes.brand.state === 'mismatch')
  ) {
    return { verdict: 'not-comparable', score: scoreAttributes(attributes, config.weights), attributes, reasons }
  }

  const knownAttributes = Object.values(attributes)
    .filter((result) => result.state !== 'unknown').length
  if (
    attributes.brand.state === 'unknown' ||
    attributes.quantity.state === 'unknown' ||
    knownAttributes < config.minimumKnownAttributes
  ) {
    return {
      verdict: 'not-enough-information',
      score: scoreAttributes(attributes, config.weights),
      attributes,
      reasons: [...reasons, 'insufficient-known-attributes'],
    }
  }

  const score = scoreAttributes(attributes, config.weights)
  const hasNonBrandMismatch = Object.entries(attributes).some(
    ([attribute, result]) =>
      result.state === 'mismatch' &&
      !(attribute === 'brand' && mode === 'cross-brand-equivalent'),
  )
  const hasRequiredMatches =
    attributes.category.state === 'match' &&
    attributes.quantity.state === 'match' &&
    (mode === 'cross-brand-equivalent' || attributes.brand.state === 'match')

  if (
    !hasNonBrandMismatch &&
    hasRequiredMatches &&
    score != null &&
    score >= config.comparableScore
  ) {
    return { verdict: 'comparable', score, attributes, reasons }
  }
  if (score != null && score >= config.partlyComparableScore) {
    return { verdict: 'partly-comparable', score, attributes, reasons }
  }
  return { verdict: 'not-comparable', score, attributes, reasons }
}

function scoreAttributes(
  attributes: Record<ComparabilityAttribute, { state: string }>,
  weights: Record<ComparabilityAttribute, number>,
): number | undefined {
  let totalWeight = 0
  let score = 0
  for (const [attribute, result] of Object.entries(attributes)) {
    if (result.state === 'unknown') continue
    const weight = weights[attribute as ComparabilityAttribute]
    totalWeight += weight
    if (result.state === 'match') score += weight
  }
  return totalWeight ? score / totalWeight : undefined
}
