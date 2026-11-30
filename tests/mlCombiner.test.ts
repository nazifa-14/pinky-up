import { describe, expect, it, vi } from 'vitest'
import type { ProductComparability } from '../src/core/matchingTypes'
import { combineRulesAndMl } from '../src/ml/combiner'
import { scorePairWithMl, type MlScoreResult } from '../src/ml/inference'

function makeComparability(
  verdict: ProductComparability['verdict'],
): ProductComparability {
  return {
    verdict,
    attributes: {},
    reasons: [`verdict:${verdict}`],
  }
}

describe('ML scoring and rules combiner', () => {
  it('makes no network calls during inference', () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch')
    const result = scorePairWithMl(
      {
        title: 'CeraVe Hydrating Cleanser 236ml',
        brand: 'CeraVe',
        category: 'skincare',
        quantity_ml: 236,
        quantity_unit: 'ml',
        ingredients: ['water', 'glycerin'],
        formulation: 'lotion',
        packaging: 'pump',
      },
      {
        title: 'CeraVe Hydrating Cleanser 236ml',
        brand: 'CeraVe',
        category: 'skincare',
        quantity_ml: 236,
        quantity_unit: 'ml',
        ingredients: ['water', 'glycerin'],
        formulation: 'lotion',
        packaging: 'pump',
      },
    )
    expect(result).not.toBeNull()
    expect(result?.experimental).toBe(true)
    expect(fetchSpy).not.toHaveBeenCalled()
    fetchSpy.mockRestore()
  })

  it('agrees when both rules and ML are positive', () => {
    const ml: MlScoreResult = {
      score: 0.92,
      confidence: 0.84,
      explanation: 'brand match, similar title',
      experimental: true,
    }
    const combined = combineRulesAndMl(makeComparability('comparable'), ml, true)
    expect(combined.agreement).toBe('agree')
    expect(combined.comparability.verdict).toBe('comparable')
    expect(combined.ml).toEqual(ml)
    expect(combined.disagreementNote).toBeUndefined()
  })

  it('surfaces disagreement and never turns not-comparable into comparable', () => {
    const ml: MlScoreResult = {
      score: 0.95,
      confidence: 0.9,
      explanation: 'brand match, similar title',
      experimental: true,
    }
    const combined = combineRulesAndMl(makeComparability('not-comparable'), ml, true)
    expect(combined.comparability.verdict).toBe('not-comparable')
    expect(combined.agreement).toBe('disagree')
    expect(combined.disagreementNote).toContain('not-comparable')
  })

  it('never turns not-enough-information into comparable even with high ML score', () => {
    const ml: MlScoreResult = {
      score: 0.99,
      confidence: 0.98,
      explanation: 'similar title',
      experimental: true,
    }
    const combined = combineRulesAndMl(
      makeComparability('not-enough-information'),
      ml,
      true,
    )
    expect(combined.comparability.verdict).toBe('not-enough-information')
    expect(combined.agreement).toBe('disagree')
    expect(combined.disagreementNote).toContain('not-enough-information')
  })

  it('falls back to rules-only on invalid model or disabled flag', () => {
    const failed = scorePairWithMl({ title: 'A' }, { title: 'B' }, null)
    expect(failed).toBeNull()

    const fallbackFromNull = combineRulesAndMl(makeComparability('comparable'), failed, true)
    expect(fallbackFromNull.agreement).toBe('rules-only')
    expect(fallbackFromNull.ml).toBeNull()

    const fallbackDisabled = combineRulesAndMl(
      makeComparability('comparable'),
      { score: 0.9, confidence: 0.8, explanation: 'brand match', experimental: true },
      false,
    )
    expect(fallbackDisabled.agreement).toBe('rules-only')
    expect(fallbackDisabled.ml).toBeNull()
  })
})
