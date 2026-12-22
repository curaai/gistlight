// Puts app.html in an iframe above YouTube's related videos and links it to the player.
(() => {
  const ORIGIN = chrome.runtime.getURL('').slice(0, -1);
  let frame;
  let current;
  let second = -1;

  const post = (message) => frame?.contentWindow?.postMessage(message, ORIGIN);
  const player = () => document.querySelector('#movie_player video');

  /** Above the related videos: in the side column, or under the video when the window is narrow. */
  function place() {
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
    if (!id) return;
    if (!frame?.isConnected) {
      frame = document.createElement('iframe');
      const dark = document.documentElement.hasAttribute('dark') ? 1 : 0;
      frame.src = `${ORIGIN}/app.html?embed&v=${id}&dark=${dark}`;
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
    video.play();
  }

  addEventListener('message', (event) => {
    if (event.origin !== ORIGIN || event.source !== frame?.contentWindow) return;
    if (event.data.height) frame.style.height = event.data.height + 'px';
    if ('seek' in event.data) seek(event.data.seek);
  });

  chrome.runtime.onMessage.addListener((message) => {
    if ('seek' in message) seek(message.seek);
  });

  // Media events do not bubble, so listen in the capture phase.
  document.addEventListener(
    'timeupdate',
    (event) => {
      if (event.target !== player() || document.querySelector('#movie_player.ad-showing')) return;
      const now = Math.floor(event.target.currentTime);
      if (now !== second) post({ time: (second = now) });
    },
    true,
  );
  document.addEventListener('yt-navigate-finish', () => sync());
  sync();
})();
