export interface ParsedPrice {
  price: number
  currency?: string
  isStartingPrice?: boolean
}

const currencySymbols: Array<[RegExp, string]> = [
  [/US\$/, 'USD'],
  [/CA\$/, 'CAD'],
  [/AU\$/, 'AUD'],
  [/NZ\$/, 'NZD'],
  [/€/, 'EUR'],
  [/£/, 'GBP'],
  [/₹/, 'INR'],
  [/₩/, 'KRW'],
  [/₽/, 'RUB'],
  [/₺/, 'TRY'],
  [/₫/, 'VND'],
  [/\$/, '$'],
]

export function parsePrice(
  input: string | number | null | undefined,
  fallbackCurrency?: string,
  options: { allowBareAmount?: boolean } = {},
): ParsedPrice | undefined {
  if (typeof input === 'number') {
    return Number.isFinite(input) && input >= 0
      ? { price: input, currency: fallbackCurrency }
      : undefined
  }
  if (!input) return undefined

  const text = input.trim()
  const startingPrice = /\b(?:from|starting\s+at|as\s+low\s+as)\b/i.test(text)
  const numericMatches = [...text.matchAll(/\d[\d\s.,'’]*\d|\d/g)]
  if (numericMatches.length !== 1) return undefined

  const match = numericMatches[0]
  const numericText = match[0]
  const prefix = text.slice(0, match.index).trim()
  const suffix = text.slice((match.index ?? 0) + numericText.length).trim()
  if (prefix.includes('-') || suffix.includes('-')) return undefined

  const residue = `${prefix} ${suffix}`
    .replace(/(?:from|starting\s+at|as\s+low\s+as|price|our\s+price|now)\b/gi, '')
    .replace(/\b(?:US|CA|AU|NZ)\$/gi, '')
    .replace(/\b[A-Z]{3}\b/g, '')
    .replace(/[€£₹₩₽₺₫¥$]/g, '')
    .replace(/\s/g, '')
  if (residue !== '') return undefined

  const hasCurrency = /(?:\b[A-Z]{3}\b|US\$|CA\$|AU\$|NZ\$|[$€£₹₩₽₺₫¥])/.test(text)
  if (!hasCurrency && !options.allowBareAmount) return undefined

  const code = text.match(/\b([A-Z]{3})\b/)?.[1]
  const symbolCurrency = currencySymbols.find(([symbol]) => symbol.test(text))?.[1]
  const currency = code || symbolCurrency || fallbackCurrency

  let normalized = numericText.replace(/[\s'’]/g, '')
  const lastComma = normalized.lastIndexOf(',')
  const lastDot = normalized.lastIndexOf('.')

  if (lastComma >= 0 && lastDot >= 0) {
    const decimalSeparator = lastComma > lastDot ? ',' : '.'
    const groupingSeparator = decimalSeparator === ',' ? '.' : ','
    normalized = normalized.replace(new RegExp(`\\${groupingSeparator}`, 'g'), '')
    if (decimalSeparator === ',') normalized = normalized.replace(',', '.')
  } else if (lastComma >= 0 || lastDot >= 0) {
    const separator = lastComma >= 0 ? ',' : '.'
    const digitsAfterSeparator = normalized.length - Math.max(lastComma, lastDot) - 1
    if (digitsAfterSeparator === 1 || digitsAfterSeparator === 2) {
      if (separator === ',') normalized = normalized.replace(',', '.')
    } else {
      normalized = normalized.replace(new RegExp(`\\${separator}`, 'g'), '')
    }
  }

  const price = Number(normalized)
  if (!Number.isFinite(price) || price < 0) return undefined
  return {
    price,
    currency,
    ...(startingPrice ? { isStartingPrice: true } : {}),
  }
}
