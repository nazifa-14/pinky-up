export type GenderMarketing =
  | 'feminine'
  | 'masculine'
  | 'mixed'
  | 'neutral'

const feminineTerms =
  /\b(?:for\s+her|for\s+women(?:'s)?|women'?s?|woman|ladies|lady|feminine|females?)\b/gi
const masculineTerms =
  /\b(?:for\s+him|for\s+men(?:'s)?|men'?s?|man|masculine|males?)\b/gi

export function detectGenderMarketing(value: string): GenderMarketing {
  const hasFeminine = feminineTerms.test(value)
  feminineTerms.lastIndex = 0
  const hasMasculine = masculineTerms.test(value)
  masculineTerms.lastIndex = 0
  if (hasFeminine && hasMasculine) return 'mixed'
  if (hasFeminine) return 'feminine'
  if (hasMasculine) return 'masculine'
  return 'neutral'
}

export function neutralizeGenderTerms(value: string): string {
  return cleanQuery(value.replace(feminineTerms, '').replace(masculineTerms, ''))
}

export function flipGenderTerms(value: string): string | undefined {
  const gender = detectGenderMarketing(value)
  if (gender !== 'feminine' && gender !== 'masculine') return undefined

  const from = gender === 'feminine' ? feminineTerms : masculineTerms
  const replacement = gender === 'feminine' ? 'men' : 'women'
  const flipped = value.replace(from, (match) => {
    const target = match.toLowerCase().startsWith('for ')
      ? `${match.slice(0, 4)}${replacement === 'men' ? 'him' : 'her'}`
      : match.toLowerCase().includes("'s")
        ? `${replacement}'s`
        : replacement
    return match[0] === match[0].toUpperCase()
      ? target[0].toUpperCase() + target.slice(1)
      : target
  })
  return cleanQuery(flipped)
}

function cleanQuery(value: string): string {
  return value.replace(/[|,;]+/g, ' ').replace(/\s+/g, ' ').trim()
}