import type { ExtractedProductData } from '../core/types'

export interface RetailerAdapter {
  id: string
  name: string
  domains: string[]
  extract(doc: Document): ExtractedProductData
}
