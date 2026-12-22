// The chat box of an item and of the wiki chat: a log of messages and an input that stays below it.
import { blocks, fill, h, icon, iconButton, toast } from './lib/dom.js';
import { t } from './lib/context.js';
import { explain } from './item.js';

/** The element that scrolls `node`: a box with its own scrollbar, or the page. */
function scroller(node) {
  for (let box = node.parentElement; box && box !== document.body; box = box.parentElement)
    if (/auto|scroll/.test(getComputedStyle(box).overflowY)) return box;
  return document.scrollingElement;
}

/**
 * `messages` belongs to the caller and is changed here. `questions()` gives the suggestions for an empty chat.
 * `ask(question, {signal, onText})` rejects on failure and may resolve to {sources: [{id, title}]},
 * or to {handedOff: true} when the question left for another site and no reply will come.
 * `after(messages)` runs once a reply is there, `jump` handles [12:34] and [p.4] markers.
 *
 * `node` holds `log` and `dock` (input and note). A caller may place the two apart instead of using `node`.
 */
export function chatBox({ messages, questions, empty, placeholder, note, ask, jump, after }) {
  const log = h('div', { class: 'log', 'aria-live': 'polite' });
  const input = h('textarea', { rows: '1', placeholder: placeholder ?? '', 'aria-label': t('질문', 'Question') });
  const send = h('button', { class: 'icon-button primary' });
  let control = null;
  let failed = null;

  const copy = async (value) => {
    await navigator.clipboard.writeText(value);
    toast(t('답변을 복사했습니다.', 'Reply copied.'));
  };

  const refresh = () => {
    send.replaceChildren(icon(control ? 'stop' : 'send'));
    send.title = control ? t('중지', 'Stop') : t('보내기', 'Send');
    send.setAttribute('aria-label', send.title);
    fill(log,
      !messages.length && empty && h('p', { class: 'empty' }, empty),
      messages.map((message, i) => {
        const reply = message.role === 'assistant';
        const writing = control && i === messages.length - 1;
        return h('div', { class: 'message ' + message.role },
          reply ? blocks(message.content, jump) : message.content,
          reply && !message.content && h('span', { class: 'busy' }, t('답변을 쓰는 중입니다…', 'Writing a reply…')),
          message.sources?.length > 0 && h('div', { class: 'sources' },
            h('small', {}, t('참고한 콘텐츠', 'Sources')),
            h('ul', {}, message.sources.map((source) => h('li', {}, h('a', { href: '#/item/' + source.id }, source.title))))),
          reply && message.content && !writing && iconButton('copy', t('답변 복사', 'Copy reply'), () => copy(message.content)));
      }),
      failed && h('p', { class: 'error', role: 'alert' }, failed),
      !messages.length && h('div', { class: 'suggest' }, (questions?.() ?? []).map((question) => h('button', { type: 'button', onclick: () => submit(question) }, question))),
    );
  };

  /** Redraws, and keeps the end of the log in sight if it was in sight. Other things may follow the log. */
  const follow = (stick) => {
    const box = log.isConnected && scroller(log);
    // How far the end of the log is below what can be seen. On a page the docked input covers the bottom.
    const under = () => log.getBoundingClientRect().bottom - (box === document.scrollingElement ? innerHeight - dock.offsetHeight : box.getBoundingClientRect().bottom);
    const near = box && (stick || under() < 80);
    refresh();
    if (near && under() > 0) box.scrollTop += under() + 8;
  };

  async function submit(question) {
    const text = question.trim();
    if (control || !text) return;
    input.value = '';
    grow();
    failed = null;
    control = new AbortController();
    const reply = { role: 'assistant', content: '' };
    messages.push({ role: 'user', content: text }, reply);
    const drop = () => {
      const at = messages.indexOf(reply);
      if (at > 0) messages.splice(at - 1, 2);
    };
    const giveBack = () => {
      drop();
      input.value ||= question;
      grow();
    };
    follow(true);
    try {
      const result = await ask(text, {
        signal: control.signal,
        onText: (value) => {
          reply.content = value;
          follow();
        },
      });
      if (result?.handedOff) drop();
      else if (!reply.content) giveBack();
      else {
        if (result?.sources) reply.sources = result.sources;
        await after?.(messages);
      }
    } catch (error) {
      if (error.name !== 'AbortError') failed = explain(error);
      // Drop a question without an answer, and give it back for another try. A partial answer stays.
      if (!reply.content) giveBack();
      else await after?.(messages);
    }
    control = null;
    follow();
  }

  const grow = () => {
    input.style.height = 'auto';
    if (input.scrollHeight) input.style.height = Math.min(input.scrollHeight + 2, 120) + 'px';
  };
  const form = h('form', { class: 'ask', onsubmit: (event) => { event.preventDefault(); control ? control.abort() : submit(input.value); } }, input, send);
  input.addEventListener('input', grow);
  input.addEventListener('keydown', (event) => {
    // isComposing: Enter that confirms Korean or Japanese input must not send.
    if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) {
      event.preventDefault();
      submit(input.value);
    }
  });
  const dock = h('div', { class: 'dock' }, form, note && h('small', { class: 'muted' }, note));
  refresh();
  return { node: h('div', { class: 'chat' }, log, dock), log, dock, refresh, stop: () => control?.abort() };
}
