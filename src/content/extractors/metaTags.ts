import type { ExtractedProductData } from '../../core/types'
import { addField } from './helpers'
import { parsePrice } from './priceParser'

export function extractMetaTags(doc: Document): ExtractedProductData {
  const result: ExtractedProductData = {}
  const getMeta = (...selectors: string[]) => {
    for (const selector of selectors) {
      const value = doc.querySelector<HTMLMetaElement>(selector)
        ?.getAttribute('content')?.trim()
      if (value) return { value, locator: selector }
    }
    return undefined
  }
  const getContent = (...selectors: string[]): string | undefined => {
    return getMeta(...selectors)?.value
  }

  const title = getMeta('meta[property="og:title"]', 'meta[name="twitter:title"]')
  addField(result, 'title',
    title?.value, 'meta', 0.8, title?.locator)
  const brand = getMeta('meta[property="product:brand"]', 'meta[name="brand"]')
  addField(result, 'brand',
    brand?.value, 'meta', 0.75, brand?.locator)
  const category = getMeta(
    'meta[property="product:category"]',
    'meta[name="category"]',
    'meta[property="category"]',
  )
  addField(result, 'category',
    category?.value, 'meta', 0.75, category?.locator)
  const image = getMeta('meta[property="og:image"]', 'meta[name="twitter:image"]')
  addField(result, 'imageUrl',
    image?.value, 'meta', 0.8, image?.locator)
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
    const priceMeta = getMeta(
      'meta[property="product:price:amount"]',
      'meta[property="og:price:amount"]',
      'meta[itemprop="price"]',
    )
    addField(result, priceField, price.price, 'meta', 0.85, priceMeta?.locator)
    addField(result, currencyField, price.currency, 'meta', 0.85, priceMeta?.locator)
  }

  addMetaListField(result, doc, 'ingredients', [
    'meta[property="product:ingredients"]',
    'meta[name="ingredients"]',
  ])
  addMetaListField(result, doc, 'materials', [
    'meta[property="product:materials"]',
    'meta[name="materials"]',
  ])
  addMetaTextField(result, doc, 'formulation', [
    'meta[property="product:formulation"]',
    'meta[name="formulation"]',
  ])
  addMetaListField(result, doc, 'features', [
    'meta[property="product:features"]',
    'meta[name="features"]',
    'meta[property="product:feature"]',
  ])
  addMetaTextField(result, doc, 'packaging', [
    'meta[property="product:packaging"]',
    'meta[name="packaging"]',
  ])

  return result
}

function addMetaTextField(
  result: ExtractedProductData,
  doc: Document,
  field: 'formulation' | 'packaging',
  selectors: string[],
): void {
  for (const selector of selectors) {
    const value = doc.querySelector<HTMLMetaElement>(selector)
      ?.getAttribute('content')?.trim()
    if (!value) continue
    addField(result, field, value, 'meta', 0.7, selector)
    return
  }
}

function addMetaListField(
  result: ExtractedProductData,
  doc: Document,
  field: 'ingredients' | 'materials' | 'features',
  selectors: string[],
): void {
  for (const selector of selectors) {
    const value = doc.querySelector<HTMLMetaElement>(selector)
      ?.getAttribute('content')?.trim()
    if (!value) continue
    addField(result, field, [value], 'meta', 0.7, selector)
    return
  }
}
