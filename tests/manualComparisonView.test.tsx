// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import ManualComparisonView from '../src/sidepanel/ManualComparisonView'

afterEach(cleanup)

describe('manual comparison view', () => {
  it('allows cancelling an in-progress product fetch', () => {
    const onCancel = vi.fn()
    render(
      <ManualComparisonView
        sourceProduct={{ title: 'Source product' }}
        state={{
          requestId: 'fetch-1',
          status: 'fetching',
          url: 'https://www.amazon.com/dp/B000000001',
          sourceProduct: { title: 'Source product' },
        }}
        reviewedPairs={[]}
        onFetch={vi.fn()}
        onCompare={vi.fn()}
        onCancel={onCancel}
        onOpenReport={vi.fn()}
      />,
    )

    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(onCancel).toHaveBeenCalledWith('fetch-1')
    expect(screen.getByRole('status').textContent).toContain('extracting available details')
  })

  it('shows fetch failures and prevents unsafe product links', () => {
    render(
      <ManualComparisonView
        sourceProduct={{ title: 'Source product' }}
        state={{
          requestId: 'fetch-2',
          status: 'ready',
          url: 'https://www.amazon.com/dp/B000000001',
          sourceProduct: { title: 'Source product' },
          candidateProduct: {
            title: 'Fetched product',
            productUrl: 'javascript:alert(1)',
          },
        }}
        reviewedPairs={[]}
        onFetch={vi.fn()}
        onCompare={vi.fn()}
        onCancel={vi.fn()}
        onOpenReport={vi.fn()}
        error="Could not compare the selected products."
      />,
    )

    expect(screen.getByRole('alert').textContent).toContain('Could not compare')
    expect(screen.queryByRole('link', { name: /Open captured listing/ })).toBeNull()
    expect(screen.getByRole('button', { name: 'Compare these two' }).hasAttribute('disabled'))
      .toBe(false)
  })

  it('shows inline error for invalid URL, unsupported retailer, and fetch failure', () => {
    render(
      <ManualComparisonView
        sourceProduct={{ title: 'Source product' }}
        state={{
          requestId: 'fetch-3',
          status: 'error',
          url: 'https://shop.example/product',
          sourceProduct: { title: 'Source product' },
          error: 'This retailer is not supported for manual comparison yet.',
        }}
        reviewedPairs={[]}
        onFetch={vi.fn()}
        onCompare={vi.fn()}
        onCancel={vi.fn()}
        onOpenReport={vi.fn()}
        error="Enter a valid product URL."
      />,
    )

    const alerts = screen.getAllByRole('alert')
    expect(alerts[0].textContent).toContain('Enter a valid product URL.')
    expect(alerts[1].textContent).toContain('This retailer is not supported for manual comparison yet.')
  })
})
