import type { ExtractedProductData } from '../../core/types'
import { addField } from './helpers'
import { parsePrice } from './priceParser'

export function extractJsonLdData(doc: Document): ExtractedProductData {
  const result: ExtractedProductData = {}
  const scripts = doc.querySelectorAll('script[type="application/ld+json"]')

  for (const [scriptIndex, script] of Array.from(scripts).entries()) {
    try {
      const products = findProducts(JSON.parse(script.textContent || ''))
      const product = products[0]
      if (!product) continue
      const locator = `JSON-LD script ${scriptIndex + 1}`

      const offer = Array.isArray(product.offers)
        ? product.offers.find((item: unknown) => isRecord(item))
        : product.offers
      const currency = typeof offer?.priceCurrency === 'string'
        ? offer.priceCurrency
        : undefined

      addField(result, 'title', product.name, 'jsonld', 0.95, locator)
      addField(result, 'brand', getName(product.brand), 'jsonld', 0.9, locator)
      addField(result, 'category', getCategory(product.category), 'jsonld', 0.85, locator)
      addField(result, 'currency', currency, 'jsonld', 0.95, locator)

      const parsedPrice = parsePrice(
        offer?.price ?? offer?.lowPrice ?? offer?.priceSpecification?.price,
        currency,
        { allowBareAmount: true },
      )
      if (parsedPrice) {
        const priceField = parsedPrice.isStartingPrice ? 'startingPrice' : 'price'
        const currencyField = parsedPrice.isStartingPrice ? 'startingCurrency' : 'currency'
        addField(result, priceField, parsedPrice.price, 'jsonld', 0.95, locator)
        addField(result, currencyField, parsedPrice.currency, 'jsonld', 0.95, locator)
      }

      const image = Array.isArray(product.image) ? product.image[0] : product.image
      addField(result, 'imageUrl', getImageUrl(image), 'jsonld', 0.9, locator)
      addField(result, 'size', getName(product.size), 'jsonld', 0.75, locator)
      addField(result, 'productUrl', product.url, 'jsonld', 0.8, locator)
      addField(result, 'ingredients', getStringList(product.ingredients), 'jsonld', 0.8, locator)
      addField(result, 'materials', getStringList(product.material), 'jsonld', 0.8, locator)
      addField(
        result,
        'formulation',
        getAdditionalProperty(product, ['formulation']),
        'jsonld',
        0.75,
        locator,
      )
      addField(
        result,
        'features',
        getAdditionalProperties(product, ['feature', 'features']),
        'jsonld',
        0.75,
        locator,
      )
      addField(
        result,
        'packaging',
        getAdditionalProperty(product, ['packaging', 'package type']),
        'jsonld',
        0.75,
        locator,
      )
      return result
    } catch {
      // Ignore malformed JSON-LD and continue to other structured data.
    }
  }
  return result
}

function getStringList(value: unknown): string[] | undefined {
  const values = Array.isArray(value) ? value : [value]
  const strings = values
    .map((entry) => {
      if (typeof entry === 'string') return entry.trim()
      if (isRecord(entry)) {
        const text = entry.name ?? entry.value
        return typeof text === 'string' ? text.trim() : undefined
      }
      return undefined
    })
    .filter((entry): entry is string => Boolean(entry))
  return strings.length ? strings : undefined
}

function getAdditionalProperty(
  product: Record<string, any>,
  names: string[],
): string | undefined {
  return getAdditionalProperties(product, names)?.[0]
}

function getAdditionalProperties(
  product: Record<string, any>,
  names: string[],
): string[] | undefined {
  const wantedNames = new Set(names.map(normalizePropertyName))
  const properties = Array.isArray(product.additionalProperty)
    ? product.additionalProperty
    : product.additionalProperty
      ? [product.additionalProperty]
      : []
  for (const property of properties) {
    if (!isRecord(property) || !wantedNames.has(normalizePropertyName(property.name))) {
      continue
    }
    const values = getStringList(property.value)
    if (values?.length) return values
  }
  return undefined
}

function normalizePropertyName(value: unknown): string {
  return typeof value === 'string'
    ? value.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()
    : ''
}

function findProducts(data: unknown): Array<Record<string, any>> {
  if (Array.isArray(data)) return data.flatMap(findProducts)
  if (!isRecord(data)) return []

  const type = data['@type']
  const isProduct = Array.isArray(type)
    ? type.some((entry) => entry === 'Product')
    : type === 'Product'
  const products = isProduct ? [data] : []

  if (data['@graph']) products.push(...findProducts(data['@graph']))
  if (data.mainEntity) products.push(...findProducts(data.mainEntity))
  return products
}

function isRecord(value: unknown): value is Record<string, any> {
  return typeof value === 'object' && value !== null
}

function getName(value: unknown): string | undefined {
  if (typeof value === 'string') return value
  if (isRecord(value) && typeof value.name === 'string') return value.name
  return undefined
}

function getCategory(value: unknown): string | undefined {
  if (typeof value === 'string') return value.trim() || undefined
  if (Array.isArray(value)) {
    const categories = value
      .map(getCategory)
      .filter((category): category is string => Boolean(category))
    return categories[categories.length - 1]
  }
  if (isRecord(value) && typeof value.name === 'string') {
    return value.name.trim() || undefined
  }
  return undefined
}

function getImageUrl(value: unknown): string | undefined {
  if (typeof value === 'string') return value
  if (isRecord(value) && typeof value.url === 'string') return value.url
  return undefined
}
