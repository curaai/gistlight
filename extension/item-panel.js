// Pieces that only the panel on YouTube has: the card's height, the shape of a summary to come and the note form.
import * as store from './lib/store.js';
import { dialog, h, toast } from './lib/dom.js';
import { t } from './lib/context.js';

const YOUTUBE = 'https://www.youtube.com';

/** YouTube does not report the window's height, so the screen's limits the card on small screens. */
export const panelHeight = (folded) => (folded ? 56 : Math.max(360, Math.min(600, screen.availHeight - 180)));
export const postHeight = (folded) => parent.postMessage({ height: panelHeight(folded) }, YOUTUBE);

/** The shape of a summary: the time strip, key point lines and topic rows. `live` while it is being written. */
export function ghost({ strip, points, topics, live }) {
  const bone = (width) => h('i', { class: 'bone', style: `width:${width}%` });
  const row = (width) => h('div', { class: 'ghost-row' }, h('i', { class: 'bone' }), bone(width));
  return h('div', { class: live ? 'ghost live' : 'ghost', 'aria-hidden': 'true' },
    strip && ghostStrip(),
    points && h('div', { class: 'ghost-points' }, bone(22), [[96, 64], [92, 78], [88, 46]].map((widths) =>
      h('div', { class: 'ghost-row' }, h('i', { class: 'bone' }), h('div', {}, widths.map(bone))))),
    topics && h('div', { class: 'ghost-topics' }, bone(18), [[48, 88, 70], [40, 92, 62], [56, 78, 84]].map((widths) =>
      h('div', {}, widths.map(row)))));
}
export const ghostStrip = () => h('div', { class: 'ghost-strip', 'aria-hidden': 'true' }, [9, 14, 11, 6, 16, 10, 8, 12].map((size) => h('i', { style: `flex-grow:${size}` })));

/** The shape of what will appear, fading out downwards, with `action` in the middle. */
export const preview = (action) => h('div', { class: 'preview' }, ghost({ strip: true, points: true, topics: true }), h('div', { class: 'over' }, action));

/**
 * A new note inside the panel. `state.draft` ({title, body} or null) is kept by the caller, so the text
 * survives a redraw. `link` is the related link of the note. `done()` redraws.
 */
export function noteForm(state, { link, openTab, done }) {
  const draft = state.draft;
  const title = h('input', { value: draft.title, 'aria-label': t('제목', 'Title'), placeholder: t('제목 (선택)', 'Title (optional)'), oninput: () => (draft.title = title.value) });
  const body = h('textarea', { 'aria-label': t('내용', 'Body'), placeholder: t('노트를 남겨 보세요', 'Write a note'), oninput: () => (draft.body = body.value) }, draft.body);
  const shut = () => {
    state.draft = null;
    done();
  };
  const close = async () => {
    if ((draft.title + draft.body).trim()) {
      const yes = await dialog({
        title: t('저장하지 않고 닫을까요?', 'Close without saving?'), ok: t('닫기', 'Discard'), cancel: t('계속 쓰기', 'Keep writing'), danger: true,
        body: h('p', {}, t('쓴 내용이 사라집니다.', 'What you wrote will be lost.')),
      });
      if (!yes) return;
    }
    shut();
  };
  let saving = false;
  const save = async (event) => {
    event.preventDefault();
    if (saving) return;
    if (!(draft.title + draft.body).trim()) return toast(t('내용을 입력하세요.', 'Write something first.'));
    saving = true;
    const note = await store.createItem({ type: 'note', title: draft.title.trim(), body: draft.body, links: [link], folder: null });
    shut();
    toast(t('노트를 저장했습니다.', 'Note saved.'), { label: t('열기', 'Go to'), run: () => openTab('#/note/' + note.id) });
  };
  return h('form', { class: 'note-form', onsubmit: save, onkeydown: (event) => { if (event.key === 'Escape') { event.preventDefault(); close(); } } },
    h('h2', {}, t('새 노트', 'New note')),
    title, body,
    h('small', { class: 'muted' }, t('관련 링크: ', 'Related link: '), link.title),
    h('div', { class: 'row end' },
      h('button', { type: 'button', onclick: close }, t('닫기', 'Close')),
      h('button', { class: 'primary' }, t('저장', 'Save'))));
}
