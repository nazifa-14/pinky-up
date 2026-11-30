import type { FieldProvenance, Product } from './types'

export type ProductCategory =
  | 'skincare'
  | 'fragrance'
  | 'haircare'
  | 'body-care'
  | 'personal-care'
  | 'deodorant'
  | 'unknown'

export type QuantityDimension = 'volume' | 'mass' | 'count'
export type QuantityUnit = 'ml' | 'g' | 'count'
export type CountUnit = 'piece' | 'tablet' | 'capsule' | 'unit'
export type Certainty = 'known' | 'uncertain'

export interface NormalizedText {
  original: string
  value: string
  certainty: Certainty
  provenance?: FieldProvenance
}

export interface NormalizedCategory {
  original?: string
  value: ProductCategory
  certainty: Certainty
  provenance?: FieldProvenance
}

export interface QuantityAmount {
  value: number
  unit: QuantityUnit
}

export interface NormalizedQuantity {
  dimension: QuantityDimension
  individual: QuantityAmount
  total: QuantityAmount
  individualResolution: number
  totalResolution: number
  countUnit?: CountUnit
  packCount: number
  certainty: Certainty
  original: {
    size?: string
    quantity?: number
    unit?: string
  }
  provenance?: FieldProvenance
}

export interface NormalizedIngredient {
  original: string
  identity: {
    canonicalName: string
    aliases: string[]
  }
  certainty: Certainty
  provenance?: FieldProvenance
}

export interface NormalizedMaterial {
  original: string
  value: string
  certainty: Certainty
  provenance?: FieldProvenance
}

export interface NormalizedProduct {
  raw: Readonly<Partial<Product>>
  priceCertainty: Certainty
  title?: NormalizedText
  brand?: NormalizedText
  category: NormalizedCategory
  quantity?: NormalizedQuantity
  ingredients: NormalizedIngredient[]
  materials: NormalizedMaterial[]
  formulation?: NormalizedText
  features: NormalizedText[]
  packaging?: NormalizedText
}

export type ComparisonState = 'match' | 'mismatch' | 'unknown'

export interface ComparisonResult {
  state: ComparisonState
  reason?: string
}

export type UnitPriceUnavailableReason =
  | 'missing-price'
  | 'starting-price-only'
  | 'uncertain-price'
  | 'conflicting-price'
  | 'conflicting-quantity'
  | 'unknown-currency'
  | 'missing-quantity'
  | 'uncertain-quantity'

export type UnitPriceResult =
  | {
      available: true
      amount: number
      currency: string
      dimension: QuantityDimension
      perUnit: QuantityUnit
    }
  | {
      available: false
      reason: UnitPriceUnavailableReason
    }
