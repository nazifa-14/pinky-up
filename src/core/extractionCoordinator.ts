import { getAdapterForUrl } from '../adapters/registry'
import type { EvidenceFieldName, ExtractedProductData, Product } from './types'
import { extractGenericDOM } from '../content/extractors/genericDOM'
import { extractJsonLdData } from '../content/extractors/jsonLd'
import { extractMetaTags } from '../content/extractors/metaTags'
import { addField } from '../content/extractors/helpers'
import { mergeExtractedData } from './mergeExtractedData'
import { logExtractedPriceTrace, logProductPriceTrace } from './priceTrace'

export function extractProductFromPage(doc: Document): Product {
  const url = doc.location?.href || doc.URL
  const adapter = getAdapterForUrl(url)
  const hostname = safeHostname(url)
  const jsonLdData = extractJsonLdData(doc)
  logExtractedPriceTrace('extractor.jsonld', jsonLdData)
  const metaData = extractMetaTags(doc)
  logExtractedPriceTrace('extractor.meta', metaData)
  const domData = extractGenericDOM(doc)
  logExtractedPriceTrace('extractor.dom', domData)
  const universal: ExtractedProductData[] = [jsonLdData, metaData, domData]
  if (adapter) {
    const adapterData = adapter.extract(doc)
    logExtractedPriceTrace(`adapter.${adapter.id}`, adapterData)
    universal.push(adapterData)
  }

  const pageFields: ExtractedProductData = {}
  if (adapter) {
    addField(pageFields, 'retailer', adapter.name, 'adapter', 0.9)
  } else if (hostname) {
    addField(pageFields, 'retailer', hostname.replace(/^www\./, ''), 'dom', 0.6)
  }
  if (/^https?:\/\//i.test(url)) {
    addField(pageFields, 'productUrl', url, 'dom', 1)
  }
  universal.push(pageFields)

  const merged = mergeExtractedData(universal)
  const notApplicable = findNotApplicableObservations(merged.observations)
  const product = {
    ...merged,
    provenance: merged.provenance || {},
    conflicts: merged.conflicts || [],
    capturedAt: new Date().toISOString(),
    ...(Object.keys(notApplicable).length ? { notApplicable } : {}),
  }
  logProductPriceTrace('coordinator.merged', product)
  return product
}

function findNotApplicableObservations(
  observations: Product['observations'],
): NonNullable<Product['notApplicable']> {
  const fields: EvidenceFieldName[] = [
    'brand',
    'category',
    'quantity',
    'ingredients',
    'materials',
    'formulation',
    'features',
    'packaging',
  ]
  const result: NonNullable<Product['notApplicable']> = {}
  for (const field of fields) {
    const observation = observations?.[field]?.find(({ value }) => {
      const values = Array.isArray(value) ? value : [value]
      return values.length === 1 &&
        typeof values[0] === 'string' &&
        /^(?:n\/a|not applicable)$/i.test(values[0].trim())
    })
    if (observation) {
      result[field] = { ...observation, value: 'not-applicable' }
    }
  }
  return result
}

function safeHostname(url: string): string | undefined {
  try {
    return new URL(url).hostname
  } catch {
    return undefined
  }
}
