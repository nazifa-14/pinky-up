//main function is to find structured product information in the webpage and extract it automatically

import type { Product } from './types'

export function extractJsonLd(
  doc: Document = document,
): Partial<Product> | null {

  // to find all JSON-LD scripts in the webpage
  const scripts = doc.querySelectorAll(
    'script[type="application/ld+json"]'
  )

  for (const script of scripts) {
    try {
      // convert JSON text into a JavaScript object
      const data = JSON.parse(script.textContent || '')

      // check whether the data describes a product
      const products = findProducts(data)

      if (products.length > 0) {
        const product = products[0]
        const offer = Array.isArray(product.offers)
          ? product.offers[0]
          : product.offers

        return {
          title: product.name,
          brand:
            typeof product.brand === 'string'
              ? product.brand
              : product.brand?.name,
          price: offer?.price
            ? Number(offer.price)
            : undefined,
          currency: offer?.priceCurrency,
          imageUrl: Array.isArray(product.image)
            ? product.image[0]
            : product.image,
        }
      }
    } catch {
      // ignore invalid JSON-LD and check the next script
      continue
    }
  }

  return null
}

// find Product objects, including nested @graph objects
function findProducts(data: any): any[] {
  if (Array.isArray(data)) {
    return data.flatMap(findProducts)
  }

  if (!data || typeof data !== 'object') {
    return []
  }

  const type = data['@type']
  const isProduct = Array.isArray(type)
    ? type.includes('Product')
    : type === 'Product'

  const results = isProduct ? [data] : []

  if (data['@graph']) {
    results.push(...findProducts(data['@graph']))
  }

  return results
}
