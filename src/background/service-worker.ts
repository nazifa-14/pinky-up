import {
  completeMatchingRequest,
  type MatchingCompletionMessage,
  type StoredMatchingData,
} from './completeMatchingRequest'
import { buildComparisonReport } from '../core/buildComparisonReport'
import { IndexedDbComparisonReportRepository } from './reportRepository'
import { getAdapterForUrl } from '../adapters/registry'
import { hasSameProductIdentity } from '../core/productIdentity'
import type { MatchingPanelState } from '../core/matchingWorkflow'
import type { ManualComparisonState } from '../core/manualComparisonTypes'
import type { Product } from '../core/types'
import { logProductPriceTrace } from '../core/priceTrace'

interface StoredExtensionData extends StoredMatchingData {
  latestReportId?: string
  manualComparison?: ManualComparisonState
  comparisonFeedback?: Record<string, ComparisonFeedback>
}

interface ComparisonFeedback {
  reportId: string
  candidateId: string
  response: 'looks-right' | 'not-a-match'
  recordedAt: string
  sourceTitle: string
  candidateTitle: string
}

const reportRepository = new IndexedDbComparisonReportRepository()

console.log('[PinkyUp] Background service worker started.')

chrome.sidePanel
  .setPanelBehavior({ openPanelOnActionClick: true })
  .catch((error) => {
    console.error('[PinkyUp] Side panel setup failed:', error)
  })

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message.type === 'PRODUCT_DETECTED') {
    void routeDetectedProduct(message, sender.tab?.id)
      .then(sendResponse)
      .catch((error) => {
        console.error('[PinkyUp] Failed to route detected product:', error)
        sendResponse({ success: false })
      })
    return true
  }

  if (message.type === 'MATCHING_STARTED') {
    const tabId = sender.tab?.id
    if (tabId === undefined) {
      sendResponse({ success: false, stale: true })
      return
    }
    chrome.storage.local.get([
      'currentProduct',
      'currentProductTabId',
    ]).then((stored: StoredMatchingData) => {
      if (!stored.currentProduct || stored.currentProductTabId !== tabId) {
        sendResponse({ success: false, stale: true })
        return
      }
      const requestId = String(message.requestId || '')
      chrome.storage.local.set({
        currentMatchingRequestId: requestId,
        matchingState: { status: 'searching', requestId },
      }).then(() => sendResponse({ success: true }))
        .catch((error) => {
          console.error('[PinkyUp] Failed to record matching start:', error)
          sendResponse({ success: false })
        })
    }).catch((error) => {
      console.error('[PinkyUp] Failed to read product before matching:', error)
      sendResponse({ success: false })
    })
    return true
  }

  if (
    message.type === 'MATCHING_COMPLETED' ||
    message.type === 'MATCHING_FAILED'
  ) {
    const tabId = sender.tab?.id
    const storage = {
      get: async (keys: Array<keyof StoredMatchingData>) =>
        await chrome.storage.local.get(keys) as StoredMatchingData,
      set: async (data: Partial<StoredMatchingData> & { latestReportId?: string }) => {
        await chrome.storage.local.set(data)
      },
    }
    void completeMatchingRequest(
      message as MatchingCompletionMessage,
      tabId,
      { storage, reports: reportRepository },
    ).then(sendResponse).catch((error) => {
      console.error('[PinkyUp] Failed to save matching results and report:', error)
      sendResponse({ success: false })
    })
    return true
  }

  if (message.type === 'REPORT_LIST') {
    void reportRepository.list()
      .then((reports) => sendResponse({ success: true, reports }))
      .catch((error) => {
        console.error('[PinkyUp] Failed to list comparison reports:', error)
        sendResponse({ success: false, error: 'Could not load report history.' })
      })
    return true
  }

  if (message.type === 'REPORT_GET') {
    const reportId = typeof message.reportId === 'string' ? message.reportId : ''
    if (!reportId) {
      sendResponse({ success: false, error: 'A report ID is required.' })
      return
    }
    void reportRepository.getById(reportId)
      .then((report) => {
        if (!report) {
          sendResponse({ success: false, error: 'The requested report no longer exists.' })
          return
        }
        sendResponse({ success: true, report })
      })
      .catch((error) => {
        console.error('[PinkyUp] Failed to retrieve comparison report:', error)
        sendResponse({ success: false, error: 'Could not retrieve the report.' })
      })
    return true
  }

  if (message.type === 'REPORT_DELETE') {
    const reportId = typeof message.reportId === 'string' ? message.reportId : ''
    if (!reportId) {
      sendResponse({ success: false, error: 'A report ID is required.' })
      return
    }
    void reportRepository.deleteById(reportId)
      .then(async (deleted) => {
        if (deleted) await clearDeletedReportReference(reportId)
        sendResponse({ success: true, deleted })
      })
      .catch((error) => {
        console.error('[PinkyUp] Failed to delete comparison report:', error)
        sendResponse({ success: false, error: 'Could not delete the report.' })
      })
    return true
  }

  if (message.type === 'REPORT_DELETE_ALL') {
    void reportRepository.deleteAll()
      .then(async () => {
        await clearDeletedReportReference()
        sendResponse({ success: true })
      })
      .catch((error) => {
        console.error('[PinkyUp] Failed to clear report history:', error)
        sendResponse({ success: false, error: 'Could not clear report history.' })
      })
    return true
  }

  if (message.type === 'MANUAL_FETCH') {
    void startManualFetch(message.url)
      .then(sendResponse)
      .catch((error) => {
        console.error('[PinkyUp] Manual product fetch could not start:', error)
        sendResponse({
          success: false,
          error: error instanceof Error
            ? error.message
            : 'Could not start the manual product fetch.',
        })
      })
    return true
  }

  if (message.type === 'MANUAL_COMPARE') {
    const requestId = typeof message.requestId === 'string' ? message.requestId : ''
    void completeManualComparison(requestId)
      .then(sendResponse)
      .catch((error) => {
        console.error('[PinkyUp] Manual comparison failed:', error)
        sendResponse({
          success: false,
          error: error instanceof Error
            ? error.message
            : 'Could not compare the selected products.',
        })
      })
    return true
  }

  if (message.type === 'MANUAL_CANCEL') {
    const requestId = typeof message.requestId === 'string' ? message.requestId : ''
    void cancelManualFetch(requestId)
      .then(sendResponse)
      .catch((error) => {
        console.error('[PinkyUp] Could not cancel manual product fetch:', error)
        sendResponse({ success: false, error: 'Could not cancel the product fetch.' })
      })
    return true
  }

  if (message.type === 'COMPARISON_FEEDBACK') {
    void saveComparisonFeedback(message)
      .then(sendResponse)
      .catch((error) => {
        console.error('[PinkyUp] Could not save comparison feedback:', error)
        sendResponse({ success: false, error: 'Could not save your feedback.' })
      })
    return true
  }

  if (message.type === 'COMPARISON_FEEDBACK_LIST') {
    chrome.storage.local.get(['comparisonFeedback'])
      .then((stored: StoredExtensionData) => sendResponse({
        success: true,
        feedback: stored.comparisonFeedback || {},
      }))
      .catch((error) => {
        console.error('[PinkyUp] Could not read comparison feedback:', error)
        sendResponse({ success: false, error: 'Could not load comparison feedback.' })
      })
    return true
  }

  if (message.type === 'RETRY_MATCHING') {
    chrome.storage.local.get([
      'currentProduct',
      'currentProductTabId',
      'currentMatchingRequestId',
    ]).then((stored: StoredMatchingData) => {
      const tabId = stored.currentProductTabId
      if (!stored.currentProduct || tabId === undefined) {
        sendResponse({
          success: false,
          error: 'Open a product page before retrying the search.',
        })
        return
      }
      chrome.tabs.sendMessage(tabId, { type: 'RETRY_MATCHING' })
        .then((response) => {
          if (!response?.success) {
            sendResponse({
              success: false,
              error: response?.error || 'The product page could not start a retry.',
            })
            return
          }
          sendResponse({ success: true })
        })
        .catch((error: unknown) => {
          const currentRequestId = stored.currentMatchingRequestId || ''
          const failure: MatchingPanelState = {
            status: 'error',
            requestId: currentRequestId,
            error: {
              code: 'unavailable',
              message: 'Could not contact the product page. Reload it and retry.',
            },
          }
          chrome.storage.local.set({ matchingState: failure })
            .catch((storageError) => {
              console.error('[PinkyUp] Failed to store retry error:', storageError)
            })
          console.error('[PinkyUp] Could not reach product page for retry:', error)
          sendResponse({ success: false, error: failure.error.message })
        })
    }).catch((error) => {
      console.error('[PinkyUp] Could not read product for retry:', error)
      sendResponse({ success: false, error: 'Could not read the current product.' })
    })
    return true
  }
})

chrome.tabs.onRemoved.addListener((tabId) => {
  void chrome.storage.local.get(['manualComparison'])
    .then(async (stored: StoredExtensionData) => {
      const manual = stored.manualComparison
      if (manual?.targetTabId !== tabId || manual.status !== 'fetching') return
      await chrome.storage.local.set({
        manualComparison: {
          ...manual,
          status: 'error',
          targetTabId: undefined,
          error: 'The product tab closed before PinkyUp could read it.',
        },
      })
    })
    .catch((error) => {
      console.error('[PinkyUp] Could not update closed manual-fetch tab:', error)
    })
})

async function routeDetectedProduct(
  message: Record<string, unknown>,
  tabId: number | undefined,
): Promise<{ success: boolean }> {
  logProductPriceTrace('background.message.received', message.product)
  const stored = await chrome.storage.local.get(['manualComparison']) as StoredExtensionData
  const manual = stored.manualComparison
  if (tabId !== undefined && manual?.targetTabId === tabId) {
    const product = isPartialProduct(message.product) ? message.product : undefined
    if (!product?.title?.trim()) return { success: true }
    await chrome.storage.local.set({
      manualComparison: {
        ...manual,
        status: 'ready',
        candidateProduct: product,
        targetTabId: undefined,
        error: undefined,
      },
    })
    void chrome.tabs.remove(tabId).catch((error) => {
      console.warn('[PinkyUp] Could not close the temporary manual-fetch tab:', error)
    })
    return { success: true }
  }

  const product = isPartialProduct(message.product) ? message.product : null
  if (
    manual &&
    product &&
    !hasSameProductIdentity(manual.sourceProduct, product)
  ) {
    if (manual.targetTabId !== undefined) {
      await chrome.tabs.remove(manual.targetTabId).catch((error) => {
        console.warn('[PinkyUp] Could not close a stale manual-fetch tab:', error)
      })
    }
    await chrome.storage.local.remove('manualComparison')
  }
  const updates: Partial<StoredMatchingData> = { currentProduct: product }
  if (tabId !== undefined) updates.currentProductTabId = tabId
  if (message.matchingStatus !== 'preserve') {
    const requestId = String(message.requestId || '')
    updates.currentMatchingRequestId = requestId
    updates.matchingState = message.matchingStatus === 'searching'
      ? { status: 'searching', requestId }
      : { status: 'idle', requestId }
  }
  await chrome.storage.local.set(updates)
  logProductPriceTrace('background.storage.saved', product)
  return { success: true }
}

async function startManualFetch(
  rawUrl: unknown,
): Promise<{ success: boolean; requestId?: string; error?: string }> {
  if (typeof rawUrl !== 'string') {
    return { success: false, error: 'Enter an HTTPS product URL.' }
  }
  let url: URL
  try {
    url = new URL(rawUrl.trim())
  } catch {
    return { success: false, error: 'Enter a valid product URL.' }
  }
  if (url.protocol !== 'https:' || url.username || url.password) {
    return { success: false, error: 'Use a safe HTTPS product URL without credentials.' }
  }
  const adapter = getAdapterForUrl(url.href)
  if (!adapter) {
    return { success: false, error: 'This retailer is not supported for manual comparison yet.' }
  }
  if (
    adapter.id === 'amazon' &&
    !/\/(?:dp|gp\/product)\/[a-z0-9]{10}(?:\/|$)/i.test(url.pathname)
  ) {
    return { success: false, error: 'Enter an Amazon product page URL, not a search or category page.' }
  }

  const stored = await chrome.storage.local.get([
    'currentProduct',
    'manualComparison',
  ]) as StoredExtensionData
  if (!stored.currentProduct?.title?.trim()) {
    return { success: false, error: 'Open a product page first so PinkyUp has a source product to compare.' }
  }
  if (hasSameProductIdentity(stored.currentProduct, { productUrl: url.href })) {
    return {
      success: false,
      error: 'This link points to the same product you are already viewing. Paste a different product link to compare.',
    }
  }
  if (stored.manualComparison?.targetTabId !== undefined) {
    await chrome.tabs.remove(stored.manualComparison.targetTabId).catch(() => undefined)
  }

  const tab = await chrome.tabs.create({ url: 'about:blank', active: false })
  if (tab.id === undefined) {
    return { success: false, error: 'The browser could not open a temporary product tab.' }
  }
  const requestId = crypto.randomUUID()
  const manualComparison: ManualComparisonState = {
    requestId,
    status: 'fetching',
    url: url.href,
    sourceProduct: stored.currentProduct,
    targetTabId: tab.id,
  }
  await chrome.storage.local.set({ manualComparison })
  try {
    await chrome.tabs.update(tab.id, { url: url.href })
  } catch (error) {
    await chrome.storage.local.set({
      manualComparison: {
        ...manualComparison,
        status: 'error',
        targetTabId: undefined,
        error: 'The browser could not load that product page.',
      },
    })
    throw error
  }
  return { success: true, requestId }
}

async function completeManualComparison(
  requestId: string,
): Promise<{ success: boolean; reportId?: string; error?: string }> {
  const stored = await chrome.storage.local.get(['manualComparison']) as StoredExtensionData
  const manual = stored.manualComparison
  if (
    !requestId ||
    manual?.requestId !== requestId ||
    manual.status !== 'ready' ||
    !manual.candidateProduct
  ) {
    return { success: false, error: 'The fetched product is no longer available. Fetch it again.' }
  }
  await chrome.storage.local.set({
    manualComparison: { ...manual, status: 'comparing', error: undefined },
  })

  try {
    const report = buildComparisonReport(manual.sourceProduct, {
      queries: [],
      sameBrand: [],
      crossBrand: [],
      sameBrandNoTwinFound: true,
      crossBrandNoTwinFound: true,
      sameBrandReason: 'manual-comparison',
      crossBrandReason: 'manual-comparison',
    }, {
      requestId,
      sourcePageUrl: manual.sourceProduct.productUrl,
      manualCandidate: manual.candidateProduct,
    })
    const saved = await reportRepository.save(report)
    const latest = await chrome.storage.local.get(['manualComparison']) as StoredExtensionData
    if (latest.manualComparison?.requestId !== requestId) {
      await reportRepository.deleteById(saved.id)
      return { success: false, error: 'This manual comparison was replaced by a newer request.' }
    }
    await chrome.storage.local.set({
      manualComparison: {
        ...latest.manualComparison,
        status: 'success',
        targetTabId: undefined,
        reportId: saved.id,
        error: undefined,
      },
    })
    return { success: true, reportId: saved.id }
  } catch (error) {
    const message = error instanceof Error
      ? error.message
      : 'Could not save the manual comparison report.'
    const latest = await chrome.storage.local.get(['manualComparison']) as StoredExtensionData
    if (latest.manualComparison?.requestId === requestId) {
      await chrome.storage.local.set({
        manualComparison: {
          ...latest.manualComparison,
          status: 'error',
          error: message,
        },
      })
    }
    return { success: false, error: message }
  }
}

async function cancelManualFetch(
  requestId: string,
): Promise<{ success: boolean }> {
  const stored = await chrome.storage.local.get(['manualComparison']) as StoredExtensionData
  const manual = stored.manualComparison
  if (!manual || manual.requestId !== requestId) return { success: true }
  if (manual.targetTabId !== undefined) {
    await chrome.tabs.remove(manual.targetTabId).catch((error) => {
      console.warn('[PinkyUp] Could not close the cancelled manual-fetch tab:', error)
    })
  }
  await chrome.storage.local.remove('manualComparison')
  return { success: true }
}

async function saveComparisonFeedback(
  message: Record<string, unknown>,
): Promise<{ success: boolean; error?: string }> {
  const reportId = typeof message.reportId === 'string' ? message.reportId : ''
  const candidateId = typeof message.candidateId === 'string' ? message.candidateId : ''
  const response = message.response
  if (
    !reportId ||
    !candidateId ||
    (response !== 'looks-right' && response !== 'not-a-match' && response !== 'clear')
  ) {
    return { success: false, error: 'Select a comparison before submitting feedback.' }
  }
  const feedbackKey = `${reportId}:${candidateId}`
  if (response === 'clear') {
    const stored = await chrome.storage.local.get(['comparisonFeedback']) as StoredExtensionData
    const nextFeedback = { ...(stored.comparisonFeedback || {}) }
    delete nextFeedback[feedbackKey]
    await chrome.storage.local.set({ comparisonFeedback: nextFeedback })
    return { success: true }
  }
  const report = await reportRepository.getById(reportId)
  const candidate = report && [
    ...report.sameBrandCandidates,
    ...report.crossBrandCandidates,
  ].find((item) => item.id === candidateId)
  if (!report || !candidate) {
    return { success: false, error: 'That candidate is no longer available in the saved report.' }
  }
  const source = report.productSnapshots.find(
    ({ id }) => id === report.sourceProductSnapshotId,
  )
  const target = report.productSnapshots.find(
    ({ id }) => id === candidate.productSnapshotId,
  )
  if (!source || !target) {
    return { success: false, error: 'The product snapshots for this comparison are unavailable.' }
  }
  const stored = await chrome.storage.local.get(['comparisonFeedback']) as StoredExtensionData
  await chrome.storage.local.set({
    comparisonFeedback: {
      ...stored.comparisonFeedback,
      [feedbackKey]: {
        reportId,
        candidateId,
        response,
        recordedAt: new Date().toISOString(),
        sourceTitle: source.rawProduct.title || 'Product title unavailable',
        candidateTitle: target.rawProduct.title || 'Product title unavailable',
      },
    },
  })
  return { success: true }
}

function isPartialProduct(value: unknown): value is Partial<Product> {
  return Boolean(value && typeof value === 'object' && !Array.isArray(value))
}

async function clearDeletedReportReference(reportId?: string): Promise<void> {
  const stored = await chrome.storage.local.get([
    'latestReportId',
    'matchingState',
  ]) as StoredExtensionData
  if (reportId && stored.latestReportId !== reportId && !isStateForReport(stored.matchingState, reportId)) {
    return
  }
  const updates: Partial<StoredExtensionData> = {}
  if (!reportId || stored.latestReportId === reportId) {
    await chrome.storage.local.remove('latestReportId')
  }
  if (!reportId || isStateForReport(stored.matchingState, reportId)) {
    const state = stored.matchingState
    if (state && (state.status === 'success' || state.status === 'empty')) {
      const matchingState = { ...state }
      delete matchingState.reportId
      updates.matchingState = matchingState
    }
  }
  if (updates.matchingState) await chrome.storage.local.set(updates)
}

function isStateForReport(
  state: MatchingPanelState | undefined,
  reportId: string,
): boolean {
  return Boolean(
    state &&
    (state.status === 'success' || state.status === 'empty') &&
    state.reportId === reportId,
  )
}
