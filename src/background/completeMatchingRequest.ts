import { buildComparisonReport } from '../core/buildComparisonReport'
import type { ProductMatchingWorkflowResult } from '../core/matchingWorkflow'
import type { MatchingPanelState } from '../core/matchingWorkflow'
import type { ComparisonReportRepository } from './reportRepository'
import type { Product } from '../core/types'

export interface StoredMatchingData {
  currentProduct?: Partial<Product> | null
  currentProductTabId?: number
  currentMatchingRequestId?: string
  matchingState?: MatchingPanelState
}

export interface MatchingCompletionStorage {
  get(keys: Array<keyof StoredMatchingData>): Promise<StoredMatchingData>
  set(data: Partial<StoredMatchingData> & { latestReportId?: string }): Promise<void>
}

export interface MatchingCompletionMessage {
  type: 'MATCHING_COMPLETED' | 'MATCHING_FAILED'
  requestId?: string
  status?: 'success' | 'empty'
  result?: ProductMatchingWorkflowResult
  sourcePageUrl?: string
  error?: { code: string; message: string }
}

export interface MatchingCompletionResponse {
  success: boolean
  stale?: boolean
  reportId?: string
  reportPersistenceError?: string
}

export async function completeMatchingRequest(
  message: MatchingCompletionMessage,
  tabId: number | undefined,
  dependencies: {
    storage: MatchingCompletionStorage
    reports: ComparisonReportRepository
    now?: () => string
  },
): Promise<MatchingCompletionResponse> {
  const requestId = String(message.requestId || '')
  const stored = await dependencies.storage.get([
    'currentProduct',
    'currentProductTabId',
    'currentMatchingRequestId',
  ])
  if (
    tabId === undefined ||
    stored.currentProductTabId !== tabId ||
    stored.currentMatchingRequestId !== requestId
  ) {
    return { success: false, stale: true }
  }

  if (message.type === 'MATCHING_FAILED') {
    const state: MatchingPanelState = {
      status: 'error',
      requestId,
      error: message.error || {
        code: 'unavailable',
        message: 'Product search failed. Retry or search manually.',
      },
    }
    await dependencies.storage.set({ matchingState: state })
    return { success: true }
  }

  if (!message.result) {
    return { success: false }
  }

  const status = message.status === 'success' ? 'success' : 'empty'
  const state: Extract<MatchingPanelState, { status: 'success' | 'empty' }> = {
    status,
    requestId,
    result: message.result,
  }
  if (!stored.currentProduct) {
    state.reportPersistenceError =
      'The original product snapshot was unavailable, so no report was saved.'
    await dependencies.storage.set({ matchingState: state })
    return { success: true, reportPersistenceError: state.reportPersistenceError }
  }

  let reportId: string | undefined
  let reportPersistenceError: string | undefined
  try {
    const report = buildComparisonReport(stored.currentProduct, message.result, {
      requestId,
      createdAt: dependencies.now?.(),
      sourcePageUrl: message.sourcePageUrl,
    })
    const saved = await dependencies.reports.save(report)
    const current = await dependencies.storage.get([
      'currentProductTabId',
      'currentMatchingRequestId',
    ])
    if (
      current.currentProductTabId !== tabId ||
      current.currentMatchingRequestId !== requestId
    ) {
      try {
        await dependencies.reports.deleteById(saved.id)
      } catch (error) {
        return {
          success: false,
          stale: true,
          reportPersistenceError: error instanceof Error
            ? `A stale report could not be removed: ${error.message}`
            : 'A stale report could not be removed.',
        }
      }
      return { success: false, stale: true }
    }
    reportId = saved.id
    state.reportId = reportId
  } catch (error) {
    reportPersistenceError = error instanceof Error
      ? error.message
      : 'The comparison report could not be saved.'
    state.reportPersistenceError = reportPersistenceError
  }

  await dependencies.storage.set({
    matchingState: state,
    ...(reportId ? { latestReportId: reportId } : {}),
  })
  return {
    success: true,
    reportId,
    reportPersistenceError,
  }
}

