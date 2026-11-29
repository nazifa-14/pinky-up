import type { Product, ProductField } from './types'
import type {
  Certainty,
  CountUnit,
  NormalizedCategory,
  NormalizedIngredient,
  NormalizedMaterial,
  NormalizedProduct,
  NormalizedQuantity,
  NormalizedText,
  ProductCategory,
  QuantityDimension,
  QuantityUnit,
} from './normalizedTypes'

export interface NormalizationOptions {
  uncertainFields?: readonly ProductField[]
}

const categoryAliases: Record<string, ProductCategory> = {
  skincare: 'skincare',
  'skin care': 'skincare',
  fragrance: 'fragrance',
  fragrances: 'fragrance',
  perfume: 'fragrance',
  perfumery: 'fragrance',
  haircare: 'haircare',
  'hair care': 'haircare',
  shampoo: 'haircare',
  conditioner: 'haircare',
  serum: 'skincare',
  serums: 'skincare',
  face: 'skincare',
  'treatments masks': 'skincare',
  'body care': 'body-care',
  bodycare: 'body-care',
  'personal care': 'personal-care',
  personalcare: 'personal-care',
  deodorant: 'deodorant',
  deodorants: 'deodorant',
  antiperspirant: 'deodorant',
  antiperspirants: 'deodorant',
  'deodorants antiperspirants': 'deodorant',
  'deodorant antiperspirant': 'deodorant',
}

const volumeUnits: Record<string, number> = {
  ml: 1,
  milliliter: 1,
  milliliters: 1,
  millilitre: 1,
  millilitres: 1,
  l: 1000,
  liter: 1000,
  liters: 1000,
  litre: 1000,
  litres: 1000,
  floz: 29.5735295625,
}

const massUnits: Record<string, number> = {
  g: 1,
  gram: 1,
  grams: 1,
  kg: 1000,
  kilogram: 1000,
  kilograms: 1000,
  oz: 28.349523125,
  ounce: 28.349523125,
  ounces: 28.349523125,
}

const countUnits: Record<string, CountUnit> = {
  piece: 'piece',
  pieces: 'piece',
  pc: 'piece',
  pcs: 'piece',
  tablet: 'tablet',
  tablets: 'tablet',
  capsule: 'capsule',
  capsules: 'capsule',
  unit: 'unit',
  units: 'unit',
  count: 'unit',
  ct: 'unit',
}

const quantityPattern =
  /(\d+(?:[.,]\d+)?)\s*(fl\s*\.?\s*oz|millilit(?:er|re)s?|ml|lit(?:er|re)s?|l|kilograms?|kg|grams?|g|ounces?|oz|tablets?|capsules?|pieces?|pcs?|units?|count|ct)\b/i

export function normalizeProduct(
  product: Product | Partial<Product>,
  options: NormalizationOptions = {},
): NormalizedProduct {
  const uncertainFields = new Set(options.uncertainFields || [])
  const certaintyFor = (field: ProductField): Certainty =>
    uncertainFields.has(field) || product.provenance?.[field]?.confidence === 0
      ? 'uncertain'
      : 'known'

  const title = normalizeTitle(
    product.title,
    product.provenance?.title,
    certaintyFor('title'),
  )
  const brand = normalizeBrand(
    product.brand,
    product.provenance?.brand,
    certaintyFor('brand'),
  )
  const category = normalizeCategory(
    product.category,
    product.provenance?.category,
    certaintyFor('category'),
  )

  return {
    raw: product,
    priceCertainty: certaintyFor('price'),
    title,
    brand,
    category,
    quantity: normalizeQuantity(product, certaintyFor),
    ingredients: normalizeIngredients(
      product.ingredients,
      product.provenance?.ingredients,
      certaintyFor('ingredients'),
    ),
    materials: normalizeMaterials(
      product.materials,
      product.provenance?.materials,
      certaintyFor('materials'),
    ),
  }
}

function normalizeTitle(
  original: string | undefined,
  provenance: Product['provenance'][keyof Product['provenance']],
  certainty: Certainty,
): NormalizedText | undefined {
  if (!original?.trim()) return undefined
  const value = original
    .replace(/[™®©]/g, '')
    .normalize('NFKC')
    .replace(/&/g, ' and ')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}%+]+/gu, ' ')
    .trim()
    .replace(/\s+/g, ' ')
  return { original, value, certainty, provenance }
}

function normalizeBrand(
  original: string | undefined,
  provenance: Product['provenance'][keyof Product['provenance']],
  certainty: Certainty,
): NormalizedText | undefined {
  if (!original?.trim()) return undefined
  const value = original
    .normalize('NFKC')
    .replace(/&/g, ' and ')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, '')
    .trim()
    .replace(/\s+/g, ' ')
  return { original, value, certainty, provenance }
}

function normalizeCategory(
  original: string | undefined,
  provenance: Product['provenance'][keyof Product['provenance']],
  certainty: Certainty,
): NormalizedCategory {
  const normalizedOriginal = original
    ?.normalize('NFKC')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
    .replace(/\s+/g, ' ')
  const value = normalizedOriginal
    ? categoryAliases[normalizedOriginal] || 'unknown'
    : 'unknown'

  return {
    original,
    value,
    certainty: value === 'unknown' ? 'uncertain' : certainty,
    provenance,
  }
}

function normalizeQuantity(
  product: Product | Partial<Product>,
  certaintyFor: (field: ProductField) => Certainty,
): NormalizedQuantity | undefined {
  const originalSize = product.size
  const quantityText = originalSize ||
    (product.quantity != null && product.quantityUnit
      ? `${product.quantity} ${product.quantityUnit}`
      : undefined)
  if (!quantityText) return undefined

  const match = quantityPattern.exec(quantityText)
  if (!match) return undefined

  const parsedAmount = parseLocalizedAmount(match[1])
  const amount = parsedAmount.value
  if (!Number.isFinite(amount) || amount <= 0) return undefined
  const rawUnit = match[2].toLowerCase().replace(/[.\s]/g, '')
  const unitAlias = normalizeUnitAlias(rawUnit)
  const volumeFactor = volumeUnits[unitAlias]
  const massFactor = massUnits[unitAlias]
  const countUnit = countUnits[unitAlias]

  let dimension: QuantityDimension
  let unit: QuantityUnit
  let individualValue: number
  if (volumeFactor != null) {
    dimension = 'volume'
    unit = 'ml'
    individualValue = amount * volumeFactor
  } else if (massFactor != null) {
    dimension = 'mass'
    unit = 'g'
    individualValue = amount * massFactor
  } else if (countUnit) {
    dimension = 'count'
    unit = 'count'
    individualValue = amount
  } else {
    return undefined
  }

  const packCount = readPackCount(quantityText, match.index, match[0].length)
  const individualResolution = 10 ** -parsedAmount.decimalPlaces *
    (volumeFactor ?? massFactor ?? 1)
  const quantityField: ProductField = originalSize ? 'size' : 'quantity'
  const provenance = product.provenance?.size || product.provenance?.quantity
  const individual = { value: individualValue, unit }
  const total = { value: individualValue * packCount, unit }

  return {
    dimension,
    individual,
    total,
    individualResolution,
    totalResolution: individualResolution * packCount,
    countUnit,
    packCount,
    certainty: certaintyFor(quantityField),
    original: {
      size: originalSize,
      quantity: product.quantity,
      unit: originalSize ? match[2] : product.quantityUnit || match[2],
    },
    provenance,
  }
}

function parseLocalizedAmount(input: string): {
  value: number
  decimalPlaces: number
} {
  let normalized = input
  const lastComma = input.lastIndexOf(',')
  const lastDot = input.lastIndexOf('.')
  if (lastComma >= 0 && lastDot >= 0) {
    const decimalSeparator = lastComma > lastDot ? ',' : '.'
    const groupingSeparator = decimalSeparator === ',' ? '.' : ','
    normalized = input.replace(new RegExp(`\\${groupingSeparator}`, 'g'), '')
    if (decimalSeparator === ',') normalized = normalized.replace(',', '.')
  } else if (lastComma >= 0 || lastDot >= 0) {
    const separator = lastComma >= 0 ? ',' : '.'
    const digitsAfterSeparator = input.length - Math.max(lastComma, lastDot) - 1
    if (digitsAfterSeparator === 1 || digitsAfterSeparator === 2) {
      if (separator === ',') normalized = input.replace(',', '.')
    } else {
      normalized = input.replace(new RegExp(`\\${separator}`, 'g'), '')
    }
  }
  const decimalPlaces = normalized.split('.')[1]?.length || 0
  return { value: Number(normalized), decimalPlaces }
}

function normalizeUnitAlias(unit: string): string {
  if (unit.startsWith('fl')) return 'floz'
  if (unit === 'milliliters' || unit === 'millilitres') return unit.slice(0, -1)
  if (unit === 'liters' || unit === 'litres') return unit.slice(0, -1)
  if (unit === 'kilograms') return 'kilogram'
  if (unit === 'grams') return 'gram'
  if (unit === 'ounces') return 'ounce'
  if (unit === 'tablets') return 'tablet'
  if (unit === 'capsules') return 'capsule'
  if (unit === 'pieces') return 'piece'
  if (unit === 'units') return 'unit'
  return unit
}

function readPackCount(
  text: string,
  quantityStart: number,
  quantityLength: number,
): number {
  const prefix = text.slice(0, quantityStart)
  const suffix = text.slice(quantityStart + quantityLength)
  const packOf = text.match(/\bpack\s+of\s+(\d+)\b/i)
  const numberPack = text.match(/\b(\d+)\s*[- ]?\s*(?:pack|pk)\b/i)
  const beforeMeasure = prefix.match(/(\d+(?:[.,]\d+)?)\s*[x×]\s*$/i)
  const afterMeasure = suffix.match(/^\s*[x×]\s*(\d+(?:[.,]\d+)?)/i)
  const count = packOf?.[1] || numberPack?.[1] ||
    beforeMeasure?.[1] || afterMeasure?.[1]
  const packCount = count ? Number(count.replace(',', '.')) : 1
  return Number.isInteger(packCount) && packCount > 0 ? packCount : 1
}

function normalizeIngredients(
  ingredients: string[] | undefined,
  provenance: Product['provenance'][keyof Product['provenance']],
  certainty: Certainty,
): NormalizedIngredient[] {
  const seen = new Set<string>()
  const normalized: NormalizedIngredient[] = []
  for (const original of ingredients || []) {
    const parts = original.split(/;|[\r\n•·]+|,(?!\d)/)
    for (const part of parts) {
      const clean = part.trim()
      if (!clean) continue
      const canonicalName = normalizeListItem(clean)
      if (!canonicalName || seen.has(canonicalName)) continue
      seen.add(canonicalName)
      normalized.push({
        original: clean,
        identity: { canonicalName, aliases: [] },
        certainty,
        provenance,
      })
    }
  }
  return normalized
}

function normalizeMaterials(
  materials: string[] | undefined,
  provenance: Product['provenance'][keyof Product['provenance']],
  certainty: Certainty,
): NormalizedMaterial[] {
  const seen = new Set<string>()
  const normalized: NormalizedMaterial[] = []
  for (const original of materials || []) {
    const parts = original.split(/[,;|\r\n•·]+/)
    for (const part of parts) {
      const clean = part.trim()
      const value = normalizeListItem(clean)
      if (!value || seen.has(value)) continue
      seen.add(value)
      normalized.push({ original: clean, value, certainty, provenance })
    }
  }
  return normalized
}

function normalizeListItem(value: string): string {
  return value
    .normalize('NFKC')
    .toLowerCase()
    .replace(/^[\s,;|.]+|[\s,;|.]+$/g, '')
    .trim()
    .replace(/\s+/g, ' ')
}