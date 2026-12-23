import { readTab } from './lib/extract.js';
import { injectQuickMenu, setQuickMenu, syncQuickMenu } from './lib/quick.js';
import { addWeb, createItem, getItem, onChange, settings } from './lib/store.js';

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

/**
 * Tabs that are already open have no content script after an install, and a dead one after a reload or update.
 * The new copy takes over from the old one.
 */
async function injectOpenTabs() {
  for (const { matches, js } of chrome.runtime.getManifest().content_scripts)
    for (const tab of await chrome.tabs.query({ url: matches }))
      chrome.scripting.executeScript({ target: { tabId: tab.id }, files: js }).catch(() => {}); // the others still get theirs
}

chrome.runtime.onInstalled.addListener(({ reason }) => {
  if (reason === 'install') chrome.tabs.create({ url: chrome.runtime.getURL('app.html#/welcome') });
  const fresh = reason === 'install' || reason === 'update';
  if (fresh) injectOpenTabs();
  // An update drops registered content scripts.
  syncQuickMenu().then((on) => on && fresh && injectQuickMenu());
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

// ---------- quick menu ----------

// Content scripts cannot read storage.local, so they are told what they need: this menu and the thumbnail button.
const quickState = async () => {
  const { quickMenu, thumbButton, ui } = await settings();
  return { on: !!quickMenu, thumb: thumbButton, ui };
};

const text = (value, max) => typeof value === 'string' && value.length <= max;

const actions = {
  'quick:hello': async () => ({ ...(await quickState()), y: (await chrome.storage.local.get('quickPlace')).quickPlace }),
  'quick:place': async ({ y }) => {
    if (typeof y === 'number' && y >= 0 && y <= 1) await chrome.storage.local.set({ quickPlace: y });
  },
  'quick:note': async ({ title, body }, tab) => {
    if (!text(title, 200) || !text(body, 100000) || !(title.trim() || body.trim())) return { error: 'invalid' };
    const links = [{ title: tab.title || tab.url, url: tab.url }];
    return { id: (await createItem({ type: 'note', title, body, links })).id };
  },
  'quick:save': async (message, tab) => {
    const page = await readTab(tab.id);
    if (page.pdf) return { error: 'pdf' };
    if (!page.lines.length) return { error: 'empty' };
    return { id: (await addWeb(page)).id };
  },
  'quick:open': async ({ id }) => {
    const item = typeof id === 'string' && /^[\w-]{1,64}$/.test(id) && (await getItem(id));
    if (!item) return { error: 'invalid' };
    await chrome.tabs.create({ url: chrome.runtime.getURL(`app.html#/${item.type === 'note' ? 'note' : 'item'}/${id}`) });
  },
  'quick:hide': async () => {
    await setQuickMenu(false);
  },
  // The user clicked the button on a thumbnail: peek.js may write that one summary without asking again.
  // Page scripts cannot send this, and content scripts cannot read or write storage.session.
  'quick:peek': async ({ id }, tab) => {
    if (/^[\w-]{11}$/.test(id)) await chrome.storage.session.set({ ['peek:' + tab.id]: { id, time: Date.now() } });
  },
};

chrome.runtime.onMessage.addListener((message, sender, respond) => {
  // Only the quick menu and the thumbnail button, which run in the top frame of a web page. Extension pages use these messages for nothing.
  const { tab, frameId, url, id } = sender;
  if (id !== chrome.runtime.id || !tab || frameId !== 0 || !/^https?:/.test(url)) return;
  if (!Object.hasOwn(actions, message?.type)) return;
  actions[message.type](message, tab).then(respond, (error) => respond({ error: 'failed', detail: error.message }));
  return true;
});

// Open tabs follow the setting and the language at once.
let told;
onChange(async (keys) => {
  if (!keys.includes('settings')) return;
  const state = await quickState();
  if (JSON.stringify(state) === told) return;
  told = JSON.stringify(state);
  for (const tab of await chrome.tabs.query({})) chrome.tabs.sendMessage(tab.id, { type: 'quick:state', ...state }).catch(() => {});
});

// Site access can also be taken away in Chrome's own settings.
chrome.permissions.onRemoved.addListener(() => syncQuickMenu());
