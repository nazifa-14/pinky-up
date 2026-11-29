import type { NormalizedProduct } from './normalizedTypes'
import type { SearchQuery } from './matchingTypes'
import {
  detectGenderMarketing,
  flipGenderTerms,
  neutralizeGenderTerms,
} from './genderDetection'

export function generateSearchQueries(
  product: NormalizedProduct,
): SearchQuery[] {
  const title = product.raw.title?.trim()
  const brand = product.raw.brand?.trim()
  if (!title && !brand) return []

  const titleLower = title?.toLowerCase() || ''
  const brandLower = brand?.toLowerCase() || ''
  const titleIncludesBrand = Boolean(
    brand &&
      titleLower.startsWith(brandLower) &&
      !/[\p{L}\p{N}]/u.test(titleLower.slice(brandLower.length, brandLower.length + 1)),
  )
  const makeQuery = (queryTitle: string): string =>
    [titleIncludesBrand ? undefined : brand, queryTitle]
      .filter(Boolean)
      .join(' ')
      .replace(/\s+/g, ' ')
      .trim()
  const baseTitle = title || ''
  const candidates: SearchQuery[] = [
    { value: makeQuery(baseTitle), kind: 'original' },
  ]
  const gender = detectGenderMarketing(baseTitle)
  if (gender !== 'neutral') {
    candidates.push({
      value: makeQuery(neutralizeGenderTerms(baseTitle)),
      kind: 'neutral',
    })
    const flipped = flipGenderTerms(baseTitle)
    if (flipped) {
      candidates.push({ value: makeQuery(flipped), kind: 'gender-flipped' })
    }
  }

  const seen = new Set<string>()
  return candidates.filter((query) => {
    const key = query.value.toLowerCase()
    if (!query.value || seen.has(key)) return false
    seen.add(key)
    return true
  })
}