import type { ProductComparability } from '../core/matchingTypes'
import type { MlScoreResult } from './inference'

export type RulesMlAgreement = 'agree' | 'disagree' | 'rules-only'

export interface CombinedMatchAssessment {
  comparability: ProductComparability
  ml: MlScoreResult | null
  agreement: RulesMlAgreement
  disagreementNote?: string
}

export function combineRulesAndMl(
  comparability: ProductComparability,
  mlResult: MlScoreResult | null,
  enabled = true,
): CombinedMatchAssessment {
  if (!enabled || !mlResult) {
    return {
      comparability,
      ml: null,
      agreement: 'rules-only',
    }
  }

  const verdict = comparability.verdict
  const mlPositive = mlResult.score >= 0.65
  const mlNegative = mlResult.score < 0.35

  if (
    (verdict === 'not-comparable' || verdict === 'not-enough-information') &&
    mlPositive
  ) {
    return {
      comparability,
      ml: mlResult,
      agreement: 'disagree',
      disagreementNote:
        `Experimental ML scored ${Math.round(mlResult.score * 100)}%, but rules verdict (${verdict}) takes precedence.`,
    }
  }

  if (verdict === 'comparable' && mlNegative) {
    return {
      comparability,
      ml: mlResult,
      agreement: 'disagree',
      disagreementNote:
        `Experimental ML scored ${Math.round(mlResult.score * 100)}%, lower than rules verdict (${verdict}).`,
    }
  }

  return {
    comparability,
    ml: mlResult,
    agreement: 'agree',
  }
}
