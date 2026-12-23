// The quick menu on web pages: a new note, save this page, hide. background.js does the work.
(() => {
  // A new copy takes over from an older one: after an update of the extension, or when injected twice.
  // A DOM event, because the older copy's chrome.runtime may be dead. A page that fakes it only loses the menu.
  const TAKEOVER = 'livewiki-alter:quick';
  document.dispatchEvent(new Event(TAKEOVER));
  const stop = new AbortController();
  const { signal } = stop;
  let retired = false;

  let ui = 'ko';
  let on = false;
  let y = 0.7; // height on the screen, 0 to 1
  const labels = []; // [node, attribute or null, ko, en]
  const t = (ko, en) => (ui === 'ko' ? ko : en);
  // Without a runtime (the extension was reloaded or removed) nothing is sent, and nothing is thrown.
  const send = async (message) => {
    try {
      return await chrome.runtime.sendMessage(message);
    } catch (error) {
      if (chrome.runtime?.id) throw error;
      return { error: 'failed' };
    }
  };

  function h(tag, props = {}, ...children) {
    const node = document.createElement(tag);
    for (const [name, value] of Object.entries(props))
      name.startsWith('on') ? node.addEventListener(name.slice(2), value) : node.setAttribute(name, value);
    node.append(...children);
    return node;
  }
  /** Sets interface text now and again when the language changes. */
  function say(node, ko, en, attribute = null) {
    const known = labels.find((entry) => entry[0] === node && entry[1] === attribute);
    if (known) labels.splice(labels.indexOf(known), 1);
    labels.push([node, attribute, ko, en]);
    if (attribute) node.setAttribute(attribute, t(ko, en));
    else node.textContent = t(ko, en);
    return node;
  }
  const button = (ko, en, onclick, props) => say(h('button', { type: 'button', onclick, ...props }), ko, en);

  const host = h('div', { 'data-livewiki-quick': '' });
  host.style.cssText = 'all:initial;color-scheme:light dark;position:fixed;z-index:2147483647;top:0;left:0;display:none';
  const root = host.attachShadow({ mode: 'closed' });

  const style = h('style');
  // The token values of docs/design.md, repeated: a page cannot load base.css, and the font is not there.
  style.textContent = `
    :host {
      --raised: light-dark(#ffffff, #1b1b1e); --page: light-dark(#ffffff, #111113); --soft: light-dark(#f4f4f5, #1d1d21); --hover: light-dark(#eaeaec, #2a2a2f);
      --line: light-dark(#e9e9ec, #27272c); --edge: light-dark(#8e8e96, #6e6e77); --ink: light-dark(#18181b, #f1f1f3); --muted: light-dark(#62626b, #a1a1aa);
      --fill: light-dark(#18181b, #f4f4f5); --on-fill: light-dark(#ffffff, #111113); --now: #ffc53d;
      --shadow: 0 0 0 1px light-dark(transparent, rgb(255 255 255 / 0.08)), 0 1px 2px light-dark(rgb(0 0 0 / 0.04), transparent), 0 12px 32px light-dark(rgb(0 0 0 / 0.08), rgb(0 0 0 / 0.5));
      --ease: cubic-bezier(0.23, 1, 0.32, 1);
    }
    * { box-sizing: border-box; margin: 0; font: 500 14px/20px system-ui, 'Apple SD Gothic Neo', 'Malgun Gothic', sans-serif; letter-spacing: normal; word-break: keep-all; }
    [hidden] { display: none !important; }
    .dock { position: fixed; right: 12px; }
    button { min-height: 36px; padding: 6px 14px; border: 0; border-radius: 10px; background: var(--hover); color: var(--ink); cursor: pointer; white-space: nowrap; touch-action: manipulation; transition: background-color 160ms ease, transform 160ms var(--ease); }
    button:hover:not(:disabled) { background: color-mix(in srgb, var(--hover), var(--ink) 8%); }
    button:active:not(:disabled) { transform: scale(0.98); }
    button:disabled { opacity: 0.45; cursor: default; }
    :focus-visible { outline: 2px solid var(--ink); outline-offset: 2px; }
    button.primary { background: var(--fill); color: var(--on-fill); font-weight: 650; }
    button.primary:hover:not(:disabled) { background: color-mix(in srgb, var(--fill) 85%, var(--raised)); }
    .main { width: 40px; height: 40px; min-height: 40px; padding: 0; border: 1px solid var(--line); border-radius: 50%; display: grid; place-items: center; background: var(--raised); box-shadow: var(--shadow); opacity: 0.7; touch-action: none; }
    .main:hover:not(:disabled), .main:focus-visible, .main[aria-expanded="true"] { background: var(--raised); opacity: 1; }
    .menu, .card { border: 1px solid var(--line); border-radius: 14px; background: var(--raised); color: var(--ink); box-shadow: var(--shadow);
      transition: opacity 160ms var(--ease), transform 160ms var(--ease);
      @starting-style { opacity: 0; transform: scale(0.97); } }
    .menu { position: absolute; right: 0; bottom: 48px; display: flex; flex-direction: column; min-width: 184px; padding: 4px; transform-origin: bottom right; }
    .menu.below { bottom: auto; top: 48px; transform-origin: top right; }
    .menu button { text-align: left; background: none; }
    .menu button:hover:not(:disabled), .menu button:focus-visible { background: var(--hover); }
    .menu button:active:not(:disabled) { transform: none; }
    .menu button:focus-visible { outline-offset: -2px; }
    .card { position: fixed; right: 64px; bottom: 16px; width: min(340px, calc(100vw - 76px)); max-height: calc(100vh - 32px); overflow: auto; overscroll-behavior: contain;
      display: flex; flex-direction: column; gap: 12px; padding: 16px; transform-origin: bottom right; }
    .card strong { font-weight: 650; }
    input, textarea { width: 100%; padding: 7px 12px; border: 1px solid var(--edge); border-radius: 10px; background: var(--page); color: var(--ink); font-weight: 400; }
    input::placeholder, textarea::placeholder { color: var(--muted); }
    input:focus-visible, textarea:focus-visible { outline-offset: 0; border-color: var(--ink); }
    textarea { min-height: 120px; resize: vertical; line-height: 22px; }
    .row { display: flex; gap: 8px; justify-content: flex-end; flex-wrap: wrap; align-items: center; }
    .ask { display: grid; gap: 8px; padding-top: 12px; border-top: 1px solid var(--line); }
    .status { overflow-wrap: anywhere; }
    @media (prefers-reduced-motion: reduce) { * { transition: none !important; transform: none !important; } }`;

  // ----- the round button and its menu -----

  // The logo mark: three lines of a page, the middle one marked.
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  for (const [name, value] of Object.entries({ viewBox: '0 0 24 24', width: '22', height: '22', 'aria-hidden': 'true' })) svg.setAttribute(name, value);
  for (const [y, width, color] of [[5, 13, 'var(--ink)'], [10.5, 16, 'var(--now)'], [16, 10, 'var(--ink)']]) {
    const bar = document.createElementNS(svg.namespaceURI, 'rect');
    for (const [name, value] of Object.entries({ x: '4', y, width, height: '3', rx: '1.5' })) bar.setAttribute(name, value);
    bar.style.fill = color;
    svg.append(bar);
  }

  const main = h('button', { type: 'button', class: 'main', 'aria-expanded': 'false' }, svg);
  say(main, 'LiveWiki Alter 퀵메뉴', 'LiveWiki Alter quick menu', 'aria-label');
  say(main, 'LiveWiki Alter 퀵메뉴', 'LiveWiki Alter quick menu', 'title');
  const menu = h('div', { class: 'menu', hidden: '' },
    button('새 노트', 'New note', () => openNote()),
    button('이 페이지 저장', 'Save this page', () => save()),
    button('퀵메뉴 숨기기', 'Hide quick menu', () => hide()));
  const dock = h('div', { class: 'dock' }, menu, main);

  function toggle(open = menu.hidden) {
    menu.hidden = !open;
    menu.classList.toggle('below', y < 0.3);
    main.setAttribute('aria-expanded', String(open));
  }

  function move(to) {
    y = Math.min(0.94, Math.max(0.06, to));
    dock.style.top = `calc(${y * 100}vh - 20px)`;
  }

  let drag;
  main.addEventListener('pointerdown', (event) => {
    drag = { from: event.clientY, moved: false };
    main.setPointerCapture(event.pointerId);
  });
  main.addEventListener('pointermove', (event) => {
    if (!drag || (!drag.moved && Math.abs(event.clientY - drag.from) < 5)) return;
    drag.moved = true;
    toggle(false);
    move(event.clientY / innerHeight);
  });
  main.addEventListener('pointerup', () => {
    if (drag?.moved) send({ type: 'quick:place', y });
  });
  main.addEventListener('click', (event) => {
    // A drag ends with a click too. Keyboard clicks have detail 0.
    if (event.detail && drag?.moved) return;
    toggle();
  });

  // ----- the card: a note, or what came of an action -----

  let card;
  let unsaved = () => false;

  function show(...children) {
    card?.remove();
    unsaved = () => false;
    card = h('div', { class: 'card', role: 'dialog' }, ...children);
    say(card, 'LiveWiki Alter', 'LiveWiki Alter', 'aria-label');
    root.append(card);
  }

  /** Closes the card, asking first when typed text would be lost. */
  function close(then = () => {}) {
    const done = () => {
      card?.remove();
      card = null;
      unsaved = () => false;
      then();
      if (retired) end();
    };
    if (!unsaved()) return done();
    if (card.querySelector('.ask')) return;
    const ask = h('div', { class: 'ask', role: 'alert' },
      say(h('p', { class: 'status' }), '저장하지 않은 내용이 있습니다. 버리고 닫을까요?', 'This note is not saved. Discard it and close?'),
      h('div', { class: 'row' },
        button('계속 쓰기', 'Keep writing', () => {
          ask.remove();
          card.querySelector('textarea').focus();
        }),
        button('버리기', 'Discard', done)));
    card.append(ask);
    ask.querySelector('button').focus();
  }

  const closeButton = () => button('닫기', 'Close', () => close());

  const PROBLEMS = {
    pdf: ['PDF 페이지는 여기서 저장할 수 없습니다. 툴바의 LiveWiki Alter 아이콘을 눌러 사이드 패널에서 요약하세요.', 'A PDF page cannot be saved here. Click the LiveWiki Alter toolbar icon and summarize it in the side panel.'],
    empty: ['이 페이지에서 글을 찾지 못했습니다.', 'No text found on this page.'],
    failed: ['저장하지 못했습니다. 페이지를 새로고침한 뒤 다시 시도하세요.', 'Could not save. Reload the page and try again.'],
  };
  const problem = (status, error) => say(status, ...(PROBLEMS[error] ?? PROBLEMS.failed));
  // After an update or removal of the extension, the message itself fails.
  const request = (message) => send(message).then((reply) => reply ?? {}, () => ({ error: 'failed' }));

  const goTo = (id) => button('바로 가기', 'Go to', () => send({ type: 'quick:open', id }), { class: 'primary' });

  function openNote() {
    toggle(false);
    if (card?.querySelector('textarea')) return card.querySelector('textarea').focus();
    const title = h('input', { type: 'text', maxlength: '200' });
    say(title, '제목 (선택)', 'Title (optional)', 'placeholder');
    say(title, '제목', 'Title', 'aria-label');
    const body = h('textarea', { maxlength: '100000' });
    say(body, '노트를 남겨 보세요', 'Write a note', 'placeholder');
    say(body, '내용', 'Body', 'aria-label');
    const status = h('p', { class: 'status', role: 'status' });
    const submit = button('저장', 'Save', async () => {
      if (!title.value.trim() && !body.value.trim()) return say(status, '내용을 입력하세요.', 'Write something first.');
      submit.disabled = true;
      const mine = card;
      const reply = await request({ type: 'quick:note', title: title.value, body: body.value });
      submit.disabled = false;
      if (card !== mine) return;
      if (reply.error) return problem(status, reply.error);
      show(say(h('p', { class: 'status', role: 'status' }), '노트를 저장했습니다.', 'Note saved.'), h('div', { class: 'row' }, closeButton(), goTo(reply.id)));
    }, { class: 'primary' });
    show(say(h('strong'), '새 노트', 'New note'), title, body, status, h('div', { class: 'row' }, closeButton(), submit));
    unsaved = () => !!(title.value.trim() || body.value.trim());
    body.focus();
  }

  function save() {
    toggle(false);
    close(async () => {
      const status = say(h('p', { class: 'status', role: 'status' }), '페이지를 저장하는 중입니다…', 'Saving the page…');
      const row = h('div', { class: 'row' }, closeButton());
      show(status, row);
      const mine = card;
      const reply = await request({ type: 'quick:save' });
      if (card !== mine) return;
      if (reply.error) return problem(status, reply.error);
      say(status, '페이지를 저장했습니다.', 'Page saved.');
      row.append(goTo(reply.id));
    });
  }

  function hide() {
    toggle(false);
    close(() => {
      // The card stays after the button is gone, so that the user learns where to turn it on again.
      show(
        say(h('p', { class: 'status', role: 'status' }), '퀵메뉴를 숨겼습니다. 설정에서 다시 켤 수 있습니다.', 'The quick menu is hidden. You can turn it on again in Settings.'),
        h('div', { class: 'row' }, button('확인', 'OK', () => close(() => apply({ on: false })))));
      dock.hidden = true;
      send({ type: 'quick:hide' });
    });
  }

  // ----- keys typed here stay away from the page -----

  for (const type of ['keydown', 'keypress', 'keyup'])
    addEventListener(type, (event) => {
      if (!event.composedPath().includes(host)) return;
      // Stops the page's listeners. Typing and button activation are default actions and still happen.
      event.stopImmediatePropagation();
      if (type !== 'keydown' || event.key !== 'Escape' || event.isComposing) return;
      event.preventDefault();
      if (!menu.hidden) {
        toggle(false);
        main.focus();
      } else close();
    }, { capture: true, signal });

  // ----- on, off, language, full screen -----

  function apply(state) {
    if (retired) return;
    on = state.on;
    if (state.ui !== undefined && state.ui !== ui) {
      ui = state.ui;
      for (const [node, attribute, ko, en] of labels) attribute ? node.setAttribute(attribute, t(ko, en)) : (node.textContent = t(ko, en));
    }
    // Just hidden from here: keep the card that says where to turn it on again.
    const farewell = !on && dock.hidden && card;
    if (on) dock.hidden = false;
    else if (!farewell) toggle(false);
    if (on && !host.isConnected) document.documentElement.append(host);
    host.style.display = (on || farewell) && !document.fullscreenElement ? 'block' : 'none';
  }

  addEventListener('pointerdown', (event) => {
    if (!event.composedPath().includes(host)) toggle(false);
  }, { capture: true, signal });
  document.addEventListener('fullscreenchange', () => apply({ on }), { signal });
  const told = (message) => {
    if (message.type === 'quick:state') apply(message);
  };
  chrome.runtime.onMessage.addListener(told);

  function end() {
    stop.abort();
    host.remove();
    if (chrome.runtime?.id) chrome.runtime.onMessage.removeListener(told);
  }
  // A note that is not saved stays on screen until the user closes it, so that the text can be copied.
  document.addEventListener(TAKEOVER, () => {
    retired = true;
    dock.hidden = true;
    if (!unsaved()) end();
  }, { signal });

  async function begin() {
    const state = await send({ type: 'quick:hello' });
    if (!state || state.error || retired) return;
    root.append(style, dock);
    move(state.y ?? y);
    apply(state);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', begin, { once: true, signal });
  else begin();
})();
