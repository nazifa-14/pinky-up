//main responsibility : read product information from website product page 
//and send it to background script for further processing

import { extractProduct } from './extractProduct'
import { logProductPriceTrace } from '../core/priceTrace'

const debounceMs = 400
let updateTimeout: ReturnType<typeof setTimeout> | undefined
let lastSentResult: string | undefined
let sendingResult: string | undefined
let pendingResult: { serialized: string; product: ReturnType<typeof extractProduct> | null } | undefined

function detectAndSendProduct() {
  const product = extractProduct(document)
  logProductPriceTrace('content.extracted', product)
  const hasProductData = Boolean(
    product.title || product.brand || product.price != null ||
    product.imageUrl || product.asin || product.size,
  )
  const result = hasProductData ? product : null
  const serializedResult = JSON.stringify(result)
  logProductPriceTrace('content.message.queued', result)
  if (serializedResult === lastSentResult || serializedResult === sendingResult) return

  if (sendingResult) {
    pendingResult = { serialized: serializedResult, product: result }
    return
  }
  sendResult(serializedResult, result)
}

function sendResult(
  serialized: string,
  product: ReturnType<typeof extractProduct> | null,
) {
  sendingResult = serialized
  logProductPriceTrace('content.message.sent', product)
  chrome.runtime.sendMessage({
    type: 'PRODUCT_DETECTED',
    product,
  }).then((response) => {
    if (!response?.success) {
      throw new Error('Background service did not confirm product storage')
    }
    lastSentResult = serialized
  }).catch((error) => {
    console.error('[PinkyUp] Could not send product:', error)
  }).finally(() => {
    sendingResult = undefined
    const queued = pendingResult
    pendingResult = undefined
    if (queued && queued.serialized !== lastSentResult) {
      sendResult(queued.serialized, queued.product)
    }
  })
}

function scheduleProductDetection() {
  if (updateTimeout) clearTimeout(updateTimeout)
  updateTimeout = setTimeout(detectAndSendProduct, debounceMs)
}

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
