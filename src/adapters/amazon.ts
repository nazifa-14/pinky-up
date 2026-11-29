import type { ExtractedProductData } from '../core/types'
import { addField } from '../content/extractors/helpers'
import { parsePrice } from '../content/extractors/priceParser'
import { logPriceTrace } from '../core/priceTrace'
import type { RetailerAdapter } from './types'

export const amazonAdapter: RetailerAdapter = {
  id: 'amazon',
  name: 'Amazon',
  domains: ['amazon.com'],
  extract(doc) {
    const result: ExtractedProductData = {}
    const getText = (...selectors: string[]): string | undefined => {
      for (const selector of selectors) {
        const text = doc.querySelector(selector)?.textContent?.trim()
        if (text) return text
      }
      return undefined
    }

    addField(result, 'title', getText('#productTitle'), 'adapter', 0.98)

    const brand = getText('#bylineInfo', '#brand', 'tr.po-brand td.a-span9')
      ?.replace(/^Visit the /i, '')
      .replace(/ Store$/i, '')
      .trim()
    addField(result, 'brand', brand, 'adapter', 0.9)

    const selectedVariation = doc.querySelector<HTMLInputElement>(
      '#inline-twister-row-size_name li[data-asin] input[aria-checked="true"]',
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
    const selectedVariationParsed = parsePrice(
      normalizedVariationText,
      undefined,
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
    const selectedPrice = selectedVariationParsed || findPrice(selectedVariationPrice, doc)
    const productPrice = selectedPrice || findPrice(generalPrice, doc)
    if (productPrice) {
      const priceField = productPrice.isStartingPrice ? 'startingPrice' : 'price'
      const currencyField = productPrice.isStartingPrice ? 'startingCurrency' : 'currency'
      addField(result, priceField, productPrice.price, 'adapter', 0.95)
      addField(result, currencyField, productPrice.currency, 'adapter', 0.9)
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

    const asin =
      doc.querySelector<HTMLInputElement>('input[name="ASIN"]')?.value ||
      doc.querySelector<HTMLInputElement>('#ASIN')?.value ||
      doc.querySelector('[data-asin]')?.getAttribute('data-asin')
    addField(result, 'asin', asin, 'adapter', 0.95)
    return result
  },
}

function findPrice(
  selectors: string[],
  doc: Document,
) {
  for (const selector of selectors) {
    const text = doc.querySelector(selector)?.textContent?.trim()
    const parsed = parsePrice(text, undefined, { allowBareAmount: true })
    if (parsed) return parsed
  }
  return undefined
}
