// @vitest-environment jsdom
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  amazonAdapter,
  parseAmazonSearchResults,
} from '../src/adapters/amazon'
import { discoverCandidateProducts } from '../src/core/findCandidates'
import { normalizeProduct } from '../src/core/normalizeProduct'

const productUrl = 'https://www.amazon.com/dp/B000SOURCE1'

function fixture(name: string): string {
  return readFileSync(resolve(process.cwd(), 'tests', 'fixtures', name), 'utf8')
}

function documentFrom(html: string): Document {
  return new DOMParser().parseFromString(html, 'text/html')
}

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('Amazon candidate result parsing', () => {
  it('creates partial standardized candidates from search-result cards', () => {
    const candidates = parseAmazonSearchResults(
      documentFrom(fixture('amazon-search-results.html')),
      { productUrl },
    )

    expect(candidates).toHaveLength(3)
    expect(candidates[0]).toMatchObject({
      retailer: 'Amazon',
      brand: 'CeraVe',
      title: 'CeraVe Hydrating Facial Cleanser 236 ml',
      price: 14.99,
      currency: '$',
      asin: 'B000CERAVE1',
      productUrl: 'https://www.amazon.com/dp/B000CERAVE1',
      provenance: {
        brand: { source: 'adapter' },
        price: { source: 'adapter' },
        currency: { source: 'adapter' },
      },
    })
  })

  it('keeps starting prices separate and does not invent missing prices', () => {
    const [ordinary, incomplete] = parseAmazonSearchResults(
      documentFrom(fixture('amazon-search-results.html')),
      { productUrl },
    ).slice(1)

    expect(ordinary).toMatchObject({
      startingPrice: 9,
      startingCurrency: '$',
      provenance: {
        startingPrice: { source: 'adapter' },
        startingCurrency: { source: 'adapter' },
      },
    })
    expect(ordinary?.price).toBeUndefined()
    expect(incomplete?.price).toBeUndefined()
    expect(incomplete?.brand).toBeUndefined()
  })
})

describe('Amazon candidate search adapter', () => {
  it('selects Amazon from the product-page URL and supplies the source context', async () => {
    const searchProducts = vi.spyOn(amazonAdapter, 'searchProducts')
      .mockResolvedValue([])
    const source = normalizeProduct({
      title: 'Hydrating Facial Cleanser 236 ml',
      brand: 'CeraVe',
    })

    await discoverCandidateProducts(source, { sourcePageUrl: productUrl })

    expect(searchProducts).toHaveBeenCalledWith(
      'CeraVe Hydrating Facial Cleanser 236 ml',
      { productUrl, brand: 'CeraVe' },
      undefined,
    )
  })

  it('fetches same-origin search results and parses product candidates', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      text: async () => fixture('amazon-search-results.html'),
    })
    vi.stubGlobal('fetch', fetchMock)

    const candidates = await amazonAdapter.searchProducts(
      'CeraVe cleanser',
      { productUrl },
    )

    expect(fetchMock).toHaveBeenCalledOnce()
    expect(String(fetchMock.mock.calls[0][0])).toContain(
      'https://www.amazon.com/s?k=CeraVe+cleanser',
    )
    expect(candidates).toHaveLength(3)
  })

  it('reports blocked requests distinctly', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
      ok: false,
      status: 403,
      text: async () => '',
    }))

    await expect(
      amazonAdapter.searchProducts('cleanser', { productUrl }),
    ).rejects.toMatchObject({ code: 'blocked' })
  })

  it('reports network failures for retry', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('offline')))

    await expect(
      amazonAdapter.searchProducts('cleanser', { productUrl }),
    ).rejects.toMatchObject({ code: 'network' })
  })
})
