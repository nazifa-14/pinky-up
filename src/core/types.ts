export type ExtractionSource = 'jsonld' | 'meta' | 'dom' | 'adapter'

export interface ProductFields {
  retailer?: string
  title?: string
  brand?: string
  category?: string
  price?: number
  currency?: string
  startingPrice?: number
  startingCurrency?: string
  size?: string
  quantity?: number
  quantityUnit?: string
  ingredients?: string[]
  materials?: string[]
  formulation?: string
  features?: string[]
  packaging?: string
  imageUrl?: string
  productUrl?: string
  asin?: string
}

export type ProductField = keyof ProductFields

export interface FieldProvenance {
  source: ExtractionSource
  confidence: number
}

export interface FieldValue<T = unknown> extends FieldProvenance {
  value: T
  locator?: string
}

export type ExtractedProductData = Partial<
  Record<ProductField, FieldValue>
>

export interface ProductConflict {
  field: ProductField
  chosen: FieldValue
  alternatives: FieldValue[]
  observationIndexes?: {
    chosen: number
    alternatives: number[]
  }
}

export interface Product extends ProductFields {
  provenance: Partial<Record<ProductField, FieldProvenance>>
  conflicts: ProductConflict[]
  observations?: Partial<Record<ProductField, FieldValue[]>>
  capturedAt?: string
  notApplicable?: Partial<Record<EvidenceFieldName, FieldValue<'not-applicable'>>>
}

export type EvidenceFieldName =
  | 'brand'
  | 'category'
  | 'quantity'
  | 'ingredients'
  | 'materials'
  | 'formulation'
  | 'features'
  | 'packaging'
