import { logProductPriceTrace } from '../core/priceTrace'

console.log('[PinkyUp] Background service worker started.'); //to know that background service has started working

chrome.sidePanel //accesses chrome built in side panel API
  .setPanelBehavior({
    openPanelOnActionClick: true, //when user clicks on the extension icon, the side panel will open
    //this operation returns a promise as the operation may not be completed immediately
  })
  .catch((error) => { //handles a failure if something goes wrong while setting up the side panel
    console.error('[PinkyUp] Side panel setup failed:', error)
  })


chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (message.type === 'PRODUCT_DETECTED') {
    logProductPriceTrace('background.message.received', message.product)
    chrome.storage.local.set({
      currentProduct: message.product ?? null,
    })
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
})
