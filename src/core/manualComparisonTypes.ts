import type { Product } from './types'

export type ManualComparisonStatus =
  | 'fetching'
  | 'ready'
  | 'comparing'
  | 'success'
  | 'error'

export interface ManualComparisonState {
  requestId: string
  status: ManualComparisonStatus
  url: string
  sourceProduct: Partial<Product>
  candidateProduct?: Partial<Product>
  reportId?: string
  error?: string
  targetTabId?: number
}
