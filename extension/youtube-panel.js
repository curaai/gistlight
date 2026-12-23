// Puts app.html in an iframe above YouTube's related videos and links it to the player.
(() => {
  const ORIGIN = chrome.runtime.getURL('').slice(0, -1);
  let frame;
  let current;
  let second = -1;

  // After a reload or update of the extension a new copy of this script arrives, and the old one leaves.
  // A DOM event, because the old copy's chrome.runtime is dead by then. A page that fakes it only loses the panel.
  const TAKEOVER = 'livewiki-alter:panel';
  document.dispatchEvent(new Event(TAKEOVER));
  const stop = new AbortController();
  const { signal } = stop;
  /** Also false once the extension was reloaded or removed: then this copy leaves too, before anyone takes over. */
  const alive = () => !signal.aborted && (!!chrome.runtime?.id || (quit(), false));

  const post = (message) => alive() && frame?.contentWindow?.postMessage(message, ORIGIN);
  const player = () => document.querySelector('#movie_player video');
  const dark = () => (document.documentElement.hasAttribute('dark') ? 1 : 0);

  /** Above the related videos: in the side column, or under the video when the window is narrow. */
  function place() {
    if (signal.aborted) return false;
    const page = document.querySelector('ytd-watch-flexy');
    const related = page?.querySelector('#related');
    const narrow = page?.hasAttribute('is-single-column');
    const host = narrow ? related?.parentElement : page?.querySelector('#secondary-inner');
    if (!host) return false;
    const next = narrow ? related : host.firstChild;
    // moveBefore keeps the iframe loaded, so a running summary survives a layout change.
    if (!frame.isConnected) host.insertBefore(frame, next);
    else if (frame.parentElement !== host) host.moveBefore(frame, next);
    return true;
  }
  const layout = new MutationObserver(() => setTimeout(place, 300));

  function sync(tries = 20) {
    const id = location.pathname === '/watch' && new URLSearchParams(location.search).get('v');
    if (!alive() || !id) return;
    if (!frame?.isConnected) {
      frame = document.createElement('iframe');
      const theme = dark();
      frame.src = `${ORIGIN}/app.html?embed&v=${id}&dark=${theme}`;
      // The theme may have changed while the frame was loading.
      frame.addEventListener('load', () => dark() !== theme && post({ dark: dark() }));
      frame.title = 'LiveWiki Alter';
      frame.allow = 'clipboard-write';
      frame.style.cssText =
        'display:block;width:100%;height:64px;border:0;border-radius:12px;margin-bottom:16px;color-scheme:auto';
      if (!place()) {
        if (tries) setTimeout(sync, 500, tries - 1);
        return;
      }
      layout.observe(document.querySelector('ytd-watch-flexy'), { attributeFilter: ['is-single-column'] });
    } else if (id !== current) {
      post({ video: id });
    }
    current = id;
  }

  function seek(seconds) {
    const video = player();
    if (!video) return;
    video.currentTime = seconds;
    video.play().catch(() => {}); // interrupted by a navigation or blocked autoplay
  }

  addEventListener('message', (event) => {
    if (event.origin !== ORIGIN || event.source !== frame?.contentWindow) return;
    const { height, seek: to } = event.data ?? {};
    if (height) frame.style.height = height + 'px';
    if (to !== undefined) seek(to);
  }, { signal });

  const theme = new MutationObserver(() => post({ dark: dark() }));
  theme.observe(document.documentElement, { attributeFilter: ['dark'] });

  const told = (message) => {
    if ('seek' in message) seek(message.seek);
  };
  chrome.runtime.onMessage.addListener(told);

  // Media events do not bubble, so listen in the capture phase.
  document.addEventListener(
    'timeupdate',
    (event) => {
      if (event.target !== player() || document.querySelector('#movie_player.ad-showing')) return;
      const now = Math.floor(event.target.currentTime);
      if (now !== second) post({ time: (second = now) });
    },
    { capture: true, signal },
  );
  document.addEventListener('yt-navigate-finish', () => sync(), { signal });

  function quit() {
    stop.abort();
    theme.disconnect();
    layout.disconnect();
    frame?.remove();
    if (chrome.runtime?.id) chrome.runtime.onMessage.removeListener(told);
  }
  document.addEventListener(TAKEOVER, quit, { signal });
  sync();
})();
