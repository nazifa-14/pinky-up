// @vitest-environment jsdom
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { normalizeProduct } from '../src/core/normalizeProduct'
import type { Product } from '../src/core/types'
import App from '../src/sidepanel/App'
import { createComparisonFixture } from './helpers/comparisonFixtures'

const storage: {
  currentProduct: Partial<Product>
  matchingState: unknown
  manualComparison?: unknown
} = {
  currentProduct: {
    title: 'CeraVe Hydrating Facial Cleanser 236 ml',
    brand: 'CeraVe',
    price: 14.99,
    currency: 'USD',
    size: '236 ml',
    provenance: {},
    conflicts: [],
  },
  matchingState: undefined,
}

const sendMessage = vi.fn()
const onChangedListeners: Array<(changes: Record<string, chrome.storage.StorageChange>) => void> = []

beforeEach(() => {
  storage.currentProduct = {
    title: 'CeraVe Hydrating Facial Cleanser 236 ml',
    brand: 'CeraVe',
    price: 14.99,
    currency: 'USD',
    size: '236 ml',
    provenance: {},
    conflicts: [],
  }
  storage.matchingState = undefined
  storage.manualComparison = undefined
  sendMessage.mockReset().mockImplementation(async (message: { type: string }) => {
    if (message.type === 'REPORT_LIST') return { success: true, reports: [] }
    if (message.type === 'COMPARISON_FEEDBACK_LIST') return { success: true, feedback: {} }
    return { success: true }
  })
  onChangedListeners.length = 0
  vi.stubGlobal('chrome', {
    storage: {
      local: {
        get: vi.fn(async () => ({
          currentProduct: storage.currentProduct,
          matchingState: storage.matchingState,
          manualComparison: storage.manualComparison,
          receiptClearedBefore: undefined,
        })),
        set: vi.fn(async () => undefined),
      },
      onChanged: {
        addListener: vi.fn((listener) => onChangedListeners.push(listener)),
        removeListener: vi.fn(),
      },
    },
    runtime: { sendMessage },
  })
})

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

describe('redesigned side panel', () => {
  it('shows the detected product and the three primary views', async () => {
    render(<App />)

    expect(await screen.findByText('CeraVe Hydrating Facial Cleanser 236 ml'))
      .toBeTruthy()
    expect(screen.getByRole('tab', { name: 'Compare' })).toBeTruthy()
    expect(screen.getByRole('tab', { name: 'Differences' })).toBeTruthy()
    expect(screen.getByRole('tab', { name: 'Summary' })).toBeTruthy()
    expect(screen.getByText('Find similar products.')).toBeTruthy()
  })

  it('shows loading and retry states without blocking the panel', async () => {
    storage.matchingState = {
      status: 'error',
      requestId: 'request-2',
      error: { code: 'blocked', message: 'Amazon blocked the search request.' },
    }

    render(<App />)
    fireEvent.click(await screen.findByRole('button', { name: 'Retry search' }))

    await waitFor(() => {
      expect(sendMessage).toHaveBeenCalledWith({ type: 'RETRY_MATCHING' })
      expect(screen.getByText(/Looking for more of this brand/)).toBeTruthy()
    })
  })

  it('keeps same-brand candidates separate from cross-brand equivalents', async () => {
    const sameBrandCandidate = createCandidate(
      'CeraVe Hydrating Cleanser, 2 pack',
      'CeraVe',
      'same-brand-twin',
    )
    const crossBrandCandidate = createCandidate(
      'Vanicream Gentle Facial Cleanser',
      'Vanicream',
      'cross-brand-equivalent',
    )
    storage.matchingState = {
      status: 'success',
      requestId: 'request-3',
      result: {
        queries: [],
        sameBrand: [sameBrandCandidate],
        crossBrand: [crossBrandCandidate],
        sameBrandNoTwinFound: false,
        crossBrandNoTwinFound: false,
      },
    }

    render(<App />)

    const sameBrandGroup = await screen.findByRole('heading', { name: 'Same brand' })
    const sameGroup = sameBrandGroup.closest('.candidate-group')
    const crossBrandHeading = screen.getByRole('heading', {
      name: 'Other brands',
    })
    const crossGroup = crossBrandHeading.closest('.candidate-group')
    expect(sameGroup).toBeTruthy()
    expect(crossGroup).toBeTruthy()
    expect(within(sameGroup as HTMLElement).getByText(/CeraVe Hydrating Cleanser/)).toBeTruthy()
    expect(within(crossGroup as HTMLElement).getByText(/Vanicream Gentle/)).toBeTruthy()
    expect(within(sameGroup as HTMLElement).queryByText(/Vanicream/)).toBeNull()
  })

  it('opens Differences and Summary views with clear empty states', async () => {
    render(<App />)

    fireEvent.click(await screen.findByRole('tab', { name: 'Differences' }))
    expect(screen.getByText('Product differences appear here after a comparison is saved. Details PinkyUp could not confirm remain unknown.'))
      .toBeTruthy()

    fireEvent.click(screen.getByRole('tab', { name: 'Summary' }))
    expect(await screen.findByText('No comparisons to summarize yet')).toBeTruthy()
    expect(sendMessage).toHaveBeenCalledWith({ type: 'REPORT_LIST' })
  })

  it('supports arrow-key navigation through the primary tabs', async () => {
    render(<App />)
    const compareTab = await screen.findByRole('tab', { name: 'Compare' })
    compareTab.focus()
    fireEvent.keyDown(compareTab, { key: 'ArrowRight' })

    expect(screen.getByRole('tab', { name: 'Differences' }).getAttribute('aria-selected')).toBe('true')
    expect(screen.getByRole('tab', { name: 'Differences' }).tabIndex).toBe(0)
  })

  it('returns to the top when switching primary views after scrolling', async () => {
    const originalScrollY = Object.getOwnPropertyDescriptor(window, 'scrollY')
    const scrollTo = vi.spyOn(window, 'scrollTo').mockImplementation(() => undefined)
    Object.defineProperty(window, 'scrollY', { configurable: true, value: 240 })
    try {
      render(<App />)
      fireEvent.click(await screen.findByRole('tab', { name: 'Summary' }))
      expect(scrollTo).toHaveBeenCalledWith(0, 0)
    } finally {
      if (originalScrollY) {
        Object.defineProperty(window, 'scrollY', originalScrollY)
      } else {
        Reflect.deleteProperty(window, 'scrollY')
      }
      vi.restoreAllMocks()
    }
  })

  it('does not render a product pair card without an identifiable title', async () => {
    storage.currentProduct = {
      brand: 'Brand without a product title',
      price: 12,
      currency: 'USD',
      provenance: {},
      conflicts: [],
    }

    const { container } = render(<App />)

    expect(await screen.findByText('We couldn’t read this product')).toBeTruthy()
    expect(container.querySelector('.pair-panel')).toBeNull()
  })

  it('hides result listings when their product titles could not be read', async () => {
    storage.matchingState = {
      status: 'success',
      requestId: 'request-titleless-result',
      result: {
        queries: [],
        sameBrand: [createCandidate('', 'CeraVe', 'same-brand-twin')],
        crossBrand: [],
        sameBrandNoTwinFound: false,
        crossBrandNoTwinFound: true,
      },
    }

    render(<App />)

    expect(await screen.findByText('Product listings found, but their titles could not be read'))
      .toBeTruthy()
    expect(screen.getByText('Product details could not be read, so these listings are hidden.'))
      .toBeTruthy()
    expect(screen.queryByText('Product details unavailable')).toBeNull()
  })

  it('opens the manual product URL workflow', async () => {
    render(<App />)

    fireEvent.click(await screen.findByRole('button', { name: 'Compare another product by link' }))
    expect(screen.getByRole('heading', { name: 'Compare a product by link' })).toBeTruthy()
    expect(screen.getByLabelText('Product page URL')).toBeTruthy()
  })

  it('saves feedback against the selected report candidate without changing its result', async () => {
    const { report, matchingResult } = createComparisonFixture()
    storage.matchingState = {
      status: 'success',
      requestId: report.requestId,
      reportId: report.id,
      result: matchingResult,
    }
    sendMessage.mockImplementation(async (message: { type: string }) => {
      if (message.type === 'REPORT_GET') return { success: true, report }
      if (message.type === 'COMPARISON_FEEDBACK_LIST') return { success: true, feedback: {} }
      return { success: true }
    })

    render(<App />)
    fireEvent.click(await screen.findByRole('button', { name: 'This looks like a match' }))

    await waitFor(() => {
      expect(sendMessage).toHaveBeenCalledWith({
        type: 'COMPARISON_FEEDBACK',
        reportId: report.id,
        candidateId: report.sameBrandCandidates[0].id,
        response: 'looks-right',
      })
      expect(screen.getByText(/feedback is saved and does not change the match result/))
        .toBeTruthy()
    })
  })

  it('does not restore a saved manual pair for a different source product', async () => {
    const newProduct = {
      ...storage.currentProduct,
      asin: 'B000000010',
      productUrl: 'https://www.amazon.com/dp/B000000010',
      title: 'New source product',
    }
    storage.currentProduct = newProduct
    storage.manualComparison = {
      requestId: 'old-manual',
      status: 'success',
      url: 'https://www.amazon.com/dp/B000000002',
      sourceProduct: {
        asin: 'B000000001',
        productUrl: 'https://www.amazon.com/dp/B000000001',
        title: 'Old source product',
      },
      candidateProduct: { title: 'Old manual candidate' },
      reportId: 'old-manual-report',
    }

    render(<App />)

    expect(await screen.findByText('New source product')).toBeTruthy()
    await waitFor(() => {
      expect(sendMessage).not.toHaveBeenCalledWith({
        type: 'REPORT_GET',
        reportId: 'old-manual-report',
      })
    })
    expect(screen.queryByText('Old manual candidate')).toBeNull()
  })
})

function createCandidate(
  title: string,
  brand: string,
  mode: 'same-brand-twin' | 'cross-brand-equivalent',
) {
  return {
    product: normalizeProduct({
      title,
      brand,
      category: 'skincare',
      size: '236 ml',
      provenance: {},
      conflicts: [],
    }),
    score: 0.87,
    classification: 'strong',
    mode,
    label: mode === 'same-brand-twin' ? 'Same-brand twin' : 'Cross-brand equivalent',
    eligibleForReceipt: mode === 'same-brand-twin',
    reasons: ['brand-matches', 'title-similarity-0.87'],
    features: { brand: 1, title: 0.87 },
    comparability: {
      verdict: 'comparable',
      score: 1,
      attributes: {},
      reasons: [],
    },
  }
}
