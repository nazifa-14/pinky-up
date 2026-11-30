import { IDBFactory } from 'fake-indexeddb'
import { describe, expect, it } from 'vitest'
import { completeMatchingRequest } from '../src/background/completeMatchingRequest'
import {
  IndexedDbComparisonReportRepository,
  type ComparisonReportRepository,
} from '../src/background/reportRepository'
import type { ProductMatchingWorkflowResult } from '../src/core/matchingWorkflow'
import type { Product } from '../src/core/types'

let databaseCounter = 0

const product: Partial<Product> = {
  retailer: 'Example',
  title: 'Source product',
  brand: 'Example',
  size: '100 ml',
  price: 20,
  currency: 'USD',
  productUrl: 'https://shop.example/source',
  capturedAt: '2026-02-01T12:00:00.000Z',
  provenance: {
    title: { source: 'jsonld', confidence: 0.9 },
    brand: { source: 'jsonld', confidence: 0.9 },
    size: { source: 'jsonld', confidence: 0.9 },
    price: { source: 'jsonld', confidence: 0.9 },
    currency: { source: 'jsonld', confidence: 0.9 },
  },
  conflicts: [],
}

const emptyResult: ProductMatchingWorkflowResult = {
  queries: [{ value: 'source product', kind: 'original' }],
  sameBrand: [],
  crossBrand: [],
  sameBrandNoTwinFound: true,
  crossBrandNoTwinFound: true,
  sameBrandReason: 'no-candidates',
  crossBrandReason: 'no-candidates',
}

function createRepository(): IndexedDbComparisonReportRepository {
  return new IndexedDbComparisonReportRepository({
    indexedDB: new IDBFactory(),
    databaseName: `pinkyup-completion-${++databaseCounter}`,
  })
}

function createStorage(overrides: {
  requestId?: string
  productTabId?: number
  getHook?: (count: number) => void
} = {}) {
  const state: Record<string, unknown> = {
    currentProduct: product,
    currentProductTabId: overrides.productTabId ?? 7,
    currentMatchingRequestId: overrides.requestId ?? 'request-1',
  }
  let getCount = 0
  return {
    state,
    storage: {
      async get() {
        getCount += 1
        overrides.getHook?.(getCount)
        return { ...state } as never
      },
      async set(updates: Record<string, unknown>) {
        Object.assign(state, updates)
      },
    },
  }
}

describe('matching completion report integration', () => {
  it('creates a report even when no twin is found', async () => {
    const repository = createRepository()
    const { state, storage } = createStorage()
    const response = await completeMatchingRequest(
      {
        type: 'MATCHING_COMPLETED',
        requestId: 'request-1',
        status: 'empty',
        result: emptyResult,
        sourcePageUrl: 'https://shop.example/source',
      },
      7,
      {
        storage,
        reports: repository,
        now: () => '2026-02-01T12:01:00.000Z',
      },
    )
    const savedReport = await repository.getById(response.reportId!)

    expect(response.success).toBe(true)
    expect(response.reportId).toBeDefined()
    expect(savedReport?.sameBrandCandidates).toEqual([])
    expect(savedReport?.matching.sameBrandNoTwinFound).toBe(true)
    expect(savedReport?.matching.sourcePageUrl).toBe('https://shop.example/source')
    expect(state.latestReportId).toBe(response.reportId)
    expect((state.matchingState as { reportId?: string }).reportId)
      .toBe(response.reportId)
  })

  it('rejects stale requests before creating reports', async () => {
    const repository = createRepository()
    const { storage } = createStorage({ requestId: 'new-request' })
    const response = await completeMatchingRequest(
      {
        type: 'MATCHING_COMPLETED',
        requestId: 'old-request',
        status: 'empty',
        result: emptyResult,
      },
      7,
      { storage, reports: repository },
    )

    expect(response).toEqual({ success: false, stale: true })
    expect(await repository.list()).toEqual([])
  })

  it('removes a result that becomes stale while report storage is pending', async () => {
    const repository = createRepository()
    const { state, storage } = createStorage({
      getHook: (count) => {
        if (count === 2) state.currentMatchingRequestId = 'new-request'
      },
    })
    const response = await completeMatchingRequest(
      {
        type: 'MATCHING_COMPLETED',
        requestId: 'request-1',
        status: 'empty',
        result: emptyResult,
      },
      7,
      { storage, reports: repository },
    )

    expect(response).toEqual({ success: false, stale: true })
    expect(await repository.list()).toEqual([])
  })

  it('keeps matching results visible and exposes report persistence failures', async () => {
    const repository: ComparisonReportRepository = {
      async save() {
        throw new Error('IndexedDB write failed')
      },
      async getById() {
        return undefined
      },
      async getByRequestId() {
        return undefined
      },
      async list() {
        return []
      },
      async deleteById() {
        return false
      },
      async deleteAll() {},
    }
    const { state, storage } = createStorage()
    const response = await completeMatchingRequest(
      {
        type: 'MATCHING_COMPLETED',
        requestId: 'request-1',
        status: 'empty',
        result: emptyResult,
      },
      7,
      { storage, reports: repository },
    )

    expect(response.success).toBe(true)
    expect(response.reportPersistenceError).toBe('IndexedDB write failed')
    expect((state.matchingState as { status: string }).status).toBe('empty')
    expect((state.matchingState as { reportPersistenceError?: string })
      .reportPersistenceError).toBe('IndexedDB write failed')
  })
})

