import type { ExtractedProductData, Product } from '../core/types'

export interface CandidateSearchContext {
  productUrl?: string
  brand?: string
}

export type CandidateSearchErrorCode =
  | 'blocked'
  | 'network'
  | 'unavailable'
  | 'unsupported'

export class CandidateSearchError extends Error {
  constructor(
    readonly code: CandidateSearchErrorCode,
    message: string,
  ) {
    super(message)
    this.name = 'CandidateSearchError'
  }
}

export interface RetailerAdapter {
  id: string
  name: string
  domains: string[]
  extract(doc: Document): ExtractedProductData
  searchProducts?(
    query: string,
    context?: CandidateSearchContext,
    signal?: AbortSignal,
  ): Promise<readonly Partial<Product>[]>
}

export interface CandidateSearchAdapter {
  id: string
  name: string
  searchProducts(
    query: string,
    context?: CandidateSearchContext,
    signal?: AbortSignal,
  ): Promise<readonly Partial<Product>[]>
}
