import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  calculateUnitPrice,
  compareBrands,
  compareCategories,
  compareIngredients,
  compareMaterials,
  compareQuantities,
} from '../src/core/comparison'
import { normalizeProduct } from '../src/core/normalizeProduct'
import type { Product } from '../src/core/types'

const cases = JSON.parse(
  readFileSync(resolve(process.cwd(), 'tests', 'fixtures', 'normalization-cases.json'), 'utf8'),
) as {
  titles: Array<{ input: string; expected: string }>
  brands: Array<{ input: string; expected: string }>
  categories: Array<{ input: string; expected: string }>
  quantities: Array<{
    input: string
    dimension: 'volume' | 'mass' | 'count'
    individual: number
    total: number
    unit: 'ml' | 'g' | 'count'
    packCount: number
  }>
  ingredients: string[]
  materials: string[]
}

function product(fields: Partial<Product> = {}): Partial<Product> {
  return { provenance: {}, conflicts: [], ...fields }
}

function withRaw(
  fields: Partial<Product> = {},
): ReturnType<typeof normalizeProduct> {
  return normalizeProduct(product(fields))
}

describe('product normalization', () => {
  it('normalizes titles without discarding meaningful product terms', () => {
    for (const title of cases.titles) {
      const normalized = normalizeProduct(product({ title: title.input }))
      expect(normalized.title?.value).toBe(title.expected)
      expect(normalized.title?.original).toBe(title.input)
    }
  })

  it('normalizes brand casing, spacing and punctuation but keeps different brands distinct', () => {
    for (const brand of cases.brands) {
      expect(normalizeProduct(product({ brand: brand.input })).brand?.value)
        .toBe(brand.expected)
    }
    expect(compareBrands(withRaw({ brand: "L'Oréal Paris" }).brand,
      withRaw({ brand: 'LORÉAL  PARIS' }).brand).state).toBe('match')
    expect(compareBrands(withRaw({ brand: 'by CeraVe' }).brand,
      withRaw({ brand: 'CeraVe' }).brand).state).toBe('match')
    expect(compareBrands(withRaw({ brand: 'CeraVe Official Store' }).brand,
      withRaw({ brand: 'CeraVe' }).brand).state).toBe('match')
    expect(compareBrands(withRaw({ brand: 'CeraVe Inc.' }).brand,
      withRaw({ brand: 'CeraVe' }).brand).state).toBe('match')
    expect(compareBrands(withRaw({ brand: 'Brand A' }).brand,
      withRaw({ brand: 'Brand B' }).brand).state).toBe('mismatch')
  })

  it('uses explicit category aliases and leaves weak or missing categories unknown', () => {
    for (const category of cases.categories) {
      expect(normalizeProduct(product({
        title: 'Skincare fragrance haircare product',
        category: category.input,
      })).category.value).toBe(category.expected)
    }
    expect(normalizeProduct(product({ title: 'Moisturizing face cream' }))
      .category.value).toBe('unknown')
    expect(normalizeProduct(product({ title: 'Deodorant stick for men' }))
      .category.value).toBe('unknown')
    expect(normalizeProduct(product({ category: 'Antiperspirants' }))
      .category.value).toBe('deodorant')
    expect(compareCategories(
      withRaw({ category: 'Skin Care' }).category,
      withRaw({ category: 'skincare' }).category,
    ).state).toBe('match')
    expect(compareCategories(
      withRaw({ category: 'skincare' }).category,
      withRaw({ category: 'fragrance' }).category,
    ).state).toBe('mismatch')
    expect(compareCategories(
      withRaw({ category: 'Deodorants & Antiperspirants' }).category,
      withRaw({ category: 'Personal Care' }).category,
    ).state).toBe('mismatch')
    expect(compareCategories(withRaw().category, undefined).state).toBe('unknown')
  })

  it('converts volume, mass and count to canonical units and preserves raw quantity', () => {
    for (const quantityCase of cases.quantities) {
      const normalized = normalizeProduct(product({ size: quantityCase.input })).quantity
      expect(normalized).toBeDefined()
      if (!normalized) throw new Error(`Could not normalize ${quantityCase.input}`)
      expect(normalized).toMatchObject({
        dimension: quantityCase.dimension,
        individual: { unit: quantityCase.unit },
        total: { unit: quantityCase.unit },
        packCount: quantityCase.packCount,
        original: { size: quantityCase.input },
      })
      expect(normalized.individual.value).toBeCloseTo(quantityCase.individual, 8)
      expect(normalized.total.value).toBeCloseTo(quantityCase.total, 8)
    }
  })

  it('compares rounded compatible volumes without conflating different sizes or dimensions', () => {
    const thirtyMl = withRaw({ size: '30 ml' }).quantity
    const flOz = withRaw({ size: '1.01 fl oz' }).quantity
    const oneHundredGrams = withRaw({ size: '100 g' }).quantity
    const oneHundredMl = withRaw({ size: '100 ml' }).quantity
    const oneLiter = withRaw({ size: '1 L' }).quantity
    const fiveHundredMl = withRaw({ size: '500 ml' }).quantity
    expect(compareQuantities(thirtyMl, flOz).state).toBe('match')
    expect(compareQuantities(thirtyMl, withRaw({ size: '31 ml' }).quantity).state)
      .toBe('mismatch')
    expect(compareQuantities(oneLiter, fiveHundredMl).state).toBe('mismatch')
    expect(compareQuantities(oneHundredGrams, oneHundredMl)).toMatchObject({
      state: 'mismatch',
      reason: 'quantity-dimension-differs',
    })
  })

  it('distinguishes individual and total multipack quantities', () => {
    const twoPack = withRaw({ size: '30 ml (Pack of 2)' }).quantity
    const threePack = withRaw({ size: '30 ml (Pack of 3)' }).quantity
    expect(twoPack).toMatchObject({
      individual: { value: 30, unit: 'ml' },
      total: { value: 60, unit: 'ml' },
      packCount: 2,
    })
    expect(compareQuantities(twoPack, threePack).state).toBe('mismatch')
  })

  it.each([
    'Native deodorant 2.6 oz × 4',
    'Native deodorant 4PK 2.6 oz',
    'Native deodorant 2.6 oz pack of 4',
  ])('uses the explicitly stated pack count in the product title when size is per unit: %s', (title) => {
    const normalized = normalizeProduct(product({
      title,
      size: '2.6 oz',
      price: 12,
      currency: 'USD',
    }))

    expect(normalized.quantity).toMatchObject({
      individual: { value: 2.6 * 28.349523125, unit: 'g' },
      total: { value: 10.4 * 28.349523125, unit: 'g' },
      packCount: 4,
      certainty: 'known',
    })
    const unitPrice = calculateUnitPrice(normalized)
    expect(unitPrice.available).toBe(true)
    if (unitPrice.available) {
      expect(unitPrice.amount).toBeCloseTo(12 / (10.4 * 28.349523125), 8)
    }
  })

  it('does not use a title pack count when its stated size differs from the extracted size', () => {
    const normalized = normalizeProduct(product({
      title: '4 pack of 3 oz deodorant',
      size: '2.6 oz',
    }))

    expect(normalized.quantity).toMatchObject({
      individual: { value: 2.6 * 28.349523125, unit: 'g' },
      total: { value: 2.6 * 28.349523125, unit: 'g' },
      packCount: 1,
    })
  })

  it('uses a single quantity when pack count is absent and marks contradictory measures uncertain', () => {
    const single = withRaw({ size: '2.65 oz' }).quantity
    const equivalentUnits = withRaw({ size: '100 ml (3.38 fl oz)' }).quantity
    const ambiguous = withRaw({ size: '100 ml and 30 g' }).quantity
    const missing = withRaw({ title: 'Product without a declared quantity' }).quantity

    expect(single).toMatchObject({
      packCount: 1,
      individual: { value: 2.65 * 28.349523125 },
      total: { value: 2.65 * 28.349523125 },
      certainty: 'known',
    })
    expect(equivalentUnits?.certainty).toBe('known')
    expect(ambiguous?.certainty).toBe('uncertain')
    expect(missing).toBeUndefined()
  })

  it('normalizes and deduplicates ingredients without merging similar names', () => {
    const normalized = normalizeProduct(product({
      ingredients: cases.ingredients,
    })).ingredients
    expect(normalized.map((ingredient) => ingredient.identity.canonicalName))
      .toEqual(['water', 'glycerin', '1,2-hexanediol', '1-2 hexanediol'])
    expect(normalized[0].original).toBe('Water')
    expect(normalized[0].identity.aliases).toEqual([])
    expect(compareIngredients(
      withRaw({ ingredients: ['Niacinamide'] }).ingredients,
      withRaw({ ingredients: ['Nicotinamide'] }).ingredients,
    ).state).toBe('mismatch')
    expect(compareIngredients(
      withRaw({ ingredients: ['1,2-Hexanediol'] }).ingredients,
      withRaw({ ingredients: ['1-2 Hexanediol'] }).ingredients,
    ).state).toBe('mismatch')
    expect(compareIngredients(normalized, []).state).toBe('unknown')
  })

  it('normalizes materials conservatively and compares complete sets', () => {
    const normalized = normalizeProduct(product({ materials: cases.materials })).materials
    expect(normalized.map((material) => material.value))
      .toEqual(['cotton', 'polyester', 'elastane'])
    expect(compareMaterials(
      withRaw({ materials: ['Cotton', 'Polyester'] }).materials,
      withRaw({ materials: ['cotton', 'polyester'] }).materials,
    ).state).toBe('match')
    expect(compareMaterials(
      withRaw({ materials: ['Polyester'] }).materials,
      withRaw({ materials: ['Nylon'] }).materials,
    ).state).toBe('mismatch')
    expect(compareMaterials(
      withRaw({ materials: ['Fire-resistant textile'] }).materials,
      withRaw({ materials: ['Fire resistant textile'] }).materials,
    ).state).toBe('mismatch')
    expect(compareMaterials([], []).state).toBe('unknown')
  })
})

describe('comparison certainty and unit pricing', () => {
  it('returns unknown for missing or explicitly uncertain attributes', () => {
    expect(compareBrands(undefined, undefined).state).toBe('unknown')
    expect(compareBrands(
      withRaw({ brand: 'Example' }).brand,
      withRaw({ brand: 'Example' }).brand,
    ).state).toBe('match')

    const uncertainBrand = normalizeProduct(
      product({ brand: 'Example' }),
      { uncertainFields: ['brand'] },
    ).brand
    expect(compareBrands(uncertainBrand, withRaw({ brand: 'Example' }).brand))
      .toMatchObject({ state: 'unknown', reason: 'brand-uncertain' })

    const uncertainIngredients = normalizeProduct(
      product({ ingredients: ['Water'] }),
      { uncertainFields: ['ingredients'] },
    ).ingredients
    expect(compareIngredients(
      uncertainIngredients,
      withRaw({ ingredients: ['Water'] }).ingredients,
    ).state).toBe('unknown')
  })

  it('calculates unit price using actual price and total compatible quantity', () => {
    const normalized = withRaw({
      price: 12,
      startingPrice: 8,
      currency: 'USD',
      size: '30 ml (Pack of 2)',
      provenance: {
        price: { source: 'jsonld', confidence: 0.95 },
        size: { source: 'dom', confidence: 0.8 },
      },
    })
    expect(calculateUnitPrice(normalized)).toEqual({
      available: true,
      amount: 0.2,
      currency: 'USD',
      dimension: 'volume',
      perUnit: 'ml',
    })
  })

  it.each([
    {
      fields: { price: 12, size: '30 ml' },
      reason: 'unknown-currency',
    },
    {
      fields: { price: 12, currency: 'ZZZ', size: '30 ml' },
      reason: 'unknown-currency',
    },
    {
      fields: { price: 12, currency: '$', size: '30 ml' },
      reason: 'unknown-currency',
    },
    {
      fields: { startingPrice: 12, startingCurrency: 'USD', size: '30 ml' },
      reason: 'starting-price-only',
    },
    {
      fields: { price: 12, currency: 'USD' },
      reason: 'missing-quantity',
    },
  ])('returns unavailable for unreliable unit-price inputs', ({ fields, reason }) => {
    expect(calculateUnitPrice(withRaw(fields))).toEqual({
      available: false,
      reason,
    })
  })

  it('does not calculate unit price for explicitly uncertain price or quantity', () => {
    const uncertainPrice = normalizeProduct(
      product({ price: 10, currency: 'USD', size: '30 ml' }),
      { uncertainFields: ['price'] },
    )
    expect(calculateUnitPrice(uncertainPrice)).toEqual({
      available: false,
      reason: 'uncertain-price',
    })

    const uncertainQuantity = normalizeProduct(
      product({ price: 10, currency: 'USD', size: '30 ml' }),
      { uncertainFields: ['size'] },
    )
    expect(calculateUnitPrice(uncertainQuantity)).toEqual({
      available: false,
      reason: 'uncertain-quantity',
    })
  })

  it('keeps extracted data and provenance unchanged beside normalized values', () => {
    const raw = product({
      brand: '  Example Co. ',
      provenance: { brand: { source: 'jsonld', confidence: 0.9 } },
    })
    const normalized = normalizeProduct(raw)
    expect(normalized.raw).toBe(raw)
    expect(normalized.raw.brand).toBe('  Example Co. ')
    expect(normalized.brand?.value).toBe('example co')
    expect(normalized.brand?.provenance).toEqual({
      source: 'jsonld',
      confidence: 0.9,
    })
  })
})
