import type { Product } from './types'

export function hasSameProductIdentity(
  source: Readonly<Partial<Product>>,
  candidate: Readonly<Partial<Product>>,
): boolean {
  const sourceIdentifiers = getProductIdentifiers(source)
  const candidateIdentifiers = getProductIdentifiers(candidate)
  for (const identifier of sourceIdentifiers) {
    if (candidateIdentifiers.has(identifier)) return true
  }

  const sourceUrl = normalizeProductUrl(source.productUrl)
  const candidateUrl = normalizeProductUrl(candidate.productUrl)
  return Boolean(sourceUrl && candidateUrl && sourceUrl === candidateUrl)
}

function getProductIdentifiers(
  product: Readonly<Partial<Product>>,
): Set<string> {
  const identifiers = new Set<string>()
  const explicitIdentifier = product.asin?.trim()
  if (explicitIdentifier) identifiers.add(explicitIdentifier.toUpperCase())
  if (product.productUrl) {
    try {
      const url = new URL(product.productUrl)
      if (isAmazonHost(url.hostname)) {
        const asin = getAmazonAsin(url)
        if (asin) identifiers.add(asin)
      }
    } catch {
      return identifiers
    }
  }
  return identifiers
}

function normalizeProductUrl(value?: string): string | undefined {
  if (!value) return undefined
  try {
    const url = new URL(value)
    const hostname = url.hostname.toLowerCase().replace(/^www\./, '')
    const asin = getAmazonAsin(url)
    if (asin) return `amazon.com/dp/${asin}`

    const pathname = url.pathname.replace(/\/{2,}/g, '/').replace(/\/+$/, '') || '/'
    const retainedParams = Array.from(url.searchParams.entries())
      .filter(([name]) => !isTrackingParameter(name))
      .sort(([leftName, leftValue], [rightName, rightValue]) =>
        leftName.localeCompare(rightName) || leftValue.localeCompare(rightValue),
      )
    const search = new URLSearchParams(retainedParams).toString()
    const port = url.port ? `:${url.port}` : ''
    return `${hostname}${port}${pathname}${search ? `?${search}` : ''}`
  } catch {
    return undefined
  }
}

function getAmazonAsin(url: URL): string | undefined {
  if (!isAmazonHost(url.hostname)) return undefined
  return url.pathname.match(/\/(?:dp|gp\/product)\/([a-z0-9]{10})(?:\/|$)/i)?.[1]
    ?.toUpperCase()
}

function isAmazonHost(hostname: string): boolean {
  return hostname === 'amazon.com' || hostname.endsWith('.amazon.com')
}

function isTrackingParameter(name: string): boolean {
  return /^utm_/i.test(name) || /^(?:ref(?:_.+)?|pd_.+|pf_.+|dib_.+|qid|sr|tag|linkcode|camp|creative|gclid|fbclid|msclkid|sprefix|crid)$/i
    .test(name)
}
