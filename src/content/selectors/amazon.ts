
import type { Product } from '../../core/types'

export function extractAmazonDOM(
  doc: Document = document,
): Partial<Product> {

  // Helper: get text from the first matching selector
  const getText = (selectors: string[]): string | undefined => {
    for (const selector of selectors) {
      const text = doc.querySelector(selector)?.textContent?.trim()
      if (text) return text
    }
    return undefined
  }

  // 1. Extract product title
  const title = getText(['#productTitle'])

  // 2. Extract brand
  let brand = getText([
    '#bylineInfo',
    '#brand',
    'tr.po-brand td.a-span9',
  ])

  // Clean Amazon's "Visit the ... Store" format
  brand = brand
    ?.replace(/^Visit the /i, '')
    .replace(/ Store$/i, '')
    .trim()

  // 3. Extract price from the selected variation
  const selectedPriceText = getText([
    '#inline-twister-row-size_name .a-button-selected .twister_swatch_price',
  ])

  const priceMatch = selectedPriceText?.match(
    /\$([\d,]+(?:\.\d{1,2})?)/
  )

  const price = priceMatch
    ? Number(priceMatch[1].replace(/,/g, ''))
    : undefined

  // 4. Extract product image
  const image = doc.querySelector<HTMLImageElement>('#landingImage')

  const imageUrl =
    image?.getAttribute('data-old-hires') ||
    image?.getAttribute('src') ||
    image?.currentSrc ||
    undefined

  // 5. Extract selected product size
  const sizeFromPage = getText([
    '#inline-twister-expanded-dimension-text-size_name',
    '#variation_size_name .selection',
    '#inline-twister-row-size_name .selection',
  ])

  const sizeRowText = getText([
    '#inline-twister-row-size_name',
  ])

  const sizeFromRow = sizeRowText?.match(
    /Size:\s*([^\n]+)/i
  )?.[1]?.trim()

  const sizeFromTitle = title?.match(
    /\d+(?:\.\d+)?\s*(?:fl\.?\s*oz|ounce|oz|ml|l|g|kg)\b/i
  )?.[0]

  const size = sizeFromPage || sizeFromRow || sizeFromTitle

  // 6. Extract ASIN
  const asin =
    doc.querySelector<HTMLInputElement>('input[name="ASIN"]')?.value ||
    doc.querySelector<HTMLInputElement>('#ASIN')?.value ||
    doc.querySelector('[data-asin]')?.getAttribute('data-asin') ||
    undefined

  return {
    retailer: 'Amazon',
    title,
    brand,
    price,
    currency: 'USD',
    size,
    imageUrl,
    productUrl: doc.location?.href || '',
    asin,
  }
}
