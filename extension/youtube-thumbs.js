// A "Summary" button on YouTube's video thumbnails that opens peek.html in a popup over the page.
(() => {
  const ORIGIN = chrome.runtime.getURL('').slice(0, -1);
  const VIDEO_ID = /^[\w-]{11}$/;
  // Lockups (home, related, channel), ytd-thumbnail (search, playlists, history) and Shorts. Chapter links match none.
  const THUMB = 'a.ytLockupViewModelContentImage[href^="/watch?v="], ytd-thumbnail a#thumbnail[href^="/watch?v="], a.shortsLockupViewModelHostEndpoint[href^="/shorts/"]';
  const CARD = 'yt-lockup-view-model, ytm-shorts-lockup-view-model, ytd-video-renderer, ytd-compact-video-renderer, ytd-grid-video-renderer, ytd-rich-grid-media, ytd-playlist-video-renderer, ytd-playlist-panel-video-renderer';

  let on = false;
  let ui = 'ko';
  let shown = null; // the thumbnail link under the button
  let from = null; // the link that had keyboard focus when the button appeared
  let opener = null; // where focus goes when the popup closes
  let frame;
  let current; // the video in the popup
  let title = ''; // what its card calls it, shown until the summary knows better

  // As in youtube-panel.js: a new copy of this script, or the end of the extension, makes this one leave.
  const TAKEOVER = 'livewiki-alter:thumbs';
  document.dispatchEvent(new Event(TAKEOVER));
  const stop = new AbortController();
  const { signal } = stop;
  const alive = () => !signal.aborted && (!!chrome.runtime?.id || (quit(), false));

  const t = (ko, en) => (ui === 'ko' ? ko : en);
  const dark = () => (document.documentElement.hasAttribute('dark') ? 1 : 0);

  function videoOf(link) {
    const url = new URL(link.href, location.href);
    const id = url.pathname === '/watch' ? url.searchParams.get('v') : url.pathname.match(/^\/shorts\/([^/]+)/)?.[1];
    return VIDEO_ID.test(id ?? '') ? id : null;
  }
  // A playlist or mix card is not a video, and the title of a Short shares the class of its picture.
  const isThumb = (link) =>
    !!link && !link.querySelector('yt-collection-thumbnail-view-model') && !link.className.includes('OutsideMetadata');

  function make(tag, attributes = {}, ...children) {
    const node = document.createElement(tag);
    for (const [name, value] of Object.entries(attributes)) node.setAttribute(name, value);
    node.append(...children);
    return node;
  }

  const host = make('div', { 'data-livewiki-thumbs': '' });
  host.style.cssText = 'all:initial;position:fixed;top:0;left:0;z-index:2019'; // just under YouTube's top bar
  const root = host.attachShadow({ mode: 'closed' }); // page scripts must not reach the button

  const style = make('style');
  // The values of docs/design.md, repeated: this runs inside YouTube.
  style.textContent = `
    * { box-sizing: border-box; }
    .thumb { position: fixed; display: inline-flex; align-items: center; gap: 6px; height: 32px; padding: 0 12px 0 6px; margin: 0;
      border: 1px solid rgb(255 255 255 / 0.24); border-radius: 10px; background: #18181b; color: #fff; cursor: pointer;
      font: 650 13px/18px 'Pretendard Variable', system-ui, 'Apple SD Gothic Neo', 'Malgun Gothic', sans-serif; white-space: nowrap;
      box-shadow: 0 2px 8px rgb(0 0 0 / 0.35); transition: background-color 160ms ease, transform 160ms cubic-bezier(0.23, 1, 0.32, 1); }
    .thumb[hidden] { display: none; }
    .thumb:hover { background: #2a2a2f; }
    .thumb:active { transform: scale(0.98); }
    .thumb:focus-visible { outline: 2px solid #f1f1f3; outline-offset: 2px; }
    .thumb svg { width: 20px; height: 20px; }
    dialog { padding: 0; margin: auto; width: min(760px, calc(100vw - 24px)); max-width: none; height: min(88vh, 920px); max-height: none; overflow: hidden;
      border: 1px solid #e9e9ec; border-radius: 14px; background: #fff; box-shadow: 0 1px 2px rgb(0 0 0 / 0.04), 0 12px 32px rgb(0 0 0 / 0.08);
      opacity: 0; transform: scale(0.97);
      transition: opacity 160ms cubic-bezier(0.23, 1, 0.32, 1), transform 160ms cubic-bezier(0.23, 1, 0.32, 1), overlay 160ms allow-discrete, display 160ms allow-discrete; }
    dialog[open] { opacity: 1; transform: none; }
    @starting-style { dialog[open] { opacity: 0; transform: scale(0.97); } }
    dialog.dark { border-color: rgb(255 255 255 / 0.08); background: #111113; box-shadow: 0 12px 32px rgb(0 0 0 / 0.5); }
    dialog::backdrop { background: rgb(0 0 0 / 0.55); }
    dialog.compact { height: min(300px, 88vh); }
    iframe { display: block; width: 100%; height: 100%; border: 0; }
    @media (prefers-reduced-motion: reduce) { .thumb, dialog { transition: none; transform: none !important; } }`;

  function mark() {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('viewBox', '0 0 128 128');
    svg.setAttribute('aria-hidden', 'true');
    // The square has a 1px edge (6.4 units at 20px), so that it stands off the button.
    for (const [x, y, width, height, fill, rx, stroke] of [[3, 3, 122, 122, '#18181b', 26, '#3a3a40'], [24, 31, 62, 14, '#fff', 7], [24, 57, 80, 14, '#ffc53d', 7], [24, 83, 46, 14, '#fff', 7]]) {
      const rect = document.createElementNS(svg.namespaceURI, 'rect');
      for (const [name, value] of Object.entries({ x, y, width, height, fill, rx, ...(stroke && { stroke, 'stroke-width': 6 }) })) rect.setAttribute(name, value);
      svg.append(rect);
    }
    return svg;
  }
  const label = make('span');
  const button = make('button', { type: 'button', class: 'thumb', hidden: '' }, mark(), label);
  const dialog = make('dialog');
  root.append(style, button, dialog);

  // ----- the button: one for the page, moved to the thumbnail in use -----

  function hide() {
    button.hidden = true;
    shown = from = null;
  }

  function show(link, focused = null) {
    const box = link.getBoundingClientRect();
    if (!alive()) return;
    const bar = document.querySelector('#masthead-container')?.getBoundingClientRect().bottom ?? 56;
    if (!on || box.width < 96 || box.top + 8 < bar || !videoOf(link)) return hide();
    shown = link;
    from = focused;
    button.style.left = box.left + 8 + 'px';
    button.style.top = box.top + 8 + 'px';
    button.hidden = false;
    if (!host.isConnected) document.documentElement.append(host);
  }

  const within = (event, node) => {
    const box = node.getBoundingClientRect();
    return event.clientX >= box.left && event.clientX <= box.right && event.clientY >= box.top && event.clientY <= box.bottom;
  };

  let scrolled = false; // a page that scrolls under a resting pointer must not bring the button back
  function point(event) {
    // ponytail: no button on touch screens, which have no hover; the video's own page has the panel.
    if (!on || event.pointerType === 'touch' || event.target === host) return;
    let link = event.target.closest?.(THUMB);
    // Scrolled under the pointer, YouTube's inline preview can be all the pointer meets: look beneath it.
    if (!link && event.target.closest?.('ytd-video-preview, [data-ytd-video-preview-hit-box]'))
      link = document.elementsFromPoint(event.clientX, event.clientY).map((node) => node.closest(THUMB)).find(isThumb);
    if (isThumb(link)) return show(link);
    // YouTube's inline preview and hover controls lie over the thumbnail without being inside its link.
    if (shown && !event.target.closest?.('#masthead-container, ytd-popup-container, tp-yt-iron-dropdown') && within(event, shown)) return;
    hide();
  }
  document.addEventListener('pointerover', (event) => scrolled || point(event), { capture: true, signal });
  document.addEventListener('pointermove', (event) => {
    if (!scrolled) return;
    scrolled = false;
    point(event);
  }, { capture: true, signal });
  document.addEventListener('pointerleave', hide, { signal });

  // Scrolling moves the thumbnail away, except the scroll that brings a focused link into view.
  addEventListener('scroll', (event) => {
    scrolled = true;
    if (!shown || !(event.target.contains?.(shown) ?? true)) return;
    if (from && (document.activeElement === from || document.activeElement === host)) show(shown, from);
    else hide();
  }, { capture: true, passive: true, signal });
  addEventListener('resize', hide, { signal });
  document.addEventListener('yt-navigate-start', () => {
    dialog.close();
    hide();
  }, { signal });

  // ----- keyboard: Tab goes from a thumbnail or title link to the button and on -----

  function thumbFor(link) {
    if (link.matches(THUMB)) return isThumb(link) ? link : null;
    // Only the title: chapter and channel links in the same card are something else.
    if (link.id !== 'video-title' && link.id !== 'video-title-link' && !/Title|OutsideMetadata/.test(link.className)) return null;
    return [...(link.closest(CARD)?.querySelectorAll(THUMB) ?? [])].find(isThumb) ?? null;
  }

  document.addEventListener('focusin', (event) => {
    if (!on || event.target === host) return;
    const link = event.target.matches('a[href]:focus-visible') && thumbFor(event.target);
    if (link) show(link, event.target);
    else if (from) hide();
  }, { signal });
  document.addEventListener('keydown', (event) => {
    if (event.key !== 'Tab' || event.shiftKey || button.hidden || !from || event.target !== from) return;
    event.preventDefault();
    button.focus();
  }, { capture: true, signal });
  button.addEventListener('keydown', (event) => {
    if (event.key !== 'Tab' && event.key !== 'Escape') return;
    const back = from ?? shown;
    if (event.shiftKey || event.key === 'Escape') event.preventDefault();
    else from = null; // the browser moves on from the link
    back?.focus({ preventScroll: true });
    if (event.key === 'Escape') hide();
  });

  // ----- the popup -----

  const post = (message) => frame?.contentWindow?.postMessage(message, ORIGIN);

  button.addEventListener('click', async (event) => {
    // A summary is paid for: only a click of the user's own may ask for one.
    if (!event.isTrusted || !alive()) return;
    // Read now: YouTube reuses these elements for other videos.
    const id = shown && videoOf(shown);
    if (!id) return hide();
    current = id;
    title = shown.closest(CARD)?.querySelector('h3, #video-title')?.textContent.trim().slice(0, 200) ?? '';
    opener = from ?? shown;
    hide();
    // The background notes the click before the popup looks for it. Without that note it asks again.
    await chrome.runtime.sendMessage({ type: 'quick:peek', id }).catch(() => {});
    if (signal.aborted) return;
    dialog.classList.toggle('dark', !!dark());
    if (!frame) {
      frame = make('iframe', { title: t('요약 미리보기', 'Summary preview'), allow: 'clipboard-write', src: `${ORIGIN}/peek.html?v=${id}&dark=${dark()}` });
      dialog.append(frame);
    } else post({ video: id, title, dark: dark() });
    // Kept once made: a summary that is being written goes on while the popup is closed.
    document.documentElement.style.overflow = 'hidden';
    dialog.showModal();
    frame.focus();
  });

  dialog.addEventListener('click', (event) => event.target === dialog && dialog.close());
  // YouTube's shortcuts must not act on keys pressed in the popup.
  dialog.addEventListener('keydown', (event) => event.stopPropagation());
  dialog.addEventListener('close', () => {
    document.documentElement.style.overflow = '';
    if (opener?.isConnected) opener.focus({ preventScroll: true });
  });

  const player = () => document.querySelector('#movie_player video');
  /** Goes to the video in this tab, `seconds` into it when given. */
  function watch(id, seconds) {
    const link = opener;
    opener = null; // focus stays with the video
    dialog.close();
    if (location.pathname === '/watch' && videoOf(location) === id) {
      if (seconds === null) return;
      player().currentTime = seconds;
      player().play().catch(() => {});
    } else if (seconds === null && link?.isConnected && link.matches(THUMB) && videoOf(link) === id) link.click(); // no reload, so summaries go on
    // ponytail: a time stamp loads the page anew, which ends summaries still being written.
    else location.assign(`/watch?v=${id}${seconds === null ? '' : `&t=${Math.floor(seconds)}s`}`);
  }

  addEventListener('message', (event) => {
    if (!frame || event.origin !== ORIGIN || event.source !== frame.contentWindow) return;
    const { ready, close, compact, watch: at, id } = event.data ?? {};
    // A second thumbnail may have been clicked while the frame was loading.
    if (ready) post({ video: current, title, dark: dark() });
    if (compact !== undefined) dialog.classList.toggle('compact', !!compact);
    if (close) dialog.close();
    if (at !== undefined && VIDEO_ID.test(id) && (at === null || (Number.isFinite(at) && at >= 0))) watch(id, at);
  }, { signal });

  const theme = new MutationObserver(() => {
    dialog.classList.toggle('dark', !!dark());
    if (dialog.open) post({ dark: dark() });
  });
  theme.observe(document.documentElement, { attributeFilter: ['dark'] });

  // ----- on, off and language, from the background: content scripts cannot read storage -----

  function apply(state) {
    on = state.thumb !== false;
    ui = state.ui ?? ui;
    label.textContent = t('요약', 'Summary');
    button.setAttribute('aria-label', t('요약 미리보기', 'Preview the summary'));
    frame?.setAttribute('title', t('요약 미리보기', 'Summary preview'));
    if (on) return;
    dialog.close();
    hide();
  }
  const told = (message) => {
    if (message.type === 'quick:state') apply(message);
  };
  chrome.runtime.onMessage.addListener(told);

  function quit() {
    stop.abort();
    theme.disconnect();
    if (dialog.open) document.documentElement.style.overflow = ''; // its close event comes too late to be heard
    host.remove();
    if (chrome.runtime?.id) chrome.runtime.onMessage.removeListener(told);
  }
  document.addEventListener(TAKEOVER, quit, { signal });
  chrome.runtime.sendMessage({ type: 'quick:hello' }).then((state) => state && !signal.aborted && apply(state), () => {});
})();
