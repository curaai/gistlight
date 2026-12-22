// The API key lives in storage.local, so keep content scripts out of it.
chrome.storage.local.setAccessLevel({ accessLevel: 'TRUSTED_CONTEXTS' });

// Clicking the toolbar icon grants activeTab, which lets the panel read the current page.
chrome.action.onClicked.addListener((tab) => {
  chrome.sidePanel.open({ windowId: tab.windowId });
  chrome.runtime.sendMessage({ type: 'tab' }).catch(() => {});
});

const rule = (id, condition, requestHeaders) => ({
  id,
  condition: { ...condition, initiatorDomains: [chrome.runtime.id] },
  action: { type: 'modifyHeaders', requestHeaders },
});

chrome.runtime.onInstalled.addListener(() => {
  chrome.declarativeNetRequest.updateDynamicRules({
    removeRuleIds: [1, 2, 3],
    addRules: [
      // YouTube's API answers 403 to a chrome-extension:// origin.
      rule(1, { urlFilter: '||www.youtube.com/youtubei/', resourceTypes: ['xmlhttprequest'] }, [
        { header: 'origin', operation: 'set', value: 'https://www.youtube.com' },
      ]),
      // The embedded player refuses to play without a referrer that identifies the embedding app.
      rule(2, { urlFilter: '||www.youtube.com/embed/', resourceTypes: ['sub_frame'] }, [
        { header: 'referer', operation: 'set', value: `https://${chrome.runtime.id}.chromiumapp.org/` },
      ]),
      // Ollama rejects unknown origins, so local servers get none.
      rule(3, { requestDomains: ['localhost', '127.0.0.1'], resourceTypes: ['xmlhttprequest'] }, [
        { header: 'origin', operation: 'remove' },
      ]),
    ],
  });
});
