import { describe, expect, it } from 'vitest'
import samplePairs from '../ml/fixtures/sample_pairs.json'
import { extractMlFeatures, type MlProductAttributes } from '../src/ml/features'

const PYTHON_REFERENCE: Record<string, number[]> = {
  exact_same_product: [1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 0.0],
  brand_variant_different_size: [
    0.6923076923076923,
    1.0,
    1.0,
    1.0,
    0.5,
    1.0,
    0.6666666666666666,
    1.0,
    1.0,
    0.0,
  ],
  cross_brand_different_category: [
    0.0,
    0.0,
    0.0,
    0.0,
    0.25,
    1.0,
    0.3333333333333333,
    0.0,
    0.0,
    0.0,
  ],
  multipack_vs_single: [
    0.6923076923076923,
    1.0,
    1.0,
    1.0,
    0.5,
    1.0,
    1.0,
    1.0,
    1.0,
    1.0,
  ],
  missing_fields_unknown_category: [0.6, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0],
}

describe('ML feature extractor parity with Python', () => {
  it('matches Python ml/features.py on all 5 shared fixtures', () => {
    expect(samplePairs).toHaveLength(5)
    for (const fixture of samplePairs) {
      const tsFeatures = extractMlFeatures(
        fixture.source as MlProductAttributes,
        fixture.candidate as MlProductAttributes,
      )
      const pyFeatures = PYTHON_REFERENCE[fixture.name]
      expect(pyFeatures).toBeDefined()
      expect(tsFeatures).toHaveLength(pyFeatures.length)
      tsFeatures.forEach((value, idx) => {
        expect(value).toBeCloseTo(pyFeatures[idx], 10)
      })
    }
  })
})
