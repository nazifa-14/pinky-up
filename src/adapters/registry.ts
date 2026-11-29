import { amazonAdapter } from './amazon'
import type { CandidateSearchAdapter, RetailerAdapter } from './types'

const adapters: RetailerAdapter[] = [amazonAdapter]

export function getAdapterForUrl(url: string): RetailerAdapter | undefined {
  let hostname: string
  try {
    hostname = new URL(url).hostname.toLowerCase()
  } catch {
    return undefined
  }

  return adapters.find((adapter) =>
    adapter.domains.some((domain) => {
      const normalizedDomain = domain.toLowerCase()
      return hostname === normalizedDomain || hostname.endsWith(`.${normalizedDomain}`)
    }),
  )
}

export function getCandidateSearchAdapters(): CandidateSearchAdapter[] {
  return adapters.filter(
    (adapter): adapter is RetailerAdapter & CandidateSearchAdapter =>
      typeof adapter.searchProducts === 'function',
  )
}

export function getCandidateSearchAdaptersForUrl(
  url?: string,
): CandidateSearchAdapter[] {
  if (!url) return []
  const adapter = getAdapterForUrl(url)
  return adapter?.searchProducts
    ? [adapter as RetailerAdapter & CandidateSearchAdapter]
    : []
}
