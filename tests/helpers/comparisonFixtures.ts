import { buildComparisonReport } from '../../src/core/buildComparisonReport'
import { evaluateComparability } from '../../src/core/comparability'
import { normalizeProduct } from '../../src/core/normalizeProduct'
import type { ProductMatchingWorkflowResult } from '../../src/core/matchingWorkflow'
import type { Product } from '../../src/core/types'

export function createComparisonFixture() {
  const sourceProduct = createProduct(
    'CeraVe Hydrating Facial Cleanser 236 ml',
    14,
    'https://www.amazon.com/dp/B000000001',
  )
  const candidateProduct = createProduct(
    'CeraVe Hydrating Facial Cleanser 2 pack',
    24,
    'https://www.amazon.com/dp/B000000002',
  )
  const source = normalizeProduct(sourceProduct)
  const candidate = normalizeProduct(candidateProduct)
  const matchingResult: ProductMatchingWorkflowResult = {
    queries: [],
    sameBrand: [{
      product: candidate,
      score: 0.91,
      classification: 'strong',
      mode: 'same-brand-twin',
      label: 'Same-brand twin',
      eligibleForReceipt: true,
      reasons: ['brand-matches', 'category-matches'],
      features: { brand: 1, category: 1 },
      comparability: evaluateComparability(source, candidate, {
        mode: 'same-brand-twin',
      }),
    }],
    crossBrand: [],
    sameBrandNoTwinFound: false,
    crossBrandNoTwinFound: true,
  }
  let nextId = 0
  const report = buildComparisonReport(sourceProduct, matchingResult, {
    requestId: 'fixture-request',
    createdAt: '2025-01-02T03:04:05.000Z',
    createId: () => `fixture-${++nextId}`,
  })

  return {
    sourceProduct,
    candidateProduct,
    matchingResult,
    report,
  }
}

function createProduct(
  title: string,
  price: number,
  productUrl: string,
): Product {
  return {
    retailer: 'Amazon',
    title,
    brand: 'CeraVe',
    category: 'skincare',
    price,
    currency: 'USD',
    size: '236 ml',
    productUrl,
    asin: productUrl.slice(-10),
    capturedAt: '2025-01-02T03:00:00.000Z',
    provenance: {
      retailer: { source: 'adapter', confidence: 0.99 },
      title: { source: 'adapter', confidence: 0.98 },
      brand: { source: 'adapter', confidence: 0.98 },
      category: { source: 'adapter', confidence: 0.95 },
      price: { source: 'adapter', confidence: 0.96 },
      currency: { source: 'adapter', confidence: 0.96 },
      size: { source: 'adapter', confidence: 0.94 },
      productUrl: { source: 'adapter', confidence: 0.99 },
      asin: { source: 'adapter', confidence: 0.99 },
    },
    conflicts: [],
  }
}
