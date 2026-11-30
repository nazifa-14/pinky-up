// @vitest-environment jsdom
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
// @ts-expect-error jsdom has no bundled type declarations
import { JSDOM } from 'jsdom'
import { describe, expect, it } from 'vitest'
import { amazonAdapter, parseAmazonSearchResults } from '../src/adapters/amazon'
import { getAdapterForUrl } from '../src/adapters/registry'
import { extractGenericDOM } from '../src/content/extractors/genericDOM'
import { extractJsonLdData } from '../src/content/extractors/jsonLd'
import { extractMetaTags } from '../src/content/extractors/metaTags'
import { parsePrice } from '../src/content/extractors/priceParser'
import { compareCategories } from '../src/core/comparison'
import { extractProductFromPage } from '../src/core/extractionCoordinator'
import { rankCandidates } from '../src/core/findCandidates'
import { mergeExtractedData } from '../src/core/mergeExtractedData'
import { normalizeProduct } from '../src/core/normalizeProduct'
import { discoverCandidateProducts } from '../src/core/findCandidates'
import { runProductMatching } from '../src/core/matchingWorkflow'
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

  it('extracts only explicitly marked product composition and attribute details', () => {
    const doc = fixture('product-evidence-sources.html')
    const jsonLd = extractJsonLdData(doc)
    const generic = extractGenericDOM(doc)
    const product = extractProductFromPage(doc)

    expect(jsonLd.ingredients?.value).toEqual(['Water, Glycerin'])
    expect(jsonLd.materials?.value).toEqual(['Aluminum'])
    expect(jsonLd.formulation?.value).toBe('gel')
    expect(jsonLd.features?.value).toEqual(['Fragrance-free'])
    expect(jsonLd.packaging?.value).toBe('tube')
    expect(jsonLd.formulation?.locator).toBe('JSON-LD script 1')
    expect(generic.ingredients?.value).toEqual(['Water, Glycerin'])
    expect(generic.materials?.value).toEqual(['Aluminum'])
    expect(generic.features?.value).toEqual(['Fragrance-free', 'Recyclable tube'])

    expect(product.formulation).toBe('gel')
    expect(product.notApplicable?.formulation?.source).toBe('meta')
    expect(product.observations?.brand?.map(({ source }) => source))
      .toEqual(['jsonld', 'meta'])
    expect(product.observations?.features?.map(({ source }) => source))
      .toEqual(['jsonld', 'meta', 'dom'])
    expect(product.conflicts.some(({ field }) => field === 'formulation')).toBe(true)
    expect(product.capturedAt).toMatch(/^\d{4}-\d{2}-\d{2}T/)
  })

  it('extracts explicit category values without inferring them from titles', () => {
    const jsonLdDoc = new DOMParser().parseFromString(
      '<script type="application/ld+json">{"@type":"Product","name":"Example","category":["Beauty","Deodorants & Antiperspirants"]}</script>',
      'text/html',
    )
    expect(extractJsonLdData(jsonLdDoc).category).toMatchObject({
      value: 'Deodorants & Antiperspirants',
      source: 'jsonld',
    })

    const metaDoc = new DOMParser().parseFromString(
      '<meta property="product:category" content="Deodorant">',
      'text/html',
    )
    expect(extractMetaTags(metaDoc).category).toMatchObject({
      value: 'Deodorant',
      source: 'meta',
    })

    const domDoc = new DOMParser().parseFromString(
      '<span itemprop="category">Deodorants &amp; Antiperspirants</span>',
      'text/html',
    )
    expect(extractGenericDOM(domDoc).category).toMatchObject({
      value: 'Deodorants & Antiperspirants',
      source: 'dom',
    })
  })

  it('extracts a generic size only from explicit product-size markup', () => {
    const doc = new DOMParser().parseFromString(
      '<main><span itemprop="size">2.65 oz</span><p class="a-size-base">Delivery address information</p></main>',
      'text/html',
    )
    expect(extractGenericDOM(doc).size?.value).toBe('2.65 oz')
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
    expect(extracted.category?.value).toBe('Deodorants & Antiperspirants')
    expect(extracted.category?.source).toBe('adapter')
    expect(extracted.price?.value).toBe(8.49)
    expect(extracted.currency?.value).toBe('$')
    expect(extracted.asin?.value).toBe('B000000001')
    expect(extracted.title?.source).toBe('adapter')
  })

  it('extracts Native source identity and leaf breadcrumb without using the accessibility heading', () => {
    const html = readFileSync(
      resolve(process.cwd(), 'tests', 'fixtures', 'amazon-native-deodorant.html'),
      'utf8',
    )
    const doc = new JSDOM(html, {
      url: 'https://www.amazon.com/dp/B07GB3NVN1',
    }).window.document
    const product = extractProductFromPage(doc)

    expect(product.asin).toBe('B07GB3NVN1')
    expect(product.provenance.asin).toEqual({ source: 'adapter', confidence: 0.95 })
    expect(product.title)
      .toBe('Native Aluminum-Free Deodorant for Women & Men, Coconut & Vanilla, 2.65oz')
    expect(extractGenericDOM(doc).title?.value).toBe(product.title)
    expect(extractGenericDOM(doc).size).toBeUndefined()
    expect(product.size).toBe('2.65 Ounce (Pack of 1)')
    expect(product.provenance.size).toEqual({ source: 'adapter', confidence: 0.85 })
    expect(product.category).toBe('Deodorant')
    expect(product.provenance.category).toEqual({ source: 'adapter', confidence: 0.82 })
    const sourceCategory = normalizeProduct(product).category
    expect(sourceCategory.value).toBe('deodorant')
    expect(compareCategories(sourceCategory, normalizeProduct({
      category: 'deodorant',
    }).category)).toEqual({ state: 'match' })
    expect(compareCategories(sourceCategory, normalizeProduct({
      category: 'skincare',
    }).category)).toEqual({ state: 'mismatch' })
    const categoryCandidate = {
      title: product.title,
      brand: 'Native',
      category: 'Deodorant',
      size: '2.65 oz',
    }
    const matching = rankCandidates(normalizeProduct(product), [categoryCandidate])
    expect(matching.candidates[0].reasons).toContain('category-matches')
    const mismatching = rankCandidates(normalizeProduct(product), [{
      ...categoryCandidate,
      category: 'skincare',
    }])
    expect(mismatching.rejected[0].reasons).toContain('category-mismatch')
    expect(product.conflicts).toEqual([])
  })

  it('supports Amazon breadcrumbs whose labels are spans instead of links', () => {
    const doc = new DOMParser().parseFromString(
      '<div id="wayfinding-breadcrumbs_feature_div"><ul><li><span>Deodorants &amp; Antiperspirants</span></li><li><span>›</span></li><li><span>Deodorant</span></li></ul></div>',
      'text/html',
    )
    expect(amazonAdapter.extract(doc).category).toMatchObject({
      value: 'Deodorant',
      source: 'adapter',
      confidence: 0.82,
    })
  })

  it('excludes the extracted Native ASIN from its duplicate Amazon search card before ranking', async () => {
    const sourceHtml = readFileSync(
      resolve(process.cwd(), 'tests', 'fixtures', 'amazon-native-deodorant.html'),
      'utf8',
    )
    const source = extractProductFromPage(new JSDOM(sourceHtml, {
      url: 'https://www.amazon.com/dp/B07GB3NVN1',
    }).window.document)
    const searchHtml = readFileSync(
      resolve(process.cwd(), 'tests', 'fixtures', 'amazon-native-search-result.html'),
      'utf8',
    )
    const searchResults = parseAmazonSearchResults(
      new JSDOM(searchHtml).window.document,
      { productUrl: source.productUrl },
    )
    const adapters = [{
      id: 'fixture-amazon',
      name: 'Amazon fixture',
      searchProducts: async () => searchResults,
    }]
    const normalizedSource = normalizeProduct(source)

    expect(normalizedSource.raw.asin).toBe('B07GB3NVN1')
    expect(searchResults[0].asin).toBe('B07GB3NVN1')
    const discovery = await discoverCandidateProducts(normalizedSource, { adapters })
    expect(discovery.candidates).toEqual([])

    const result = await runProductMatching(source, { adapters })
    expect(result.sameBrand).toEqual([])
    expect(result.sameBrandNoTwinFound).toBe(true)

    const pageUrlSource = {
      ...source,
      productUrl: 'https://www.amazon.com/dp/B0VARIANT1/ref=detail',
    }
    const resultForPageIdentifier = await discoverCandidateProducts(
      normalizeProduct(pageUrlSource),
      {
        adapters: [{
          ...adapters[0],
          searchProducts: async () => [{
            ...searchResults[0],
            asin: 'B0VARIANT1',
            productUrl: 'https://www.amazon.com/dp/B0VARIANT1',
          }],
        }],
      },
    )
    expect(resultForPageIdentifier.candidates).toEqual([])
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
    expect(product.startingCurrency).toBe('USD')
  })

  it('uses the selected Amazon variation price and ASIN instead of a different variation or general price', () => {
    const extracted = amazonAdapter.extract(fixture('amazon-selected-variant-price.html'))

    expect(extracted.price).toMatchObject({
      value: 13.97,
      source: 'adapter',
      confidence: 0.95,
      locator: expect.stringContaining('a-button-selected'),
    })
    expect(extracted.asin?.value).toBe('B0SECRET001')
    expect(extracted.startingPrice).toBeUndefined()
  })

  it('keeps an Amazon selected-variation starting price separate from actual price', () => {
    const extracted = amazonAdapter.extract(
      fixture('amazon-selected-variant-from-price.html'),
    )

    expect(extracted.price).toBeUndefined()
    expect(extracted.startingPrice?.value).toBe(9.79)
    expect(extracted.asin?.value).toBe('B0SECRET001')
    expect(extracted.startingCurrency?.value).toBe('$')
  })

  it('returns no actual price for Amazon range-only and out-of-stock listings', () => {
    const rangeDoc = new JSDOM(
      '<div id="corePriceDisplay_desktop_feature_div"><span class="a-price"><span class="a-offscreen">$12.99 - $19.99</span></span></div>',
      { url: 'https://www.amazon.com/dp/B0RANGE001' },
    ).window.document
    const rangeExtracted = amazonAdapter.extract(rangeDoc)
    expect(rangeExtracted.price).toBeUndefined()

    const oosDoc = new JSDOM(
      '<div id="availability"><span>Currently unavailable.</span></div><span id="productTitle">Out of Stock Item</span>',
      { url: 'https://www.amazon.com/dp/B0OOS00001' },
    ).window.document
    const oosExtracted = amazonAdapter.extract(oosDoc)
    expect(oosExtracted.price).toBeUndefined()
    expect(oosExtracted.startingPrice).toBeUndefined()
  })

  it('disambiguates a dollar symbol only inside the Amazon.com adapter', () => {
    const amazonDoc = new JSDOM(
      '<span id="priceblock_ourprice">$9.00</span>',
      { url: 'https://www.amazon.com/dp/B000000001' },
    ).window.document
    const otherDoc = new JSDOM(
      '<span id="priceblock_ourprice">$9.00</span>',
      { url: 'https://shop.example/product' },
    ).window.document

    expect(amazonAdapter.extract(amazonDoc).currency?.value).toBe('USD')
    expect(amazonAdapter.extract(otherDoc).currency?.value).toBe('$')
    expect(parsePrice('$9.00')).toEqual({ price: 9, currency: '$' })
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
    expect(merged.conflicts?.[0].chosen).toEqual({
      value: 'Preferred title',
      source: 'jsonld',
      confidence: 0.9,
    })

    expect(merged.conflicts?.[0].alternatives[0]).toEqual({
      value: 'Different title',
      source: 'dom',
      confidence: 1,
    })
    expect(merged.startingPrice).toBe(9)
    expect(merged.provenance?.startingPrice).toEqual({
      source: 'adapter',
      confidence: 0.95,
    })
  })

  it('records disagreement between selected-variant and structured prices', () => {
    const merged = mergeExtractedData([
      { price: candidate(9.79, 'jsonld', 0.95) },
      { price: candidate(13.97, 'adapter', 0.95) },
    ])

    expect(merged.price).toBe(13.97)
    expect(merged.conflicts).toContainEqual(expect.objectContaining({
      field: 'price',
      chosen: expect.objectContaining({ value: 13.97, source: 'adapter' }),
      alternatives: [expect.objectContaining({ value: 9.79, source: 'jsonld' })],
    }))
    expect(merged.observations?.price?.map(({ value }) => value))
      .toEqual([13.97, 9.79])
  })

  it('uses an adapter currency code to resolve an otherwise ambiguous dollar symbol', () => {
    const merged = mergeExtractedData([
      { currency: candidate('$', 'dom', 0.65) },
      { currency: candidate('USD', 'adapter', 0.9) },
    ])

    expect(merged.currency).toBe('USD')
    expect(merged.conflicts).toEqual([])
    expect(merged.observations?.currency?.map(({ value }) => value))
      .toEqual(['USD', '$'])
  })

  it('retains agreeing observations and points conflicts to their source observations', () => {
    const merged = mergeExtractedData([
      { brand: candidate('Example Brand', 'dom', 0.6) },
      {
        brand: candidate('Example Brand', 'jsonld', 0.9),
        title: candidate('Different title', 'meta', 0.8),
      },
      { title: candidate('Selected title', 'adapter', 0.95) },
    ])

    expect(merged.observations?.brand?.map(({ source }) => source))
      .toEqual(['jsonld', 'dom'])
    expect(merged.conflicts?.[0].observationIndexes).toEqual({
      chosen: 0,
      alternatives: [1],
    })
    expect(merged.observations?.title?.[0].value).toBe('Selected title')
    expect(merged.observations?.title?.[1].value).toBe('Different title')
  })

  it('does not report a conflict for a shortened title that preserves the same product terms', () => {
    const fullTitle =
      'Native Aluminum-Free Deodorant for Women & Men, Coconut & Vanilla, 2.65oz'
    const merged = mergeExtractedData([
      { title: candidate('Native Deodorant', 'dom', 0.7) },
      { title: candidate(fullTitle, 'adapter', 0.98) },
    ])

    expect(merged.title).toBe(fullTitle)
    expect(merged.provenance?.title).toEqual({ source: 'adapter', confidence: 0.98 })
    expect(merged.conflicts).toEqual([])
  })

  it('keeps title conflicts when an explicit quantity differs', () => {
    const merged = mergeExtractedData([
      { title: candidate('Native Deodorant 2.65 oz', 'dom', 0.7) },
      {
        title: candidate(
          'Native Aluminum-Free Deodorant for Women & Men, Coconut & Vanilla, 2.65 fl oz',
          'adapter',
          0.98,
        ),
      },
    ])

    expect(merged.conflicts).toHaveLength(1)
    expect(merged.conflicts?.[0].field).toBe('title')
    expect(merged.conflicts?.[0].alternatives[0].value)
      .toBe('Native Deodorant 2.65 oz')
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
