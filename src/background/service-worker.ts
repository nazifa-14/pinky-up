import type { MatchingPanelState } from '../core/matchingWorkflow'
import { logProductPriceTrace } from '../core/priceTrace'
import type { Product } from '../core/types'

interface StoredMatchingData {
  currentProduct?: Partial<Product> | null
  currentProductTabId?: number
  currentMatchingRequestId?: string
  matchingState?: MatchingPanelState
}

console.log('[PinkyUp] Background service worker started.')

chrome.sidePanel
  .setPanelBehavior({ openPanelOnActionClick: true })
  .catch((error) => {
    console.error('[PinkyUp] Side panel setup failed:', error)
  })

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message.type === 'PRODUCT_DETECTED') {
    logProductPriceTrace('background.message.received', message.product)
    const tabId = sender.tab?.id
    const updates: Partial<StoredMatchingData> = {
      currentProduct: message.product ?? null,
    }
    if (tabId !== undefined) updates.currentProductTabId = tabId
    if (message.matchingStatus !== 'preserve') {
      const requestId = String(message.requestId || '')
      updates.currentMatchingRequestId = requestId
      updates.matchingState = message.matchingStatus === 'searching'
        ? { status: 'searching', requestId }
        : { status: 'idle', requestId }
    }
    chrome.storage.local.set(updates)
      .then(() => {
        logProductPriceTrace('background.storage.saved', message.product)
        sendResponse({ success: true })
      })
      .catch((error) => {
        console.error('[PinkyUp] Failed to save product:', error)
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
    chrome.storage.local.get([
      'currentProductTabId',
      'currentMatchingRequestId',
    ]).then((stored: StoredMatchingData) => {
      const requestId = String(message.requestId || '')
      if (
        tabId === undefined ||
        stored.currentProductTabId !== tabId ||
        stored.currentMatchingRequestId !== requestId
      ) {
        sendResponse({ success: false, stale: true })
        return
      }
      const state: MatchingPanelState = message.type === 'MATCHING_COMPLETED'
        ? {
            status: message.status === 'success' ? 'success' : 'empty',
            requestId,
            result: message.result,
          }
        : { status: 'error', requestId, error: message.error }
      chrome.storage.local.set({ matchingState: state })
        .then(() => sendResponse({ success: true }))
        .catch((error) => {
          console.error('[PinkyUp] Failed to save matching results:', error)
          sendResponse({ success: false })
        })
    }).catch((error) => {
      console.error('[PinkyUp] Failed to verify matching results:', error)
      sendResponse({ success: false })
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
