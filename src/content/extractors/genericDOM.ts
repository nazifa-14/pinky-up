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

  addField(result, 'title', getProductTitle(doc), 'dom', 0.7)
  addField(result, 'brand',
    getText('[itemprop="brand"] [itemprop="name"]', '[itemprop="brand"]', '[class*="brand"]'),
    'dom', 0.65)
  addField(result, 'category',
    getText('[itemprop="category"]', '[data-product-category]') ||
      getAttribute('[itemprop="category"]', 'content') ||
      getAttribute('[data-product-category]', 'data-product-category'),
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

  addField(result, 'size', getProductSize(doc), 'dom', 0.55)
  addField(result, 'productUrl',
    getAttribute('[itemprop="url"]', 'href'), 'dom', 0.55)
  return result
}

function getProductTitle(doc: Document): string | undefined {
  const selectors = [
    '[itemtype*="Product"] [itemprop="name"]',
    '[data-product-title]',
    'main [itemprop="name"]',
    'article [itemprop="name"]',
    'main h1',
    'article h1',
    'h1',
  ]

  for (const selector of selectors) {
    for (const element of doc.querySelectorAll<HTMLElement>(selector)) {
      if (isUnrelatedPageElement(element)) continue
      const text = element.textContent?.trim().replace(/\s+/g, ' ')
      if (text && isReliableProductTitle(text)) return text
    }
  }
  const productTitleElements = doc.querySelectorAll<HTMLElement>('[class~="product-title"]')
  if (productTitleElements.length === 1) {
    const element = productTitleElements[0]
    const text = element.textContent?.trim().replace(/\s+/g, ' ')
    if (text && !isUnrelatedPageElement(element) && isReliableProductTitle(text)) {
      return text
    }
  }
  return undefined
}

function getProductSize(doc: Document): string | undefined {
  const semanticSelectors = [
    '[itemprop="size"]',
    '[data-product-size]',
  ]
  for (const selector of semanticSelectors) {
    for (const element of doc.querySelectorAll<HTMLElement>(selector)) {
      const value =
        element.getAttribute('content') ||
        element.getAttribute('data-product-size') ||
        element.textContent
      const normalized = value?.trim().replace(/\s+/g, ' ')
      if (
        normalized &&
        !isUnrelatedPageElement(element) &&
        isReliableProductSize(normalized)
      ) {
        return normalized
      }
    }
  }

  const classSelectors = [
    '[class~="product-size"]',
    '[class~="product__size"]',
    '[class~="size-value"]',
  ]
  for (const selector of classSelectors) {
    const elements = doc.querySelectorAll<HTMLElement>(selector)
    if (elements.length !== 1) continue
    const element = elements[0]
    const text = element.textContent?.trim().replace(/\s+/g, ' ')
    if (text && !isUnrelatedPageElement(element) && isReliableProductSize(text)) {
      return text
    }
  }
  return undefined
}

function isUnrelatedPageElement(element: Element): boolean {
  return Boolean(element.closest(
    'nav, header, footer, aside, [role="dialog"], [role="alert"], [role="status"], [aria-live], [hidden], [aria-hidden="true"]',
  ))
}

function isReliableProductTitle(value: string): boolean {
  if (value.length < 3 || value.length > 240) return false
  if (
    /product summary presents key product information|keyboard shortcut|skip to (?:main )?content|use (?:the )?(?:arrow|tab|shift|alt|control|ctrl) keys? to navigate/i
      .test(value)
  ) {
    return false
  }
  return !/^(?:adding to cart|added to cart|not added|product specifications|features\s*(?:&|and)\s*specs|item details|measurements|materials\s*(?:&|and)\s*care|search results|navigation|menu)[.!…]*$/i
    .test(value)
}

function isReliableProductSize(value: string): boolean {
  if (value.length > 100) return false
  if (/keyboard shortcut|product summary|ship to|delivery address|we're showing you items/i.test(value)) {
    return false
  }
  return /\d+(?:[.,]\d+)?\s*(?:fl\s*\.?\s*oz|millilit(?:er|re)s?|ml|lit(?:er|re)s?|l|kilograms?|kg|grams?|g|ounces?|oz|tablets?|capsules?|pieces?|pcs?|units?|count|ct)\b/i
    .test(value)
}
