import { describe, expect, it } from 'vitest'
import { normalizeProduct } from '../src/core/normalizeProduct'
import {
  formatPercent,
  formatObservedProductPrice,
  formatPrice,
  formatProductQuantity,
  formatSignedPercent,
} from '../src/sidepanel/viewUtils'

describe('customer-facing price formatting', () => {
  it('uses the currency standard precision and keeps percentages to one decimal place', () => {
    const usd = new Intl.NumberFormat(undefined, {
      style: 'currency',
      currency: 'USD',
    }).format(123.456)
    const jpy = new Intl.NumberFormat(undefined, {
      style: 'currency',
      currency: 'JPY',
    }).format(1234.56)

    expect(formatPrice(123.456, 'USD')).toBe(usd)
    expect(formatPrice(1234.56, 'JPY')).toBe(jpy)
    expect(formatPercent(12.345)).toBe(new Intl.NumberFormat(undefined, {
      minimumFractionDigits: 1,
      maximumFractionDigits: 1,
    }).format(12.345))
    expect(formatSignedPercent(-1.26)).toBe(`-${formatPercent(1.26)}`)
  })

  it('does not imply a currency code when only a symbol is known', () => {
    expect(formatPrice(9, '$')).toContain('currency unconfirmed')
  })

  it('labels starting prices without presenting them as selected product prices', () => {
    expect(formatObservedProductPrice({
      startingPrice: 9.79,
      startingCurrency: 'USD',
    })).toBe(`From ${formatPrice(9.79, 'USD')}`)
    expect(formatObservedProductPrice({ price: 13.97, currency: 'USD' }))
      .toBe(formatPrice(13.97, 'USD'))
    expect(formatObservedProductPrice({})).toBe('Price unavailable')
  })

  it('displays the per-item amount and correct multipack total in the original unit', () => {
    const rawProduct = {
      title: 'Native Coconut Vanilla Deodorant 2.6 oz × 4',
      size: '2.6 oz',
    }
    const snapshot = {
      id: 'multipack-snapshot',
      capturedAt: '2026-01-01T00:00:00.000Z',
      captureTimestampSource: 'product-extraction' as const,
      rawProduct,
      normalizedProduct: normalizeProduct(rawProduct),
      evidenceRecordIds: [],
      conflictIds: [],
    }

    expect(formatProductQuantity(rawProduct, snapshot))
      .toBe('2.6 oz per unit · pack of 4 · 10.4 oz total')
  })
})
