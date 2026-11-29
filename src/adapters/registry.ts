import { amazonAdapter } from './amazon'
import type { RetailerAdapter } from './types'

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
