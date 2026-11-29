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

const storage: { currentProduct: Partial<Product>; matchingState: unknown } = {
  currentProduct: {
    title: 'CeraVe Hydrating Facial Cleanser 236 ml',
    brand: 'CeraVe',
    price: 14.99,
    currency: 'USD',
    size: '236 ml',
    provenance: {},
    conflicts: [],
  },
  matchingState: undefined as unknown,
}

const sendMessage = vi.fn()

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
  sendMessage.mockReset().mockResolvedValue({ success: true })
  vi.stubGlobal('chrome', {
    storage: {
      local: {
        get: vi.fn((_keys: string[], callback: (data: typeof storage) => void) =>
          callback(storage),
        ),
      },
      onChanged: {
        addListener: vi.fn(),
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

describe('side-panel matching states', () => {
  it('renders the original product and empty search results', async () => {
    storage.matchingState = {
      status: 'empty',
      requestId: 'request-1',
      result: {
        queries: [],
        sameBrand: [],
        crossBrand: [],
        sameBrandNoTwinFound: true,
        crossBrandNoTwinFound: true,
      },
    }

    render(<App />)

    expect(await screen.findByText('CeraVe Hydrating Facial Cleanser 236 ml'))
      .toBeTruthy()
    expect(screen.getByText('No Twin Found in the same-brand results.')).toBeTruthy()
    expect(screen.getByText('Cross-brand equivalents')).toBeTruthy()
  })

  it('offers retry for failed searches and shows the searching state', async () => {
    storage.matchingState = {
      status: 'error',
      requestId: 'request-2',
      error: { code: 'blocked', message: 'Amazon blocked the search request.' },
    }

    render(<App />)
    fireEvent.click(await screen.findByRole('button', { name: 'Retry search' }))

    await waitFor(() => {
      expect(sendMessage).toHaveBeenCalledWith({ type: 'RETRY_MATCHING' })
      expect(screen.getByRole('status').textContent)
        .toContain('Searching for product candidates')
    })
  })

  it('shows field-level source conflicts with provenance and confidence', async () => {
    storage.currentProduct.conflicts = [{
      field: 'title',
      chosen: {
        value: 'CeraVe Facial Cleanser',
        source: 'adapter',
        confidence: 0.98,
      },
      alternatives: [{
        value: 'Hydrating Facial Cleanser',
        source: 'jsonld',
        confidence: 0.9,
      }],
    }]

    render(<App />)

    const notice = await screen.findByLabelText('Conflicting product details')
    expect(notice.textContent).toContain('Title')
    expect(notice.textContent).toContain('retailer adapter (98% confidence)')
    expect(notice.textContent).toContain('JSON-LD (90% confidence)')
    expect(notice.textContent).toContain('Hydrating Facial Cleanser')
  })

  it('keeps match strength and comparability separate without repeating brand or quantity', async () => {
    const candidate = {
      product: normalizeProduct({
        title: 'CeraVe Hydrating Facial Cleanser 236 ml',
        brand: 'CeraVe',
        category: 'skincare',
        size: '236 ml',
        provenance: {},
        conflicts: [],
      }),
      score: 0.87,
      classification: 'strong',
      mode: 'same-brand-twin',
      label: 'Same-brand twin',
      eligibleForReceipt: true,
      reasons: [
        'brand-matches',
        'title-similarity-0.87',
        'category-matches',
        'quantity-similarity-0.99',
      ],
      features: { brand: 1, title: 0.87, category: 1, quantity: 0.99 },
      comparability: {
        verdict: 'comparable',
        score: 1,
        attributes: {
          brand: { state: 'match' },
          category: { state: 'match' },
          quantity: { state: 'match' },
          ingredients: { state: 'unknown', reason: 'ingredients-missing' },
          materials: { state: 'unknown', reason: 'materials-missing' },
        },
        reasons: [],
      },
    }
    storage.matchingState = {
      status: 'success',
      requestId: 'request-3',
      result: {
        queries: [],
        sameBrand: [candidate],
        crossBrand: [],
        sameBrandNoTwinFound: false,
        crossBrandNoTwinFound: true,
      },
    }

    render(<App />)

    const card = await screen.findByText('strong · 87%')
    const candidateCard = card.closest('li')
    if (!candidateCard) throw new Error('Candidate card was not rendered')
    const comparisonList = within(candidateCard)
      .getByRole('list', { name: 'Comparability attributes' })
    expect(within(comparisonList).getAllByText('Brand: match')).toHaveLength(1)
    expect(within(comparisonList).getAllByText('Quantity: match')).toHaveLength(1)
    expect(screen.getByText('Comparable')).toBeTruthy()
    expect(screen.getByText(/not a comparability verdict/)).toBeTruthy()
    expect(screen.getByText(/evaluated separately from match strength/)).toBeTruthy()
  })
})
