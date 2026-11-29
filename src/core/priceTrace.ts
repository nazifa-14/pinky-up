import type {
  ExtractedProductData,
  ExtractionSource,
} from './types'

interface PriceTrace {
  price?: number
  currency?: string
  source?: ExtractionSource
  confidence?: number
  currencySource?: ExtractionSource
  currencyConfidence?: number
  startingPrice?: number
  startingCurrency?: string
  startingSource?: ExtractionSource
  startingConfidence?: number
  startingCurrencySource?: ExtractionSource
  startingCurrencyConfidence?: number
  candidate?: string
}

export function logPriceTrace(stage: string, trace: PriceTrace): void {
  console.debug('[PinkyUp][price-trace]', stage, {
    candidate: trace.candidate ?? null,
    price: trace.price ?? null,
    currency: trace.currency ?? null,
    source: trace.source ?? null,
    confidence: trace.confidence ?? null,
    currencySource: trace.currencySource ?? null,
    currencyConfidence: trace.currencyConfidence ?? null,
    startingPrice: trace.startingPrice ?? null,
    startingCurrency: trace.startingCurrency ?? null,
    startingSource: trace.startingSource ?? null,
    startingConfidence: trace.startingConfidence ?? null,
    startingCurrencySource: trace.startingCurrencySource ?? null,
    startingCurrencyConfidence: trace.startingCurrencyConfidence ?? null,
  })
}

export function logExtractedPriceTrace(
  stage: string,
  data: ExtractedProductData,
): void {
  const price = data.price
  const currency = data.currency
  const startingPrice = data.startingPrice
  const startingCurrency = data.startingCurrency
  logPriceTrace(stage, {
    price: typeof price?.value === 'number' ? price.value : undefined,
    currency: typeof currency?.value === 'string' ? currency.value : undefined,
    source: price?.source,
    confidence: price?.confidence,
    currencySource: currency?.source,
    currencyConfidence: currency?.confidence,
    startingPrice: typeof startingPrice?.value === 'number'
      ? startingPrice.value
      : undefined,
    startingCurrency: typeof startingCurrency?.value === 'string'
      ? startingCurrency.value
      : undefined,
    startingSource: startingPrice?.source,
    startingConfidence: startingPrice?.confidence,
    startingCurrencySource: startingCurrency?.source,
    startingCurrencyConfidence: startingCurrency?.confidence,
  })
}

export function logProductPriceTrace(
  stage: string,
  product: unknown,
): void {
  const fields = isRecord(product) ? product : {}
  const provenance = isRecord(fields.provenance) ? fields.provenance : {}
  const getProvenance = (field: string) => {
    const entry = isRecord(provenance[field]) ? provenance[field] : {}
    return {
      source: isExtractionSource(entry.source) ? entry.source : undefined,
      confidence: typeof entry.confidence === 'number' ? entry.confidence : undefined,
    }
  }
  const priceProvenance = getProvenance('price')
  const currencyProvenance = getProvenance('currency')
  const startingProvenance = getProvenance('startingPrice')
  const startingCurrencyProvenance = getProvenance('startingCurrency')

  logPriceTrace(stage, {
    price: typeof fields.price === 'number' ? fields.price : undefined,
    currency: typeof fields.currency === 'string' ? fields.currency : undefined,
    source: priceProvenance.source,
    confidence: priceProvenance.confidence,
    currencySource: currencyProvenance.source,
    currencyConfidence: currencyProvenance.confidence,
    startingPrice: typeof fields.startingPrice === 'number'
      ? fields.startingPrice
      : undefined,
    startingCurrency: typeof fields.startingCurrency === 'string'
      ? fields.startingCurrency
      : undefined,
    startingSource: startingProvenance.source,
    startingConfidence: startingProvenance.confidence,
    startingCurrencySource: startingCurrencyProvenance.source,
    startingCurrencyConfidence: startingCurrencyProvenance.confidence,
  })
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

function isExtractionSource(value: unknown): value is ExtractionSource {
  return value === 'jsonld' || value === 'meta' ||
    value === 'dom' || value === 'adapter'
}
