import type { NormalizedProduct } from '../core/normalizedTypes'

export interface MlProductAttributes {
  title?: string | null
  brand?: string | null
  category?: string | null
  quantity_ml?: number | null
  quantity_unit?: string | null
  pack_count?: number | null
  ingredients?: string[]
  formulation?: string | null
  packaging?: string | null
}

export const FEATURE_NAMES = [
  'title_bigram_jaccard',
  'brand_exact',
  'brand_fuzzy',
  'category_match',
  'quantity_ratio',
  'quantity_available',
  'ingredient_jaccard',
  'formulation_match',
  'packaging_match',
  'is_multipack',
] as const

function normalize(text: string): string {
  return text.toLowerCase().trim().replace(/\s+/g, ' ')
}

function bigrams(text: string): Set<string> {
  const norm = normalize(text)
  if (!norm) return new Set()
  const tokens = norm.split(' ')
  if (tokens.length < 2) return new Set(tokens)
  const result = new Set<string>(tokens)
  for (let i = 0; i < tokens.length - 1; i++) {
    result.add(`${tokens[i]} ${tokens[i + 1]}`)
  }
  return result
}

export function bigramJaccard(a: string, b: string): number {
  if (!a || !b) return 0
  const sa = bigrams(a)
  const sb = bigrams(b)
  let intersection = 0
  for (const item of sa) {
    if (sb.has(item)) intersection++
  }
  const union = sa.size + sb.size - intersection
  return union > 0 ? intersection / union : 0
}

function brandTokens(brand: string): Set<string> {
  let b = normalize(brand)
  b = b.replace(/\s+inc\.?$/, '')
  b = b.replace(/\s+llc\.?$/, '')
  b = b.replace(/^by\s+/, '')
  b = b.replace(/\s+official\s+store$/, '')
  return new Set(b ? b.split(' ') : [])
}

export function brandExact(a: string, b: string): number {
  if (!a || !b) return 0
  const ta = brandTokens(a)
  const tb = brandTokens(b)
  if (ta.size !== tb.size) return 0
  for (const t of ta) {
    if (!tb.has(t)) return 0
  }
  return 1
}

export function brandFuzzy(a: string, b: string): number {
  if (!a || !b) return 0
  const ta = brandTokens(a)
  const tb = brandTokens(b)
  let intersection = 0
  for (const t of ta) {
    if (tb.has(t)) intersection++
  }
  const union = ta.size + tb.size - intersection
  return union > 0 ? intersection / union : 0
}

export function categoryMatch(a?: string | null, b?: string | null): number {
  if (!a || !b || a === 'unknown' || b === 'unknown') return 0
  return a === b ? 1 : 0
}

export function quantityRatio(
  qa?: number | null,
  ua?: string | null,
  qb?: number | null,
  ub?: string | null,
): [number, number] {
  if (qa == null || qb == null || ua !== ub || !ua) return [0, 0]
  if (qa <= 0 || qb <= 0) return [0, 0]
  return [Math.min(qa, qb) / Math.max(qa, qb), 1]
}

export function setJaccard(a: string[] = [], b: string[] = []): number {
  if (!a.length || !b.length) return 0
  const sa = new Set(a)
  const sb = new Set(b)
  let intersection = 0
  for (const item of sa) {
    if (sb.has(item)) intersection++
  }
  const union = sa.size + sb.size - intersection
  return union > 0 ? intersection / union : 0
}

export function textMatch(a?: string | null, b?: string | null): number {
  if (!a || !b) return 0
  return normalize(a) === normalize(b) ? 1 : 0
}

export function isMultipack(pa: MlProductAttributes, pb: MlProductAttributes): number {
  return (pa.pack_count ?? 1) > 1 || (pb.pack_count ?? 1) > 1 ? 1 : 0
}

export function extractMlFeatures(
  source: MlProductAttributes,
  candidate: MlProductAttributes,
): number[] {
  const titleJ = bigramJaccard(source.title ?? '', candidate.title ?? '')
  const bExact = brandExact(source.brand ?? '', candidate.brand ?? '')
  const bFuzzy = brandFuzzy(source.brand ?? '', candidate.brand ?? '')
  const catM = categoryMatch(source.category, candidate.category)
  const [qRatio, qAvail] = quantityRatio(
    source.quantity_ml,
    source.quantity_unit,
    candidate.quantity_ml,
    candidate.quantity_unit,
  )
  const ingJ = setJaccard(source.ingredients ?? [], candidate.ingredients ?? [])
  const formM = textMatch(source.formulation, candidate.formulation)
  const packM = textMatch(source.packaging, candidate.packaging)
  const multi = isMultipack(source, candidate)

  return [titleJ, bExact, bFuzzy, catM, qRatio, qAvail, ingJ, formM, packM, multi]
}

export function toMlAttributes(product: NormalizedProduct): MlProductAttributes {
  return {
    title: product.title?.value ?? product.raw.title ?? null,
    brand: product.brand?.value ?? product.raw.brand ?? null,
    category: product.category.value,
    quantity_ml: product.quantity?.total.value ?? null,
    quantity_unit: product.quantity?.total.unit ?? null,
    pack_count: product.quantity?.packCount ?? 1,
    ingredients: product.ingredients.map((i) => i.identity.canonicalName),
    formulation: product.formulation?.value ?? product.raw.formulation ?? null,
    packaging: product.packaging?.value ?? product.raw.packaging ?? null,
  }
}
