import type { ExtractedProductData } from '../../core/types'
import { addField } from './helpers'
import { parsePrice } from './priceParser'

export function extractMetaTags(doc: Document): ExtractedProductData {
  const result: ExtractedProductData = {}
  const getContent = (...selectors: string[]): string | undefined => {
    for (const selector of selectors) {
      const value = doc.querySelector<HTMLMetaElement>(selector)
        ?.getAttribute('content')?.trim()
      if (value) return value
    }
    return undefined
  }

  addField(result, 'title',
    getContent('meta[property="og:title"]', 'meta[name="twitter:title"]'),
    'meta', 0.8)
  addField(result, 'brand',
    getContent('meta[property="product:brand"]', 'meta[name="brand"]'),
    'meta', 0.75)
  addField(result, 'category',
    getContent(
      'meta[property="product:category"]',
      'meta[name="category"]',
      'meta[property="category"]',
    ),
    'meta', 0.75)
  addField(result, 'imageUrl',
    getContent('meta[property="og:image"]', 'meta[name="twitter:image"]'),
    'meta', 0.8)
  const currency = getContent(
    'meta[property="product:price:currency"]',
    'meta[itemprop="priceCurrency"]',
  )
  addField(result, 'currency', currency, 'meta', 0.85)

  const priceText = getContent(
    'meta[property="product:price:amount"]',
    'meta[property="og:price:amount"]',
    'meta[itemprop="price"]',
  )
  const price = parsePrice(priceText, currency, { allowBareAmount: true })
  if (price) {
    const priceField = price.isStartingPrice ? 'startingPrice' : 'price'
    const currencyField = price.isStartingPrice ? 'startingCurrency' : 'currency'
    addField(result, priceField, price.price, 'meta', 0.85)
    addField(result, currencyField, price.currency, 'meta', 0.85)
  }

  return result
}
