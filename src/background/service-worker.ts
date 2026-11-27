console.log('[PinkyUp] Background service worker started.'); //to know that background service has started working

chrome.sidePanel //accesses chrome built in side panel API
  .setPanelBehavior({
    openPanelOnActionClick: true, //when user clicks on the extension icon, the side panel will open
    //this operation returns a promise as the operation may not be completed immediately
  })
  .catch((error) => { //handles a failure if something goes wrong while setting up the side panel
    console.error('[PinkyUp] Side panel setup failed:', error)
  })

