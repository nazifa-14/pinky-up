import { CandidateSearchError } from '../adapters/types'
import { runProductMatching } from '../core/matchingWorkflow'
import { logProductPriceTrace } from '../core/priceTrace'
import { extractProduct } from './extractProduct'

const debounceMs = 400
let updateTimeout: ReturnType<typeof setTimeout> | undefined
let lastSentMessage: string | undefined
let sendingMessage: string | undefined
let pendingMessage: PendingProductMessage | undefined
let currentProductKey: string | undefined
let currentRequestId = createRequestId()
let currentSearchStarted = false
let currentProduct: ReturnType<typeof extractProduct> | undefined
let activeSearchController: AbortController | undefined

interface PendingProductMessage {
  serialized: string
  product: ReturnType<typeof extractProduct> | null
  requestId: string
  matchingStatus: 'idle' | 'searching' | 'preserve'
}

function detectAndSendProduct() {
  const product = extractProduct(document)
  logProductPriceTrace('content.extracted', product)
  const hasProductData = Boolean(
    product.title || product.brand || product.price != null ||
    product.imageUrl || product.asin || product.size,
  )
  const result = hasProductData ? product : null
  const key = result ? getProductKey(result) : undefined
  const searchable = Boolean(result?.title?.trim())
  let matchingStatus: PendingProductMessage['matchingStatus'] = 'preserve'

  if (!result) {
    if (currentProductKey !== undefined) {
      activeSearchController?.abort()
      currentProductKey = undefined
      currentRequestId = createRequestId()
      currentSearchStarted = false
    }
    matchingStatus = 'idle'
    currentProduct = undefined
  } else {
    currentProduct = result
    if (key !== currentProductKey) {
      activeSearchController?.abort()
      currentProductKey = key
      currentRequestId = createRequestId()
      currentSearchStarted = searchable
      matchingStatus = searchable ? 'searching' : 'idle'
    } else if (searchable && !currentSearchStarted) {
      currentRequestId = createRequestId()
      currentSearchStarted = true
      matchingStatus = 'searching'
    }
  }

  const serialized = JSON.stringify({
    product: result ? { ...result, capturedAt: undefined } : null,
    requestId: currentRequestId,
    matchingStatus,
  })
  logProductPriceTrace('content.message.queued', result)
  if (serialized === lastSentMessage || serialized === sendingMessage) return

  const pending = {
    serialized,
    product: result,
    requestId: currentRequestId,
    matchingStatus,
  }
  if (sendingMessage) {
    pendingMessage = pending
    return
  }
  sendProductMessage(pending)
}

function sendProductMessage(message: PendingProductMessage) {
  sendingMessage = message.serialized
  logProductPriceTrace('content.message.sent', message.product)
  chrome.runtime.sendMessage({
    type: 'PRODUCT_DETECTED',
    product: message.product,
    requestId: message.requestId,
    matchingStatus: message.matchingStatus,
  }).then((response) => {
    if (!response?.success) {
      throw new Error('Background service did not confirm product storage')
    }
    lastSentMessage = message.serialized
    if (
      message.matchingStatus === 'searching' &&
      message.product &&
      message.requestId === currentRequestId
    ) {
      startMatching(message.product, message.requestId)
    }
  }).catch((error) => {
    console.error('[PinkyUp] Could not send product:', error)
  }).finally(() => {
    sendingMessage = undefined
    const queued = pendingMessage
    pendingMessage = undefined
    if (queued && queued.serialized !== lastSentMessage) {
      sendProductMessage(queued)
    }
  })
}

function startMatching(
  product: NonNullable<typeof currentProduct>,
  requestId: string,
) {
  activeSearchController?.abort()
  const controller = new AbortController()
  activeSearchController = controller

  void runProductMatching(product, {
    signal: controller.signal,
    sourcePageUrl: window.location.href,
  })
    .then((result) => {
      if (controller.signal.aborted || requestId !== currentRequestId) return
      const status = result.sameBrand.length || result.crossBrand.length
        ? 'success'
        : 'empty'
      return chrome.runtime.sendMessage({
        type: 'MATCHING_COMPLETED',
        requestId,
        status,
        result,
        sourcePageUrl: window.location.href,
      })
    })
    .catch((error: unknown) => {
      if (controller.signal.aborted || requestId !== currentRequestId) return
      const failure = error instanceof CandidateSearchError
        ? { code: error.code, message: error.message }
        : {
            code: 'unavailable',
            message: error instanceof Error
              ? error.message
              : 'Product search failed. Retry or search manually.',
          }
      return chrome.runtime.sendMessage({
        type: 'MATCHING_FAILED',
        requestId,
        error: failure,
      })
    })
    .catch((error: unknown) => {
      console.error('[PinkyUp] Could not update matching state:', error)
    })
}

function getProductKey(product: NonNullable<typeof currentProduct>): string {
  const identity = product.asin || product.productUrl || window.location.href
  return [
    identity,
    product.brand || '',
    product.title || '',
    product.size || '',
  ].join(':').toLowerCase()
}

function createRequestId(): string {
  return crypto.randomUUID()
}

function scheduleProductDetection() {
  if (updateTimeout) clearTimeout(updateTimeout)
  updateTimeout = setTimeout(detectAndSendProduct, debounceMs)
}

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (message.type !== 'RETRY_MATCHING') return
  if (!currentProduct?.title) {
    sendResponse({ success: false, error: 'No product is ready to search.' })
    return
  }

  currentRequestId = createRequestId()
  currentSearchStarted = true
  activeSearchController?.abort()
  const requestId = currentRequestId
  const product = currentProduct
  sendResponse({ success: true })

  void chrome.runtime.sendMessage({
    type: 'MATCHING_STARTED',
    requestId,
  }).then((response) => {
    if (!response?.success || requestId !== currentRequestId) {
      throw new Error('Background service did not accept the retry request')
    }
    startMatching(product, requestId)
  }).catch((error) => {
    console.error('[PinkyUp] Could not start product search retry:', error)
  })
})

const observer = new MutationObserver(() => {
  scheduleProductDetection()
})

if (document.body) {
  observer.observe(document.body, {
    childList: true,
    subtree: true,
    characterData: true,
    attributes: true,
  })
}

window.addEventListener('popstate', scheduleProductDetection)
window.addEventListener('hashchange', scheduleProductDetection)
detectAndSendProduct()
