// @vitest-environment jsdom
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { JSDOM } from 'jsdom'
import { describe, expect, it } from 'vitest'
import { amazonAdapter } from '../src/adapters/amazon'
import { getAdapterForUrl } from '../src/adapters/registry'
import { extractGenericDOM } from '../src/content/extractors/genericDOM'
import { extractJsonLdData } from '../src/content/extractors/jsonLd'
import { extractMetaTags } from '../src/content/extractors/metaTags'
import { parsePrice } from '../src/content/extractors/priceParser'
import { extractProductFromPage } from '../src/core/extractionCoordinator'
import { mergeExtractedData } from '../src/core/mergeExtractedData'
import type { ExtractedProductData, FieldValue } from '../src/core/types'

function fixture(name: string): Document {
  const html = readFileSync(resolve(process.cwd(), 'tests', 'fixtures', name), 'utf8')
  return new DOMParser().parseFromString(html, 'text/html')
}

function candidate(
  value: unknown,
  source: FieldValue['source'],
  confidence: number,
): FieldValue {
  return { value, source, confidence }
}

describe('universal extractors', () => {
  it('extracts JSON-LD products and localized offer prices', () => {
    const extracted = extractJsonLdData(fixture('product-jsonld.html'))
    expect(extracted.title?.value).toBe('Hydrating Lotion')
    expect(extracted.brand?.value).toBe('Example Co')
    expect(extracted.price?.value).toBe(1234.56)
    expect(extracted.currency?.value).toBe('EUR')
    expect(extracted.title?.source).toBe('jsonld')
  })

  it('extracts Open Graph and product metadata', () => {
    const extracted = extractMetaTags(fixture('product-meta.html'))
    expect(extracted.title?.value).toBe('Metadata Product')
    expect(extracted.price?.value).toBe(19.95)
    expect(extracted.currency?.value).toBe('EUR')
    expect(extracted.imageUrl?.value).toBe('https://shop.example/meta.jpg')
  })

  it('extracts common product details from generic page markup', () => {
    const extracted = extractGenericDOM(fixture('product-generic-dom.html'))
    expect(extracted.title?.value).toBe('Generic Product')
    expect(extracted.brand?.value).toBe('Generic Brand')
    expect(extracted.price?.value).toBe(12.5)
    expect(extracted.currency?.value).toBe('GBP')
  })
})

describe('price parsing', () => {
  it.each([
    ['€ 1.234,56', 1234.56, 'EUR'],
    ['1 234,50 PLN', 1234.5, 'PLN'],
    ['JPY 1,234', 1234, 'JPY'],
    ['$9.99', 9.99, '$'],
  ])('parses %s without forcing a currency', (input, value, currency) => {
    expect(parsePrice(input)).toEqual({ price: value, currency })
  })

  it('rejects malformed or negative prices', () => {
    expect(parsePrice('not a price')).toBeUndefined()
    expect(parsePrice('-$5.00')).toBeUndefined()
    expect(parsePrice('$-5.00')).toBeUndefined()
  })

  it.each([
    '1 rating',
    '1 offer',
    '250 ml',
    '4.5 out of 5 stars',
    '2 offers from $9.00',
  ])('does not interpret unrelated numeric text as a price: %s', (value) => {
    expect(parsePrice(value)).toBeUndefined()
  })

  it('does not infer USD from a bare dollar symbol', () => {
    expect(parsePrice('$9.00')).toEqual({ price: 9, currency: '$' })
  })

  it('only accepts a bare amount when the source identifies a price field', () => {
    expect(parsePrice('9.00')).toBeUndefined()
    expect(parsePrice('9.00', undefined, { allowBareAmount: true })).toEqual({
      price: 9,
      currency: undefined,
    })
  })

  it('keeps starting prices distinct from established prices', () => {
    expect(parsePrice('from $9.00')).toEqual({
      price: 9,
      currency: '$',
      isStartingPrice: true,
    })
  })
})

describe('retailer adapter and merge behavior', () => {
  it('extracts Amazon-specific product fields through its adapter', () => {
    const extracted = amazonAdapter.extract(fixture('product-amazon.html'))
    expect(extracted.title?.value).toBe('Amazon Lotion 250 ml')
    expect(extracted.brand?.value).toBe('Amazon Basics')
    expect(extracted.price?.value).toBe(8.49)
    expect(extracted.currency?.value).toBe('$')
    expect(extracted.asin?.value).toBe('B000000001')
    expect(extracted.title?.source).toBe('adapter')
  })

  it('extracts Amazon desktop price when the variation selector is absent', () => {
    const extracted = amazonAdapter.extract(fixture('amazon-lattafa.html'))
    expect(extracted.price?.value).toBe(34.99)
    expect(extracted.price?.source).toBe('adapter')
    expect(extracted.startingPrice).toBeUndefined()
  })

  it('keeps an Amazon variation from-price separate and ignores unrelated numbers', () => {
    const extracted = amazonAdapter.extract(fixture('amazon-the-ordinary.html'))
    expect(extracted.price).toBeUndefined()
    expect(extracted.startingPrice?.value).toBe(9)
    expect(extracted.startingCurrency?.value).toBe('$')
    expect(extracted.startingPrice?.source).toBe('adapter')
    expect(parsePrice('1 option from $24.40')).toBeUndefined()
  })

  it('extracts the selected modern Amazon variation from-price without treating its offer count as price', () => {
    const doc = fixture('amazon-selected-from-price.html')
    const extracted = amazonAdapter.extract(doc)
    expect(extracted.price).toBeUndefined()
    expect(extracted.startingPrice).toMatchObject({
      value: 24.4,
      source: 'adapter',
      confidence: 0.95,
    })
    expect(extracted.startingCurrency?.value).toBe('$')

    const liveUrlDocument = new JSDOM(
      readFileSync(resolve(process.cwd(), 'tests', 'fixtures', 'amazon-selected-from-price.html'), 'utf8'),
      { url: 'https://www.amazon.com/dp/B0DNN8Z1PD' },
    ).window.document
    const product = extractProductFromPage(liveUrlDocument)
    expect(product.price).toBeUndefined()
    expect(product.startingPrice).toBe(24.4)
    expect(product.provenance.startingPrice).toEqual({
      source: 'adapter',
      confidence: 0.95,
    })
  })

  it('does not turn a generic rating/quantity into a product price', () => {
    const doc = new DOMParser().parseFromString(
      '<main><h1>Product 250 ml</h1><span class="price">1 rating</span></main>',
      'text/html',
    )
    expect(extractGenericDOM(doc).price).toBeUndefined()
  })

  it('selects the registered adapter by hostname', () => {
    expect(getAdapterForUrl('https://www.amazon.com/dp/B000000001')?.id).toBe('amazon')
    expect(getAdapterForUrl('https://shop.example/product')).toBeUndefined()
    expect(getAdapterForUrl('invalid URL')).toBeUndefined()
  })

  it('applies source priority and records differing field values', () => {
    const jsonld: ExtractedProductData = {
      title: candidate('Preferred title', 'jsonld', 0.9),
      price: candidate(20, 'jsonld', 0.9),
      startingPrice: candidate(9, 'adapter', 0.95),
    }
    const dom: ExtractedProductData = {
      title: candidate('Different title', 'dom', 1),
      price: candidate(20, 'dom', 0.6),
    }

    const merged = mergeExtractedData([dom, jsonld])
    expect(merged.title).toBe('Preferred title')
    expect(merged.provenance?.title).toEqual({ source: 'jsonld', confidence: 0.9 })
    expect(merged.conflicts).toHaveLength(1)
    expect(merged.conflicts?.[0].field).toBe('title')
    expect(merged.conflicts?.[0].alternatives[0].value).toBe('Different title')
    expect(merged.startingPrice).toBe(9)
    expect(merged.provenance?.startingPrice).toEqual({
      source: 'adapter',
      confidence: 0.95,
    })
  })

  it('returns a useful partial product when only generic page data exists', () => {
    const doc = fixture('product-generic-dom.html')
    const product = extractProductFromPage(doc)
    expect(product.title).toBe('Generic Product')
    expect(product.price).toBe(12.5)
    expect(product.provenance.title?.source).toBe('dom')
    expect(product.retailer).toBe('localhost')
  })
})
