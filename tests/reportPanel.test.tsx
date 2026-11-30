// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { buildComparisonReport } from '../src/core/buildComparisonReport'
import { evaluateComparability } from '../src/core/comparability'
import { normalizeProduct } from '../src/core/normalizeProduct'
import type {
  ComparableCandidate,
  ProductMatchingWorkflowResult,
} from '../src/core/matchingWorkflow'
import type { Product, ProductField } from '../src/core/types'
import ReportPanel from '../src/sidepanel/ReportPanel'

const source: Partial<Product> = makeProduct({
  retailer: 'Example',
  title: 'Source deodorant',
  brand: 'Example',
  category: 'Deodorant',
  size: '100 ml',
  price: 20,
  currency: 'USD',
  ingredients: ['Water, Glycerin'],
  materials: ['Aluminum'],
  formulation: 'gel',
  features: ['fragrance-free'],
  packaging: 'tube',
  productUrl: 'https://shop.example/source',
})

const sameBrand = makeProduct({
  ...source,
  title: 'Example deodorant twin',
  price: 22,
  productUrl: 'https://shop.example/same',
})
const crossBrand = makeProduct({
  ...source,
  title: 'Other deodorant',
  brand: 'Other',
  price: 24,
  productUrl: 'https://shop.example/cross',
})

const matchingResult: ProductMatchingWorkflowResult = {
  queries: [{ value: 'source deodorant', kind: 'original' }],
  sameBrand: [candidate(source, sameBrand, 'same-brand-twin')],
  crossBrand: [candidate(source, crossBrand, 'cross-brand-equivalent')],
  sameBrandNoTwinFound: false,
  crossBrandNoTwinFound: false,
}

const report = buildComparisonReport(source, matchingResult, {
  requestId: 'report-panel-request',
  createdAt: '2026-02-01T12:00:00.000Z',
  createId: createIds(),
})

let reports: unknown[] = [report]
const sendMessage = vi.fn()
const historyEntry = {
  id: report.id,
  requestId: report.requestId,
  createdAt: report.createdAt,
  sourceProductTitle: 'Source deodorant',
  sourceProductIdentifier: 'https://shop.example/source',
  discoveryStatus: report.discoveryStatus,
  sameBrandCandidateCount: 1,
  crossBrandCandidateCount: 1,
}

beforeEach(() => {
  reports = [historyEntry]
  sendMessage.mockReset().mockImplementation(async (message: { type: string }) => {
    if (message.type === 'REPORT_LIST') return { success: true, reports }
    if (message.type === 'REPORT_GET') return { success: true, report }
    if (message.type === 'REPORT_DELETE') {
      reports = []
      return { success: true, deleted: true }
    }
    if (message.type === 'REPORT_DELETE_ALL') {
      reports = []
      return { success: true }
    }
    return { success: true }
  })
  vi.stubGlobal('chrome', { runtime: { sendMessage } })
})

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

describe('comparison report side-panel display', () => {
  it('retrieves a saved report and separates same-brand and cross-brand evidence', async () => {
    render(<ReportPanel preferredReportId={report.id} />)

    expect(await screen.findAllByText('Source deodorant')).not.toHaveLength(0)
    expect(screen.getAllByText('Example deodorant twin').length).toBeGreaterThan(0)
    expect(screen.getAllByText('Other deodorant').length).toBeGreaterThan(0)
    expect(screen.getByText('Same brand')).toBeTruthy()
    expect(screen.getByText('Other brands')).toBeTruthy()
    expect(screen.getAllByText('How relevant the listing looks')).toHaveLength(2)
    expect(screen.getAllByText('Can we compare the prices?')).toHaveLength(2)
    expect(screen.getAllByText('What the details suggest')).toHaveLength(2)
    expect(sendMessage).toHaveBeenCalledWith({
      type: 'REPORT_GET',
      reportId: report.id,
    })
  })

  it('supports history deletion and displays no-report state', async () => {
    render(<ReportPanel preferredReportId={report.id} />)

    expect(await screen.findByRole('button', {
      name: /Source deodorant.*Products found/,
    })).toBeTruthy()
    fireEvent.click(screen.getByRole('button', {
      name: 'Delete report for Source deodorant',
    }))

    await waitFor(() => {
      expect(screen.getByText(/No saved comparison reports yet/)).toBeTruthy()
    })
    expect(sendMessage).toHaveBeenCalledWith({
      type: 'REPORT_DELETE',
      reportId: report.id,
    })
  })
})

function makeProduct(fields: Partial<Product>): Partial<Product> {
  const provenance: NonNullable<Product['provenance']> = {}
  const observations: NonNullable<Product['observations']> = {}
  for (const [field, value] of Object.entries(fields) as Array<[ProductField, unknown]>) {
    if (
      value == null ||
      ['provenance', 'conflicts', 'observations', 'capturedAt'].includes(field)
    ) continue
    provenance[field] = { source: 'jsonld', confidence: 0.9 }
    observations[field] = [{
      value,
      source: 'jsonld',
      confidence: 0.9,
      locator: `fixture:${field}`,
    }]
  }
  return {
    ...fields,
    provenance,
    observations,
    conflicts: [],
    capturedAt: '2026-02-01T11:59:30.000Z',
  }
}

function candidate(
  original: Partial<Product>,
  product: Partial<Product>,
  mode: 'same-brand-twin' | 'cross-brand-equivalent',
): ComparableCandidate {
  const normalized = normalizeProduct(product)
  return {
    product: normalized,
    score: 0.9,
    classification: 'strong',
    mode,
    label: mode,
    eligibleForReceipt: mode === 'same-brand-twin',
    reasons: ['title-similarity-0.90'],
    features: { title: 0.9 },
    comparability: evaluateComparability(
      normalizeProduct(original),
      normalized,
      { mode },
    ),
  }
}

function createIds(): () => string {
  let counter = 0
  return () => `panel-evidence-${++counter}`
}

