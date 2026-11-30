// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import ReceiptView from '../src/sidepanel/ReceiptView'
import { createComparisonFixture } from './helpers/comparisonFixtures'

const sendMessage = vi.fn()
const storageSet = vi.fn()
let reportForLoad: ReturnType<typeof createComparisonFixture>['report']

beforeEach(() => {
  const { report } = createComparisonFixture()
  reportForLoad = { ...report }
  sendMessage.mockReset().mockImplementation(async (message: { type: string }) => {
    if (message.type === 'REPORT_LIST') {
      return {
        success: true,
        reports: [{
          id: report.id,
          requestId: report.requestId,
          createdAt: report.createdAt,
          discoveryStatus: report.discoveryStatus,
          sameBrandCandidateCount: reportForLoad.sameBrandCandidates.length,
          crossBrandCandidateCount: reportForLoad.crossBrandCandidates.length,
        }],
      }
    }
    if (message.type === 'REPORT_GET') return { success: true, report: reportForLoad }
    return { success: true }
  })
  storageSet.mockReset().mockResolvedValue(undefined)
  vi.stubGlobal('chrome', {
    runtime: { sendMessage },
    storage: {
      local: {
        get: vi.fn(async () => ({})),
        set: storageSet,
      },
    },
  })
  Object.defineProperty(URL, 'createObjectURL', {
    configurable: true,
    value: vi.fn(() => 'blob:pinkyup-test'),
  })
  Object.defineProperty(URL, 'revokeObjectURL', {
    configurable: true,
    value: vi.fn(),
  })
})

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('receipt view', () => {
  it('shows a compact pair summary and a reliable price-difference total', async () => {
    const onOpenHistory = vi.fn()
    render(<ReceiptView onOpenReport={vi.fn()} onOpenHistory={onOpenHistory} />)

    await screen.findByText('CeraVe Hydrating Facial Cleanser 236 ml')

    expect(screen.getByText('Product comparisons reviewed').previousElementSibling?.textContent).toBe('1')
    expect(screen.getByText('Reliable same-brand comparisons').previousElementSibling?.textContent).toBe('1')
    expect(screen.getByText('Comparisons needing more information').previousElementSibling?.textContent).toBe('0')
    expect(screen.getByText('ESTIMATED PRICE DIFFERENCE')).toBeTruthy()
    expect(screen.getByText('$10.00')).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Export CSV' })).toBeNull()

    fireEvent.click(screen.getByRole('button', { name: 'Saved reports' }))
    expect(onOpenHistory).toHaveBeenCalledOnce()
  })

  it('keeps excluded pairs and their reasons collapsed until requested', async () => {
    reportForLoad = {
      ...reportForLoad,
      crossBrandCandidates: [reportForLoad.sameBrandCandidates[0]],
    }
    render(<ReceiptView onOpenReport={vi.fn()} onOpenHistory={vi.fn()} />)

    await screen.findAllByText('CeraVe Hydrating Facial Cleanser 236 ml')
    expect(screen.getByText('Product comparisons reviewed').previousElementSibling?.textContent).toBe('2')
    expect(screen.getByText('Reliable same-brand comparisons').previousElementSibling?.textContent).toBe('1')
    expect(screen.getByText('Comparisons needing more information').previousElementSibling?.textContent).toBe('0')
    expect(screen.getByText('$10.00')).toBeTruthy()
    expect(screen.getByText(/import charges are not included unless captured/)).toBeTruthy()

    const excludedPairs = screen.getByText('Other comparisons (1)').closest('details')
    expect(excludedPairs?.open).toBe(false)
    fireEvent.click(screen.getByText('Other comparisons (1)'))
    const whyExcluded = screen.getByText('Why not included').closest('details')
    expect(whyExcluded?.open).toBe(false)
    fireEvent.click(screen.getByText('Why not included'))
    expect(screen.getByText(/Pairs from other brands are shown separately/)).toBeTruthy()
  })

  it('clears only the receipt view and leaves saved reports intact', async () => {
    render(<ReceiptView onOpenReport={vi.fn()} onOpenHistory={vi.fn()} />)
    await screen.findAllByText('CeraVe Hydrating Facial Cleanser 236 ml')

    const clearButtons = await screen.findAllByRole('button', { name: 'Clear summary' })
    fireEvent.click(clearButtons[0])
    fireEvent.click(screen.getAllByRole('button', { name: 'Clear summary' })[1])

    await waitFor(() => {
      expect(storageSet).toHaveBeenCalledWith({
        receiptClearedBefore: expect.any(String),
      })
      expect(screen.getByText('No comparisons to summarize yet')).toBeTruthy()
    })
    expect(sendMessage).not.toHaveBeenCalledWith({ type: 'REPORT_DELETE_ALL' })
    expect(sendMessage).not.toHaveBeenCalledWith(
      expect.objectContaining({ type: 'REPORT_DELETE' }),
    )
  })

  it('excludes not-comparable, not-enough-info, missing-unit-price, and mixed-currency pairs from totals while including multipack', async () => {
    const base = reportForLoad.sameBrandCandidates[0]
    reportForLoad = {
      ...reportForLoad,
      sameBrandCandidates: [
      base,
      {
        ...base,
        id: 'not-comparable-1',
        comparability: { ...base.comparability, verdict: 'not-comparable' },
      },
      {
        ...base,
        id: 'nei-1',
        comparability: { ...base.comparability, verdict: 'not-enough-information' },
      },
      {
        ...base,
        id: 'missing-unit-1',
        priceBenchmark: { ...base.priceBenchmark, unitPriceDifference: undefined },
      },
      {
        ...base,
        id: 'mixed-currency-1',
        priceBenchmark: {
          ...base.priceBenchmark,
          actualPriceDifference: undefined,
          unitPriceDifference: undefined,
          unavailableReasons: ['currency-incompatible'],
        },
      },
    ],
    }

    render(<ReceiptView onOpenReport={vi.fn()} onOpenHistory={vi.fn()} />)
    await screen.findAllByText('CeraVe Hydrating Facial Cleanser 236 ml')

    expect(screen.getByText('Product comparisons reviewed').previousElementSibling?.textContent).toBe('5')
    expect(screen.getByText('Reliable same-brand comparisons').previousElementSibling?.textContent).toBe('1')
    expect(screen.getByText('$10.00')).toBeTruthy()
  })
})
