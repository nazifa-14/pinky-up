//main responsibility : read product information from website product page 
//and send it to background script for further processing

import { extractProduct } from './extractProduct'

// Send the latest product information to the background service worker
function detectAndSendProduct() {
  const product = extractProduct(document)

  console.log('[PinkyUp] Updated product:', product)

  chrome.runtime.sendMessage({
    type: 'PRODUCT_DETECTED',
    product: product.title ? product : null,
  }).catch((error) => {
    console.error('[PinkyUp] Could not send product:', error)
  })
}

// 1. Extract product when the page first loads
detectAndSendProduct()

// 2. Watch Amazon's page for product variation changes
let updateTimeout: ReturnType<typeof setTimeout>

const observer = new MutationObserver(() => {
  // Wait briefly for Amazon to finish updating its content
  clearTimeout(updateTimeout)

  updateTimeout = setTimeout(() => {
    detectAndSendProduct()
  }, 500)
})

// Observe changes throughout the product page
observer.observe(document.body, {
  childList: true,
  subtree: true,
  characterData: true,
  attributes: true,
})
