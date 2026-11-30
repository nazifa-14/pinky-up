import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import { evaluateComparability } from '../src/core/comparability'
import { findCandidates, rankCandidates } from '../src/core/findCandidates'
import { normalizeProduct } from '../src/core/normalizeProduct'
import { generateSearchQueries } from '../src/core/searchQuery'
import { detectGenderMarketing } from '../src/core/genderDetection'
import type { Product } from '../src/core/types'

const fixtures = JSON.parse(
  readFileSync(resolve(process.cwd(), 'tests', 'fixtures', 'matching-products.json'), 'utf8'),
) as Record<string, Partial<Product>>

function product(fields: Partial<Product> = {}): Product {
  return { provenance: {}, conflicts: [], ...fields }
}

function normalized(fields: Partial<Product> = {}) {
  return normalizeProduct(product(fields))
}

const source = normalized(fixtures.source)

describe('matching query generation', () => {
  it('creates original, neutral, and gender-flipped queries without duplicating brand', () => {
    const gendered = normalized({
      brand: 'Nivea',
      title: 'Nivea Men Sensitive Face Wash 100 ml',
    })
    expect(detectGenderMarketing(gendered.raw.title || '')).toBe('masculine')
    expect(generateSearchQueries(gendered)).toEqual([
      { kind: 'original', value: 'Nivea Men Sensitive Face Wash 100 ml' },
      { kind: 'neutral', value: 'Nivea Sensitive Face Wash 100 ml' },
      { kind: 'gender-flipped', value: 'Nivea Women Sensitive Face Wash 100 ml' },
    ])
  })

  it('avoids inventing a gender-flipped query for neutral or mixed titles', () => {
    const neutral = normalized({ title: 'Hydrating Facial Cleanser 236 ml' })
    const mixed = normalized({ title: 'Men and Women Hydrating Cleanser' })
    expect(generateSearchQueries(neutral)).toEqual([
      { kind: 'original', value: 'Hydrating Facial Cleanser 236 ml' },
    ])
    expect(generateSearchQueries(mixed).map((query) => query.kind))
      .toEqual(['original', 'neutral'])
  })

  it('queries candidate adapters and deduplicates their results across query variants', async () => {
    const searchProducts = vi.fn(async () => [
      product(fixtures.sameBrandCandidate),
    ])
    const result = await findCandidates(
      normalized({
        brand: 'CeraVe',
        title: 'CeraVe Hydrating Facial Cleanser for Women 236 ml',
        category: 'skincare',
        size: '236 ml',
      }),
      {
        adapters: [{ id: 'fixture', name: 'Fixture retailer', searchProducts }],
      },
    )
    expect(searchProducts).toHaveBeenCalledTimes(3)
    expect(result.queries.map((query) => query.kind))
      .toEqual(['original', 'neutral', 'gender-flipped'])
    expect(result.candidates).toHaveLength(1)
  })
})

describe('rules-based candidate matching', () => {
  it.each([
    ['wrongBrand', 'brand-mismatch'],
    ['wrongCategory', 'category-mismatch'],
    ['wrongDimension', 'quantity-dimension-mismatch'],
    ['farQuantity', 'quantity-ratio-4.24-outside-configured-limits'],
    ['differentCurrency', 'currency-mismatch'],
  ])('hard-filters %s regardless of ranking score', (candidateKey, reason) => {
    const result = rankCandidates(source, [product(fixtures[candidateKey])])
    expect(result.noTwinFound).toBe(true)
    expect(result.candidates).toEqual([])
    expect(result.rejected[0].classification).toBe('not-a-match')
    expect(result.rejected[0].reasons).toContain(reason)
  })

  it('ranks eligible same-brand products with transparent features and classification', () => {
    const lessSimilarCandidate = product({
      ...fixtures.sameBrandCandidate,
      title: 'CeraVe Hydrating Facial Moisturizer 237 ml',
      ingredients: undefined,
      materials: undefined,
      productUrl: 'https://example.test/cerave-moisturizer',
    })
    const result = rankCandidates(source, [
      product(fixtures.sameBrandCandidate),
      lessSimilarCandidate,
    ])
    expect(result.noTwinFound).toBe(false)
    expect(result.candidates[0].product.raw.productUrl)
      .toBe(fixtures.sameBrandCandidate.productUrl)
    expect(result.candidates[0]).toMatchObject({
      classification: 'strong',
      label: 'Same-brand twin',
      eligibleForReceipt: true,
      features: {
        brand: 1,
        category: 1,
        ingredients: 1,
        materials: 1,
      },
    })
    expect(result.candidates[0].reasons).toContain('brand-matches')
  })

  it('allows cross-brand candidates only when enabled and excludes them from same-brand receipts', () => {
    const candidate = product(fixtures.crossBrandCandidate)
    const disabled = rankCandidates(source, [candidate], {
      mode: 'cross-brand-equivalent',
    })
    expect(disabled.reason).toBe('cross-brand-disabled')

    const enabled = rankCandidates(source, [candidate], {
      mode: 'cross-brand-equivalent',
      config: { crossBrandEnabled: true },
    })
    expect(enabled.noTwinFound).toBe(false)
    expect(enabled.candidates[0]).toMatchObject({
      label: 'Cross-brand equivalent',
      eligibleForReceipt: false,
    })
  })

  it('requires known category and quantity for cross-brand equivalents', () => {
    const incompleteCrossBrand = product({
      ...fixtures.crossBrandCandidate,
      category: undefined,
      size: undefined,
    })
    const result = rankCandidates(source, [incompleteCrossBrand], {
      mode: 'cross-brand-equivalent',
      config: { crossBrandEnabled: true },
    })
    expect(result.noTwinFound).toBe(true)
    expect(result.rejected[0].reasons).toContain('category-unknown')
    expect(result.rejected[0].reasons).toContain('quantity-unknown')
  })

  it('keeps multipack variants eligible as product twins while comparing total pack quantity separately', () => {
    const single = normalized({
      title: 'Native Coconut and Vanilla Deodorant 2.65 oz',
      brand: 'Native',
      category: 'deodorant',
      size: '2.65 oz (Pack of 1)',
    })
    const fourPack = normalized({
      title: 'Native Coconut and Vanilla Deodorant 2.65 oz (Pack of 4)',
      brand: 'Native',
      category: 'deodorant',
      size: '2.65 oz (Pack of 4)',
    })
    const ranked = rankCandidates(single, [fourPack.raw])

    expect(ranked.candidates).toHaveLength(1)
    expect(ranked.candidates[0].features.quantity).toBe(1)
    expect(fourPack.quantity?.packCount).toBe(4)
    expect(fourPack.quantity?.total.value).toBe(single.quantity?.individual.value! * 4)
    expect(evaluateComparability(single, fourPack).attributes.quantity)
      .toMatchObject({ state: 'mismatch' })
  })

  it('rejects candidates below the configured score and reports No Twin Found', () => {
    const unrelatedTitle = product({
      title: 'CeraVe Resurfacing Retinol Serum 236 ml',
      brand: 'CeraVe',
      category: 'skincare',
      size: '236 ml',
      currency: 'USD',
    })
    const result = rankCandidates(source, [unrelatedTitle], {
      config: {
        minimumMatchScore: 0.8,
        partialScore: 0.85,
        strongScore: 0.9,
        weights: {
          brand: 0,
          title: 1,
          category: 0,
          quantity: 0,
          ingredients: 0,
          materials: 0,
        },
      },
    })
    expect(result.noTwinFound).toBe(true)
    expect(result.reason).toBe('below-minimum-score')
    expect(result.rejected[0].classification).toBe('not-a-match')
  })

  it('does not classify a title-less candidate as strong based on brand and size alone', () => {
    const result = rankCandidates(source, [
      product({
        brand: 'CeraVe',
        category: 'skincare',
        size: '236 ml',
        currency: 'USD',
      }),
    ])
    expect(result.candidates[0].classification).toBe('uncertain')
  })

  it('classifies partial and uncertain results and preserves near ties up to top-K', () => {
    const partial = rankCandidates(source, [
      product({
        ...fixtures.sameBrandCandidate,
        ingredients: ['Water', 'Glycerin', 'Niacinamide'],
      }),
    ], {
      config: {
        partialScore: 0.7,
        strongScore: 0.9,
        weights: {
          brand: 0.15,
          title: 0.35,
          category: 0.15,
          quantity: 0.15,
          ingredients: 0.2,
          materials: 0,
        },
      },
    })
    expect(partial.candidates[0].classification).toBe('partial')

    const uncertain = rankCandidates(source, [
      product(fixtures.sameBrandCandidate),
    ], { config: { minimumMatchEvidence: 7 } })
    expect(uncertain.candidates[0].classification).toBe('uncertain')

    const tiedCandidates = Array.from({ length: 4 }, (_, index) =>
      product({
        ...fixtures.sameBrandCandidate,
        productUrl: `https://example.test/twin-${index}`,
      }),
    )
    const tied = rankCandidates(source, tiedCandidates)
    expect(tied.candidates).toHaveLength(3)
    expect(tied.candidates.every((candidate) =>
      candidate.reasons.includes('within-near-tie-threshold'),
    )).toBe(true)
  })
})

describe('comparability verdicts', () => {
  it('returns comparable for matching known attributes and renormalizes over unknown ones', () => {
    const candidate = normalized(fixtures.sameBrandCandidate)
    const result = evaluateComparability(source, candidate)
    expect(result.verdict).toBe('comparable')
    expect(result.score).toBe(1)
    expect(result.attributes.ingredients?.state).toBe('match')

    const missingAttributesSource = normalized({
      ...fixtures.source,
      ingredients: undefined,
      materials: undefined,
    })
    const missingAttributesCandidate = normalized({
      ...fixtures.sameBrandCandidate,
      ingredients: undefined,
      materials: undefined,
    })
    const withUnknowns = evaluateComparability(
      missingAttributesSource,
      missingAttributesCandidate,
    )
    expect(withUnknowns.verdict).toBe('comparable')
    expect(withUnknowns.attributes.ingredients?.state).toBe('unknown')
    expect(withUnknowns.score).toBe(1)
  })

  it('returns partly comparable when known ingredients differ', () => {
    const candidate = normalized({
      ...fixtures.sameBrandCandidate,
      ingredients: ['Water', 'Glycerin', 'Niacinamide'],
    })
    const result = evaluateComparability(source, candidate)
    expect(result.verdict).toBe('partly-comparable')
    expect(result.attributes.ingredients?.state).toBe('mismatch')
  })

  it('returns not comparable for incompatible categories', () => {
    const result = evaluateComparability(
      source,
      normalized(fixtures.wrongCategory),
    )
    expect(result.verdict).toBe('not-comparable')
  })

  it('returns not enough information when reliable brand or quantity evidence is missing', () => {
    const incomplete = normalized({
      brand: 'CeraVe',
      category: 'skincare',
      title: 'CeraVe Hydrating Facial Cleanser',
    })
    const result = evaluateComparability(source, incomplete)
    expect(result.verdict).toBe('not-enough-information')
    expect(result.attributes.quantity?.state).toBe('unknown')
  })

  it('records cross-brand mismatch while allowing comparable verdicts when other evidence is sufficient', () => {
    const crossBrand = normalized({
      ...fixtures.sameBrandCandidate,
      brand: 'Cetaphil',
    })
    const result = evaluateComparability(source, crossBrand, {
      mode: 'cross-brand-equivalent',
    })
    expect(result.verdict).toBe('comparable')
    expect(result.attributes.brand?.state).toBe('mismatch')
  })
})
