import type { MatchingMode, MatchingFeature } from './matchingTypes'

export interface ComparabilityConfiguration {
  weights: Record<'brand' | 'category' | 'quantity' | 'ingredients' | 'materials', number>
  minimumKnownAttributes: number
  comparableScore: number
  partlyComparableScore: number
}

export interface MatchingConfiguration {
  defaultMode: MatchingMode
  crossBrandEnabled: boolean
  weights: Record<MatchingFeature, number>
  crossBrandBrandWeight: number
  minimumMatchScore: number
  partialScore: number
  strongScore: number
  minimumMatchEvidence: number
  minimumQuantityRatio: number
  maximumQuantityRatio: number
  nearTieThreshold: number
  candidateTopK: number
  comparability: ComparabilityConfiguration
}

export const defaultMatchingConfig: MatchingConfiguration = {
  defaultMode: 'same-brand-twin',
  crossBrandEnabled: false,
  weights: {
    brand: 0.25,
    title: 0.35,
    category: 0.15,
    quantity: 0.15,
    ingredients: 0.05,
    materials: 0.05,
  },
  crossBrandBrandWeight: 0.05,
  minimumMatchScore: 0.55,
  partialScore: 0.7,
  strongScore: 0.84,
  minimumMatchEvidence: 2,
  minimumQuantityRatio: 0.5,
  maximumQuantityRatio: 2,
  nearTieThreshold: 0.04,
  candidateTopK: 3,
  comparability: {
    weights: {
      brand: 0.1,
      category: 0.2,
      quantity: 0.25,
      ingredients: 0.3,
      materials: 0.15,
    },
    minimumKnownAttributes: 3,
    comparableScore: 0.85,
    partlyComparableScore: 0.5,
  },
}

export type MatchingConfigOverrides = Partial<
  Omit<MatchingConfiguration, 'weights' | 'comparability'>
> & {
  weights?: Partial<MatchingConfiguration['weights']>
  comparability?: Partial<
    Omit<ComparabilityConfiguration, 'weights'>
  > & {
    weights?: Partial<ComparabilityConfiguration['weights']>
  }
}

export function resolveMatchingConfig(
  overrides: MatchingConfigOverrides = {},
): MatchingConfiguration {
  const config: MatchingConfiguration = {
    ...defaultMatchingConfig,
    ...overrides,
    weights: { ...defaultMatchingConfig.weights, ...overrides.weights },
    comparability: {
      ...defaultMatchingConfig.comparability,
      ...overrides.comparability,
      weights: {
        ...defaultMatchingConfig.comparability.weights,
        ...overrides.comparability?.weights,
      },
    },
  }

  if (
    !Number.isInteger(config.candidateTopK) ||
    config.candidateTopK < 1 ||
    config.candidateTopK > 3
  ) {
    throw new RangeError('candidateTopK must be an integer from 1 to 3')
  }
  if (
    !Number.isFinite(config.minimumQuantityRatio) ||
    !Number.isFinite(config.maximumQuantityRatio) ||
    config.minimumQuantityRatio <= 0 ||
    config.maximumQuantityRatio <= config.minimumQuantityRatio
  ) {
    throw new RangeError('Quantity ratio limits must be positive and ordered')
  }
  const weights = [
    ...Object.values(config.weights),
    config.crossBrandBrandWeight,
    ...Object.values(config.comparability.weights),
  ]
  if (weights.some((weight) => !Number.isFinite(weight) || weight < 0)) {
    throw new RangeError('Matching weights must be finite and non-negative')
  }
  const thresholds = [
    config.minimumMatchScore,
    config.partialScore,
    config.strongScore,
    config.nearTieThreshold,
    config.comparability.comparableScore,
    config.comparability.partlyComparableScore,
  ]
  if (thresholds.some((value) => !Number.isFinite(value) || value < 0 || value > 1)) {
    throw new RangeError('Matching thresholds must be between 0 and 1')
  }
  if (
    config.partialScore < config.minimumMatchScore ||
    config.strongScore < config.partialScore ||
    config.comparability.partlyComparableScore >
      config.comparability.comparableScore ||
    !Number.isInteger(config.minimumMatchEvidence) ||
    config.minimumMatchEvidence < 1 ||
    !Number.isInteger(config.comparability.minimumKnownAttributes) ||
    config.comparability.minimumKnownAttributes < 1
  ) {
    throw new RangeError('Matching score thresholds and evidence counts are inconsistent')
  }
  return config
}
