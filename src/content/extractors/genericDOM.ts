import type { ExtractedProductData } from '../../core/types'
import { addField } from './helpers'
import { parsePrice } from './priceParser'

export function extractGenericDOM(doc: Document): ExtractedProductData {
  const result: ExtractedProductData = {}
  const getText = (...selectors: string[]): string | undefined => {
    for (const selector of selectors) {
      const text = doc.querySelector(selector)?.textContent?.trim()
      if (text) return text
    }
    return undefined
  }

  const getAttribute = (selector: string, attribute: string) =>
    doc.querySelector(selector)?.getAttribute(attribute)?.trim() || undefined

  addField(result, 'title',
    getText('[itemprop="name"]', 'h1'), 'dom', 0.7)
  addField(result, 'brand',
    getText('[itemprop="brand"] [itemprop="name"]', '[itemprop="brand"]', '[class*="brand"]'),
    'dom', 0.65)

  const image = doc.querySelector<HTMLImageElement>(
    '[itemprop="image"], main img, article img',
  )
  addField(result, 'imageUrl',
    image?.getAttribute('content') ||
      image?.getAttribute('src') ||
      image?.getAttribute('data-src') ||
      image?.currentSrc,
    'dom', 0.65)

  const currency =
    getAttribute('[itemprop="priceCurrency"]', 'content') ||
    getText('[itemprop="priceCurrency"]')
  const priceCandidates: Array<{ value: string; allowBareAmount: boolean }> = []
  const itemPrice = getAttribute('[itemprop="price"]', 'content')
  const dataPrice = getAttribute('[data-price]', 'data-price')
  if (itemPrice) priceCandidates.push({ value: itemPrice, allowBareAmount: true })
  if (dataPrice) priceCandidates.push({ value: dataPrice, allowBareAmount: true })
  for (const selector of [
    '[class~="price"]',
    '[class*="product-price"]',
    '[class*="sale-price"]',
    '[class*="current-price"]',
  ]) {
    const value = getText(selector)
    if (value) priceCandidates.push({ value, allowBareAmount: false })
  }

  for (const candidate of priceCandidates) {
    const parsedPrice = parsePrice(candidate.value, currency, {
      allowBareAmount: candidate.allowBareAmount,
    })
    if (!parsedPrice) continue
    const priceField = parsedPrice.isStartingPrice ? 'startingPrice' : 'price'
    const currencyField = parsedPrice.isStartingPrice ? 'startingCurrency' : 'currency'
    addField(result, priceField, parsedPrice.price, 'dom', 0.65)
    addField(result, currencyField, parsedPrice.currency, 'dom', 0.65)
    break
  }

  addField(result, 'size',
    getText('[itemprop="size"]', '[class*="size"]'), 'dom', 0.55)
  addField(result, 'productUrl',
    getAttribute('[itemprop="url"]', 'href'), 'dom', 0.55)
  return result
}
