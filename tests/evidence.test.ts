import { describe, expect, it } from 'vitest'
import { assessEvidence } from '../src/core/assessEvidence'
import { benchmarkPrices } from '../src/core/benchmarkPrices'
import { buildComparisonReport } from '../src/core/buildComparisonReport'
import { buildProductEvidence } from '../src/core/buildProductEvidence'
import { compareEvidenceAttributes } from '../src/core/compareEvidenceAttributes'
import { evaluateComparability } from '../src/core/comparability'
import { mergeExtractedData } from '../src/core/mergeExtractedData'
import { normalizeProduct } from '../src/core/normalizeProduct'
import type {
  ComparableCandidate,
  ProductMatchingWorkflowResult,
} from '../src/core/matchingWorkflow'
import type { Product, ProductField, FieldValue } from '../src/core/types'

const now = '2026-02-01T12:00:00.000Z'

function makeProduct(
  fields: Partial<Product>,
  source: FieldValue['source'] = 'jsonld',
  confidence = 0.9,
): Partial<Product> {
  const provenance: NonNullable<Product['provenance']> = {}
  const observations: NonNullable<Product['observations']> = {}
  for (const [field, value] of Object.entries(fields) as Array<[ProductField, unknown]>) {
    if (
      value == null ||
      ['provenance', 'conflicts', 'observations', 'capturedAt', 'notApplicable'].includes(field)
    ) continue
    provenance[field] = { source, confidence }
    observations[field] = [{ value, source, confidence, locator: `fixture:${field}` }]
  }
  return {
    ...fields,
    provenance,
    observations,
    conflicts: fields.conflicts || [],
    capturedAt: fields.capturedAt || now,
  }
}

function candidateMatch(
  source: Partial<Product>,
  candidate: Partial<Product>,
  mode: 'same-brand-twin' | 'cross-brand-equivalent' = 'same-brand-twin',
): ComparableCandidate {
  const normalized = normalizeProduct(candidate)
  return {
    product: normalized,
    score: 0.92,
    classification: 'strong',
    mode,
    label: mode === 'same-brand-twin' ? 'Same-brand twin' : 'Cross-brand equivalent',
    eligibleForReceipt: mode === 'same-brand-twin',
    reasons: ['brand-matches'],
    features: { brand: 1 },
    comparability: evaluateComparability(
      normalizeProduct(source),
      normalized,
      { mode },
    ),
  }
}

function workflowResult(
  sameBrand: ComparableCandidate[] = [],
  crossBrand: ComparableCandidate[] = [],
): ProductMatchingWorkflowResult {
  return {
    queries: [{ value: 'sample product', kind: 'original' }],
    sameBrand,
    crossBrand,
    sameBrandNoTwinFound: sameBrand.length === 0,
    crossBrandNoTwinFound: crossBrand.length === 0,
    sameBrandReason: sameBrand.length ? undefined : 'no-candidates',
    crossBrandReason: crossBrand.length ? undefined : 'no-candidates',
  }
}

const sourceProduct = makeProduct({
  retailer: 'Example',
  title: 'Source deodorant',
  brand: 'Example',
  category: 'Deodorant',
  size: '100 ml',
  price: 20,
  currency: 'USD',
  ingredients: ['Water, Glycerin'],
  materials: ['Aluminum'],
  formulation: 'gel',
  features: ['fragrance-free'],
  packaging: 'tube',
  productUrl: 'https://shop.example/source',
})

describe('evidence construction and comparisons', () => {
  it('retains agreeing observations and links conflicting alternatives to evidence IDs', () => {
    const merged = mergeExtractedData([
      { brand: { value: 'Example', source: 'meta', confidence: 0.7 } },
      { brand: { value: 'Example', source: 'jsonld', confidence: 0.9 } },
      { title: { value: 'Short title', source: 'dom', confidence: 0.6 } },
      { title: { value: 'Different title', source: 'adapter', confidence: 0.95 } },
    ])
    const built = buildProductEvidence(
      { ...merged, capturedAt: now },
      'snapshot-source',
      { capturedAt: now, createId: createIds() },
    )
    const brandRecords = built.evidenceRecords.filter((record) => record.attribute === 'brand')
    const titleConflict = built.conflicts.find((conflict) => conflict.attribute === 'title')

    expect(brandRecords).toHaveLength(2)
    expect(brandRecords.map((record) => record.source.type)).toEqual(['jsonld', 'meta'])
    expect(titleConflict?.observationEvidenceIds).toHaveLength(2)
    expect(titleConflict?.selectedEvidenceId).toBe(
      built.evidenceRecords.find((record) =>
        record.attribute === 'title' && record.rawValue === 'Different title',
      )?.id,
    )
    expect(built.evidenceRecords
      .filter((record) => titleConflict?.observationEvidenceIds.includes(record.id))
      .every((record) => record.conflictGroupIds.includes(titleConflict!.id))).toBe(true)
  })

  it('treats a repeated brand label as formatting while retaining both observations', () => {
    const merged = mergeExtractedData([
      { brand: { value: 'Secret · Brand Secret', source: 'dom', confidence: 0.8 } },
      { brand: { value: 'Secret', source: 'adapter', confidence: 0.95 } },
    ])
    const createId = createIds()
    const source = buildProductEvidence(
      { ...sourceProduct, ...merged, capturedAt: now },
      'source',
      { capturedAt: now, createId },
    )
    const candidate = buildProductEvidence(
      makeProduct({ ...sourceProduct, brand: 'Secret' }),
      'candidate',
      { capturedAt: now, createId },
    )
    const brandRecords = source.evidenceRecords.filter(
      (record) => record.attribute === 'brand',
    )
    const comparisons = compareEvidenceAttributes(
      source.snapshot,
      candidate.snapshot,
      [...source.evidenceRecords, ...candidate.evidenceRecords],
      source.conflicts,
    )

    expect(brandRecords).toHaveLength(2)
    expect(brandRecords.map((record) => record.rawValue))
      .toEqual(['Secret', 'Secret · Brand Secret'])
    expect(brandRecords.map((record) => record.normalizedValue))
      .toEqual([
        expect.objectContaining({ value: 'secret' }),
        expect.objectContaining({ value: 'secret' }),
      ])
    expect(source.conflicts).toHaveLength(1)
    expect(comparisons.find(({ attribute }) => attribute === 'brand')?.state)
      .toBe('match')
  })

  it('keeps genuinely different brand observations conflicting', () => {
    const merged = mergeExtractedData([
      { brand: { value: 'Secret', source: 'adapter', confidence: 0.95 } },
      { brand: { value: 'Dove', source: 'jsonld', confidence: 0.85 } },
    ])
    const createId = createIds()
    const source = buildProductEvidence(
      { ...sourceProduct, ...merged, capturedAt: now },
      'source',
      { capturedAt: now, createId },
    )
    const candidate = buildProductEvidence(
      makeProduct({ ...sourceProduct, brand: 'Secret' }),
      'candidate',
      { capturedAt: now, createId },
    )
    const comparisons = compareEvidenceAttributes(
      source.snapshot,
      candidate.snapshot,
      [...source.evidenceRecords, ...candidate.evidenceRecords],
      source.conflicts,
    )

    expect(source.evidenceRecords.filter((record) => record.attribute === 'brand'))
      .toHaveLength(2)
    expect(comparisons.find(({ attribute }) => attribute === 'brand')?.state)
      .toBe('conflicting')
  })

  it('keeps missing ingredients and materials unknown instead of matching', () => {
    const source = buildProductEvidence(sourceProduct, 'source', {
      capturedAt: now,
      createId: createIds(),
    }).snapshot
    const candidate = buildProductEvidence(
      makeProduct({
        brand: 'Example',
        category: 'Deodorant',
        size: '100 ml',
        price: 20,
        currency: 'USD',
      }),
      'candidate',
      { capturedAt: now, createId: createIds() },
    ).snapshot
    const comparisons = compareEvidenceAttributes(source, candidate, [], [])

    expect(comparisons.find(({ attribute }) => attribute === 'ingredients')?.state)
      .toBe('unknown')
    expect(comparisons.find(({ attribute }) => attribute === 'materials')?.state)
      .toBe('unknown')
    expect(comparisons.find(({ attribute }) => attribute === 'brand')?.state)
      .toBe('match')
  })

  it('compares explicit feature sets and distinguishes explicit not-applicable from missing', () => {
    const source = buildProductEvidence(
      makeProduct({
        formulation: 'N/A',
        notApplicable: {
          formulation: {
            value: 'not-applicable',
            source: 'meta',
            confidence: 0.7,
          },
        },
        features: ['fragrance-free', 'vegan'],
      }),
      'source',
      { capturedAt: now, createId: createIds() },
    ).snapshot
    const candidate = buildProductEvidence(
      makeProduct({
        formulation: 'N/A',
        notApplicable: {
          formulation: {
            value: 'not-applicable',
            source: 'meta',
            confidence: 0.7,
          },
        },
        features: ['vegan', 'fragrance-free'],
      }),
      'candidate',
      { capturedAt: now, createId: createIds() },
    ).snapshot
    const missing = buildProductEvidence(
      makeProduct({}),
      'missing',
      { capturedAt: now, createId: createIds() },
    ).snapshot
    const matching = compareEvidenceAttributes(source, candidate, [], [])
    const unknown = compareEvidenceAttributes(source, missing, [], [])

    expect(matching.find(({ attribute }) => attribute === 'formulation')?.state)
      .toBe('not-applicable')
    expect(matching.find(({ attribute }) => attribute === 'features')?.state)
      .toBe('match')
    expect(unknown.find(({ attribute }) => attribute === 'formulation')?.state)
      .toBe('unknown')
  })

  it('marks conflicting attributes without discarding either observation', () => {
    const source = buildProductEvidence({
      ...sourceProduct,
      conflicts: [{
        field: 'ingredients',
        chosen: { value: ['Water'], source: 'jsonld', confidence: 0.9 },
        alternatives: [{ value: ['Water, Glycerin'], source: 'dom', confidence: 0.7 }],
        observationIndexes: { chosen: 0, alternatives: [1] },
      }],
      observations: {
        ...sourceProduct.observations,
        ingredients: [
          { value: ['Water'], source: 'jsonld', confidence: 0.9 },
          { value: ['Water, Glycerin'], source: 'dom', confidence: 0.7 },
        ],
      },
    }, 'source', { capturedAt: now, createId: createIds() })
    const candidate = buildProductEvidence(sourceProduct, 'candidate', {
      capturedAt: now,
      createId: createIds(),
    })
    const comparisons = compareEvidenceAttributes(
      source.snapshot,
      candidate.snapshot,
      [...source.evidenceRecords, ...candidate.evidenceRecords],
      source.conflicts,
    )

    expect(comparisons.find(({ attribute }) => attribute === 'ingredients')?.state)
      .toBe('conflicting')
    expect(source.conflicts[0].alternativeEvidenceIds).toHaveLength(1)
  })
})

describe('price benchmarking and evidence assessment', () => {
  it('benchmarks actual and compatible unit prices with signed and percentage deltas', () => {
    const candidate = makeProduct({
      ...sourceProduct,
      price: 30,
    })
    const builtSource = buildProductEvidence(sourceProduct, 'source', {
      capturedAt: now,
      createId: createIds(),
    })
    const builtCandidate = buildProductEvidence(candidate, 'candidate', {
      capturedAt: now,
      createId: createIds(),
    })
    const benchmark = benchmarkPrices(
      builtSource.snapshot,
      builtCandidate.snapshot,
      [...builtSource.evidenceRecords, ...builtCandidate.evidenceRecords],
      [],
      now,
    )

    expect(benchmark.status).toBe('available')
    expect(benchmark.actualPriceDifference).toMatchObject({
      signed: 10,
      absolute: 10,
      percentageOfSource: 50,
      currency: 'USD',
    })
    expect(benchmark.unitPriceDifference).toMatchObject({
      signed: 10,
      standardQuantity: 100,
      standardUnit: '100 ml',
    })
    expect(benchmark.freshness.source).toBe('current-at-report')
  })

  it('uses the total multipack quantity for unit-price benchmarks', () => {
    const fourPack = makeProduct({
      ...sourceProduct,
      size: '100 ml (Pack of 4)',
      price: 60,
    })
    const sourceBuilt = buildProductEvidence(sourceProduct, 'source', {
      capturedAt: now,
      createId: createIds(),
    })
    const candidateBuilt = buildProductEvidence(fourPack, 'candidate', {
      capturedAt: now,
      createId: createIds(),
    })
    const benchmark = benchmarkPrices(
      sourceBuilt.snapshot,
      candidateBuilt.snapshot,
      [...sourceBuilt.evidenceRecords, ...candidateBuilt.evidenceRecords],
      [],
      now,
    )

    expect(candidateBuilt.snapshot.normalizedProduct.quantity).toMatchObject({
      individual: { value: 100 },
      total: { value: 400 },
      packCount: 4,
    })
    expect(benchmark.actualPriceDifference?.signed).toBe(40)
    expect(benchmark.sourceUnitPrice).toMatchObject({ available: true, amount: 0.2 })
    expect(benchmark.candidateUnitPrice).toMatchObject({ available: true, amount: 0.15 })
    expect(benchmark.unitPriceDifference).toMatchObject({
      signed: -5,
      standardUnit: '100 ml',
    })
  })

  it.each([
    ['different currency', { currency: 'EUR' }, 'currency-incompatible'],
    ['incompatible quantity', { size: '100 g' }, 'quantity-incompatible'],
    ['starting price only', { price: undefined, startingPrice: 12 }, 'starting-price-only'],
    ['unknown currency symbol', { currency: '$' }, 'unknown-currency'],
  ])('does not benchmark %s', (_label, overrides, reason) => {
    const candidate = makeProduct({ ...sourceProduct, ...overrides })
    const sourceBuilt = buildProductEvidence(sourceProduct, 'source', {
      capturedAt: now,
      createId: createIds(),
    })
    const candidateBuilt = buildProductEvidence(candidate, 'candidate', {
      capturedAt: now,
      createId: createIds(),
    })
    const benchmark = benchmarkPrices(
      sourceBuilt.snapshot,
      candidateBuilt.snapshot,
      [...sourceBuilt.evidenceRecords, ...candidateBuilt.evidenceRecords],
      [],
      now,
    )

    expect(benchmark.status).toBe('unavailable')
    expect(benchmark.unavailableReasons).toContain(reason)
    expect(benchmark.actualPriceDifference).toBeUndefined()
  })

  it('never promotes a starting price into the actual price evidence', () => {
    const product = makeProduct({
      ...sourceProduct,
      price: undefined,
      startingPrice: 9,
      startingCurrency: 'USD',
    })
    const built = buildProductEvidence(product, 'source', {
      capturedAt: now,
      createId: createIds(),
    })
    const candidate = buildProductEvidence(sourceProduct, 'candidate', {
      capturedAt: now,
      createId: createIds(),
    })
    const benchmark = benchmarkPrices(
      built.snapshot,
      candidate.snapshot,
      [...built.evidenceRecords, ...candidate.evidenceRecords],
      [],
      now,
    )

    expect(benchmark.sourceActualPrice).toBeUndefined()
    expect(benchmark.unavailableReasons).toContain('starting-price-only')
  })

  it('does not benchmark conflicting actual prices', () => {
    const chosen = { value: 13.97, source: 'adapter' as const, confidence: 0.95 }
    const alternative = { value: 9.79, source: 'jsonld' as const, confidence: 0.9 }
    const conflictingProduct = makeProduct({
      ...sourceProduct,
      price: chosen.value,
      conflicts: [{
        field: 'price',
        chosen,
        alternatives: [alternative],
        observationIndexes: { chosen: 0, alternatives: [1] },
      }],
    })
    conflictingProduct.observations = {
      ...conflictingProduct.observations,
      price: [chosen, alternative],
    }
    const source = buildProductEvidence(conflictingProduct, 'source', {
      capturedAt: now,
      createId: createIds(),
    })
    const candidate = buildProductEvidence(sourceProduct, 'candidate', {
      capturedAt: now,
      createId: createIds(),
    })
    const benchmark = benchmarkPrices(
      source.snapshot,
      candidate.snapshot,
      [...source.evidenceRecords, ...candidate.evidenceRecords],
      [...source.conflicts, ...candidate.conflicts],
      now,
    )

    expect(benchmark.status).toBe('unavailable')
    expect(benchmark.actualPriceDifference).toBeUndefined()
    expect(benchmark.unavailableReasons).toContain('conflicting-price')
  })

  it('marks source age unknown when only the report-generation fallback is available', () => {
    const source = buildProductEvidence({
      ...sourceProduct,
      capturedAt: undefined,
    }, 'source', { capturedAt: now, createId: createIds() })
    const candidate = buildProductEvidence(sourceProduct, 'candidate', {
      capturedAt: now,
      createId: createIds(),
    })
    const benchmark = benchmarkPrices(
      source.snapshot,
      candidate.snapshot,
      [...source.evidenceRecords, ...candidate.evidenceRecords],
      [],
      now,
    )

    expect(benchmark.freshness.source).toBe('unknown')
    expect(benchmark.dataQualityFlags).toContain('source-capture-time-unavailable')
  })

  it('returns explainable support and no-support verdicts only with usable evidence', () => {
    const candidate = makeProduct({
      ...sourceProduct,
      price: 30,
      ingredients: ['Water, Aloe'],
    })
    const sourceBuilt = buildProductEvidence(sourceProduct, 'source', {
      capturedAt: now,
      createId: createIds(),
    })
    const candidateBuilt = buildProductEvidence(candidate, 'candidate', {
      capturedAt: now,
      createId: createIds(),
    })
    const evidence = [...sourceBuilt.evidenceRecords, ...candidateBuilt.evidenceRecords]
    const conflicts = [...sourceBuilt.conflicts, ...candidateBuilt.conflicts]
    const comparisons = compareEvidenceAttributes(
      sourceBuilt.snapshot,
      candidateBuilt.snapshot,
      evidence,
      conflicts,
    )
    const benchmark = benchmarkPrices(
      sourceBuilt.snapshot,
      candidateBuilt.snapshot,
      evidence,
      conflicts,
      now,
    )
    const comparability = evaluateComparability(
      normalizeProduct(sourceProduct),
      normalizeProduct(candidate),
    )
    const supported = assessEvidence(
      comparability,
      comparisons,
      benchmark,
      evidence,
    )

    expect(supported.verdict).toBe('evidence-supports')
    expect(supported.supportingEvidenceIds.length).toBeGreaterThan(0)
    expect(supported.explanation).toContain('do not establish that its exact amount is justified')

    const sameAttributes = makeProduct({ ...sourceProduct, price: 30 })
    const sameBuilt = buildProductEvidence(sameAttributes, 'same', {
      capturedAt: now,
      createId: createIds(),
    })
    const sameComparisons = compareEvidenceAttributes(
      sourceBuilt.snapshot,
      sameBuilt.snapshot,
      [...sourceBuilt.evidenceRecords, ...sameBuilt.evidenceRecords],
      [],
    )
    const sameBenchmark = benchmarkPrices(
      sourceBuilt.snapshot,
      sameBuilt.snapshot,
      [...sourceBuilt.evidenceRecords, ...sameBuilt.evidenceRecords],
      [],
      now,
    )
    const noSupport = assessEvidence(
      evaluateComparability(normalizeProduct(sourceProduct), normalizeProduct(sameAttributes)),
      sameComparisons,
      sameBenchmark,
      [...sourceBuilt.evidenceRecords, ...sameBuilt.evidenceRecords],
    )
    expect(noSupport.verdict).toBe('no-supporting-difference-found')
    expect(noSupport.limitations.join(' ')).toContain('not proof of unfair pricing')
  })
})

describe('comparison report generation', () => {
  it('creates an immutable no-twin report with discovery context', () => {
    const report = buildComparisonReport(
      sourceProduct,
      workflowResult(),
      {
        requestId: 'request-no-twin',
        createdAt: now,
        sourcePageUrl: 'https://shop.example/source',
        createId: createIds(),
      },
    )

    expect(report.schemaVersion).toBe(1)
    expect(report.requestId).toBe('request-no-twin')
    expect(report.productSnapshots).toHaveLength(1)
    expect(report.sameBrandCandidates).toEqual([])
    expect(report.matching.sameBrandNoTwinFound).toBe(true)
    expect(report.matching.sourceProductIdentifier)
      .toBe('https://shop.example/source')
    expect(Object.isFrozen(report)).toBe(true)
    expect(Object.isFrozen(report.productSnapshots[0].rawProduct)).toBe(true)
  })

  it('keeps a user-selected manual pair separate from automatic candidates', () => {
    const manual = makeProduct({
      ...sourceProduct,
      title: 'User-selected product',
      brand: undefined,
      size: '100 ml (Pack of 2)',
      productUrl: 'https://shop.example/manual',
    })
    const report = buildComparisonReport(
      sourceProduct,
      workflowResult(),
      {
        requestId: 'request-manual-pair',
        createdAt: now,
        manualCandidate: manual,
        createId: createIds(),
      },
    )

    expect(report.discoveryStatus).toBe('no-twin-found')
    expect(report.sameBrandCandidates).toEqual([])
    expect(report.crossBrandCandidates).toEqual([])
    expect(report.manualComparison?.mode).toBe('manual-comparison')
    expect(report.manualComparison?.match).toBeUndefined()
    expect(report.productSnapshots).toHaveLength(2)
    expect(report.evidenceRecords.some((record) =>
      record.productSnapshotId === report.manualComparison?.productSnapshotId &&
      record.attribute === 'size',
    )).toBe(true)
  })

  it('keeps same-brand twins and cross-brand equivalents in separate report lists', () => {
    const same = makeProduct({
      ...sourceProduct,
      title: 'Same brand product',
      price: 22,
    })
    const cross = makeProduct({
      ...sourceProduct,
      title: 'Different brand product',
      brand: 'Other',
      price: 25,
    })
    const report = buildComparisonReport(
      sourceProduct,
      workflowResult([
        candidateMatch(sourceProduct, same),
      ], [
        candidateMatch(sourceProduct, cross, 'cross-brand-equivalent'),
      ]),
      { requestId: 'request-with-candidates', createdAt: now, createId: createIds() },
    )

    expect(report.sameBrandCandidates).toHaveLength(1)
    expect(report.crossBrandCandidates).toHaveLength(1)
    expect(report.sameBrandCandidates[0].mode).toBe('same-brand-twin')
    expect(report.crossBrandCandidates[0].mode).toBe('cross-brand-equivalent')
    expect(report.productSnapshots).toHaveLength(3)
    const calculationRecords = report.evidenceRecords.filter(
      (record) => record.source.type === 'calculation',
    )
    expect(calculationRecords.some((record) =>
      record.calculation?.name === 'calculate-unit-price',
    )).toBe(true)
    expect(calculationRecords.some((record) =>
      record.calculation?.name === 'actual-price-difference',
    )).toBe(true)
    expect(calculationRecords.every((record) =>
      record.derivedFromEvidenceIds.every((id) =>
        report.evidenceRecords.some((evidence) => evidence.id === id),
      ),
    )).toBe(true)
    expect(report.sameBrandCandidates[0].priceBenchmark.derivedEvidenceIds.length)
      .toBeGreaterThan(0)
  })
})

function createIds(): () => string {
  let counter = 0
  return () => `evidence-${++counter}`
}

