import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import { runProductMatching } from '../src/core/matchingWorkflow'
import type { Product } from '../src/core/types'

const fixtures = JSON.parse(
  readFileSync(
    resolve(process.cwd(), 'tests', 'fixtures', 'matching-products.json'),
    'utf8',
  ),
) as Record<string, Partial<Product>>

function product(fields: Partial<Product>): Partial<Product> {
  return { provenance: {}, conflicts: [], ...fields }
}

describe('product matching workflow integration', () => {
  it('discovers once, separates same-brand and cross-brand results, and evaluates comparability', async () => {
    const searchProducts = vi.fn(async () => [
      product(fixtures.sameBrandCandidate),
      product(fixtures.crossBrandCandidate),
    ])
    const result = await runProductMatching(product(fixtures.source), {
      adapters: [{ id: 'fixture', name: 'Fixture retailer', searchProducts }],
    })

    expect(searchProducts).toHaveBeenCalledOnce()
    expect(result.sameBrand).toHaveLength(1)
    expect(result.sameBrand[0].product.brand?.value).toBe('cerave')
    expect(result.sameBrand[0].eligibleForReceipt).toBe(true)
    expect(result.crossBrand).toHaveLength(1)
    expect(result.crossBrand[0].product.brand?.value).toBe('cetaphil')
    expect(result.crossBrand[0].eligibleForReceipt).toBe(false)
    expect(result.crossBrand[0].comparability.verdict).toBe('partly-comparable')
    expect(result.sameBrandNoTwinFound).toBe(false)
    expect(result.crossBrandNoTwinFound).toBe(false)
  })

  it('returns an empty result without treating it as a search failure', async () => {
    const result = await runProductMatching(product(fixtures.source), {
      adapters: [{
        id: 'empty',
        name: 'Empty retailer',
        searchProducts: async () => [],
      }],
    })

    expect(result.sameBrand).toEqual([])
    expect(result.crossBrand).toEqual([])
    expect(result.sameBrandNoTwinFound).toBe(true)
    expect(result.sameBrandReason).toBe('no-candidates')
  })

  it('propagates search failures for the extension error state', async () => {
    await expect(runProductMatching(product(fixtures.source), {
      adapters: [{
        id: 'unavailable',
        name: 'Unavailable retailer',
        searchProducts: async () => {
          throw new Error('search unavailable')
        },
      }],
    })).rejects.toThrow('search unavailable')
  })

  it('reports an unsupported retailer rather than a false No Twin Found result', async () => {
    await expect(runProductMatching(product({
      ...fixtures.source,
      productUrl: 'https://shop.example/product',
    }))).rejects.toMatchObject({
      code: 'unsupported',
      message: expect.stringContaining('does not have a candidate search adapter'),
    })
  })

  it('excludes the source ASIN even when its search URL carries tracking parameters', async () => {
    const source = product({
      ...fixtures.source,
      asin: 'B0DNN8Z1PD',
      productUrl: 'https://www.amazon.com/product/dp/B0DNN8Z1PD/ref=detail?th=1',
    })
    const self = product({
      ...fixtures.source,
      asin: 'b0dnn8z1pd',
      productUrl: 'https://www.amazon.com/dp/B0DNN8Z1PD',
    })
    const twin = product({
      ...fixtures.sameBrandCandidate,
      asin: 'B000000002',
    })
    const result = await runProductMatching(source, {
      adapters: [{
        id: 'fixture',
        name: 'Fixture retailer',
        searchProducts: async () => [self, twin],
      }],
    })

    expect(result.sameBrand).toHaveLength(1)
    expect(result.sameBrand[0].product.raw.asin).toBe('B000000002')
  })

  it('normalizes tracking URLs as a fallback but preserves meaningful SKU queries', async () => {
    const sourceUrl = 'https://shop.example/products/cleanser?utm_source=page#reviews'
    const source = product({ ...fixtures.source, productUrl: sourceUrl })
    const sameProduct = product({
      ...fixtures.sameBrandCandidate,
      productUrl: 'https://www.shop.example/products/cleanser?utm_medium=ad',
    })
    const excluded = await runProductMatching(source, {
      adapters: [{
        id: 'fixture',
        name: 'Fixture retailer',
        searchProducts: async () => [sameProduct],
      }],
    })
    expect(excluded.sameBrand).toEqual([])

    const sourceWithSku = product({
      ...fixtures.source,
      productUrl: 'https://shop.example/product?id=sku-1&utm_source=page',
    })
    const distinctSku = product({
      ...fixtures.sameBrandCandidate,
      productUrl: 'https://www.shop.example/product?id=sku-2&utm_medium=ad',
    })
    const retained = await runProductMatching(sourceWithSku, {
      adapters: [{
        id: 'fixture',
        name: 'Fixture retailer',
        searchProducts: async () => [distinctSku],
      }],
    })
    expect(retained.sameBrand).toHaveLength(1)
  })

  it('does not start a search if the source cannot generate a query', async () => {
    const searchProducts = vi.fn(async () => [])
    const result = await runProductMatching(product({}), {
      adapters: [{ id: 'fixture', name: 'Fixture retailer', searchProducts }],
    })

    expect(searchProducts).not.toHaveBeenCalled()
    expect(result.sameBrandNoTwinFound).toBe(true)
    expect(result.sameBrandReason).toBe('no-candidates')
  })
})
