import type { ExtractedProductData, FieldProvenance, Product } from '../core/types'
import { addField } from '../content/extractors/helpers'
import { parsePrice } from '../content/extractors/priceParser'
import { logPriceTrace } from '../core/priceTrace'
import {
  CandidateSearchError,
  type CandidateSearchContext,
  type RetailerAdapter,
} from './types'

const maximumSearchResults = 10
const searchTimeoutMs = 12000

export const amazonAdapter: RetailerAdapter = {
  id: 'amazon',
  name: 'Amazon',
  domains: ['amazon.com'],
  async searchProducts(query, context, signal) {
    const sourceUrl = getAmazonSourceUrl(context?.productUrl)
    if (!sourceUrl) {
      throw new CandidateSearchError(
        'unavailable',
        'Amazon search requires a product URL on amazon.com.',
      )
    }

    const searchUrl = new URL('/s', sourceUrl.origin)
    searchUrl.searchParams.set('k', query)
    const controller = new AbortController()
    const abortFromCaller = () => controller.abort()
    signal?.addEventListener('abort', abortFromCaller, { once: true })
    if (signal?.aborted) controller.abort()
    const timeout = setTimeout(() => controller.abort(), searchTimeoutMs)

    try {
      const response = await fetch(searchUrl, {
        credentials: 'include',
        headers: { Accept: 'text/html' },
        signal: controller.signal,
      })
      if (response.status === 403 || response.status === 429) {
        throw new CandidateSearchError(
          'blocked',
          'Amazon blocked the search request. Retry later or search manually.',
        )
      }
      if (!response.ok) {
        throw new CandidateSearchError(
          'unavailable',
          `Amazon search is unavailable (HTTP ${response.status}).`,
        )
      }

      const html = await response.text()
      if (/robot check|captcha|validatecaptcha|automated access/i.test(html)) {
        throw new CandidateSearchError(
          'blocked',
          'Amazon presented a bot-check page. Search manually or retry later.',
        )
      }
      const doc = new DOMParser().parseFromString(html, 'text/html')
      const candidates = parseAmazonSearchResults(doc, {
        ...context,
        productUrl: sourceUrl.href,
      })
      if (candidates.length) return candidates.slice(0, maximumSearchResults)

      if (
        doc.querySelector('#noResultsTitle, .s-no-outline') ||
        /did not match any products|no results for/i.test(doc.body.textContent || '')
      ) {
        return []
      }
      throw new CandidateSearchError(
        'unavailable',
        'Amazon returned no readable product listings. Retry later.',
      )
    } catch (error) {
      if (signal?.aborted) throw error
      if (error instanceof CandidateSearchError) throw error
      if (controller.signal.aborted) {
        throw new CandidateSearchError(
          'unavailable',
          'Amazon search timed out. Retry later.',
        )
      }
      throw new CandidateSearchError(
        'network',
        'Could not reach Amazon search. Check your connection and retry.',
      )
    } finally {
      clearTimeout(timeout)
      signal?.removeEventListener('abort', abortFromCaller)
    }
  },
  extract(doc) {
    const result: ExtractedProductData = {}
    const getText = (...selectors: string[]): string | undefined => {
      for (const selector of selectors) {
        const text = doc.querySelector(selector)?.textContent?.trim()
        if (text) return text
      }
      return undefined
    }

    addField(
      result,
      'title',
      getText('#productTitle', '#title'),
      'adapter',
      0.98,
      '#productTitle, #title',
    )

    const categoryBreadcrumbs = readAmazonBreadcrumbs(doc)
    addField(
      result,
      'category',
      categoryBreadcrumbs[categoryBreadcrumbs.length - 1],
      'adapter',
      0.82,
      '#wayfinding-breadcrumbs_container, #wayfinding-breadcrumbs_feature_div',
    )

    const brand = getText('#bylineInfo', '#brand', 'tr.po-brand td.a-span9')
      ?.replace(/^Visit the /i, '')
      .replace(/ Store$/i, '')
      .trim()
    addField(
      result,
      'brand',
      brand,
      'adapter',
      0.9,
      '#bylineInfo, #brand, tr.po-brand td.a-span9',
    )

    const selectedVariation = doc.querySelector<HTMLElement>(
      '#inline-twister-row-size_name li[data-asin] input[aria-checked="true"], #variation_size_name li[data-asin] input[aria-checked="true"], #inline-twister-row-size_name .a-button-selected, #variation_size_name .a-button-selected',
    )?.closest('li[data-asin]')
    const selectedVariationText =
      selectedVariation?.querySelector('.twister_swatch_price')?.textContent?.trim() ||
      getText(
        '#inline-twister-row-size_name .a-button-selected .twister_swatch_price',
        '#inline-twister-row-size_name .a-button-selected .a-price .a-offscreen',
        '#variation_size_name .a-button-selected .a-price .a-offscreen',
      )
    const normalizedVariationText = selectedVariationText
      ?.replace(/^\s*\d[\d,]*\s+options?\s+/i, '')
      .trim()
    const selectedVariationPrice = [
      '#inline-twister-row-size_name .a-button-selected .twister_swatch_price',
      '#inline-twister-row-size_name .a-button-selected .a-price .a-offscreen',
      '#variation_size_name .a-button-selected .a-price .a-offscreen',
    ]
    const generalPrice = [
      '#corePriceDisplay_desktop_feature_div .a-price:not(.a-text-price) .a-offscreen',
      '#corePriceDisplay_mobile_feature_div .a-price:not(.a-text-price) .a-offscreen',
      '#corePrice_feature_div .a-price:not(.a-text-price) .a-offscreen',
      '#apex_desktop .a-price:not(.a-text-price) .a-offscreen',
      '#price .a-price:not(.a-text-price) .a-offscreen',
      '#price_inside_buybox',
      '#priceblock_ourprice',
      '#priceblock_dealprice',
      '#priceblock_saleprice',
    ]
    const marketplaceCurrency = getAmazonMarketplaceCurrency(doc)
    const selectedVariationParsed = parseAmazonPrice(
      normalizedVariationText,
      marketplaceCurrency,
      { allowBareAmount: true },
    )
    logPriceTrace('amazon.selected-variation.parse', {
      candidate: selectedVariationText,
      price: selectedVariationParsed?.isStartingPrice
        ? undefined
        : selectedVariationParsed?.price,
      currency: selectedVariationParsed?.isStartingPrice
        ? undefined
        : selectedVariationParsed?.currency,
      source: selectedVariationParsed?.isStartingPrice ? undefined : 'adapter',
      confidence: selectedVariationParsed?.isStartingPrice ? undefined : 0.95,
      startingPrice: selectedVariationParsed?.isStartingPrice
        ? selectedVariationParsed.price
        : undefined,
      startingCurrency: selectedVariationParsed?.isStartingPrice
        ? selectedVariationParsed.currency
        : undefined,
      startingSource: selectedVariationParsed?.isStartingPrice ? 'adapter' : undefined,
      startingConfidence: selectedVariationParsed?.isStartingPrice ? 0.95 : undefined,
    })
    const selectedPrice = selectedVariationParsed ||
      findPrice(selectedVariationPrice, doc, marketplaceCurrency)
    const productPrice = selectedPrice ||
      findPrice(generalPrice, doc, marketplaceCurrency)
    if (productPrice) {
      const priceField = productPrice.isStartingPrice ? 'startingPrice' : 'price'
      const currencyField = productPrice.isStartingPrice ? 'startingCurrency' : 'currency'
      const priceLocator = selectedPrice
        ? '#inline-twister-row-size_name .a-button-selected, #variation_size_name .a-button-selected'
        : generalPrice.join(', ')
      addField(result, priceField, productPrice.price, 'adapter', 0.95, priceLocator)
      addField(result, currencyField, productPrice.currency, 'adapter', 0.9, priceLocator)
    }

    const image = doc.querySelector<HTMLImageElement>('#landingImage')
    addField(result, 'imageUrl',
      image?.getAttribute('data-old-hires') ||
        image?.getAttribute('src') ||
        image?.currentSrc,
      'adapter', 0.9)

    const selectedSize = getText(
      '#inline-twister-expanded-dimension-text-size_name',
      '#variation_size_name .selection',
      '#inline-twister-row-size_name .selection',
    )
    const rowSize = getText('#inline-twister-row-size_name')
      ?.match(/Size:\s*([^\n]+)/i)?.[1]?.trim()
    const title = getText('#productTitle')
    const titleSize = title?.match(
      /\d+(?:\.\d+)?\s*(?:fl\.?\s*oz|ounce|oz|ml|l|g|kg)\b/i,
    )?.[0]
    addField(result, 'size', selectedSize || rowSize || titleSize, 'adapter', 0.85)

    const asin = selectedVariation?.getAttribute('data-asin') ||
      doc.querySelector<HTMLInputElement>('input[name="ASIN"]')?.value ||
      doc.querySelector<HTMLInputElement>('#ASIN')?.value ||
      doc.querySelector('[data-asin]')?.getAttribute('data-asin')
    addField(result, 'asin', asin, 'adapter', 0.95, 'input[name="ASIN"], #ASIN, [data-asin]')
    return result
  },
}

export function parseAmazonSearchResults(
  doc: Document,
  context: CandidateSearchContext = {},
): Partial<Product>[] {
  return Array.from(
    doc.querySelectorAll<HTMLElement>(
      'div[data-component-type="s-search-result"][data-asin]',
    ),
  )
    .slice(0, maximumSearchResults)
    .flatMap((card) => {
      const asin = card.getAttribute('data-asin')?.trim()
      if (!asin) return []

      const titleLink = Array.from(
        card.querySelectorAll<HTMLAnchorElement>('a[href*="/dp/"]'),
      ).find((link) => {
        const text = link.textContent?.trim()
        return Boolean(text && !/^(?:\d+\s+)?sizes?$/i.test(text))
      })
      const linkTitle = titleLink?.textContent?.trim()
      const productTitle = linkTitle || card.querySelector('img.s-image')?.getAttribute('alt')?.trim()
      const heading = card.querySelector('h2 span')?.textContent?.trim()
      const brand = heading && productTitle &&
        heading.toLowerCase() !== productTitle.toLowerCase() &&
        !/^(?:sponsored|amazon'?s choice)$/i.test(heading)
        ? heading
        : undefined
      const title = productTitle && brand &&
        productTitle.toLowerCase().startsWith(brand.toLowerCase())
        ? productTitle
        : [brand, productTitle].filter(Boolean).join(' ').trim()
      if (!title) return []

      const sourceUrl = getAmazonSourceUrl(context.productUrl)
      if (!sourceUrl) return []
      const productUrl = new URL(`/dp/${encodeURIComponent(asin)}`, sourceUrl.origin).href
      const priceText = card.querySelector(
        '.a-price:not(.a-text-price) .a-offscreen',
      )?.textContent?.trim()
      const marketplaceCurrency = getAmazonMarketplaceCurrencyFromUrl(sourceUrl.href)
      const price = parseAmazonPrice(priceText, marketplaceCurrency)
      const image = card.querySelector<HTMLImageElement>('img.s-image')
      const imageUrl = image?.getAttribute('src') ||
        image?.getAttribute('data-src') ||
        undefined
      const size = extractSearchResultSize(title)

      const candidate: Partial<Product> = {
        retailer: 'Amazon',
        capturedAt: new Date().toISOString(),
        title,
        brand,
        size,
        productUrl,
        asin,
        imageUrl: absoluteUrl(imageUrl, sourceUrl.origin),
        provenance: {
          retailer: adapterProvenance(0.95),
          title: adapterProvenance(0.88),
          brand: brand ? adapterProvenance(0.72) : undefined,
          size: size ? adapterProvenance(0.7) : undefined,
          productUrl: adapterProvenance(0.95),
          asin: adapterProvenance(0.99),
          imageUrl: imageUrl ? adapterProvenance(0.7) : undefined,
        },
        conflicts: [],
      }
      if (price && !price.isStartingPrice) {
        candidate.price = price.price
        candidate.currency = price.currency
        candidate.provenance!.price = adapterProvenance(0.8)
        candidate.provenance!.currency = adapterProvenance(0.75)
      } else if (price?.isStartingPrice) {
        candidate.startingPrice = price.price
        candidate.startingCurrency = price.currency
        candidate.provenance!.startingPrice = adapterProvenance(0.8)
        candidate.provenance!.startingCurrency = adapterProvenance(0.75)
      }
      return [candidate]
    })
}

function findPrice(
  selectors: string[],
  doc: Document,
  fallbackCurrency?: string,
) {
  for (const selector of selectors) {
    const text = doc.querySelector(selector)?.textContent?.trim()
    const parsed = parseAmazonPrice(text, fallbackCurrency, { allowBareAmount: true })
    if (parsed) return parsed
  }
  return undefined
}

function parseAmazonPrice(
  input: string | number | null | undefined,
  marketplaceCurrency?: string,
  options: { allowBareAmount?: boolean } = {},
) {
  const parsed = parsePrice(input, marketplaceCurrency, options)
  if (
    parsed?.currency === '$' &&
    marketplaceCurrency &&
    isDollarCurrencyCode(marketplaceCurrency)
  ) {
    return { ...parsed, currency: marketplaceCurrency }
  }
  return parsed
}

function isDollarCurrencyCode(value: string): boolean {
  return new Set([
    'USD', 'CAD', 'AUD', 'NZD', 'SGD', 'HKD', 'TWD', 'BND', 'FJD',
    'XCD', 'BBD', 'BSD', 'JMD', 'TTD', 'UYU', 'ARS', 'CLP', 'COP',
    'MXN', 'PEN', 'DOP', 'KYD',
  ]).has(value.toUpperCase())
}

function getAmazonMarketplaceCurrency(doc: Document): string | undefined {
  const explicitCurrency = doc.querySelector<HTMLMetaElement>(
    'meta[property="product:price:currency"], meta[itemprop="priceCurrency"], meta[property="og:price:currency"]',
  )?.content?.trim().toUpperCase()
  return explicitCurrency || getAmazonMarketplaceCurrencyFromUrl(doc.URL)
}

function getAmazonMarketplaceCurrencyFromUrl(value: string): string | undefined {
  try {
    const hostname = new URL(value).hostname.toLowerCase()
    return hostname === 'amazon.com' || hostname.endsWith('.amazon.com')
      ? 'USD'
      : undefined
  } catch {
    return undefined
  }
}

function readAmazonBreadcrumbs(doc: Document): string[] {
  const containers = doc.querySelectorAll(
    '#wayfinding-breadcrumbs_container, #wayfinding-breadcrumbs_feature_div',
  )
  for (const container of containers) {
    const listItems = Array.from(container.querySelectorAll('li'))
      .map((item) =>
        item.textContent?.trim().replace(/\s+/g, ' ')
          .replace(/^[›>»\s]+|[›>»\s]+$/g, ''),
      )
      .filter((text): text is string => Boolean(text) && !/^[›>»]+$/.test(text))
    if (listItems.length) return listItems

    const labels = Array.from(
      container.querySelectorAll('a, [aria-current="page"]'),
    )
      .map((item) => item.textContent?.trim().replace(/\s+/g, ' '))
      .filter((text): text is string => Boolean(text))
    if (labels.length) return labels
  }
  return []
}

function getAmazonSourceUrl(productUrl?: string): URL | undefined {
  if (!productUrl) return undefined
  try {
    const url = new URL(productUrl)
    return url.hostname === 'amazon.com' || url.hostname.endsWith('.amazon.com')
      ? url
      : undefined
  } catch {
    return undefined
  }
}

function extractSearchResultSize(title: string): string | undefined {
  return title.match(
    /\b(?:\d+\s*[x×]\s*)?\d+(?:[.,]\d+)?\s*(?:fl\.?\s*oz|ml|l|g|kg|oz|tablets?|pieces?|units?|ct)\b(?:\s*(?:\(\s*pack\s+of\s+\d+\s*\)|pack\s+of\s+\d+|[x×]\s*\d+|\d+-pack))?/i,
  )?.[0]
}

function absoluteUrl(value: string | undefined, origin: string): string | undefined {
  if (!value) return undefined
  try {
    return new URL(value, origin).href
  } catch {
    return undefined
  }
}

function adapterProvenance(confidence: number): FieldProvenance {
  return { source: 'adapter', confidence }
}
