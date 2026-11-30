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

  const title = getProductTitle(doc)
  addField(result, 'title', title?.value, 'dom', 0.7, title?.locator)
  addField(result, 'brand',
    getText('[itemprop="brand"] [itemprop="name"]', '[itemprop="brand"]', '[class*="brand"]'),
    'dom', 0.65, '[itemprop="brand"] / [class*="brand"]')
  addField(result, 'category',
    getText('[itemprop="category"]', '[data-product-category]') ||
      getAttribute('[itemprop="category"]', 'content') ||
      getAttribute('[data-product-category]', 'data-product-category'),
    'dom', 0.65, '[itemprop="category"] / [data-product-category]')

  const image = doc.querySelector<HTMLImageElement>(
    '[itemprop="image"], main img, article img',
  )
  addField(result, 'imageUrl',
    image?.getAttribute('content') ||
      image?.getAttribute('src') ||
      image?.getAttribute('data-src') ||
      image?.currentSrc,
    'dom', 0.65, '[itemprop="image"], main img, article img')

  const currency =
    getAttribute('[itemprop="priceCurrency"]', 'content') ||
    getText('[itemprop="priceCurrency"]')
  const priceCandidates: Array<{
    value: string
    allowBareAmount: boolean
    locator: string
  }> = []
  const itemPrice = getAttribute('[itemprop="price"]', 'content')
  const dataPrice = getAttribute('[data-price]', 'data-price')
  if (itemPrice) {
    priceCandidates.push({
      value: itemPrice,
      allowBareAmount: true,
      locator: '[itemprop="price"]',
    })
  }
  if (dataPrice) {
    priceCandidates.push({
      value: dataPrice,
      allowBareAmount: true,
      locator: '[data-price]',
    })
  }
  for (const selector of [
    '[class~="price"]',
    '[class*="product-price"]',
    '[class*="sale-price"]',
    '[class*="current-price"]',
  ]) {
    const value = getText(selector)
    if (value) priceCandidates.push({ value, allowBareAmount: false, locator: selector })
  }

  for (const candidate of priceCandidates) {
    const parsedPrice = parsePrice(candidate.value, currency, {
      allowBareAmount: candidate.allowBareAmount,
    })
    if (!parsedPrice) continue
    const priceField = parsedPrice.isStartingPrice ? 'startingPrice' : 'price'
    const currencyField = parsedPrice.isStartingPrice ? 'startingCurrency' : 'currency'
    addField(result, priceField, parsedPrice.price, 'dom', 0.65, candidate.locator)
    addField(result, currencyField, parsedPrice.currency, 'dom', 0.65, candidate.locator)
    break
  }

  const size = getProductSize(doc)
  addField(result, 'size', size?.value, 'dom', 0.55, size?.locator)
  addField(result, 'productUrl',
    getAttribute('[itemprop="url"]', 'href'), 'dom', 0.55, '[itemprop="url"]')

  addField(result, 'ingredients',
    getProductValues(doc, '[itemprop="ingredients"], [data-product-ingredients]'),
    'dom', 0.65, '[itemprop="ingredients"], [data-product-ingredients]')
  addField(result, 'materials',
    getProductValues(doc, '[itemprop="material"], [data-product-materials]'),
    'dom', 0.65, '[itemprop="material"], [data-product-materials]')
  addField(result, 'formulation',
    getProductValue(doc, '[itemprop="formulation"], [data-product-formulation]'),
    'dom', 0.65, '[itemprop="formulation"], [data-product-formulation]')
  addField(result, 'features',
    getProductValues(doc, '[itemprop="feature"], [data-product-feature]'),
    'dom', 0.65, '[itemprop="feature"], [data-product-feature]')
  addField(result, 'packaging',
    getProductValue(doc, '[itemprop="packaging"], [data-product-packaging]'),
    'dom', 0.65, '[itemprop="packaging"], [data-product-packaging]')
  return result
}

function getProductValues(doc: Document, selector: string): string[] | undefined {
  const values = Array.from(doc.querySelectorAll<HTMLElement>(selector))
    .filter((element) => !isUnrelatedPageElement(element))
    .map((element) =>
      (element.getAttribute('content') ||
        element.getAttribute('data-product-ingredients') ||
        element.getAttribute('data-product-materials') ||
        element.getAttribute('data-product-feature') ||
        element.textContent)?.trim().replace(/\s+/g, ' '),
    )
    .filter((value): value is string => Boolean(value))
  return values.length ? values : undefined
}

function getProductValue(doc: Document, selector: string): string | undefined {
  return getProductValues(doc, selector)?.[0]
}

function getProductTitle(
  doc: Document,
): { value: string; locator: string } | undefined {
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
      if (text && isReliableProductTitle(text)) return { value: text, locator: selector }
    }
  }
  const productTitleElements = doc.querySelectorAll<HTMLElement>('[class~="product-title"]')
  if (productTitleElements.length === 1) {
    const element = productTitleElements[0]
    const text = element.textContent?.trim().replace(/\s+/g, ' ')
    if (text && !isUnrelatedPageElement(element) && isReliableProductTitle(text)) {
      return { value: text, locator: '[class~="product-title"]' }
    }
  }
  return undefined
}

function getProductSize(
  doc: Document,
): { value: string; locator: string } | undefined {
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
        return { value: normalized, locator: selector }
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
      return { value: text, locator: selector }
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
