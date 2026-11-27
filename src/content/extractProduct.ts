//main job is to combine the results of both methods (JSON LD and DOM) to extract product information

import type { Product } from '../core/types'
import { extractJsonLd } from '../core/extractJsonLd'
import { extractAmazonDOM } from './selectors/amazon'

export function extractProduct(
  doc: Document = document,
): Partial<Product> {

  // Extract information using both methods
  const jsonLdData = extractJsonLd(doc)
  const domData = extractAmazonDOM(doc)

  // Combine the results, preferring JSON-LD when available
  const product: Partial<Product> = {
    retailer: 'Amazon',

    title: jsonLdData?.title || domData.title,
    brand: jsonLdData?.brand || domData.brand,

    price: jsonLdData?.price ?? domData.price,
    currency: jsonLdData?.currency || domData.currency,

    size: domData.size,

    imageUrl: jsonLdData?.imageUrl || domData.imageUrl,

    productUrl: doc.location?.href || '',
    asin: domData.asin,
  }

  return product
}
