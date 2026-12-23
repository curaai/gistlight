// Turns the quick menu (quick-menu.js) on and off. Works from extension pages and the service worker.
import { ORIGINS as CHATGPT } from './chatgpt.js';
import { saveSettings, settings } from './store.js';

const ID = 'quick-menu';
const ORIGINS = ['https://*/*', 'http://*/*'];
const FILES = ['quick-menu.js'];
// Not in YouTube's embeds, nor on the page that finishes the ChatGPT sign-in.
const EXCLUDE = ['https://www.youtube.com/embed/*', 'https://www.youtube-nocookie.com/embed/*', 'http://127.0.0.1/auth/*'];

const registered = async () => (await chrome.scripting.getRegisteredContentScripts({ ids: [ID] })).length > 0;

async function register() {
  if (await registered()) return;
  await chrome.scripting.registerContentScripts([
    // document_start: its key listeners must come before the page's own.
    { id: ID, js: FILES, matches: ORIGINS, excludeMatches: EXCLUDE, allFrames: false, runAt: 'document_start', persistAcrossSessions: true },
  ]);
}

async function unregister() {
  if (await registered()) await chrome.scripting.unregisterContentScripts({ ids: [ID] });
}

/** Tabs that are already open do not get registered scripts by themselves. */
export async function injectQuickMenu() {
  for (const tab of await chrome.tabs.query({ url: ORIGINS }))
    if (!/^https?:\/\/(www\.youtube(-nocookie)?\.com\/embed\/|127\.0\.0\.1(:\d+)?\/auth\/)/.test(tab.url))
      chrome.scripting.executeScript({ target: { tabId: tab.id }, files: FILES }).catch(() => {}); // some pages forbid it
}

/**
 * Gives the access to all sites back. Chrome takes the narrower grants away with it, so those the
 * LLM connections need are asked for again, which it grants without a prompt. That takes a click:
 * from the service worker (the menu's own "hide") the access stays while a connection needs it.
 */
async function giveBack() {
  const { connections } = await settings();
  const needed = Object.entries(connections).flatMap(([provider, { base }]) => {
    if (provider === 'chatgpt') return CHATGPT;
    return URL.canParse(base) ? [`${new URL(base).protocol}//${new URL(base).hostname}/*`] : [];
  });
  if (needed.length && !globalThis.document) return;
  await chrome.permissions.remove({ origins: ORIGINS }).catch(() => {});
  if (needed.length) await chrome.permissions.request({ origins: needed }).catch(() => {});
}

/**
 * Asks for site access when turning on, so call it straight from a click.
 * Returns true when the menu is on now, false when it was refused or turned off.
 */
export async function setQuickMenu(on) {
  // The request has to be the first thing that happens, or the click no longer counts.
  if (on && !(await chrome.permissions.request({ origins: ORIGINS }))) return false;
  if (on) await register();
  else await unregister();
  await saveSettings({ quickMenu: on });
  if (on) await injectQuickMenu();
  else await giveBack();
  return on;
}

/** Puts the registration in line with the setting and the granted access. Returns true when the menu is on. */
export async function syncQuickMenu() {
  const { quickMenu } = await settings();
  if (!quickMenu) return unregister();
  if (await chrome.permissions.contains({ origins: ORIGINS })) {
    await register();
    return true;
  } else {
    await unregister();
    await saveSettings({ quickMenu: false });
  }
}
